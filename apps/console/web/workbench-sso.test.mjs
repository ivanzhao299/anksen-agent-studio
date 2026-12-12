import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeWorkbenchSsoConfig, safeReturnPath, WorkbenchSso, WORKBENCH_TX_COOKIE } from "./workbench-sso.mjs";
import { handleWorkbenchSso } from "./workbench-sso-http.mjs";

const ISSUER = "https://id.example.test";
const CLIENT_ID = "studio-fixture";
const root = await mkdtemp(join(tmpdir(), "workbench-sso-"));
test.after(() => rm(root, { recursive: true, force: true }));

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { privateKey: strangerKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", use: "sig", alg: "RS256" };
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const idToken = (claims, { key = privateKey, alg = "RS256", kid = "k1" } = {}) => {
  const head = `${b64({ alg, kid, typ: "JWT" })}.${b64(claims)}`;
  return `${head}.${sign("RSA-SHA256", Buffer.from(head), key).toString("base64url")}`;
};

function provider(claimsFor) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
    if (String(url) === `${ISSUER}/.well-known/openid-configuration`) return json(200, { issuer: ISSUER, authorization_endpoint: `${ISSUER}/login/oauth/authorize`, token_endpoint: `${ISSUER}/api/login/oauth/access_token`, jwks_uri: `${ISSUER}/.well-known/jwks` });
    if (String(url) === `${ISSUER}/.well-known/jwks`) return json(200, { keys: [jwk] });
    if (String(url) === `${ISSUER}/api/login/oauth/access_token`) {
      const form = new URLSearchParams(init.body);
      return json(200, { id_token: claimsFor(form) });
    }
    return json(404, {});
  };
  return { fetchImpl, calls };
}

const config = normalizeWorkbenchSsoConfig({ enabled: true, issuer: ISSUER, publicOrigin: "https://studio.example.test", clientId: CLIENT_ID, clientSecret: "fixture-secret" });
let nonceSeen = "";
const goodClaims = (overrides = {}) => () => idToken({ iss: ISSUER, aud: CLIENT_ID, sub: "user-uuid-1", name: "张三", nonce: nonceSeen, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 300, ...overrides });

async function startFlow(sso, options) {
  const started = await sso.start(options);
  const url = new URL(started.location);
  nonceSeen = url.searchParams.get("nonce");
  return { started, url, state: url.searchParams.get("state") };
}

test("stays off until enabled with a client id and secret", () => {
  assert.equal(normalizeWorkbenchSsoConfig({}), null);
  assert.equal(normalizeWorkbenchSsoConfig({ enabled: true, clientId: "x" }), null);
  assert.equal(normalizeWorkbenchSsoConfig({ enabled: false, clientId: "x", clientSecret: "y" }), null);
  assert.throws(() => normalizeWorkbenchSsoConfig({ enabled: true, clientId: "x", clientSecret: "y", issuer: "http://id.example.test" }));
});

test("return paths stay inside the site", () => {
  assert.equal(safeReturnPath("/media?project=a"), "/media?project=a");
  for (const value of ["https://evil.test/", "//evil.test", "/\\evil.test", "javascript:alert(1)", "/api/access/session", "/auth/workbench/start", ""]) assert.equal(safeReturnPath(value), "");
});

test("start sends code + PKCE S256 + state + nonce to the identity service", async () => {
  const sso = new WorkbenchSso({ config, dataRoot: root, fetchImpl: provider(goodClaims()).fetchImpl });
  const { url, started } = await startFlow(sso, { next: "/media" });
  assert.equal(url.origin + url.pathname, `${ISSUER}/login/oauth/authorize`);
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("client_id"), CLIENT_ID);
  assert.equal(url.searchParams.get("redirect_uri"), "https://studio.example.test/auth/workbench/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok(url.searchParams.get("state") && url.searchParams.get("nonce") && url.searchParams.get("code_challenge"));
  assert.ok(started.browserKey.length > 20);
  assert.ok(!started.location.includes("fixture-secret"));
});

test("complete exchanges the code with the verifier and returns the verified identity", async () => {
  const { fetchImpl, calls } = provider(goodClaims());
  const sso = new WorkbenchSso({ config, dataRoot: root, fetchImpl });
  const { url, state, started } = await startFlow(sso, { next: "/media" });
  const result = await sso.complete({ code: "abc", state, browserKey: started.browserKey });
  assert.deepEqual(result.identity, { iss: ISSUER, sub: "user-uuid-1", name: "张三" });
  assert.equal(result.next, "/media");
  const exchange = calls.find((call) => call.url.endsWith("/access_token"));
  const form = new URLSearchParams(exchange.init.body);
  assert.equal(createHash("sha256").update(form.get("code_verifier")).digest("base64url"), url.searchParams.get("code_challenge"));
  assert.match(exchange.init.headers.authorization, /^Basic /);
  assert.equal(form.get("client_secret"), null);
  await assert.rejects(sso.complete({ code: "abc", state, browserKey: started.browserKey }), { code: "STATE_UNKNOWN" });
});

test("rejects another browser, and bad signature, issuer, audience, nonce, expiry or algorithm", async () => {
  const cases = [
    [{}, "STATE_BROWSER", true],
    [{ claims: () => idToken({ iss: ISSUER, aud: CLIENT_ID, sub: "s", nonce: nonceSeen, exp: Math.floor(Date.now() / 1000) + 300 }, { key: strangerKey }) }, "ID_TOKEN_SIGNATURE"],
    [{ claims: goodClaims({ iss: "https://other.test" }) }, "ID_TOKEN_ISSUER"],
    [{ claims: goodClaims({ aud: "someone-else" }) }, "ID_TOKEN_AUDIENCE"],
    [{ claims: goodClaims({ nonce: "replayed" }) }, "ID_TOKEN_NONCE"],
    [{ claims: goodClaims({ exp: Math.floor(Date.now() / 1000) - 3600 }) }, "ID_TOKEN_EXPIRED"],
    [{ claims: () => idToken({ iss: ISSUER, aud: CLIENT_ID, sub: "s", nonce: nonceSeen, exp: Math.floor(Date.now() / 1000) + 300 }, { alg: "none" }) }, "ID_TOKEN_ALG"]
  ];
  for (const [{ claims = goodClaims() }, code, wrongBrowser] of cases) {
    const sso = new WorkbenchSso({ config, dataRoot: root, fetchImpl: provider((form) => claims(form)).fetchImpl });
    const { state, started } = await startFlow(sso, {});
    await assert.rejects(sso.complete({ code: "abc", state, browserKey: wrongBrowser ? "other" : started.browserKey }), { code }, code);
  }
});

test("one workbench identity maps to one Studio account and can be unbound", async () => {
  const dataRoot = await mkdtemp(join(root, "bind-"));
  const sso = new WorkbenchSso({ config, dataRoot, fetchImpl: provider(goodClaims()).fetchImpl });
  const identity = { iss: ISSUER, sub: "user-uuid-1", name: "张三" };
  assert.equal((await sso.bind(identity, "owner")).status, "BOUND");
  assert.equal((await sso.bind(identity, "owner")).status, "ALREADY_BOUND");
  await assert.rejects(sso.bind(identity, "other"), { code: "IDENTITY_BOUND_ELSEWHERE" });
  await assert.rejects(sso.bind({ ...identity, sub: "user-uuid-2" }, "owner"), { code: "USER_ALREADY_BOUND" });
  assert.equal(await sso.findUserId(identity), "owner");
  assert.equal(await sso.findUserId({ iss: "https://other.test", sub: "user-uuid-1" }), null);
  assert.equal((await sso.bindingForUser("owner")).bound, true);
  assert.equal((await sso.unbind("owner")).status, "UNBOUND");
  assert.equal(await sso.findUserId(identity), null);
  const file = JSON.parse(await readFile(join(dataRoot, "workbench-identity-bindings.json"), "utf8"));
  assert.deepEqual(file.bindings, []);
});

// --- HTTP flow with stub Studio session functions ---
function harness({ sso, authenticated = null, users = { owner: { user_id: "owner", status: "ACTIVE", auth_version: 0 } }, liveSessions = new Set(["session-1"]) }) {
  const sessions = [];
  const accessContext = authenticated ? { authenticated: true, user: users[authenticated], session: { session_id: "session-1" } } : { authenticated: false };
  const run = async (method, path, { cookie = "", origin = "https://studio.example.test" } = {}) => {
    const url = new URL(path, "http://127.0.0.1");
    const res = { status: 0, headers: {}, body: "", writeHead(status, headers = {}) { this.status = status; this.headers = headers; }, end(body = "") { this.body = String(body); } };
    const handled = await handleWorkbenchSso({
      request: { method, headers: { cookie, origin, "user-agent": "test" } }, response: res, pathname: url.pathname, url, sso,
      accessBundle: { indexes: { usersById: new Map(Object.entries(users)) } }, accessContext,
      parseCookies: (request) => Object.fromEntries(String(request.headers.cookie).split(";").filter(Boolean).map((part) => part.trim().split("="))),
      secure: true,
      sendJson: (response, status, value) => { response.writeHead(status, {}); response.end(JSON.stringify(value)); },
      readJsonBody: async () => ({}), requireSameOrigin: (request) => request.headers.origin === "https://studio.example.test",
      landing: () => "/", sessionCookie: (token) => `anksen_session=${token}; SameSite=Strict`,
      sessionActive: async (sessionId, userId) => liveSessions.has(sessionId) && userId === authenticated,
      createSession: async (userId, metadata) => { sessions.push({ userId, metadata }); return { token: "session-token", context: { user: users[userId] } }; }
    });
    return { handled, res, sessions };
  };
  return run;
}
const txCookie = (res) => [].concat(res.headers["set-cookie"] ?? []).find((value) => value.startsWith(WORKBENCH_TX_COOKIE))?.split(";")[0] ?? "";

test("HTTP: an unbound identity is sent back to the password login, a bound one gets a Studio session", async () => {
  const dataRoot = await mkdtemp(join(root, "http-"));
  const sso = new WorkbenchSso({ config, dataRoot, fetchImpl: provider(goodClaims()).fetchImpl });
  const run = harness({ sso });
  const start = await run("GET", "/auth/workbench/start?next=/media");
  assert.equal(start.res.status, 303);
  assert.match(txCookie(start.res), new RegExp(`^${WORKBENCH_TX_COOKIE}=.+`));
  assert.match([].concat(start.res.headers["set-cookie"]).join(), /SameSite=Lax; Secure/);
  nonceSeen = new URL(start.res.headers.location).searchParams.get("nonce");
  const state = new URL(start.res.headers.location).searchParams.get("state");
  const unbound = await run("GET", `/auth/workbench/callback?code=c&state=${state}`, { cookie: txCookie(start.res) });
  assert.equal(unbound.res.headers.location, "/login?workbench=unbound");
  assert.equal(unbound.sessions.length, 0);

  await sso.bind({ iss: ISSUER, sub: "user-uuid-1" }, "owner");
  const again = await run("GET", "/auth/workbench/start?next=/media");
  nonceSeen = new URL(again.res.headers.location).searchParams.get("nonce");
  const state2 = new URL(again.res.headers.location).searchParams.get("state");
  const signedIn = await run("GET", `/auth/workbench/callback?code=c&state=${state2}`, { cookie: txCookie(again.res) });
  assert.equal(signedIn.res.status, 200);
  assert.match(signedIn.res.body, /url=\/media/);
  assert.ok([].concat(signedIn.res.headers["set-cookie"]).some((value) => value.startsWith("anksen_session=session-token")));
  assert.deepEqual(signedIn.sessions[0], { userId: "owner", metadata: { user_agent: "test", auth_source: "workbench_oidc" } });
});

test("HTTP: a disabled account cannot sign in, and bind mode needs a signed-in account", async () => {
  const dataRoot = await mkdtemp(join(root, "http2-"));
  const sso = new WorkbenchSso({ config, dataRoot, fetchImpl: provider(goodClaims()).fetchImpl });
  await sso.bind({ iss: ISSUER, sub: "user-uuid-1" }, "owner");
  const run = harness({ sso, users: { owner: { user_id: "owner", status: "DISABLED" } } });
  const start = await run("GET", "/auth/workbench/start");
  nonceSeen = new URL(start.res.headers.location).searchParams.get("nonce");
  const state = new URL(start.res.headers.location).searchParams.get("state");
  const result = await run("GET", `/auth/workbench/callback?code=c&state=${state}`, { cookie: txCookie(start.res) });
  assert.equal(result.res.headers.location, "/login?workbench=disabled");
  assert.equal(result.sessions.length, 0);
  assert.equal((await run("GET", "/auth/workbench/start?mode=bind")).res.headers.location, "/login");
});

test("HTTP: binding links the identity to the account that started it", async () => {
  const dataRoot = await mkdtemp(join(root, "http3-"));
  const sso = new WorkbenchSso({ config, dataRoot, fetchImpl: provider(goodClaims()).fetchImpl });
  const run = harness({ sso, authenticated: "owner" });
  const start = await run("GET", "/auth/workbench/start?mode=bind");
  nonceSeen = new URL(start.res.headers.location).searchParams.get("nonce");
  const state = new URL(start.res.headers.location).searchParams.get("state");
  const result = await run("GET", `/auth/workbench/callback?code=c&state=${state}`, { cookie: txCookie(start.res) });
  assert.equal(result.res.headers.location, "/account?workbench=bound");
  assert.equal(await sso.findUserId({ iss: ISSUER, sub: "user-uuid-1" }), "owner");
  const blocked = await run("POST", "/api/access/workbench/unbind", { origin: "https://evil.test" });
  assert.equal(blocked.res.status, 403);
  const unbound = await run("POST", "/api/access/workbench/unbind");
  assert.equal(JSON.parse(unbound.res.body).status, "UNBOUND");
});

test("HTTP: signing out before the callback cancels the binding", async () => {
  const dataRoot = await mkdtemp(join(root, "http4-"));
  const sso = new WorkbenchSso({ config, dataRoot, fetchImpl: provider(goodClaims()).fetchImpl });
  const liveSessions = new Set(["session-1"]);
  const run = harness({ sso, authenticated: "owner", liveSessions });
  const start = await run("GET", "/auth/workbench/start?mode=bind");
  nonceSeen = new URL(start.res.headers.location).searchParams.get("nonce");
  const state = new URL(start.res.headers.location).searchParams.get("state");
  liveSessions.delete("session-1");
  const result = await run("GET", `/auth/workbench/callback?code=c&state=${state}`, { cookie: txCookie(start.res) });
  assert.equal(result.res.headers.location, "/login?workbench=failed");
  assert.equal(await sso.findUserId({ iss: ISSUER, sub: "user-uuid-1" }), null);
});

test("HTTP: when switched off the start page falls back to the password login", async () => {
  const run = harness({ sso: null });
  assert.equal((await run("GET", "/auth/workbench/start")).res.headers.location, "/login?workbench=off");
  assert.deepEqual(JSON.parse((await run("GET", "/api/access/workbench")).res.body), { enabled: false });
  assert.equal((await run("GET", "/somewhere-else")).handled, false);
});
