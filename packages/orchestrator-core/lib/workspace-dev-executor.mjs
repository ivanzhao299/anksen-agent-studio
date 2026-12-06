// Workspace development on the Mac: runs a CLI agent inside one registered module worktree.
// Routing comes from the governance hub (PROJECTS.json + workspace.py route); this module never
// creates branches or worktrees, never pushes, and commits only after an approved commit task.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const DIFF_LIMIT = 120_000;
const fail = (code, detail) => Object.assign(new Error(detail ? `${code}: ${detail}` : code), { code });

export const claudeAllowedTools = ["Read", "Edit", "Write", "MultiEdit", "Glob", "Grep", "TodoWrite",
  "Bash(npm test:*)", "Bash(npm run:*)", "Bash(pnpm test:*)", "Bash(pnpm run:*)", "Bash(pnpm -r:*)", "Bash(pnpm --filter:*)",
  "Bash(node --test:*)", "Bash(node --check:*)", "Bash(npx tsc:*)", "Bash(python3 -m pytest:*)", "Bash(python3 -m unittest:*)",
  "Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)", "Bash(git show:*)", "Bash(ls:*)", "Bash(cat:*)", "Bash(rg:*)", "Bash(wc:*)"];
export const claudeDisallowedTools = ["Bash(git commit:*)", "Bash(git push:*)", "Bash(git reset:*)", "Bash(git clean:*)", "Bash(git checkout:*)",
  "Bash(git switch:*)", "Bash(git worktree:*)", "Bash(git branch:*)", "Bash(git merge:*)", "Bash(git rebase:*)", "Bash(git stash:*)", "Bash(rm -rf:*)", "WebFetch", "WebSearch"];

export function git(root, args, { ok = false, input } = {}) {
  const result = spawnSync("git", ["-c", "core.fsmonitor=false", "-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, input, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" } });
  if (result.status !== 0) {
    if (ok) return null;
    throw fail("WORKSPACE_GIT_FAILED", `git ${args[0]}: ${String(result.stderr || result.stdout).trim().slice(0, 300)}`);
  }
  return result.stdout;
}

const sha256File = path => {
  try { return statSync(path).isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : null; }
  catch { return null; }
};

// Porcelain v1 -z: "XY path" entries; renames carry a second (original) path entry.
export function workingState(root) {
  const raw = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  const parts = raw.split("\0"), state = new Map();
  for (let index = 0; index < parts.length; index += 1) {
    const entry = parts[index];
    if (!entry) continue;
    const code = entry.slice(0, 2), path = entry.slice(3);
    if (code[0] === "R" || code[0] === "C") index += 1;
    state.set(path, { code, sha256: sha256File(join(root, path)) });
  }
  return state;
}

export function changedSince(before, after) {
  const files = [], touchedPreexisting = [];
  for (const [path, now] of after) {
    const was = before.get(path);
    if (!was) files.push({ path, status: now.code.trim() || "M", sha256: now.sha256 });
    else if (was.sha256 !== now.sha256 || was.code !== now.code) touchedPreexisting.push(path);
  }
  for (const [path] of before) if (!after.has(path)) touchedPreexisting.push(path);
  return { files: files.sort((a, b) => a.path.localeCompare(b.path)), touchedPreexisting: touchedPreexisting.sort() };
}

function diffFor(root, files) {
  if (!files.length) return { diff: "", truncated: false, stat: [] };
  const tracked = files.filter(file => file.status !== "??").map(file => file.path);
  let diff = tracked.length ? git(root, ["diff", "--no-color", "HEAD", "--", ...tracked], { ok: true }) ?? "" : "";
  for (const file of files.filter(item => item.status === "??")) {
    if (diff.length > DIFF_LIMIT) break;
    diff += git(root, ["diff", "--no-color", "--no-index", "--", "/dev/null", file.path], { ok: true }) ?? spawnSync("git", ["-C", root, "diff", "--no-color", "--no-index", "--", "/dev/null", file.path], { encoding: "utf8" }).stdout ?? "";
  }
  const stat = (tracked.length ? git(root, ["diff", "--numstat", "HEAD", "--", ...tracked], { ok: true }) ?? "" : "").split("\n").filter(Boolean).map(line => {
    const [added, removed, path] = line.split("\t"); return { path, added: Number(added) || 0, removed: Number(removed) || 0 };
  });
  for (const file of files.filter(item => item.status === "??")) {
    try { stat.push({ path: file.path, added: readFileSync(join(root, file.path), "utf8").split("\n").length, removed: 0 }); } catch { stat.push({ path: file.path, added: 0, removed: 0 }); }
  }
  return { diff: diff.slice(0, DIFF_LIMIT), truncated: diff.length > DIFF_LIMIT, stat };
}

export class WorkspaceDevExecutor {
  constructor({ hubDir, python = "python3", claudePath = "claude", claudeModel = null, codexPath = "codex", codexHome, projects = ["*"], timeoutMs = 30 * 60_000, runner } = {}) {
    this.hubDir = resolve(hubDir);
    this.claudeModel = claudeModel ? String(claudeModel) : null;
    this.python = python; this.claudePath = claudePath; this.codexPath = codexPath; this.codexHome = codexHome;
    this.projects = new Set(projects); this.timeoutMs = timeoutMs;
    this.runner = runner ?? ((command, args, options) => runProcess(command, args, options));
  }
  allowed(projectId) { return this.projects.has("*") || this.projects.has(projectId); }
  registry() { return JSON.parse(readFileSync(join(this.hubDir, "PROJECTS.json"), "utf8")); }
  // Modules this worker offers: registered Git modules whose worktree exists.
  modules() {
    const rows = [];
    for (const project of this.registry().projects ?? []) {
      if (!this.allowed(project.id) || project.adapter) continue;
      for (const module of project.modules ?? []) {
        if (!module.git || !module.path || !existsSync(module.path)) continue;
        rows.push({ projectId: project.id, moduleId: module.id, branch: module.branch ?? "", label: module.id });
      }
    }
    return rows;
  }
  route(projectId, moduleId) {
    if (!this.allowed(projectId)) throw fail("WORKSPACE_PROJECT_NOT_ENABLED", projectId);
    const result = spawnSync(this.python, [join(this.hubDir, "workspace.py"), "route", projectId, moduleId], { encoding: "utf8", timeout: 60_000 });
    let routed = null;
    try { routed = JSON.parse(result.stdout); } catch { /* reported below */ }
    if (result.status !== 0 || !routed?.path) throw fail("WORKSPACE_ROUTE_BLOCKED", routed?.error ?? routed?.owners?.join(",") ?? String(result.stderr).slice(0, 200));
    const project = (this.registry().projects ?? []).find(item => item.id === projectId);
    const module = project?.modules?.find(item => item.id === moduleId);
    if (!module || realpathSync(module.path) !== realpathSync(routed.path)) throw fail("WORKSPACE_ROUTE_MISMATCH");
    const branch = git(routed.path, ["symbolic-ref", "--quiet", "--short", "HEAD"], { ok: true })?.trim();
    if (branch !== module.branch) throw fail("WORKSPACE_WRONG_BRANCH", `${branch ?? "detached"} != ${module.branch}`);
    return { root: realpathSync(routed.path), module };
  }
  pull(root, module) {
    const remote = module.remote, remoteBranch = module.remoteBranch;
    if (!remote || !remoteBranch) return { status: "skipped", reason: "未登记远端开发分支，跳过拉取" };
    const ref = `refs/remotes/${remote}/${remoteBranch}`;
    if (git(root, ["fetch", "--no-tags", "--no-recurse-submodules", remote, `+refs/heads/${remoteBranch}:${ref}`], { ok: true }) === null) return { status: "failed", reason: "拉取远端失败，使用本地现状继续" };
    const head = git(root, ["rev-parse", "HEAD"]).trim(), remoteSha = git(root, ["rev-parse", ref]).trim();
    if (head === remoteSha) return { status: "up-to-date", sha: head };
    const ahead = git(root, ["merge-base", "--is-ancestor", remoteSha, "HEAD"], { ok: true }) !== null;
    if (ahead) return { status: "local-ahead", sha: head, remoteSha };
    const behind = git(root, ["merge-base", "--is-ancestor", "HEAD", remoteSha], { ok: true }) !== null;
    if (!behind) return { status: "diverged", sha: head, remoteSha, reason: "本地与远端分叉，未自动合并" };
    if (git(root, ["merge", "--ff-only", "--no-edit", ref], { ok: true }) === null) return { status: "blocked", sha: head, remoteSha, reason: "快进拉取被未提交改动阻挡，未合并" };
    return { status: "fast-forwarded", from: head, sha: remoteSha };
  }
  prompt(task, { projectId, moduleId, branch, requestedBy }) {
    return [
      `你在 Agent Studio 的开发模式中工作。项目 ${projectId}，模块 ${moduleId}，分支 ${branch}，当前目录就是该模块已登记的固定工作区。`,
      `Studio 已在执行前用治理登记（${this.hubDir}/workspace.py route）核验了这个模块、工作区路径和分支。`,
      `本次修改由 ${requestedBy} 在 Agent Studio 中明确授权：只允许在当前目录内修改文件、运行本地测试。`,
      "提交由 Studio 在用户审阅差异并点击批准后完成。不要 commit、push、建分支、建 worktree、reset、clean、stash、部署或修改生产。",
      "先阅读项目的 AGENTS.md / CLAUDE.md 等规则；若规则要求的前置条件不满足，停止修改并说明原因。",
      "完成后用中文给出简洁结论：改了什么、为什么、运行了哪些测试及结果、还需要用户注意什么。",
      "",
      `任务：${task.goal}`,
      task.instruction && task.instruction !== task.goal ? `补充说明：${task.instruction}` : ""
    ].filter(Boolean).join("\n");
  }
  async runAgent(runtime, root, prompt, onStage) {
    if (runtime === "codex-cli") {
      const dir = await mkdtemp(join(tmpdir(), "studio-codex-")), output = join(dir, "last.txt");
      try {
        const result = await this.runner(this.codexPath, ["exec", "--ephemeral", "--sandbox", "workspace-write", "--cd", root, "--color", "never", "--output-last-message", output, prompt], { cwd: root, env: this.codexHome ? { CODEX_HOME: this.codexHome } : {}, timeoutMs: this.timeoutMs, onStage });
        const summary = existsSync(output) ? await readFile(output, "utf8") : "";
        return { ...result, summary: summary.trim() || result.stdout.trim().slice(-8000) };
      } finally { await rm(dir, { recursive: true, force: true }); }
    }
    const result = await this.runner(this.claudePath, ["--print", "--output-format", "json", ...(this.claudeModel ? ["--model", this.claudeModel] : []), "--permission-mode", "acceptEdits",
      "--allowedTools", ...claudeAllowedTools, "--disallowedTools", ...claudeDisallowedTools, "--", prompt], { cwd: root, timeoutMs: this.timeoutMs, onStage });
    let parsed = null;
    try { parsed = JSON.parse(result.stdout.trim().split("\n").filter(Boolean).at(-1)); } catch { /* plain text */ }
    return { ...result, summary: String(parsed?.result ?? result.stdout).trim(), usage: parsed ? { inputTokens: parsed.usage?.input_tokens ?? null, outputTokens: parsed.usage?.output_tokens ?? null, costUsd: parsed.total_cost_usd ?? null, turns: parsed.num_turns ?? null } : null, code: parsed?.is_error ? 1 : result.code };
  }
  async develop(task, { onStage = () => {} } = {}) {
    const { moduleId, runtime } = task.workspace;
    onStage("定位模块工作区");
    const { root, module } = this.route(task.projectId, moduleId);
    onStage("拉取远端最新代码");
    const pull = this.pull(root, module);
    const before = workingState(root), head = git(root, ["rev-parse", "HEAD"]).trim();
    onStage(runtime === "codex-cli" ? "Codex 正在修改代码" : "Claude Code 正在修改代码");
    const started = Date.now();
    const run = await this.runAgent(runtime, root, this.prompt(task, { projectId: task.projectId, moduleId, branch: module.branch, requestedBy: task.createdBy ?? "studio" }), onStage);
    onStage("整理改动");
    const { files, touchedPreexisting } = changedSince(before, workingState(root));
    const { diff, truncated, stat } = diffFor(root, files);
    return {
      status: run.code === 0 ? "SUCCEEDED" : "FAILED",
      summary: run.summary || run.stderr.slice(-4000),
      evidence: {
        workspaceDev: { op: "develop", projectId: task.projectId, moduleId, branch: module.branch, head, runtime, pull, files, touchedPreexisting, preexistingDirty: before.size, stat, diff, diffTruncated: truncated, usage: run.usage ?? null, durationMs: Date.now() - started, timedOut: run.timedOut === true },
        exitCode: run.code, stderrTail: run.stderr.slice(-4000)
      }
    };
  }
  async commit(task, { onStage = () => {} } = {}) {
    const { moduleId, files, message } = task.workspace;
    onStage("核对改动");
    const { root, module } = this.route(task.projectId, moduleId);
    if (git(root, ["diff", "--cached", "--name-only"]).trim()) throw fail("WORKSPACE_INDEX_NOT_EMPTY", "暂存区已有其他改动，未提交");
    for (const file of files) {
      const path = resolve(root, file.path);
      if (!path.startsWith(`${root}/`)) throw fail("WORKSPACE_PATH_OUTSIDE");
      if (sha256File(path) !== file.sha256) throw fail("WORKSPACE_FILE_CHANGED_SINCE_REVIEW", file.path);
    }
    onStage("提交");
    const paths = files.map(file => file.path);
    git(root, ["add", "-A", "--", ...paths]);
    const staged = git(root, ["diff", "--cached", "--name-only"]).trim().split("\n").filter(Boolean);
    const extra = staged.filter(path => !paths.includes(path));
    if (extra.length) { git(root, ["reset", "-q", "--", ...staged], { ok: true }); throw fail("WORKSPACE_UNEXPECTED_STAGED", extra.join(",")); }
    const body = `${message}\n\nStudio-Task: ${task.workspace.parentTaskId}\nApproved-By: ${task.createdBy ?? "studio"}`;
    if (git(root, ["commit", "-q", "-F", "-"], { ok: true, input: body }) === null) {
      git(root, ["reset", "-q", "--", ...paths], { ok: true });
      throw fail("WORKSPACE_COMMIT_FAILED", "提交被拒绝（可能是提交钩子失败）");
    }
    const sha = git(root, ["rev-parse", "HEAD"]).trim();
    return { status: "SUCCEEDED", summary: `已提交 ${sha.slice(0, 8)} 到 ${module.branch}（未推送）。`, evidence: { workspaceDev: { op: "commit", projectId: task.projectId, moduleId, branch: module.branch, sha, files: paths } } };
  }
  async execute(task, options) {
    return task.workspace?.op === "commit" ? this.commit(task, options) : this.develop(task, options);
  }
}

export function runProcess(command, args, { cwd, env = {}, timeoutMs, onStage } = {}) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 5000).unref(); }, timeoutMs ?? 30 * 60_000);
    child.stdout.on("data", chunk => { stdout = `${stdout}${chunk}`.slice(-2_000_000); });
    child.stderr.on("data", chunk => { stderr = `${stderr}${chunk}`.slice(-200_000); });
    child.on("error", error => { clearTimeout(timer); rejectRun(error); });
    child.on("exit", code => { clearTimeout(timer); resolveRun({ code: timedOut ? 124 : code, stdout, stderr, timedOut }); });
    void onStage;
  });
}
