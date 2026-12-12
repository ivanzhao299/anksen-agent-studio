import { permits } from "../../../packages/access-center/lib/media-permissions.mjs";
import { WORKBENCH_CALLBACK_PATH, WORKBENCH_START_PATH, WORKBENCH_TX_COOKIE, safeReturnPath, workbenchTxCookie } from "./workbench-sso.mjs";

const escapeAttribute = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

function redirect(response, location, cookies = []) {
  response.writeHead(303, { location, "cache-control": "no-store", ...(cookies.length ? { "set-cookie": cookies } : {}) });
  response.end();
}

// The session cookie is SameSite=Strict, so the first Studio page after the identity service is
// opened by a same-site navigation from Studio itself rather than by the cross-site redirect chain.
function continueInStudio(response, location, cookies) {
  const href = escapeAttribute(location);
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "set-cookie": cookies });
  response.end(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=${href}"><title>正在进入 Studio</title></head><body><p><a href="${href}">正在进入 Studio…</a></p></body></html>`);
}

// Handles /auth/workbench/* and /api/access/workbench*. Returns true when the request was answered.
export async function handleWorkbenchSso({ request, response, pathname, url, sso, accessBundle, accessContext, parseCookies, secure, sendJson, readJsonBody, requireSameOrigin, createSession, sessionActive, sessionCookie, landing }) {
  const isPage = pathname === WORKBENCH_START_PATH || pathname === WORKBENCH_CALLBACK_PATH;
  const isApi = pathname === "/api/access/workbench" || pathname === "/api/access/workbench/unbind";
  if (!isPage && !isApi) return false;

  if (pathname === "/api/access/workbench") {
    if (request.method !== "GET") { sendJson(response, 405, { status: "METHOD_NOT_ALLOWED" }, { allow: "GET" }); return true; }
    if (!sso) { sendJson(response, 200, { enabled: false }); return true; }
    if (!accessContext.authenticated) { sendJson(response, 401, { status: "AUTH_REQUIRED" }); return true; }
    sendJson(response, 200, { enabled: true, label: sso.config.label, binding: await sso.bindingForUser(accessContext.user.user_id) });
    return true;
  }

  if (pathname === "/api/access/workbench/unbind") {
    if (request.method !== "POST") { sendJson(response, 405, { status: "METHOD_NOT_ALLOWED" }, { allow: "POST" }); return true; }
    if (!accessContext.authenticated) { sendJson(response, 401, { status: "AUTH_REQUIRED" }); return true; }
    if (!requireSameOrigin(request)) { sendJson(response, 403, { status: "BLOCKED", reason: "请在本站内操作。" }); return true; }
    if (!sso) { sendJson(response, 503, { status: "WORKBENCH_SIGN_IN_OFF", reason: "工作台账号登录未启用。" }); return true; }
    const body = await readJsonBody(request);
    const targetId = String(body.user_id ?? accessContext.user.user_id);
    if (targetId !== accessContext.user.user_id && !permits(accessContext, "access.manage")) { sendJson(response, 403, { status: "FORBIDDEN", reason: "只有管理员能解绑其他账号。" }); return true; }
    sendJson(response, 200, await sso.unbind(targetId));
    return true;
  }

  if (request.method !== "GET" && request.method !== "HEAD") { response.writeHead(405, { allow: "GET" }); response.end(); return true; }
  if (!sso) { redirect(response, "/login?workbench=off"); return true; }

  if (pathname === WORKBENCH_START_PATH) {
    const mode = url.searchParams.get("mode") === "bind" ? "bind" : "login";
    const next = safeReturnPath(url.searchParams.get("next"));
    if (mode === "login" && accessContext.authenticated) { redirect(response, next || landing(accessContext)); return true; }
    if (mode === "bind" && !accessContext.authenticated) { redirect(response, "/login"); return true; }
    try {
      const started = await sso.start({ mode, next: mode === "bind" ? "/account" : next, user: mode === "bind" ? accessContext.user : null, sessionId: mode === "bind" ? accessContext.session?.session_id : null });
      redirect(response, started.location, [workbenchTxCookie(started.browserKey, secure)]);
    } catch (error) {
      console.error("Workbench sign-in start failed:", error?.code ?? error?.message ?? error);
      redirect(response, mode === "bind" ? "/account?workbench=failed" : "/login?workbench=failed");
    }
    return true;
  }

  const clearTx = workbenchTxCookie("", secure);
  const browserKey = parseCookies(request)[WORKBENCH_TX_COOKIE] ?? "";
  const providerError = url.searchParams.get("error");
  let result;
  try {
    if (providerError) throw Object.assign(new Error(`Identity service returned ${providerError}.`), { code: "PROVIDER_DENIED" });
    result = await sso.complete({ code: url.searchParams.get("code"), state: url.searchParams.get("state"), browserKey });
  } catch (error) {
    console.error("Workbench sign-in callback failed:", error?.code ?? error?.message ?? error);
    redirect(response, accessContext.authenticated ? "/account?workbench=failed" : "/login?workbench=failed", [clearTx]);
    return true;
  }

  if (result.mode === "bind") {
    const user = accessBundle.indexes.usersById.get(result.userId) ?? null;
    // The Studio session that started binding must still be signed in, so a logout in between cancels it.
    const stillSignedIn = result.sessionId ? await sessionActive(result.sessionId, result.userId) : false;
    if (!stillSignedIn || !user || user.status !== "ACTIVE" || (user.auth_version ?? 0) !== result.authVersion) { redirect(response, "/login?workbench=failed", [clearTx]); return true; }
    try {
      await sso.bind(result.identity, user.user_id);
      redirect(response, "/account?workbench=bound", [clearTx]);
    } catch (error) {
      const code = error?.code === "IDENTITY_BOUND_ELSEWHERE" ? "taken" : error?.code === "USER_ALREADY_BOUND" ? "already" : "failed";
      redirect(response, `/account?workbench=${code}`, [clearTx]);
    }
    return true;
  }

  const userId = await sso.findUserId(result.identity);
  if (!userId) { redirect(response, "/login?workbench=unbound", [clearTx]); return true; }
  const user = accessBundle.indexes.usersById.get(userId) ?? null;
  if (!user || user.status !== "ACTIVE") { redirect(response, "/login?workbench=disabled", [clearTx]); return true; }
  const { token, context } = await createSession(userId, { user_agent: request.headers["user-agent"] ?? "unknown", auth_source: "workbench_oidc" });
  continueInStudio(response, result.next || landing(context), [clearTx, sessionCookie(token)]);
  return true;
}
