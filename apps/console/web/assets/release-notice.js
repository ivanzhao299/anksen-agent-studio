(() => {
  const notice = document.getElementById("release-notice");
  const pageSha = notice?.dataset.releaseSha;
  if (!pageSha) return;

  let latestSha;
  let dismissedSha;
  let checking = false;

  async function checkRelease() {
    if (document.hidden || checking) return;
    checking = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5_000);
    try {
      const response = await fetch("/health/version", {
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal
      });
      if (!response.ok) return;
      const { sha } = await response.json();
      if (typeof sha !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) return;
      latestSha = sha;
      notice.hidden = sha === pageSha || sha === dismissedSha;
    } catch {
      // Leave the current notice in place through a network error or restart.
    } finally {
      window.clearTimeout(timeout);
      checking = false;
    }
  }

  notice.querySelector("[data-release-later]").addEventListener("click", () => {
    dismissedSha = latestSha;
    notice.hidden = true;
  });
  notice.querySelector("[data-release-refresh]").addEventListener("click", () => {
    window.location.reload();
  });

  document.addEventListener("visibilitychange", checkRelease);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) void checkRelease();
  });
  window.setInterval(checkRelease, 60_000);
  void checkRelease();
})();
