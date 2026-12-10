import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DAY = 24 * 60 * 60 * 1000;
const root = await mkdtemp(join(tmpdir(), "studio-session-"));
process.env.STUDIO_ACCESS_DATA_DIR = root;
const access = await import("../../../packages/access-center/lib/access-center-utils.mjs");
test.after(() => rm(root, { recursive: true, force: true }));

const storePath = join(root, "sessions.json");
const workspace = "anksen-agent-studio-local";
const password = "fixture-owner-pass";
const users = ["owner", "other"].map((id) => ({ user_id: id, username: id, display_name: id, status: "ACTIVE", role_ids: ["platform_owner"], password_hash: access.passwordHash(password, id) }));
const write = (file, value) => writeFile(join(root, file), JSON.stringify(value), { mode: 0o600 });
const store = async () => JSON.parse(await readFile(storePath, "utf8")).sessions;
const reset = async () => {
  await rm(storePath, { force: true });
  await rm(join(root, "access-administration.json"), { force: true });
  await write("access-users.json", { users });
  await write("access-memberships.json", { memberships: users.map((user) => ({ membership_id: `m-${user.user_id}`, user_id: user.user_id, workspace_id: workspace, status: "ACTIVE", role_ids: user.role_ids, plan_id: "internal_preview", project_allowlist: ["*"], capability_grants: [], capability_denies: [] })) });
  await write("access-state.json", { workspace_id: workspace, session_store_path: storePath });
};
const login = async (id = "owner") => { const bundle = await access.loadAccessCenter(); return (await access.createLocalSession(bundle, access.resolveUserProfile(bundle, id))).token; };
const valid = async (token) => (await access.resolveSessionContext(await access.loadAccessCenter(), { session_token: token })).authenticated;
const renew = async (token) => access.renewLocalSession(await access.loadAccessCenter(), token);
const age = async (patch) => write("sessions.json", { sessions: (await store()).map((session) => ({ ...session, ...patch })) });
const iso = (offset) => new Date(Date.now() + offset).toISOString();
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 60_000, `${actual} vs ${expected}`);

test("devices stay signed in together and sign out separately", async () => {
  await reset();
  const [mac, phone] = [await login(), await login()];
  assert.deepEqual([await valid(mac), await valid(phone)], [true, true]);
  await access.revokeLocalSession(await access.loadAccessCenter(), mac);
  assert.deepEqual([await valid(mac), await valid(phone)], [false, true]);
});

test("a sixth device replaces the least recently used one and leaves other users alone", async () => {
  await reset();
  const other = await login("other");
  const tokens = [];
  for (let i = 0; i < 5; i += 1) tokens.push(await login());
  const sessions = await store();
  const hashes = tokens.map((token) => createHash("sha256").update(token).digest("hex"));
  hashes.forEach((hash, i) => { sessions.find((session) => session.session_token_hash === hash).last_seen_at = iso(i === 2 ? -9 * DAY : -i * 1000); });
  await write("sessions.json", { sessions });
  tokens.push(await login());
  assert.deepEqual(await Promise.all(tokens.map(valid)), [true, true, false, true, true, true]);
  assert.equal(await valid(other), true);
});

test("sessions last 30 days, renew at most daily and stop at 90 days", async () => {
  await reset();
  const token = await login();
  near(Date.parse((await store())[0].expires_at), Date.now() + 30 * DAY);
  assert.equal(await renew(token), null);
  await age({ created_at: iso(-10 * DAY), expires_at: iso(20 * DAY) });
  assert.equal((await Promise.all(Array.from({ length: 10 }, () => renew(token)))).filter(Boolean).length, 1);
  near(Date.parse((await store())[0].expires_at), Date.now() + 30 * DAY);
  await age({ created_at: iso(-80 * DAY), expires_at: iso(2 * DAY) });
  near((await renew(token)).max_age_seconds * 1000, 10 * DAY);
  assert.equal(await renew(token), null);
  const capped = (await store())[0].expires_at;
  await age({ last_seen_at: iso(-2 * DAY) });
  assert.ok(await renew(token));
  near(Date.parse((await store())[0].last_seen_at), Date.now());
  near(Date.parse((await store())[0].expires_at), Date.parse(capped));
  assert.equal(await renew(token), null);
  await age({ expires_at: iso(-1) });
  assert.equal(await valid(token), false);
  assert.equal(await renew(token), null);
});

test("existing plaintext sessions keep working and are hashed when renewed", async () => {
  await reset();
  await login();
  const [{ session_token_hash: _hash, ...session }] = await store();
  await write("sessions.json", { sessions: [{ ...session, session_token: "legacy-token", expires_at: iso(6 * 60 * 60 * 1000) }] });
  assert.equal(await valid("legacy-token"), true);
  assert.ok(await renew("legacy-token"));
  assert.ok(!(await readFile(storePath, "utf8")).includes("legacy-token"));
  assert.equal(await valid("legacy-token"), true);
  assert.equal(await valid((await store())[0].session_token_hash), false);
});

test("concurrent sign-ins, renewals and sign-outs neither lose nor restore sessions", async () => {
  await reset();
  const tokens = await Promise.all(["owner", "owner", "owner", "other", "other"].map(login));
  assert.deepEqual(await Promise.all(tokens.map(valid)), tokens.map(() => true));
  await age({ expires_at: iso(5 * DAY) });
  const bundle = await access.loadAccessCenter();
  await Promise.all([...tokens.map(renew), access.revokeLocalSession(bundle, tokens[0]), ...tokens.map(renew)]);
  assert.deepEqual(await Promise.all(tokens.map(valid)), [false, true, true, true, true]);
});

test("changing or resetting a password ends every earlier session, even if one is written back", async () => {
  await reset();
  const tokens = [await login(), await login()];
  const before = await store();
  const result = await access.changeOwnStudioPassword(await access.loadAccessCenter(), { user_id: "owner", current_password: password, new_password: "lakeview88" });
  assert.equal(result.revoked_session_count, 2);
  await write("sessions.json", { sessions: [...before, ...(await store())] });
  assert.deepEqual(await Promise.all([...tokens, result.token].map(valid)), [false, false, true]);
  await access.resetStudioUserPassword(await access.loadAccessCenter(), "owner", "lakeview99");
  assert.equal(await valid(result.token), false);
});

test("the Console renews the cookie for real requests but not on sign-out", async (t) => {
  await reset();
  const port = String(41000 + process.pid % 9000);
  const child = spawn(process.execPath, ["apps/console/web/server.mjs"], { cwd: new URL("../../../", import.meta.url), env: { ...process.env, PORT: port, STUDIO_BIND_HOST: "127.0.0.1", STUDIO_MCP_CONFIG_PATH: join(root, "no-identity.json"), STUDIO_RESIDENT_WORKER_STORE: join(root, "workers.json"), STUDIO_BUSINESS_SCHEMA_INIT: "false" }, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  child.stdout.on("data", (chunk) => logs += chunk);
  child.stderr.on("data", (chunk) => logs += chunk);
  t.after(async () => { if (child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); } });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i += 1) {
    try { if ((await (await fetch(`${base}/health/version`)).json()).pid === child.pid) break; } catch {}
    if (child.exitCode !== null) throw new Error(logs);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const call = (path, cookie = "", body) => fetch(base + path, { method: body ? "POST" : "GET", redirect: "manual", headers: { cookie, origin: base, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const signedIn = await call("/api/access/login", "", { username: "owner", password });
  assert.match(signedIn.headers.get("set-cookie"), /Max-Age=2592000/);
  const cookie = signedIn.headers.get("set-cookie").split(";")[0];
  assert.equal((await call("/api/access/session", cookie)).headers.get("set-cookie"), null);
  await age({ expires_at: iso(20 * DAY) });
  assert.equal((await call("/assets/release-notice.js", cookie)).headers.get("set-cookie"), null);
  const renewed = (await call("/api/access/session", cookie)).headers.get("set-cookie");
  assert.ok(renewed.startsWith(`${cookie}; Path=/; HttpOnly; SameSite=Strict; Max-Age=25`), renewed);
  await age({ expires_at: iso(20 * DAY) });
  assert.match((await call("/api/access/logout", cookie, {})).headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await (await call("/api/access/session", cookie)).json()).authenticated, false);
});
