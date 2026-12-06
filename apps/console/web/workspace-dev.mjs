// Console side of workspace development: the Studio only queues work for a Mac worker that
// holds the registered module worktree. Nothing here touches a repository directly.
import { hasSessionCapability, permitsProject } from "./session-navigation.mjs";

export const workspaceDevRuntimes = new Set(["claude-code", "codex-cli"]);
export const workspaceDevCapabilities = { develop: "workspace.develop", commit: "workspace.commit" };


export function workspaceDevAccess(context, { enabled, projectId, capability = workspaceDevCapabilities.develop }) {
  if (!enabled) return { allowed: false, status: "WORKSPACE_DEV_DISABLED", reason: "开发模式未开启。" };
  if (!context?.authenticated) return { allowed: false, status: "AUTH_REQUIRED", reason: "请先登录。" };
  if (!hasSessionCapability(context, capability)) return { allowed: false, status: "WORKSPACE_DEV_FORBIDDEN", reason: capability === workspaceDevCapabilities.commit ? "当前账号没有批准提交的权限。" : "当前账号没有开发模式权限。" };
  if (projectId && !permitsProject(context, projectId)) return { allowed: false, status: "PROJECT_NOT_ALLOWED", reason: "当前账号不能操作这个项目。" };
  return { allowed: true };
}

export class WorkspaceDevBridge {
  constructor({ broker, enabled = false, staleMs = 90_000 }) {
    this.broker = broker; this.enabled = enabled; this.staleMs = staleMs;
  }
  async workers() {
    const { workers } = await this.broker.dashboard();
    return workers.filter(worker => (worker.capabilities ?? []).includes("workspace.dev.v1") && worker.runtimeState !== "OFFLINE" && worker.heartbeatAgeMs < this.staleMs);
  }
  async modules(context) {
    const rows = new Map();
    for (const worker of await this.workers()) {
      for (const module of worker.workspaceModules ?? []) {
        if (context && !permitsProject(context, module.projectId)) continue;
        rows.set(`${module.projectId}/${module.moduleId}`, { ...module, workerId: worker.workerId, busy: Boolean(worker.activeTaskId) });
      }
    }
    return [...rows.values()].sort((a, b) => a.projectId.localeCompare(b.projectId) || a.moduleId.localeCompare(b.moduleId));
  }
  async online(projectId, moduleId) {
    return (await this.modules()).find(item => item.projectId === projectId && item.moduleId === moduleId) ?? null;
  }
  async submitDevelop({ projectId, moduleId, runtime, goal, userId }) {
    return this.broker.enqueue({ kind: "WORKSPACE_DEV", projectId, goal, instruction: goal, mode: "GOVERNED_WRITE", approved: true, workspace: { op: "develop", moduleId, runtime: workspaceDevRuntimes.has(runtime) ? runtime : "codex-cli" } }, { userId });
  }
  async submitCommit({ parent, message, userId }) {
    const dev = parent?.result?.evidence?.workspaceDev;
    if (!parent || parent.kind !== "WORKSPACE_DEV" || parent.status !== "SUCCEEDED" || dev?.op !== "develop") throw Object.assign(new Error("WORKSPACE_COMMIT_SOURCE_INVALID"), { code: "WORKSPACE_COMMIT_SOURCE_INVALID" });
    if (!dev.files?.length) throw Object.assign(new Error("WORKSPACE_NOTHING_TO_COMMIT"), { code: "WORKSPACE_NOTHING_TO_COMMIT" });
    return this.broker.enqueue({ kind: "WORKSPACE_DEV", taskId: `${parent.taskId}-commit`, projectId: parent.projectId, goal: `提交：${message}`, mode: "GOVERNED_WRITE", approved: true, requiredWorkerId: parent.result?.workerId, workspace: { op: "commit", moduleId: dev.moduleId, runtime: dev.runtime, parentTaskId: parent.taskId, message, files: dev.files.map(file => ({ path: file.path, sha256: file.sha256 })) } }, { userId });
  }
  task(taskId) { return this.broker.task(taskId); }
}

// Public view of a workspace task for the browser: no lease tokens, bounded diff.
export function publicWorkspaceTask(task) {
  if (!task) return null;
  const dev = task.result?.evidence?.workspaceDev ?? null;
  return { taskId: task.taskId, status: task.status, stage: task.progressStage ?? null, op: task.workspace?.op ?? null, summary: task.result?.summary ?? null, workspaceDev: dev };
}
