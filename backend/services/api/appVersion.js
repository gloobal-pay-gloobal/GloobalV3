// backend/services/api/appVersion.js
//
// ── AN OPEN COPY THAT IS WEEKS OLD UPDATES ITSELF ───────────────────────
//
// A phone can keep the app open in the background for weeks (seen 11 Dec
// 2026: a copy of Helloo loaded on 21 Nov was still running on 11 Dec).
// That copy runs the code of the day it was loaded, with every bug fixed
// since: its old sign-in handling signed the person straight back out
// after they signed in.
//
// When the app comes back to the screen after a while away, this asks the
// site which build is live (the hashed /assets/index-*.js that index.html
// names) and, if it is not the one running, reloads — unless `busy()` says
// now is a bad moment (a call, a payment), in which case it waits for the
// next return.
var GLOOBAL_VERSION_CHECK_AFTER_MS = 30 * 60 * 1000;
var gloobalVersionWatching = false;

// The build this page is running, from its own script tag.
function gloobalRunningBuild() {
  try {
    const tag = [...document.querySelectorAll("script[src]")].map((s) => s.getAttribute("src") || "").find((src) => /\/assets\/index-[^/]+\.js/.test(src));
    const m = tag && tag.match(/\/assets\/index-[^/?#]+\.js/);
    return m ? m[0] : "";
  } catch (e) {
    return "";
  }
}

// The build the site serves now, or "" when that cannot be told.
async function gloobalLiveBuild() {
  try {
    const res = await fetch(`/?build=${Date.now()}`, { cache: "no-store", credentials: "omit" });
    if (!res.ok) return "";
    const m = (await res.text()).match(/\/assets\/index-[^"'?#\s]+\.js/);
    return m ? m[0] : "";
  } catch (e) {
    return "";
  }
}

// The app's offline copy (its service worker) still holds the old build:
// fetch the new one into it first, or the reload would show the old one
// again. It takes over by itself (skipWaiting); wait for that, briefly.
async function gloobalTakeNewWorker() {
  try {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    await reg.update();
    if (!reg.installing && !reg.waiting) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 8000);
      navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(t); resolve(); }, { once: true });
    });
  } catch (e) {
    // Reload anyway: at worst the next open shows the new build.
  }
}

// Start once per page. `busy`: a function saying not now.
function gloobalWatchForNewVersion(busy) {
  if (gloobalVersionWatching || typeof document === "undefined" || typeof window === "undefined") return;
  gloobalVersionWatching = true;
  let hiddenAt = 0;
  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true;
    try {
      const running = gloobalRunningBuild();
      if (!running) return;
      const live = await gloobalLiveBuild();
      if (live && live !== running && !(typeof busy === "function" && busy())) {
        await gloobalTakeNewWorker();
        window.location.reload();
      }
    } finally {
      checking = false;
    }
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt >= GLOOBAL_VERSION_CHECK_AFTER_MS) check();
  });
  // A page brought back whole from the browser's memory (bfcache).
  window.addEventListener("pageshow", (event) => { if (event && event.persisted) check(); });
  // And a page left open on screen for a long time.
  setInterval(() => { if (document.visibilityState === "visible") check(); }, 6 * 60 * 60 * 1000);
}
