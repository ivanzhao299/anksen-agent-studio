import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WorkspaceDevExecutor, changedSince, workingState } from "../lib/workspace-dev-executor.mjs";
import { ResidentWorkerBroker } from "../lib/resident-worker-broker.mjs";

const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
const sh = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8" });

function fixture() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "ws-dev-"))), root = join(base, "repo"), hub = join(base, "hub"), remote = join(base, "remote.git");
  mkdirSync(root); mkdirSync(hub);
  sh(root, "init", "-q", "-b", "main"); sh(root, "config", "user.name", "F"); sh(root, "config", "user.email", "f@example.invalid");
  writeFileSync(join(root, "a.txt"), "one\n"); writeFileSync(join(root, "wip.txt"), "base\n");
  sh(root, "add", "."); sh(root, "commit", "-q", "-m", "base");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote], { env }); sh(root, "remote", "add", "origin", remote); sh(root, "push", "-q", "origin", "main");
  writeFileSync(join(root, "wip.txt"), "someone else's work\n");
  const module = { id: "core", git: true, path: root, branch: "main", remote: "origin", remoteBranch: "main" };
  writeFileSync(join(hub, "PROJECTS.json"), JSON.stringify({ projects: [{ id: "fx", modules: [module] }] }));
  // Router stand-in with the hub CLI contract: prints the module route, or an error with exit 1.
  writeFileSync(join(hub, "workspace.py"), `import json,sys\nd=json.load(open(${JSON.stringify(join(hub, "PROJECTS.json"))}))\np=[x for x in d['projects'] if x['id']==sys.argv[2]]\nm=[x for x in (p[0]['modules'] if p else []) if x['id']==sys.argv[3]]\nprint(json.dumps(m[0] if m else {'error':'unknown'}));sys.exit(0 if m else 1)\n`);
  return { base, root, hub, remote };
}

const fakeAgent = edits => async (_command, _args, { cwd }) => {
  for (const [path, content] of Object.entries(edits)) writeFileSync(join(cwd, path), content);
  return { code: 0, stdout: JSON.stringify({ result: "改好了", usage: { input_tokens: 10, output_tokens: 5 }, total_cost_usd: 0.01 }), stderr: "" };
};
const task = (extra = {}) => ({ taskId: "t1", projectId: "fx", goal: "改 a", createdBy: "owner", workspace: { op: "develop", moduleId: "core", runtime: "claude-code" }, ...extra });

test("develop reports only the agent's own changes and keeps pre-existing dirty work out", async () => {
  const { root, hub } = fixture();
  const executor = new WorkspaceDevExecutor({ hubDir: hub, projects: ["fx"], runner: fakeAgent({ "a.txt": "two\n", "new.txt": "n\n" }) });
  const result = await executor.develop(task());
  const dev = result.evidence.workspaceDev;
  assert.equal(result.status, "SUCCEEDED");
  assert.deepEqual(dev.files.map(file => file.path), ["a.txt", "new.txt"]);
  assert.deepEqual(dev.touchedPreexisting, []);
  assert.equal(dev.pull.status, "up-to-date");
  assert.match(dev.diff, /\+two/);
  assert.equal(readFileSync(join(root, "wip.txt"), "utf8"), "someone else's work\n");
});

test("touching a file that already had uncommitted work is flagged, not committable", async () => {
  const { hub } = fixture();
  const executor = new WorkspaceDevExecutor({ hubDir: hub, projects: ["fx"], runner: fakeAgent({ "wip.txt": "agent overwrote\n" }) });
  const dev = (await executor.develop(task())).evidence.workspaceDev;
  assert.deepEqual(dev.files, []);
  assert.deepEqual(dev.touchedPreexisting, ["wip.txt"]);
});

test("commit stages exactly the reviewed files and refuses if a file changed after review", async () => {
  const { root, hub } = fixture();
  const executor = new WorkspaceDevExecutor({ hubDir: hub, projects: ["fx"], runner: fakeAgent({ "a.txt": "two\n" }) });
  const dev = (await executor.develop(task())).evidence.workspaceDev;
  writeFileSync(join(root, "a.txt"), "changed after review\n");
  await assert.rejects(executor.commit({ ...task(), workspace: { op: "commit", moduleId: "core", parentTaskId: "t1", message: "m", files: dev.files } }), /FILE_CHANGED_SINCE_REVIEW/);
  writeFileSync(join(root, "a.txt"), "two\n");
  const result = await executor.commit({ ...task(), workspace: { op: "commit", moduleId: "core", parentTaskId: "t1", message: "Studio: 改 a", files: dev.files } });
  assert.equal(result.status, "SUCCEEDED");
  assert.deepEqual(sh(root, "show", "--name-only", "--format=", "HEAD").trim().split("\n"), ["a.txt"]);
  assert.match(sh(root, "log", "-1", "--format=%B"), /Studio-Task: t1/);
  assert.match(sh(root, "status", "--porcelain"), /wip\.txt/);
  assert.equal(sh(root, "rev-parse", "origin/main").trim() === sh(root, "rev-parse", "HEAD").trim(), false, "no push");
});

test("pull fast-forwards from the registered remote branch and never merges a divergence", async () => {
  const { base, root, hub, remote } = fixture();
  const other = join(base, "other");
  execFileSync("git", ["clone", "-q", remote, other], { env });
  sh(other, "config", "user.name", "F"); sh(other, "config", "user.email", "f@example.invalid");
  writeFileSync(join(other, "b.txt"), "remote\n"); sh(other, "add", "."); sh(other, "commit", "-q", "-m", "remote"); sh(other, "push", "-q", "origin", "main");
  const executor = new WorkspaceDevExecutor({ hubDir: hub, projects: ["fx"], runner: fakeAgent({}) });
  const dev = (await executor.develop(task())).evidence.workspaceDev;
  assert.equal(dev.pull.status, "fast-forwarded");
  writeFileSync(join(root, "c.txt"), "local\n"); sh(root, "add", "c.txt"); sh(root, "commit", "-q", "-m", "local");
  writeFileSync(join(other, "d.txt"), "remote2\n"); sh(other, "add", "."); sh(other, "commit", "-q", "-m", "remote2"); sh(other, "push", "-q", "origin", "main");
  const second = (await executor.develop(task())).evidence.workspaceDev;
  assert.equal(second.pull.status, "diverged");
});

test("routing refuses projects that are not enabled and wrong branches", async () => {
  const { root, hub } = fixture();
  assert.throws(() => new WorkspaceDevExecutor({ hubDir: hub, projects: ["other"] }).route("fx", "core"), /NOT_ENABLED/);
  sh(root, "checkout", "-q", "-b", "stray");
  assert.throws(() => new WorkspaceDevExecutor({ hubDir: hub, projects: ["fx"] }).route("fx", "core"), /WRONG_BRANCH/);
});

test("changedSince separates new changes from pre-existing ones", () => {
  const before = new Map([["x", { code: " M", sha256: "1" }]]);
  const after = new Map([["x", { code: " M", sha256: "1" }], ["y", { code: "??", sha256: "2" }]]);
  assert.deepEqual(changedSince(before, after), { files: [{ path: "y", status: "??", sha256: "2" }], touchedPreexisting: [] });
  assert.equal(typeof workingState, "function");
});

test("broker routes workspace tasks only to workers that offer the module", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ws-broker-"));
  const broker = new ResidentWorkerBroker({ storePath: join(dir, "store.json") });
  await broker.register({ workerId: "reader", projects: [{ projectId: "fx", pathRef: "local://fx" }], capabilities: ["codex.exec.read-only"] });
  await broker.register({ workerId: "mac", projects: [{ projectId: "fx", pathRef: "local://fx" }], capabilities: ["workspace.dev.v1"], workspaceModules: [{ projectId: "fx", moduleId: "core" }] });
  await assert.rejects(broker.enqueue({ kind: "WORKSPACE_DEV", projectId: "fx", goal: "g", workspace: { moduleId: "core" } }), /APPROVAL_REQUIRED/);
  const queued = await broker.enqueue({ kind: "WORKSPACE_DEV", projectId: "fx", goal: "g", mode: "GOVERNED_WRITE", approved: true, workspace: { moduleId: "core", runtime: "codex-cli" } });
  assert.equal(queued.workspace.runtime, "codex-cli");
  assert.equal(await broker.claim("reader"), null);
  const claimed = await broker.claim("mac");
  assert.equal(claimed.taskId, queued.taskId);
  await broker.renew("mac", claimed.taskId, { leaseToken: claimed.lease.token, fencingToken: claimed.lease.fencingToken, stage: "Claude Code 正在修改代码" });
  assert.equal((await broker.task(claimed.taskId)).progressStage, "Claude Code 正在修改代码");
  await assert.rejects(broker.enqueue({ kind: "WORKSPACE_DEV", projectId: "fx", goal: "g", mode: "GOVERNED_WRITE", approved: true, workspace: { op: "commit", moduleId: "core", parentTaskId: "p", message: "m", files: [{ path: "../etc/passwd", sha256: "x" }] } }), /COMMIT_INPUT_REQUIRED/);
});
