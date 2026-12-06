import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const nowIso = clock => clock().toISOString();
const cleanId = value => String(value ?? "").trim().replace(/[^a-zA-Z0-9._:-]/g, "-").slice(0, 120);
const copy = value => JSON.parse(JSON.stringify(value));
const workspaceRuntimes = new Set(["claude-code", "codex-cli"]);
const workspaceModulesOf = input => Array.isArray(input) ? input.map(item => ({ projectId: cleanId(item?.projectId), moduleId: cleanId(item?.moduleId), branch: String(item?.branch ?? "").slice(0, 200), label: String(item?.label ?? "").slice(0, 120) })).filter(item => item.projectId && item.moduleId).slice(0, 500) : [];
// Workspace development tasks: the Studio asks a Mac worker to change files in one registered module worktree.
const workspaceTaskOf = input => {
  const op = input?.op === "commit" ? "commit" : "develop";
  const value = { op, moduleId: cleanId(input?.moduleId), runtime: workspaceRuntimes.has(input?.runtime) ? input.runtime : "claude-code" };
  if (!value.moduleId) throw Object.assign(new Error("WORKSPACE_MODULE_REQUIRED"), { code: "WORKSPACE_MODULE_REQUIRED" });
  if (op === "commit") {
    value.parentTaskId = cleanId(input.parentTaskId);
    value.message = String(input.message ?? "").trim().slice(0, 2000);
    value.files = Array.isArray(input.files) ? input.files.map(file => ({ path: String(file?.path ?? ""), sha256: file?.sha256 === null ? null : String(file?.sha256 ?? "") })).filter(file => file.path && !file.path.startsWith("/") && !file.path.split("/").includes("..")).slice(0, 2000) : [];
    if (!value.parentTaskId || !value.message || !value.files.length) throw Object.assign(new Error("WORKSPACE_COMMIT_INPUT_REQUIRED"), { code: "WORKSPACE_COMMIT_INPUT_REQUIRED" });
  }
  return value;
};

export function bearerToken(request) {
  const match = String(request.headers?.authorization ?? "").match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? "";
}

export function tokenMatches(actual, expected) {
  const left = Buffer.from(String(actual ?? "")), right = Buffer.from(String(expected ?? ""));
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

export class ResidentWorkerBroker {
  constructor({ storePath, clock = () => new Date(), leaseMs = 45_000 } = {}) {
    this.storePath = resolve(storePath);
    this.clock = clock;
    this.leaseMs = leaseMs;
    this.serial = Promise.resolve();
  }
  async locked(operation) {
    const next = this.serial.then(operation, operation);
    this.serial = next.catch(() => {});
    return next;
  }
  async load() {
    try { return JSON.parse(await readFile(this.storePath, "utf8")); }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      return { schemaVersion: 1, workers: {}, tasks: {}, fencing: 0 };
    }
  }
  async save(store) {
    await mkdir(dirname(this.storePath), { recursive: true });
    const temporary = `${this.storePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, this.storePath);
  }
  async register(input) {
    return this.locked(async () => {
      const workerId = cleanId(input.workerId);
      if (!workerId) throw Object.assign(new Error("WORKER_ID_REQUIRED"), { code: "WORKER_ID_REQUIRED" });
      const projects = Array.isArray(input.projects) ? input.projects.map(item => ({ projectId: cleanId(item.projectId), pathRef: String(item.pathRef ?? "").trim() })).filter(item => item.projectId && item.pathRef) : [];
      if (!projects.length) throw Object.assign(new Error("WORKER_PROJECTS_REQUIRED"), { code: "WORKER_PROJECTS_REQUIRED" });
      const store = await this.load(), at = nowIso(this.clock);
      store.workers[workerId] = { workerId, status: "ONLINE", registeredAt: store.workers[workerId]?.registeredAt ?? at, lastHeartbeatAt: at, projects, capabilities: [...new Set((input.capabilities ?? []).map(String))], credentialReferenceId: String(input.credentialReferenceId ?? "codex-local-session-ref"), lifecycle: input.lifecycle && typeof input.lifecycle === "object" ? { status: String(input.lifecycle.status ?? "UNKNOWN"), fingerprint: String(input.lifecycle.fingerprint ?? ""), inspectedAt: String(input.lifecycle.inspectedAt ?? at), projectCount: Number(input.lifecycle.projectCount ?? projects.length), violations: Array.isArray(input.lifecycle.violations) ? input.lifecycle.violations.map(item => ({ code: cleanId(item.code), projectId: cleanId(item.projectId), count: Number(item.count ?? 0), limit: Number(item.limit ?? 0) })) : [] } : null, autoExecute: input.autoExecute === true, activeTaskId: null, workspaceModules: workspaceModulesOf(input.workspaceModules) };
      await this.save(store);
      return copy(store.workers[workerId]);
    });
  }
  async heartbeat(workerId, input = {}) {
    return this.locked(async () => {
      const store = await this.load(), worker = store.workers[cleanId(workerId)];
      if (!worker) throw Object.assign(new Error("WORKER_NOT_REGISTERED"), { code: "WORKER_NOT_REGISTERED" });
      worker.status = "ONLINE"; worker.lastHeartbeatAt = nowIso(this.clock); worker.activeTaskId = input.activeTaskId ?? worker.activeTaskId ?? null;
      await this.save(store); return copy(worker);
    });
  }
  async enqueue(input, actor = {}) {
    return this.locked(async () => {
      const projectId = cleanId(input.projectId), goal = String(input.goal ?? "").trim();
      if (!projectId || !goal) throw Object.assign(new Error("TASK_PROJECT_AND_GOAL_REQUIRED"), { code: "TASK_PROJECT_AND_GOAL_REQUIRED" });
      const kind = input.kind === "MEDIA" ? "MEDIA" : input.kind === "WORKSPACE_DEV" ? "WORKSPACE_DEV" : "CODEX";
      if (kind === "WORKSPACE_DEV" && (input.mode !== "GOVERNED_WRITE" || input.approved !== true)) throw Object.assign(new Error("WRITE_TASK_APPROVAL_REQUIRED"), { code: "WRITE_TASK_APPROVAL_REQUIRED" });
      const workspace = kind === "WORKSPACE_DEV" ? workspaceTaskOf(input.workspace) : null;
      if (kind === "MEDIA" && (!input.media || !cleanId(input.requiredWorkerId))) throw Object.assign(new Error("MEDIA_WORKER_BINDING_REQUIRED"), { code: "MEDIA_WORKER_BINDING_REQUIRED" });
      const mode = input.mode === "GOVERNED_WRITE" ? "GOVERNED_WRITE" : "READ_ONLY";
      if (mode === "GOVERNED_WRITE" && input.approved !== true) throw Object.assign(new Error("WRITE_TASK_APPROVAL_REQUIRED"), { code: "WRITE_TASK_APPROVAL_REQUIRED" });
      const store = await this.load(), taskId = cleanId(input.taskId) || randomUUID(), at = nowIso(this.clock);
      if (store.tasks[taskId]) { if ((store.tasks[taskId].kind ?? "CODEX") !== kind) throw Object.assign(new Error("TASK_KIND_COLLISION"), { code: "TASK_KIND_COLLISION" }); return copy(store.tasks[taskId]); }
      store.tasks[taskId] = { taskId, projectId, goal, ...(kind === "MEDIA" ? { kind, media: copy(input.media), requiredWorkerId: cleanId(input.requiredWorkerId) } : {}), ...(kind === "WORKSPACE_DEV" ? { kind, workspace, requiredWorkerId: cleanId(input.requiredWorkerId) || null } : {}), instruction: String(input.instruction ?? goal), mode, status: "QUEUED", allowedPaths: Array.isArray(input.allowedPaths) ? input.allowedPaths.map(String) : [], acceptanceCommands: Array.isArray(input.acceptanceCommands) ? input.acceptanceCommands.map(String) : [], createdAt: at, createdBy: actor.userId ?? "studio", approvedAt: mode === "GOVERNED_WRITE" ? at : null, lease: null, result: null };
      await this.save(store); return copy(store.tasks[taskId]);
    });
  }
  async claim(workerId) {
    return this.locked(async () => {
      const store = await this.load(), id = cleanId(workerId), worker = store.workers[id];
      if (!worker) throw Object.assign(new Error("WORKER_NOT_REGISTERED"), { code: "WORKER_NOT_REGISTERED" });
      const now = this.clock(), projectIds = new Set(worker.projects.map(item => item.projectId));
      for (const task of Object.values(store.tasks)) if (task.status === "LEASED" && new Date(task.lease.expiresAt) <= now) { task.status = "QUEUED"; task.lease = null; }
      const capabilities = new Set(worker.capabilities);
      const modules = new Set((worker.workspaceModules ?? []).map(item => `${item.projectId}/${item.moduleId}`));
      const eligible = item => item.kind === "MEDIA" ? projectIds.has(item.projectId) && item.requiredWorkerId === id && capabilities.has("media.execute.v1")
        : item.kind === "WORKSPACE_DEV" ? capabilities.has("workspace.dev.v1") && (!item.requiredWorkerId || item.requiredWorkerId === id) && modules.has(`${item.projectId}/${item.workspace?.moduleId}`)
          : projectIds.has(item.projectId) && !capabilities.has("media.execute.v1") && (item.mode === "READ_ONLY" || capabilities.has("codex.exec.governed-write"));
      const task = Object.values(store.tasks).filter(item => item.status === "QUEUED" && eligible(item)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      worker.lastHeartbeatAt = now.toISOString();
      if (!task) { await this.save(store); return null; }
      const leaseToken = randomBytes(32).toString("base64url"), fencingToken = ++store.fencing;
      task.status = "LEASED"; task.lease = { workerId: id, token: leaseToken, fencingToken, claimedAt: now.toISOString(), expiresAt: new Date(now.getTime() + this.leaseMs).toISOString() };
      worker.activeTaskId = task.taskId; await this.save(store);
      return { ...copy(task), lease: { ...copy(task.lease), token: leaseToken } };
    });
  }
  async renew(workerId, taskId, input) {
    return this.locked(async () => {
      const store = await this.load(), task = store.tasks[cleanId(taskId)], lease = task?.lease;
      if (!task || task.status !== "LEASED" || lease.workerId !== cleanId(workerId) || new Date(lease.expiresAt) <= this.clock() || lease.fencingToken !== Number(input.fencingToken) || !tokenMatches(input.leaseToken, lease.token)) throw Object.assign(new Error("LEASE_LOST"), { code: "LEASE_LOST" });
      if (task.kind === "MEDIA" && ["等待共享生成资源","模型正在生成","校验并回传产物"].includes(input.stage)) task.progressStage = input.stage;
      if (task.kind === "WORKSPACE_DEV" && typeof input.stage === "string" && input.stage.trim()) task.progressStage = input.stage.trim().slice(0, 120);
      lease.expiresAt = new Date(this.clock().getTime() + this.leaseMs).toISOString();
      store.workers[lease.workerId].lastHeartbeatAt = nowIso(this.clock); await this.save(store);
      return { taskId: task.taskId, fencingToken: lease.fencingToken, expiresAt: lease.expiresAt };
    });
  }
  async complete(workerId, taskId, input) {
    return this.locked(async () => {
      const store = await this.load(), task = store.tasks[cleanId(taskId)], lease = task?.lease;
      if (!task || task.status !== "LEASED" || lease.workerId !== cleanId(workerId) || new Date(lease.expiresAt) <= this.clock() || lease.fencingToken !== Number(input.fencingToken) || !tokenMatches(input.leaseToken, lease.token)) throw Object.assign(new Error("LEASE_LOST"), { code: "LEASE_LOST" });
      task.status = input.status === "SUCCEEDED" ? "SUCCEEDED" : "FAILED";
      task.result = { status: task.status, summary: String(input.summary ?? "").slice(0, 100_000), evidence: input.evidence ?? {}, completedAt: nowIso(this.clock), workerId: lease.workerId, fencingToken: lease.fencingToken };
      task.lease = { workerId: lease.workerId, fencingToken: lease.fencingToken, claimedAt: lease.claimedAt, expiresAt: lease.expiresAt };
      store.workers[lease.workerId].activeTaskId = null; await this.save(store); return copy(task);
    });
  }
  async task(taskId) {
    const task = (await this.load()).tasks[cleanId(taskId)];
    return task ? { ...copy(task), lease: task.lease ? { ...copy(task.lease), token: undefined } : null } : null;
  }
  async dashboard() {
    const store = await this.load();
    const now = this.clock();
    const workers = Object.values(store.workers).map(worker => {
      const heartbeatAgeMs = Math.max(0, now.getTime() - new Date(worker.lastHeartbeatAt).getTime());
      const capabilities = new Set(worker.capabilities ?? []);
      const runtimeState = heartbeatAgeMs > this.leaseMs * 2 ? "OFFLINE"
        : worker.lifecycle?.status === "BLOCKED" ? "BLOCKED"
          : worker.activeTaskId ? "EXECUTING"
            : capabilities.has("codex.exec.governed-write") ? "ONLINE" : "READ_ONLY";
      return { ...copy(worker), heartbeatAgeMs, runtimeState, blockingReasons: worker.lifecycle?.violations ?? [] };
    });
    return { workers, tasks: Object.values(store.tasks).map(task => ({ ...copy(task), lease: task.lease ? { ...copy(task.lease), token: undefined } : null })) };
  }
}
