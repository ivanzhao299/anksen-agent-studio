// Conversation presentation for the AI workstation.
// Answer first: one readable answer block with live status; the execution process stays available on demand.
(function (root) {
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]);
  const bridgeLine = /^(本机模型 \S+ 已接收任务|本机模型状态：|Mac 工作区：)/;
  const stageLine = /^阶段\s*(\d+)\s*\/\s*(\d+)\s*[：:]\s*(.*)$/;
  const footerLine = /^\[本机模型 ([^，\]]+)，输入 (\d+) tokens，输出 (\d+) tokens，用时 ([\d.]+)s\]$/;
  const heartbeatLine = /^(Agent 正在继续输出|Agent 已启动|命令已启动|已通过 Governance Gate)/;
  const runningStatuses = new Set(["QUEUED", "PLANNED", "PENDING", "RUNNING"]);
  const agentNames = { "local-ollama": "本机模型", "codex-cli": "Codex", "claude-code": "Claude Code", "gemini-cli": "Gemini", "deepseek-chat": "DeepSeek", "qwen-plus": "通义千问", openhands: "OpenHands", aider: "Aider", "local-agent": "Local Agent" };

  const transcriptOf = (record) => Array.isArray(record && record.transcript) ? record.transcript : [];
  const stdoutLines = (record) => transcriptOf(record).filter((entry) => entry.source === "stdout").map((entry) => String(entry.content ?? ""));

  function stateOf(record) {
    const status = String(record && record.status || "");
    const result = String(record && record.result && record.result.status || "");
    if (runningStatuses.has(status) || (!status && !result)) return "running";
    if (status === "CANCELLED" || result === "CANCELLED") return "cancelled";
    if (status === "RECOVERY_REQUIRED") return "approval";
    if (result === "NEEDS_APPROVAL" || result === "BLOCKED" || status === "NEEDS_APPROVAL" || status === "BLOCKED") return "approval";
    if (result === "FAIL" || status === "FAIL") return "fail";
    return "pass";
  }

  function stageOf(record) {
    let stage = null;
    for (const line of stdoutLines(record)) {
      const match = line.trim().match(stageLine);
      if (match) stage = { index: Number(match[1]), total: Number(match[2]), label: match[3] };
    }
    return stage;
  }

  // Split streamed output into analysis (earlier stages) and the conclusion (the final stage).
  function streamedParts(record) {
    let current = [];
    let analysis = [];
    let reachedFinal = false;
    for (const line of stdoutLines(record)) {
      const text = line.trim();
      const stage = text.match(stageLine);
      if (stage && Number(stage[1]) === Number(stage[2]) && Number(stage[2]) > 1) { analysis = analysis.concat(current); current = []; reachedFinal = true; continue; }
      if (bridgeLine.test(text) || stage || footerLine.test(text)) continue;
      current.push(line);
    }
    return { conclusion: current.join("\n").trim(), analysis: analysis.join("\n").trim(), reachedFinal };
  }

  // What the person should read: the server's complete answer when finished, the streamed lines while running.
  function answerText(record) {
    const result = (record && record.result) || {};
    if (typeof result.answer === "string" && stateOf(record) !== "running") return result.answer.trim();
    const parts = streamedParts(record);
    if (parts.conclusion || stateOf(record) === "running") return parts.conclusion;
    if (parts.analysis) return parts.analysis;
    return String(result.stdout_summary || "").trim();
  }

  function analysisText(record) {
    const result = (record && record.result) || {};
    if (stateOf(record) !== "running" && typeof result.answer === "string") return String(result.answer_analysis || "").trim();
    return streamedParts(record).analysis;
  }

  function isDrafting(record) {
    return stateOf(record) === "running" && !streamedParts(record).reachedFinal && stageOf(record) !== null;
  }

  function answerMeta(record) {
    const result = (record && record.result) || {};
    if (result.answer_meta) return result.answer_meta;
    for (const line of stdoutLines(record)) {
      const match = line.trim().match(footerLine);
      if (match) return { model: match[1], inputTokens: Number(match[2]), outputTokens: Number(match[3]), seconds: Number(match[4]) };
    }
    return null;
  }

  function currentStep(record) {
    const stage = stageOf(record);
    const transcript = transcriptOf(record);
    for (let index = transcript.length - 1; index >= 0; index -= 1) {
      const entry = transcript[index];
      const text = String(entry.content ?? "").trim();
      if (!text || heartbeatLine.test(text) || entry.source === "stderr") continue;
      if (text.startsWith("本机模型状态：")) return text.slice("本机模型状态：".length);
      if (text.startsWith("Mac 工作区：")) return text.slice("Mac 工作区：".length);
      if (/已接收任务/.test(text)) return "已提交给本机模型";
      if (entry.source === "system" && !/运行时错误输出已折叠/.test(text)) return text;
      if (entry.source === "stdout") break;
    }
    if (stage) return `第 ${stage.index}/${stage.total} 步：${stage.label}`;
    const messages = Array.isArray(record && record.messages) ? record.messages : [];
    const last = messages.filter((message) => message.role !== "user").at(-1);
    return last ? String(last.content || "").split("\n")[0] : "正在准备";
  }

  function noticeOf(record) {
    const result = (record && record.result) || {};
    if (result.notice) return String(result.notice);
    const fallback = transcriptOf(record).find((entry) => entry.source === "system" && /暂不可用|当前离线/.test(String(entry.content)));
    return fallback ? String(fallback.content) : "";
  }

  function failureText(record) {
    const transcript = transcriptOf(record);
    const reason = [...transcript].reverse().find((entry) => entry.source === "system" && /暂不可用|无法登录|超时|失败|离线|受限/.test(String(entry.content)));
    if (reason) return String(reason.content);
    const result = (record && record.result) || {};
    const messages = Array.isArray(record && record.messages) ? record.messages : [];
    const report = messages.filter((message) => message.role !== "user").at(-1);
    const firstError = String(result.stderr_summary || "").split("\n").find(Boolean);
    return String((report && report.content) || firstError || "任务没有完成。").replace(/^(执行失败|访问受限|需要确认|流程已阻止)：/, "");
  }

  function agentLabel(record) {
    const plan = (record && record.plan) || {};
    const agent = plan.fallback_agent || plan.agent || "";
    const meta = answerMeta(record);
    const name = agentNames[agent] || agent;
    if (meta && meta.model) return `${name || "模型"} · ${meta.model}`;
    return name;
  }

  function inline(text) {
    // Agents link local file paths ([README.md](/abs/path:5)); those targets mean nothing in the browser, keep the label.
    return escapeHtml(text)
      .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, "$1")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  // Small, escape-first Markdown subset: headings, lists, paragraphs, bold, inline and fenced code.
  function markdown(text) {
    const html = [];
    const parts = String(text ?? "").replace(/\r/g, "").split(/^```[^\n]*\n?/m);
    parts.forEach((part, partIndex) => {
      if (partIndex % 2 === 1) { html.push(`<pre class="answer-code"><code>${escapeHtml(part.replace(/\n$/, ""))}</code></pre>`); return; }
      let list = null;
      let paragraph = [];
      let table = null;
      const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
      const cellHtml = (cell) => cell.split(/<br\s*\/?>/i).map(inline).join("<br>");
      const flushTable = () => {
        if (!table) return;
        const [first, ...rest] = table.rows;
        const head = table.header ? `<thead><tr>${first.map((cell) => `<th>${cellHtml(cell)}</th>`).join("")}</tr></thead>` : "";
        const body = (table.header ? rest : table.rows).map((row) => `<tr>${row.map((cell) => `<td>${cellHtml(cell)}</td>`).join("")}</tr>`).join("");
        html.push(`<div class="answer-table"><table>${head}<tbody>${body}</tbody></table></div>`);
        table = null;
      };
      const flushParagraph = () => { if (paragraph.length) html.push(`<p>${paragraph.map(inline).join("<br>")}</p>`); paragraph = []; };
      const flushList = () => { if (list) html.push(`<${list.tag}>${list.items.map((item) => `<li>${inline(item)}</li>`).join("")}</${list.tag}>`); list = null; };
      for (const rawLine of part.split("\n")) {
        const line = rawLine.trimEnd();
        const heading = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
        const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
        const ordered = line.match(/^\s*\d+[.)、]\s+(.*)$/);
        const quote = line.match(/^\s*>\s?(.*)$/);
        if (/^\s*\|.*\|\s*$/.test(line)) {
          flushParagraph(); flushList();
          if (/^\s*\|[\s:|-]+\|\s*$/.test(line) && line.includes("-")) { if (table && table.rows.length === 1) table.header = true; continue; }
          if (!table) table = { rows: [], header: false };
          table.rows.push(cells(line));
          continue;
        }
        flushTable();
        if (!line.trim()) { flushParagraph(); flushList(); continue; }
        if (heading) { flushParagraph(); flushList(); html.push(`<h4>${inline(heading[1])}</h4>`); continue; }
        if (quote) { flushParagraph(); flushList(); const previous = html[html.length - 1]; const row = inline(quote[1]); if (previous && previous.startsWith("<blockquote>")) html[html.length - 1] = previous.replace(/<\/blockquote>$/, `<br>${row}</blockquote>`); else html.push(`<blockquote>${row}</blockquote>`); continue; }
        if (bullet || ordered) {
          flushParagraph();
          const tag = ordered ? "ol" : "ul";
          if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
          list.items.push((bullet || ordered)[1]);
          continue;
        }
        flushList();
        paragraph.push(line.trim());
      }
      flushParagraph();
      flushList();
      flushTable();
    });
    return html.join("");
  }

  function processHtml(record) {
    const lines = [];
    const messages = Array.isArray(record && record.messages) ? record.messages : [];
    messages.filter((message) => message.role !== "user").forEach((message) => {
      const phase = message.phase ? `[${escapeHtml(message.phase)}] ` : "";
      lines.push(`<div class="terminal-line assistant">$ ${phase}${escapeHtml(String(message.content ?? "").split("\n")[0])}</div>`);
    });
    transcriptOf(record).forEach((entry) => {
      const css = escapeHtml(entry.className || entry.source || "assistant");
      const prefix = entry.source === "stderr" ? "! " : "$ ";
      lines.push(`<div class="terminal-line ${css}">${prefix}${escapeHtml(entry.content)}</div>`);
    });
    const result = (record && record.result) || {};
    if (result.stderr_summary) lines.push(`<div class="terminal-line fail">$ error\n${escapeHtml(String(result.stderr_summary).slice(0, 1200))}</div>`);
    const logPath = record && record.logs ? (record.logs.json || record.logs.markdown || "") : (record && record.plan ? record.plan.log_path || "" : "");
    if (record && record.run_id) lines.push(`<div class="terminal-line assistant">$ run_id ${escapeHtml(record.run_id)}</div>`);
    if (logPath) lines.push(`<div class="terminal-line assistant">$ log ${escapeHtml(logPath)}</div>`);
    return lines.join("");
  }

  const stateLabels = { running: "正在处理", pass: "已完成", fail: "未完成", approval: "需要你确认", cancelled: "已取消" };

  const pullText = { "up-to-date": "已是远端最新", "fast-forwarded": "已快进拉取远端最新代码", "local-ahead": "本地领先远端（未推送的提交）", diverged: "本地与远端分叉，未自动合并", blocked: "远端有更新，但被未提交改动挡住，未拉取", failed: "拉取远端失败，使用本地现状", skipped: "未登记远端分支，未拉取" };
  // Workspace development result: what changed in the module worktree, and the approval to commit it.
  function workspaceBlock(record, commitState) {
    const dev = record && record.result && record.result.workspace_dev;
    if (!dev || dev.op !== "develop") return "";
    const files = Array.isArray(dev.files) ? dev.files : [];
    const stat = new Map((Array.isArray(dev.stat) ? dev.stat : []).map((row) => [row.path, row]));
    const head = `<div class="ws-head"><span>${escapeHtml(dev.projectId || "")} / ${escapeHtml(dev.moduleId || "")}</span><span class="ws-branch">${escapeHtml(dev.branch || "")}</span>${dev.pull && pullText[dev.pull.status] ? `<span class="ws-pull">${escapeHtml(pullText[dev.pull.status])}</span>` : ""}</div>`;
    const list = files.length
      ? `<ul class="ws-files">${files.map((file) => { const row = stat.get(file.path) || {}; return `<li><code>${escapeHtml(file.path)}</code><span class="ws-delta"><b class="add">+${Number(row.added || 0)}</b> <b class="del">−${Number(row.removed || 0)}</b></span></li>`; }).join("")}</ul>`
      : '<p class="ws-empty">这次没有改动文件。</p>';
    const warn = Array.isArray(dev.touchedPreexisting) && dev.touchedPreexisting.length
      ? `<p class="ws-warn">Agent 改到了原本就有未提交改动的文件，这些文件不会被提交：${dev.touchedPreexisting.map((path) => `<code>${escapeHtml(path)}</code>`).join("、")}</p>` : "";
    const diff = dev.diff ? `<details class="ws-diff"><summary>查看差异${dev.diffTruncated ? "（已截断）" : ""}</summary><pre class="answer-code"><code>${escapeHtml(dev.diff)}</code></pre></details>` : "";
    let action = "";
    const state = commitState || {};
    if (state.status === "SUCCEEDED") action = `<p class="ws-done">已提交 <code>${escapeHtml(String(state.sha || "").slice(0, 8))}</code> 到 ${escapeHtml(dev.branch || "")}，未推送。</p>`;
    else if (state.status === "FAILED" || state.error) action = `<p class="ws-warn">提交没有完成：${escapeHtml(state.error || state.summary || "")}</p>${dev.committable ? '<button type="button" class="ws-commit" data-workspace-commit>重试提交</button>' : ""}`;
    else if (state.status) action = `<p class="ws-pending">正在提交…</p>`;
    else if (dev.committable) action = '<div class="ws-actions"><button type="button" class="ws-commit" data-workspace-commit>批准提交</button><span>只提交上面列出的文件，不推送。</span></div>';
    return `<section class="answer-workspace" aria-label="工作区改动">${head}${list}${warn}${diff}${action}</section>`;
  }

  function renderTurn(record, options = {}) {
    const state = stateOf(record);
    const messages = Array.isArray(record && record.messages) ? record.messages : [];
    const goal = (messages.find((message) => message.role === "user") || {}).content || (record && record.plan && record.plan.goal_summary) || "";
    const answer = answerText(record);
    const meta = answerMeta(record);
    const notice = noticeOf(record);
    const agent = agentLabel(record);
    const stage = state === "running" ? stageOf(record) : null;
    const started = (record && (record.started_at || record.created_at)) || "";
    const ended = state === "running" ? "" : ((record && record.updated_at) || "");
    const processCount = transcriptOf(record).length + messages.filter((message) => message.role !== "user").length;
    const analysis = analysisText(record);
    const drafting = isDrafting(record);
    let body = "";
    if (answer) body = `<div class="answer-body${drafting ? " answer-drafting" : ""}">${drafting ? '<div class="answer-drafting-label">分析中，结论生成后会显示在这里</div>' : ""}${markdown(answer)}${state === "running" ? '<span class="answer-caret" aria-hidden="true"></span>' : ""}</div>`;
    else if (state === "running") body = '<div class="answer-body answer-placeholder"><span class="answer-skeleton"></span><span class="answer-skeleton short"></span></div>';
    if (state === "fail" || state === "approval" || (state === "cancelled" && !answer)) {
      const text = state === "cancelled" ? "任务已取消。" : failureText(record);
      body += `<div class="answer-issue ${state}">${inline(text)}</div>`;
    }
    const metaParts = [];
    if (meta && Number.isFinite(meta.inputTokens)) metaParts.push(`输入 ${meta.inputTokens} · 输出 ${meta.outputTokens} tokens`);
    if (meta && Number.isFinite(meta.seconds)) metaParts.push(`模型用时 ${meta.seconds}s`);
    return [
      `<div class="chat-turn chat-user"><div class="chat-bubble">${escapeHtml(goal)}</div>${options.attachmentsHtml || ""}</div>`,
      `<article class="chat-answer state-${state}" aria-busy="${state === "running"}">`,
      '<div class="answer-head">',
      `<span class="answer-state" role="status">${stateLabels[state]}</span>`,
      agent ? `<span class="answer-agent">${escapeHtml(agent)}</span>` : "",
      `<span class="answer-elapsed" data-start="${escapeHtml(started)}" data-end="${escapeHtml(ended)}"></span>`,
      "</div>",
      state === "running" ? `<div class="answer-progress"><span class="answer-pulse" aria-hidden="true"></span><span>${escapeHtml(currentStep(record))}</span>${stage ? `<span class="answer-steps" aria-label="第 ${stage.index} 步，共 ${stage.total} 步">${Array.from({ length: stage.total }, (_, index) => `<i class="${index < stage.index ? "done" : ""}"></i>`).join("")}</span>` : ""}</div>` : "",
      notice ? `<div class="answer-notice">${escapeHtml(notice)}</div>` : "",
      body,
      workspaceBlock(record, options.workspaceCommit),
      analysis && !drafting ? `<details class="answer-analysis"${options.analysisOpen ? " open" : ""}><summary>分析过程</summary><div class="answer-body answer-analysis-body">${markdown(analysis)}</div></details>` : "",
      state !== "running" && (answer || metaParts.length) ? `<div class="answer-meta"><span>${escapeHtml(metaParts.join(" · "))}</span>${answer ? '<button type="button" class="answer-copy" data-copy-answer>复制回答</button>' : ""}</footer>` : "",
      processCount ? `<details class="answer-process"${options.processOpen ? " open" : ""}><summary>执行过程 · ${processCount} 条记录</summary><div class="answer-process-log">${processHtml(record)}</div></details>` : "",
      "</article>"
    ].join("");
  }

  function formatElapsed(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "";
    return seconds < 60 ? `${Math.round(seconds)}s` : `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  }

  // Elapsed time updates in place so the conversation is not repainted every second.
  function tickElapsed(container, now = Date.now()) {
    if (!container || !container.querySelectorAll) return;
    container.querySelectorAll(".answer-elapsed[data-start]").forEach((element) => {
      const start = Date.parse(element.getAttribute("data-start") || "");
      const endValue = element.getAttribute("data-end");
      const end = endValue ? Date.parse(endValue) : now;
      const text = Number.isFinite(start) ? formatElapsed((end - start) / 1000) : "";
      if (element.textContent !== text) element.textContent = text;
    });
  }

  root.StudioConversation = { renderTurn, markdown, answerText, analysisText, answerMeta, currentStep, stateOf, noticeOf, tickElapsed, formatElapsed };
})(globalThis);
