import test from "node:test";
import assert from "node:assert/strict";
import "./assets/conversation-answer.js";
import { buildAnswer } from "./action-server.mjs";

const conversation = globalThis.StudioConversation;
const stdout = (content) => ({ source: "stdout", className: "stdout", content });
const system = (content) => ({ source: "system", className: "system", content });
const answerLines = ["**结论**：当前使用本机模型。", "", "1. 第一项", "2. 第二项"];
const finished = {
  run_id: "run-1",
  status: "PASS",
  created_at: "2026-12-06T07:00:00.000Z",
  updated_at: "2026-12-06T07:00:06.500Z",
  plan: { agent: "local-ollama" },
  messages: [
    { role: "user", content: "说明当前模型" },
    { role: "assistant", phase: "report", content: `执行完成：${answerLines.join("\n")}` }
  ],
  transcript: [
    system("已通过 Governance Gate，正在启动本地 Agent / CLI 任务..."),
    stdout("本机模型 qwen3.6-35b-dev 已接收任务，等待 Mac 媒体设备领取..."),
    stdout("本机模型状态：模型正在生成"),
    stdout("阶段 5/5：输出结论、风险等级、下一步建议"),
    ...answerLines.filter(Boolean).map(stdout),
    stdout("[本机模型 qwen3.6-35b-dev，输入 209 tokens，输出 115 tokens，用时 1.5s]")
  ],
  result: { status: "PASS", stdout_summary: answerLines.join("\n"), ...(() => { const answer = buildAnswer(["阶段 5/5：输出", ...answerLines, "[本机模型 qwen3.6-35b-dev，输入 209 tokens，输出 115 tokens，用时 1.5s]"].join("\n")); return { answer: answer.text, answer_meta: answer.meta }; })() }
};

const outsideProcess = (html) => html.split('<details class="answer-process"')[0];

test("finished answer is shown once, readable, with model facts and the process folded away", () => {
  const html = conversation.renderTurn(finished);
  const visible = outsideProcess(html);
  assert.match(visible, /class="chat-bubble">说明当前模型</);
  assert.match(visible, /answer-state" role="status">已完成</);
  assert.match(visible, /本机模型 · qwen3\.6-35b-dev/);
  assert.match(visible, /<strong>结论<\/strong>：当前使用本机模型。/);
  assert.match(visible, /<ol><li>第一项<\/li><li>第二项<\/li><\/ol>/);
  assert.equal(visible.match(/第一项/g).length, 1, "the answer is not duplicated in the visible conversation");
  assert.doesNotMatch(visible, /阶段 5\/5|已接收任务|本机模型状态|run_id|Governance Gate/, "transport and progress lines stay out of the answer");
  assert.match(visible, /输入 209 · 输出 115 tokens · 模型用时 1\.5s/);
  assert.match(visible, /data-copy-answer/);
  assert.match(html, /<details class="answer-process"><summary>执行过程 · \d+ 条记录<\/summary>/, "process collapsed by default");
  assert.match(conversation.renderTurn(finished, { processOpen: true }), /<details class="answer-process" open>/, "an opened process stays open across refreshes");
});

test("running turn shows live status, the current step and streams the partial answer", () => {
  const running = { status: "RUNNING", created_at: "2026-12-06T07:00:00.000Z", plan: { agent: "local-ollama" }, messages: [{ role: "user", content: "问题" }], transcript: [stdout("本机模型状态：模型正在生成"), stdout("阶段 2/5：选择项目与运行时"), stdout("部分回答")] };
  const html = conversation.renderTurn(running);
  assert.match(html, /answer-state" role="status">正在处理</);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /answer-steps" aria-label="第 2 步，共 5 步"><i class="done"><\/i><i class="done"><\/i><i class=""><\/i>/);
  assert.match(html, /<p>部分回答<\/p><span class="answer-caret"/);
  assert.doesNotMatch(html, /data-copy-answer/, "copy is offered only for a finished answer");
  const waiting = conversation.renderTurn({ status: "RUNNING", created_at: "2026-12-06T07:00:00.000Z", messages: [{ role: "user", content: "问题" }], transcript: [stdout("本机模型状态：排队中，等待 Mac 设备领取（通常 5 秒内）")] });
  assert.match(waiting, /answer-progress"><span class="answer-pulse"[^>]*><\/span><span>排队中，等待 Mac 设备领取（通常 5 秒内）<\/span>/);
  assert.match(waiting, /answer-skeleton/);
});

test("failures and fallbacks explain themselves in plain language", () => {
  const failed = conversation.renderTurn({ status: "FAIL", plan: { agent: "claude-code" }, messages: [{ role: "user", content: "x" }, { role: "assistant", content: "执行失败：transient upstream error" }], transcript: [{ source: "stderr", content: "transient upstream error 1" }], result: { status: "FAIL", stderr_summary: "transient upstream error 1", answer: "" } });
  assert.match(failed, /answer-state" role="status">未完成</);
  assert.match(outsideProcess(failed), /answer-issue fail">transient upstream error</);
  assert.doesNotMatch(outsideProcess(failed), /transient upstream error 1/, "raw stderr stays in the process log");
  const fallback = conversation.renderTurn({ ...finished, plan: { agent: "codex-cli", fallback_agent: "local-ollama" }, result: { ...finished.result, notice: "Codex 暂不可用（服务器所在地区不被该模型服务支持，无法登录），本次由本机模型完成。" } });
  assert.match(outsideProcess(fallback), /answer-notice">Codex 暂不可用（服务器所在地区不被该模型服务支持，无法登录），本次由本机模型完成。/);
  assert.match(fallback, /本机模型 · qwen3\.6-35b-dev/);
  const approval = conversation.renderTurn({ status: "BLOCKED", messages: [{ role: "user", content: "x" }, { role: "assistant", content: "访问受限：当前账号最高只允许直接执行 LOW 风险动作。" }], result: { status: "BLOCKED", answer: "" } });
  assert.match(approval, /需要你确认/);
  assert.match(approval, /answer-issue approval">当前账号最高只允许直接执行 LOW 风险动作。/);
});

test("model output cannot inject markup", () => {
  const html = conversation.renderTurn({ ...finished, messages: [{ role: "user", content: "<img src=x onerror=alert(1)>" }], result: { ...finished.result, answer: "**<script>alert(1)</script>**\n- <b>x</b>\n```\n<svg onload=1>\n```" } });
  assert.doesNotMatch(html, /<script>|<img |<b>x<\/b>|<svg /);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /<pre class="answer-code"><code>&lt;svg onload=1&gt;<\/code><\/pre>/);
});

test("elapsed time is formatted for people and ticks in place", () => {
  assert.equal(conversation.formatElapsed(6.5), "7s");
  assert.equal(conversation.formatElapsed(125), "2m 5s");
  const element = { attrs: { "data-start": "2026-12-06T07:00:00.000Z", "data-end": "" }, textContent: "", getAttribute(name) { return this.attrs[name]; } };
  conversation.tickElapsed({ querySelectorAll: () => [element] }, Date.parse("2026-12-06T07:00:12.000Z"));
  assert.equal(element.textContent, "12s");
});

test("server answer keeps the complete output instead of the 30-line summary", () => {
  const long = Array.from({ length: 45 }, (_, index) => `第 ${index + 1} 行`).join("\n");
  const answer = buildAnswer(`本机模型状态：模型正在生成\n${long}`);
  assert.equal(answer.text.split("\n").length, 45);
  assert.deepEqual(buildAnswer("[本机模型 qwen3.6-35b-dev，输入 1 tokens，输出 2 tokens，用时 0.4s]").meta, { model: "qwen3.6-35b-dev", inputTokens: 1, outputTokens: 2, seconds: 0.4 });
});

test("staged model reasoning is folded so the conclusion leads", () => {
  const raw = "阶段 1/3：理解问题\n> 用户想知道模型\n阶段 2/3：比较\n> 本机更快\n阶段 3/3：结论\n**结论**：用本机模型\n[本机模型 q，输入 1 tokens，输出 2 tokens，用时 0.4s]";
  const built = buildAnswer(raw);
  assert.equal(built.text, "**结论**：用本机模型");
  assert.match(built.analysis, /用户想知道模型[\s\S]*本机更快/);
  const html = conversation.renderTurn({ ...finished, result: { ...finished.result, answer: built.text, answer_analysis: built.analysis } });
  const [beforeAnalysis] = html.split('<details class="answer-analysis"');
  assert.match(beforeAnalysis, /<strong>结论<\/strong>：用本机模型/);
  assert.doesNotMatch(beforeAnalysis, /本机更快/, "analysis is not in the main answer");
  assert.match(html, /<details class="answer-analysis"><summary>分析过程<\/summary>[\s\S]*<blockquote>用户想知道模型<br>[\s\S]*本机更快/);
  assert.match(conversation.renderTurn({ ...finished, result: { ...finished.result, answer: built.text, answer_analysis: built.analysis } }, { analysisOpen: true }), /<details class="answer-analysis" open>/);
  const drafting = conversation.renderTurn({ status: "RUNNING", created_at: "2026-12-06T07:00:00.000Z", messages: [{ role: "user", content: "q" }], transcript: [stdout("阶段 1/3：理解问题"), stdout("> 用户想知道模型")] });
  assert.match(drafting, /answer-drafting-label">分析中，结论生成后会显示在这里/);
  const concluding = conversation.renderTurn({ status: "RUNNING", created_at: "2026-12-06T07:00:00.000Z", messages: [{ role: "user", content: "q" }], transcript: [stdout("阶段 1/3：理解问题"), stdout("> 想法"), stdout("阶段 3/3：结论"), stdout("部分结论")] });
  assert.match(concluding, /<p>部分结论<\/p>/);
  assert.doesNotMatch(concluding.split('<details')[0], /想法/);
});

test("markdown tables render as tables with escaped cells", () => {
  const html = conversation.markdown("对比：\n| 维度 | 本机 |\n| :--- | :--- |\n| 速度 | **快** |\n| <b>x</b> | y |\n结束");
  assert.match(html, /<p>对比：<\/p><div class="answer-table"><table><thead><tr><th>维度<\/th><th>本机<\/th><\/tr><\/thead><tbody><tr><td>速度<\/td><td><strong>快<\/strong><\/td><\/tr><tr><td>&lt;b&gt;x&lt;\/b&gt;<\/td><td>y<\/td><\/tr><\/tbody><\/table><\/div><p>结束<\/p>/);
});

test("line breaks the model writes inside table cells become real breaks, other tags stay text", () => {
  assert.match(conversation.markdown("|a|\n|-|\n|1. x<br>2. <b>y</b>|"), /<td>1\. x<br>2\. &lt;b&gt;y&lt;\/b&gt;<\/td>/);
});
