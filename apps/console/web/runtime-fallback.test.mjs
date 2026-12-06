import test from "node:test";
import assert from "node:assert/strict";
import { fatalRuntimeReason } from "./action-server.mjs";

test("unrecoverable runtime login errors are recognised so the run stops instead of retrying until timeout", () => {
  assert.match(fatalRuntimeReason('ERROR codex_login::auth::manager: Failed to refresh token=[REDACTED] Forbidden: {"error":{"code":"unsupported_country_region_territory"}}'), /地区/);
  assert.match(fatalRuntimeReason('ERROR codex_login::auth::manager: Failed to refresh token=[REDACTED] Unauthorized: {'), /登录已失效/);
  assert.match(fatalRuntimeReason('"message": "Invalid refresh token."'), /登录已失效/);
  assert.match(fatalRuntimeReason("Invalid API key · Please run /login"), /登录已失效/);
  assert.equal(fatalRuntimeReason("warning: retrying request after network timeout (1/5)"), null);
  assert.equal(fatalRuntimeReason("阶段 3/5：分析当前缺口"), null);
});
