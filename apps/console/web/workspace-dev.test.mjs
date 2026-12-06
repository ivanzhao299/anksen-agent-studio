import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";
import { ResidentWorkerBroker } from "../../../packages/orchestrator-core/lib/resident-worker-broker.mjs";
import { WorkspaceDevBridge, workspaceDevAccess, publicWorkspaceTask } from "./workspace-dev.mjs";

const owner = { authenticated: true, user: { username: "owner" }, capabilities: ["*"], project_allowlist: ["*"] };
const operator = { authenticated: true, user: { username: "op" }, capabilities: ["autopilot.plan"], project_allowlist: ["fx"] };

test("development needs the flag, the capability and the project", () => {
  assert.equal(workspaceDevAccess(owner, { enabled: false }).status, "WORKSPACE_DEV_DISABLED");
  assert.equal(workspaceDevAccess(operator, { enabled: true, projectId: "fx" }).status, "WORKSPACE_DEV_FORBIDDEN");
  assert.equal(workspaceDevAccess({ ...operator, capabilities: ["workspace.develop"] }, { enabled: true, projectId: "other" }).status, "PROJECT_NOT_ALLOWED");
  assert.equal(workspaceDevAccess(owner, { enabled: true, projectId: "fx" }).allowed, true);
  assert.equal(workspaceDevAccess({ ...operator, capabilities: ["workspace.develop"] }, { enabled: true, capability: "workspace.commit" }).allowed, false);
});

test("bridge lists online modules and commits only a succeeded develop task", async () => {
  const broker = new ResidentWorkerBroker({ storePath: join(mkdtempSync(join(tmpdir(), "ws-bridge-")), "store.json") });
  const bridge = new WorkspaceDevBridge({ broker, enabled: true });
  assert.deepEqual(await bridge.modules(owner), []);
  await broker.register({ workerId: "mac", projects: [{ projectId: "fx", pathRef: "local://fx" }], capabilities: ["workspace.dev.v1"], workspaceModules: [{ projectId: "fx", moduleId: "core", branch: "main" }, { projectId: "secret", moduleId: "m" }] });
  assert.deepEqual((await bridge.modules(operator)).map(item => item.moduleId), ["core"]);
  const task = await bridge.submitDevelop({ projectId: "fx", moduleId: "core", runtime: "codex-cli", goal: "改", userId: "owner" });
  await assert.rejects(bridge.submitCommit({ parent: await bridge.task(task.taskId), message: "m" }), /SOURCE_INVALID/);
  const claimed = await broker.claim("mac");
  await broker.complete("mac", claimed.taskId, { leaseToken: claimed.lease.token, fencingToken: claimed.lease.fencingToken, status: "SUCCEEDED", summary: "ok", evidence: { workspaceDev: { op: "develop", moduleId: "core", runtime: "codex-cli", files: [{ path: "a.txt", sha256: "x", status: "M" }] } } });
  const commit = await bridge.submitCommit({ parent: await bridge.task(task.taskId), message: "Studio: 改", userId: "owner" });
  assert.equal(commit.workspace.op, "commit");
  assert.equal(commit.requiredWorkerId, "mac");
  assert.deepEqual(commit.workspace.files, [{ path: "a.txt", sha256: "x" }]);
  assert.equal(publicWorkspaceTask(commit).lease, undefined);
});

test("answer block shows changed files and the approve button only while uncommitted", () => {
  const context = {};
  vm.runInNewContext(readFileSync(new URL("./assets/conversation-answer.js", import.meta.url), "utf8"), context);
  const record = { status: "PASS", result: { status: "PASS", answer: "改好了", workspace_dev: { op: "develop", projectId: "fx", moduleId: "core", branch: "main", pull: { status: "fast-forwarded" }, files: [{ path: "a.txt" }], stat: [{ path: "a.txt", added: 2, removed: 1 }], diff: "+two", committable: true } }, messages: [{ role: "user", content: "改 a" }] };
  const html = context.StudioConversation.renderTurn(record);
  assert.match(html, /data-workspace-commit/);
  assert.match(html, /已快进拉取/);
  assert.match(html, /\+2/);
  const done = context.StudioConversation.renderTurn(record, { workspaceCommit: { status: "SUCCEEDED", sha: "abcdef1234" } });
  assert.doesNotMatch(done, /data-workspace-commit/);
  assert.match(done, /abcdef12/);
  assert.doesNotMatch(context.StudioConversation.renderTurn({ ...record, result: { ...record.result, workspace_dev: { ...record.result.workspace_dev, diff: "<script>" } } }), /<script>/);
});

test("markdown links to local paths show only their label", () => {
  const context = {};
  vm.runInNewContext(readFileSync(new URL("./assets/conversation-answer.js", import.meta.url), "utf8"), context);
  const html = context.StudioConversation.markdown("已在 [README.md](/private/tmp/x/README.md:5) 末尾添加");
  assert.match(html, /已在 README\.md 末尾添加/);
  assert.doesNotMatch(html, /private/);
});
