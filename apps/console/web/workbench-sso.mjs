// Workbench sign-in: standard OIDC (authorization code + PKCE S256 + state + nonce) against the
// company identity service. Studio keeps its own accounts, roles and sessions; a workbench identity
// (iss + sub) only points at an existing Studio account that its owner bound while signed in.
import { createHash, createPublicKey, randomBytes, verify as verifySignature } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const WORKBENCH_START_PATH = "/auth/workbench/start";
export const WORKBENCH_CALLBACK_PATH = "/auth/workbench/callback";
export const WORKBENCH_TX_COOKIE = "anksen_workbench_tx";
const DEFAULT_CONFIG_PATH = "/opt/anksen/identity/workbench-sso.json";
const TRANSACTION_TTL_MS = 10 * 60 * 1000;
const MAX_TRANSACTIONS = 2000;
const METADATA_TTL_MS = 60 * 60 * 1000;
const JWKS_TTL_MS = 10 * 60 * 1000;
const CLOCK_SKEW_SECONDS = 60;

export class WorkbenchSsoError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const base64url = (buffer) => Buffer.from(buffer).toString("base64url");
const randomToken = () => base64url(randomBytes(32));

function httpsUrl(name, value) {
  const url = new URL(String(value ?? ""));
  if (url.protocol !== "https:") throw new Error(`Workbench sign-in ${name} must use HTTPS.`);
  return url.href.replace(/\/$/, "");
}

// Off unless enabled with a client id and secret. The secret only ever comes from the private config file or the environment.
export function normalizeWorkbenchSsoConfig(value = {}) {
  if (value.enabled !== true && value.enabled !== "true") return null;
  const clientId = String(value.clientId ?? "").trim();
  const clientSecret = String(value.clientSecret ?? "");
  if (!clientId || !clientSecret) return null;
  const tokenAuthMethod = String(value.tokenAuthMethod ?? "client_secret_basic");
  if (!["client_secret_basic", "client_secret_post"].includes(tokenAuthMethod)) throw new Error("Workbench sign-in tokenAuthMethod is not supported.");
  return {
    issuer: httpsUrl("issuer", value.issuer ?? "https://id.cnjinhu.com"),
    publicOrigin: new URL(httpsUrl("publicOrigin", value.publicOrigin ?? "https://studio.cnjinhu.com")).origin,
    clientId,
    clientSecret,
    tokenAuthMethod,
    scope: String(value.scope ?? "openid profile"),
    label: String(value.label ?? "工作台账号登录")
  };
}

export async function loadWorkbenchSsoConfig({ path, env = process.env } = {}) {
  const configPath = path ?? env.STUDIO_WORKBENCH_SSO_CONFIG_PATH ?? DEFAULT_CONFIG_PATH;
  let fileConfig = {};
  try {
    fileConfig = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  return normalizeWorkbenchSsoConfig({
    ...fileConfig,
    enabled: env.STUDIO_WORKBENCH_SSO_ENABLED ?? fileConfig.enabled,
    clientId: env.STUDIO_WORKBENCH_SSO_CLIENT_ID ?? fileConfig.clientId,
    clientSecret: env.STUDIO_WORKBENCH_SSO_CLIENT_SECRET ?? fileConfig.clientSecret
  });
}

// Only same-site paths survive; anything else falls back to the role-based landing page.
export function safeReturnPath(value) {
  const path = String(value ?? "");
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || /[\u0000-\u001f\\]/.test(path)) return "";
  if (path.startsWith("/auth/") || path.startsWith("/api/")) return "";
  return path.slice(0, 512);
}

export function workbenchTxCookie(value, secure = true) {
  return `${WORKBENCH_TX_COOKIE}=${value}; Path=/auth/workbench; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}; Max-Age=${value ? TRANSACTION_TTL_MS / 1000 : 0}`;
}

function verifyIdToken(idToken, { keys, issuer, clientId, nonce, nowSeconds }) {
  const parts = String(idToken ?? "").split(".");
  if (parts.length !== 3) throw new WorkbenchSsoError("ID_TOKEN_INVALID", "id_token is malformed.");
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw new WorkbenchSsoError("ID_TOKEN_INVALID", "id_token is malformed.");
  }
  if (header.alg !== "RS256") throw new WorkbenchSsoError("ID_TOKEN_ALG", "id_token must be signed with RS256.");
  const candidates = keys.filter((key) => key.kty === "RSA" && (!key.use || key.use === "sig") && (!header.kid || key.kid === header.kid));
  if (!candidates.length) throw new WorkbenchSsoError("ID_TOKEN_KEY_UNKNOWN", "id_token signing key is unknown.");
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature = Buffer.from(parts[2], "base64url");
  const valid = candidates.some((jwk) => {
    try { return verifySignature("RSA-SHA256", signed, createPublicKey({ key: jwk, format: "jwk" }), signature); } catch { return false; }
  });
  if (!valid) throw new WorkbenchSsoError("ID_TOKEN_SIGNATURE", "id_token signature is invalid.");
  if (payload.iss !== issuer) throw new WorkbenchSsoError("ID_TOKEN_ISSUER", "id_token issuer does not match.");
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audience.includes(clientId)) throw new WorkbenchSsoError("ID_TOKEN_AUDIENCE", "id_token audience does not match.");
  if (audience.length > 1 && payload.azp !== clientId) throw new WorkbenchSsoError("ID_TOKEN_AUDIENCE", "id_token authorized party does not match.");
  if (typeof payload.exp !== "number" || payload.exp + CLOCK_SKEW_SECONDS < nowSeconds) throw new WorkbenchSsoError("ID_TOKEN_EXPIRED", "id_token has expired.");
  if (typeof payload.iat === "number" && payload.iat - CLOCK_SKEW_SECONDS > nowSeconds) throw new WorkbenchSsoError("ID_TOKEN_IAT", "id_token is issued in the future.");
  if (!nonce || payload.nonce !== nonce) throw new WorkbenchSsoError("ID_TOKEN_NONCE", "id_token nonce does not match.");
  if (typeof payload.sub !== "string" || !payload.sub) throw new WorkbenchSsoError("ID_TOKEN_SUBJECT", "id_token subject is missing.");
  return payload;
}

export class WorkbenchSso {
  constructor({ config, dataRoot, fetchImpl = globalThis.fetch, now = () => Date.now() }) {
    this.config = config;
    this.bindingsPath = join(dataRoot, "workbench-identity-bindings.json");
    this.fetch = fetchImpl;
    this.now = now;
    this.transactions = new Map();
    this.metadata = null;
    this.jwks = null;
    this.bindingQueue = Promise.resolve();
  }

  get redirectUri() {
    return `${this.config.publicOrigin}${WORKBENCH_CALLBACK_PATH}`;
  }

  async providerMetadata() {
    if (this.metadata && this.now() - this.metadata.fetchedAt < METADATA_TTL_MS) return this.metadata.value;
    const response = await this.fetch(`${this.config.issuer}/.well-known/openid-configuration`, { headers: { accept: "application/json" } });
    if (!response.ok) throw new WorkbenchSsoError("PROVIDER_UNAVAILABLE", `Identity discovery failed with HTTP ${response.status}.`);
    const value = await response.json();
    if (value.issuer !== this.config.issuer) throw new WorkbenchSsoError("PROVIDER_ISSUER", "Identity discovery issuer does not match.");
    for (const field of ["authorization_endpoint", "token_endpoint", "jwks_uri"]) httpsUrl(field, value[field]);
    this.metadata = { value, fetchedAt: this.now() };
    return value;
  }

  async signingKeys(forceRefresh = false) {
    if (!forceRefresh && this.jwks && this.now() - this.jwks.fetchedAt < JWKS_TTL_MS) return this.jwks.keys;
    const metadata = await this.providerMetadata();
    const response = await this.fetch(metadata.jwks_uri, { headers: { accept: "application/json" } });
    if (!response.ok) throw new WorkbenchSsoError("PROVIDER_UNAVAILABLE", `Identity keys failed with HTTP ${response.status}.`);
    const document = await response.json();
    const keys = Array.isArray(document.keys) ? document.keys : [];
    this.jwks = { keys, fetchedAt: this.now() };
    return keys;
  }

  pruneTransactions() {
    const now = this.now();
    for (const [state, transaction] of this.transactions) if (transaction.expiresAt <= now) this.transactions.delete(state);
    while (this.transactions.size >= MAX_TRANSACTIONS) this.transactions.delete(this.transactions.keys().next().value);
  }

  // mode "login" signs in by binding; mode "bind" links the identity to the signed-in account (user id fixed here, on the server).
  async start({ mode = "login", next = "", user = null, sessionId = null } = {}) {
    if (mode === "bind" && (!user?.user_id || !sessionId)) throw new WorkbenchSsoError("BIND_REQUIRES_SESSION", "Binding requires a signed-in Studio account.");
    const metadata = await this.providerMetadata();
    this.pruneTransactions();
    const state = randomToken();
    const nonce = randomToken();
    const verifier = randomToken();
    const browserKey = randomToken();
    this.transactions.set(state, {
      mode: mode === "bind" ? "bind" : "login",
      next: safeReturnPath(next),
      nonce,
      verifier,
      browserKeyHash: createHash("sha256").update(browserKey).digest("hex"),
      userId: mode === "bind" ? user.user_id : null,
      authVersion: mode === "bind" ? (user.auth_version ?? 0) : null,
      sessionId: mode === "bind" ? String(sessionId) : null,
      expiresAt: this.now() + TRANSACTION_TTL_MS
    });
    const authorize = new URL(metadata.authorization_endpoint);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: this.config.clientId,
      redirect_uri: this.redirectUri,
      scope: this.config.scope,
      state,
      nonce,
      code_challenge: base64url(createHash("sha256").update(verifier).digest()),
      code_challenge_method: "S256"
    }).toString();
    return { location: authorize.href, browserKey };
  }

  // The state is single use and must come back to the same browser that started it.
  async complete({ code, state, browserKey }) {
    this.pruneTransactions();
    const transaction = this.transactions.get(String(state ?? ""));
    if (!transaction) throw new WorkbenchSsoError("STATE_UNKNOWN", "Sign-in request expired or was already used.");
    this.transactions.delete(String(state));
    const keyHash = createHash("sha256").update(String(browserKey ?? "")).digest("hex");
    if (keyHash !== transaction.browserKeyHash) throw new WorkbenchSsoError("STATE_BROWSER", "Sign-in was started in another browser.");
    if (!code) throw new WorkbenchSsoError("CODE_MISSING", "Authorization code is missing.");
    const metadata = await this.providerMetadata();
    const body = new URLSearchParams({ grant_type: "authorization_code", code: String(code), redirect_uri: this.redirectUri, code_verifier: transaction.verifier, client_id: this.config.clientId });
    const headers = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
    if (this.config.tokenAuthMethod === "client_secret_post") body.set("client_secret", this.config.clientSecret);
    else headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(this.config.clientId)}:${encodeURIComponent(this.config.clientSecret)}`).toString("base64")}`;
    const response = await this.fetch(metadata.token_endpoint, { method: "POST", headers, body: body.toString() });
    const tokens = await response.json().catch(() => ({}));
    if (!response.ok || !tokens.id_token) throw new WorkbenchSsoError("TOKEN_EXCHANGE_FAILED", `Token exchange failed with HTTP ${response.status}.`);
    const check = (keys) => verifyIdToken(tokens.id_token, { keys, issuer: this.config.issuer, clientId: this.config.clientId, nonce: transaction.nonce, nowSeconds: Math.floor(this.now() / 1000) });
    let claims;
    try {
      claims = check(await this.signingKeys());
    } catch (error) {
      if (error?.code !== "ID_TOKEN_KEY_UNKNOWN") throw error;
      claims = check(await this.signingKeys(true));
    }
    return {
      mode: transaction.mode,
      next: transaction.next,
      userId: transaction.userId,
      authVersion: transaction.authVersion,
      sessionId: transaction.sessionId,
      identity: { iss: claims.iss, sub: claims.sub, name: String(claims.name ?? claims.displayName ?? claims.preferred_username ?? "").slice(0, 120) }
    };
  }

  async readBindings() {
    try {
      const value = JSON.parse(await readFile(this.bindingsPath, "utf8"));
      return Array.isArray(value.bindings) ? value.bindings : [];
    } catch (error) {
      if (error?.code === "ENOENT") return [];
      throw error;
    }
  }

  // One writer (this Console process); changes are queued and written atomically.
  mutateBindings(operation) {
    const run = this.bindingQueue.then(async () => {
      const { bindings, result } = operation(await this.readBindings());
      if (bindings) {
        await mkdir(dirname(this.bindingsPath), { recursive: true });
        const temporary = `${this.bindingsPath}.${randomToken()}.tmp`;
        try {
          await writeFile(temporary, `${JSON.stringify({ schema_version: 1, bindings }, null, 2)}\n`, { mode: 0o600 });
          await rename(temporary, this.bindingsPath);
        } finally {
          await rm(temporary, { force: true });
        }
      }
      return result;
    });
    this.bindingQueue = run.catch(() => {});
    return run;
  }

  async findUserId({ iss, sub }) {
    return (await this.readBindings()).find((item) => item.iss === iss && item.sub === sub)?.user_id ?? null;
  }

  async bindingForUser(userId) {
    const binding = (await this.readBindings()).find((item) => item.user_id === userId);
    return binding ? { bound: true, name: binding.name ?? "", bound_at: binding.bound_at } : { bound: false };
  }

  bind({ iss, sub, name = "" }, userId, { actorId = userId } = {}) {
    return this.mutateBindings((bindings) => {
      const existing = bindings.find((item) => item.iss === iss && item.sub === sub);
      if (existing && existing.user_id !== userId) throw new WorkbenchSsoError("IDENTITY_BOUND_ELSEWHERE", "这个工作台账号已绑定其他 Studio 账号。");
      if (existing) return { result: { status: "ALREADY_BOUND" } };
      if (bindings.some((item) => item.user_id === userId)) throw new WorkbenchSsoError("USER_ALREADY_BOUND", "当前 Studio 账号已绑定另一个工作台账号，请先解绑。");
      const binding = { iss, sub, user_id: userId, name, bound_at: new Date(this.now()).toISOString(), bound_by: actorId };
      return { bindings: [...bindings, binding], result: { status: "BOUND" } };
    });
  }

  unbind(userId) {
    return this.mutateBindings((bindings) => {
      const kept = bindings.filter((item) => item.user_id !== userId);
      return kept.length === bindings.length ? { result: { status: "NOT_BOUND" } } : { bindings: kept, result: { status: "UNBOUND" } };
    });
  }
}
