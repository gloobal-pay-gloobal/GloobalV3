// Loaded as its own file, not inline: the site's Content-Security-Policy
// (netlify.toml, script-src 'self') blocks inline scripts, so the inline copy
// this replaced never ran on the live site and logged a CSP error instead
// (reported by a reviewer, 21 Dec 2026).
// iOS Safari's pinch-zoom, which the viewport meta in index.html cannot
// disable (user-scalable=no has been ignored there since iOS 10).
// These are the non-standard WebKit gesture events, fired only for
// multi-touch pinch/rotate — cancelling them does not affect scrolling,
// taps, or the drag on the app-map button.
//
// Registered as non-passive on purpose: preventDefault() is a no-op in
// a passive listener, and some browsers default touch listeners to
// passive.
['gesturestart', 'gesturechange', 'gestureend'].forEach(function (evt) {
  document.addEventListener(evt, function (e) { e.preventDefault(); }, { passive: false });
});
// Desktop: ctrl/⌘ + wheel is the browser's zoom shortcut, and a
// trackpad pinch arrives as exactly that. Plain wheel scrolling is
// left alone.
window.addEventListener(
  'wheel',
  function (e) { if (e.ctrlKey || e.metaKey) e.preventDefault(); },
  { passive: false }
);
