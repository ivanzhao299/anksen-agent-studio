import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { scryptSync } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import vm from "node:vm";
import { evaluateStudioPassword, evaluateConsoleRouteAccess, accessSecuritySummary } from "../../../packages/access-center/lib/access-center-utils.mjs";
import { renderConsolePage } from "./render.mjs";

const owner = {
  authenticated: true,
  auth_source: "local_password_session",
  user: { user_id: "studio-owner", username: "owner", display_name: "Studio 平台所有者" },
  roles: [{ role_id: "platform_owner", display_name: "平台所有者" }],
  capabilities: ["*"],
  project_allowlist: ["*"],
  session: { session_id: "safe-session-id", created_at: "2026-07-22T00:00:00.000Z", expires_at: "2026-07-22T12:00:00.000Z" }
};

test("password policy accepts memorable passwords of at least eight characters", () => {
  for (const value of ["lakeview", "LAKEVIEW", "24681357", "晨光洒满宁静的湖面", "SecureControl!2026"]) {
    assert.equal(evaluateStudioPassword(value, "owner").valid, true, value);
  }
  for (const value of ["short", "seven77", "owner123", "lake view", "lake\nview", "password", "12345678", "qwerty123", "StudioPilot!2026"]) {
    assert.equal(evaluateStudioPassword(value, "owner").valid, false, value);
  }
});

test("security summary advertises the relaxed password requirements", async () => {
  const bundle = { indexes: { usersById: new Map([["studio-owner", owner.user]]) }, policy: { auth_mode: "local_password_session" } };
  const summary = await accessSecuritySummary(bundle, "studio-owner");
  assert.deepEqual(summary.requirements, { minimum_length: 8, uppercase: false, lowercase: false, number: false, symbol: false, whitespace_allowed: false, username_allowed: false });
});

test("password rotation accepts eight lowercase letters and preserves account data", async () => {
  const root = await mkdtemp(join(tmpdir(), "studio-password-policy-"));
  try {
    const packageRoot = join(root, "packages/access-center");
    await cp(new URL("../../../packages/access-center", import.meta.url), packageRoot, { recursive: true });
    const access = await import(pathToFileURL(join(packageRoot, "lib/access-center-utils.mjs")).href);
    const bundle = await access.loadAccessCenter();
    const account = bundle.users.users.find(user => user.username === "owner");
    const currentPassword = "previous-test-password";
    account.password_hash = `scrypt$fixture$${scryptSync(currentPassword, "fixture", 64).toString("hex")}`;
    const before = structuredClone(bundle.users);
    const context = await access.authenticateLocalUser(bundle, "owner", currentPassword);
    const previousSession = await access.createLocalSession(bundle, context.context);
    await assert.rejects(access.changeOwnStudioPassword(bundle, { user_id: account.user_id, current_password: "incorrect", new_password: "lakeview" }), { code: "CURRENT_PASSWORD_INVALID" });
    await assert.rejects(access.changeOwnStudioPassword(bundle, { user_id: account.user_id, current_password: currentPassword, new_password: "seven77" }), { code: "PASSWORD_POLICY_FAILED" });
    const result = await access.changeOwnStudioPassword(bundle, { user_id: account.user_id, current_password: currentPassword, new_password: "lakeview" });
    assert.equal(result.status, "PASS");
    assert.equal(result.revoked_session_count, 1);
    const afterBundle = await access.loadAccessCenter();
    assert.equal((await access.authenticateLocalUser(afterBundle, "owner", "lakeview")).status, "ALLOW");
    assert.equal((await access.authenticateLocalUser(afterBundle, "owner", currentPassword)).status, "DENY");
    const after = structuredClone(afterBundle.users);
    const changed = after.users.find(user => user.user_id === account.user_id);
    assert.equal(changed.auth_version, (account.auth_version ?? 0) + 1);
    changed.password_hash = account.password_hash;
    if (account.auth_version === undefined) delete changed.auth_version; else changed.auth_version = account.auth_version;
    assert.deepEqual(after, before);
    const sessions = JSON.parse(await readFile(join(root, "runtime/local-services/access-sessions.json"), "utf8"));
    assert.equal(sessions.sessions.length, 1);
    assert.equal((await access.resolveSessionContext(afterBundle, { session_token: previousSession.token })).authenticated, false);
    assert.equal((await access.resolveSessionContext(afterBundle, { session_token: result.token })).authenticated, true);
    assert.ok(!JSON.stringify(sessions).includes(result.token));
    const audit = await readFile(join(root, "runtime/local-services/access-security-audit.jsonl"), "utf8");
    assert.ok(!audit.includes(currentPassword) && !audit.includes("lakeview") && !audit.includes(account.password_hash));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("account security route is available to every authenticated console user", () => {
  assert.equal(evaluateConsoleRouteAccess("account", { capabilities: ["console.access"] }).allowed, true);
  assert.equal(evaluateConsoleRouteAccess("account", { capabilities: [] }).allowed, false);
});

test("account page exposes self-service password rotation without exposing secrets", async () => {
  const html = await renderConsolePage("/account", owner);
  for (const value of ["账户与安全", "当前密码", "新密码", "确认新密码", "autocomplete=\"current-password\"", "autocomplete=\"new-password\"", "/api/access/security", "安全活动", "会话自动轮换", "Credential Reference"]) {
    assert.match(html, new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.doesNotMatch(html, /password_hash|session_token|localStorage.*password|默认密码/);

  const inlineScripts = [...html.matchAll(/<script(?:[^>]*)>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  assert.ok(inlineScripts.length > 0);
  for (const [index, source] of inlineScripts.entries()) {
    assert.doesNotThrow(() => new vm.Script(source, { filename: `account-inline-${index}.js` }));
  }
  assert.match(html, /minlength="8"/);
  assert.match(html, /至少 8 个字符/);
  assert.match(html, /避开常见弱密码/);
  assert.doesNotMatch(html, /data-rule="(?:upper|lower|number|symbol)"|minlength="12"/);
});

test("browser validation matches the backend and keeps invalid submissions disabled", async () => {
  const html = await renderConsolePage("/account", owner);
  const source = [...html.matchAll(/<script(?:[^>]*)>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(script => script.includes("password-change-form"));
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, { value: "", disabled: true, classList: { toggle() {} }, listeners: {}, addEventListener(event, listener) { this.listeners[event] = listener; } });
    return elements.get(id);
  };
  vm.runInNewContext(source, {
    document: { getElementById: get, querySelector: get, querySelectorAll: () => [] },
    fetch: async () => ({ ok: true, json: async () => ({ recent_events: [] }) })
  });
  get("current-password").value = "existing-test-credential";
  for (const value of ["lakeview", "LAKEVIEW", "24681357", "晨光洒满宁静的湖面", "seven77", "owner123", "lake view", "password", "12345678"]) {
    get("new-password").value = value;
    get("confirm-password").value = value;
    get("new-password").listeners.input();
    assert.equal(get("password-submit").disabled, !evaluateStudioPassword(value, "owner").valid, value);
  }
  get("new-password").value = "lakeview";
  get("confirm-password").value = "different";
  get("confirm-password").listeners.input();
  assert.equal(get("password-submit").disabled, true);
  get("confirm-password").value = "lakeview";
  get("current-password").value = "";
  get("current-password").listeners.input();
  assert.equal(get("password-submit").disabled, true);
});

test("password API verifies current credentials, enforces same origin, rotates sessions and writes sanitized audit", async () => {
  const [server, access] = await Promise.all([
    readFile(new URL("./server.mjs", import.meta.url), "utf8"),
    readFile(new URL("../../../packages/access-center/lib/access-center-utils.mjs", import.meta.url), "utf8")
  ]);
  const source = server + access;
  for (const value of ["changeOwnStudioPassword", "CURRENT_PASSWORD_INVALID", "PASSWORD_POLICY_FAILED", "Same-origin confirmation is required", "set-cookie", "; Secure", "PASSWORD_CHANGED", "revoked_session_count", "access-security-audit.jsonl", "createLocalSession", "passwordChangeAttemptLimit", "PASSWORD_CHANGE_RATE_LIMITED"]) {
    assert.match(source, new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.doesNotMatch(source, /new_password:\s*event|current_password:\s*event|password_hash:\s*event/);
});
