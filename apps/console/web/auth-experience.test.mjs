import test from "node:test";
import assert from "node:assert/strict";
import { renderConsolePage } from "./render.mjs";

test("login and registration use the theme-native workstation access experience", async () => {
  const auth = { authenticated: false };
  const login = await renderConsolePage("/login", auth);
  const register = await renderConsolePage("/register", auth);

  for (const html of [login, register]) {
    assert.doesNotMatch(html, /从一句话，到可验证的成果。|8 个项目|Enterprise AI Workstation/);
    assert.match(html, /id="auth-status"[^>]*role="status"[^>]*aria-live="polite"/);
    assert.doesNotMatch(html, /class="auth-product-panel"/);
    assert.match(html, /body\.login-gated \{ color-scheme:light/);
    assert.match(html, /Auth gateway: theme-native credentials first/);
    assert.match(html, /auth-form input,html\[data-theme\] body\.login-gated \.auth-form select/);
    assert.match(html, /background:var\(--theme-surface-soft\)/);
    assert.match(html, /auth-flow-preview \{ margin:42px 0 28px/);
    assert.doesNotMatch(html, /class="auth-(?:orb|node|line)/);
  }

  assert.match(login, /登录工作台/);
  assert.match(login, /aria-busy/);
  assert.match(register, /申请加入工作台/);
});


test("anonymous domain entry shows credentials immediately and retains access requests", async () => {
  for (const path of ["/", "/login", "/media"]) {
    const html = await renderConsolePage(path, { authenticated: false });
    assert.match(html, /id="auth-login-form"/);
    assert.match(html, /autocomplete="username"/);
    assert.match(html, /autocomplete="current-password"/);
    assert.match(html, /href="\/register">申请加入/);
    assert.doesNotMatch(html, /class="auth-shell auth-entry-shell"|class="auth-path-actions"/);
  }
  const request = await renderConsolePage("/register", { authenticated: false });
  assert.match(request, /id="auth-register-form"/);
  assert.doesNotMatch(request, /id="auth-login-form"/);
  const authenticated = await renderConsolePage("/", { authenticated: true, user: { user_id: "fixture-owner" }, capabilities: ["*"], project_allowlist: ["*"] });
  assert.doesNotMatch(authenticated, /id="auth-login-form"|id="auth-register-form"/);
});
