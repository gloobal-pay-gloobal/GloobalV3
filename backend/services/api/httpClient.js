// src/services/api/httpClient.js
//
// HTTP client for the real Gloobal backend (Express + MongoDB Atlas,
// deployed to Render). Ported from the original Gloobal frontend's
// services/httpClient.js — same backend, same contract, restyled for this
// project's module system.
//
// IMPORTANT — this project has no imports between modules; everything
// shares one global scope (see README). So this file declares plain
// functions and one namespace object, `GloobalApi`, rather than exporting.
//
// The browser NEVER talks to MongoDB directly. The Atlas connection string
// lives in Backend/.env on the server and must stay there — every read and
// write goes through the REST API below. There is no database driver, no
// connection string, and no credential of any kind in this bundle.
//
// The backend has no auth middleware, no JWT and no session cookies: every
// call passes symbolId directly in its own body/query. That is why there is
// no token store and no `credentials: "include"` here. Don't add either
// without a matching backend change.

// Every call gets the cold-start allowance, not just the ones that happen
// to run during sign-in.
//
// This was 15 seconds, against a backend that sleeps when idle and takes
// 20-50s to wake (see below). The split was made on the theory that only
// registration and login could be "the first call of a session", so those
// were given 45s and everything else kept 15s. That theory does not hold:
// the app can sit on the dashboard for fifteen minutes, Render puts the
// backend to sleep, and then whatever the person taps next IS the first
// call — verifying a PIN, sending a payment, loading a balance. Those all
// aborted at 15s while the server was still booting, and surfaced as
// "couldn't reach the server" on a backend that was fine.
//
// There is no call where failing at 15s beats waiting: a timeout is a
// failure either way, and giving up on a server that is merely starting is
// strictly worse. Payments are the sharpest case — POST
// /api/transactions/send carries an idempotencyKey and the backend runs
// its own 15-second identical-resend guard, so waiting is safe while
// timing out early risks a retry the person did not intend.
// The response header a refreshed bearer token arrives in. Must match
// AUTH_TOKEN_REFRESH_HEADER in server/server.js, and must be listed in that
// file's CORS `exposedHeaders` or the browser will not let this read it.
var GLOOBAL_API_TOKEN_REFRESH_HEADER = "X-Gloobal-Token";

var GLOOBAL_API_DEFAULT_TIMEOUT_MS = 45e3;

// Render's free tier spins the backend down when idle and takes 20-50s to
// wake up — measured at ~23s on a cold hit. That is the number the
// default above is sized against.
//
// Kept as its own name, and deliberately equal to the default, because the
// call sites that pass it explicitly are the ones documenting "this one is
// very likely to be the first request after a sleep". If the default ever
// drops again, those keep their allowance. Same value today: no call
// should get less.
var GLOOBAL_API_COLD_START_TIMEOUT_MS = 45e3;

var GLOOBAL_API_FALLBACK_BASE = "https://gloobal-pay.onrender.com";

// A build env can hand us VITE_API_URL set to something relative or empty
// (e.g. a leftover "/api" from a proxy config), which silently turns every
// call into a same-origin request that 404s. Only an absolute http(s) URL
// is trusted; anything else falls back to the real Render backend.
//
// Written as a literal `import.meta.env.X` read because Vite substitutes
// that statically at build time. The try/catch is for non-Vite contexts
// (the SSR probes in gloobal-essentials-preview/tools), where import.meta
// may not exist at all.
var GLOOBAL_API_ENV_BASE = "";
try {
  GLOOBAL_API_ENV_BASE =
    (import.meta && import.meta.env && (import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL)) || "";
} catch (e) {
  GLOOBAL_API_ENV_BASE = "";
}

var GLOOBAL_API_BASE = (/^https?:\/\//i.test(GLOOBAL_API_ENV_BASE) ? GLOOBAL_API_ENV_BASE : GLOOBAL_API_FALLBACK_BASE)
  .replace(/\/+$/, "")
  .replace(/\/api$/i, "");

function gloobalApiUrl(path) {
  return `${GLOOBAL_API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

class GloobalApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = "GloobalApiError";
    this.status = status;
    this.body = body;
  }
}

// Fired the moment a call discovers its bearer token no longer works (see
// the 401 branch in gloobalApiRequest below) — a dead Render backend
// restart regenerating AUTH_TOKEN_SECRET, a genuine expiry, whatever the
// cause. Before this, that 401 just cleared the token and surfaced as
// whatever inline error text the calling screen happened to show (e.g.
// Send Money's search field silently printing "Sign in to continue" and
// leaving a disabled Search button, with no way back to an actual sign-in
// screen). App.jsx listens for this at the top level and redirects to
// Login instead, since a cleared token is never something a single screen
// can recover from on its own — the whole app is signed out at that point,
// whether or not any particular screen realizes it yet.
var GLOOBAL_SESSION_EXPIRED_EVENT = "gloobal:sessionExpired";
// Why the last sign-out happened, kept until a screen has said it: a phone
// opened fresh after a sign-in somewhere else (one device per app, 23 Dec
// 2026) is refused before any screen is listening for the event.
var GLOOBAL_SIGNED_OUT_WHY_KEY = "gloobal.signedOutWhy.v1";
var GLOOBAL_REPLACED_WORDS = "Your GLOOBAL ID was opened on another phone or browser, so this one was signed out. One ID works on one device at a time.";

// status 0 means the request never got an answer at all — a timeout, an
// offline moment, or a cold start still booting. Callers treat that very
// differently from a real rejection: it must not burn an attempts budget
// and must not be reported as "wrong PIN".
function gloobalApiIsUnreachable(err) {
  return err instanceof GloobalApiError && err.status === 0;
}

async function gloobalApiRequestNetwork(method, path, body, options) {
  const opts = options || {};
  const timeoutMs = opts.timeoutMs || GLOOBAL_API_DEFAULT_TIMEOUT_MS;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  if (opts.signal) opts.signal.addEventListener("abort", () => controller.abort());

  // The bearer token the backend now requires on every route that touches an
  // account. Read per request rather than captured once: it changes on login,
  // registration, PIN reset and passkey sign-in, and a cached copy would send
  // the previous account's credential after a switch.
  //
  // Sent when there is one, omitted when there is not, so the pre-sign-in
  // routes (OTP, registration, login, availability) are unaffected.
  const headers = { "Content-Type": "application/json" };
  // `opts.bearer`: a helper's session for the account of someone they look
  // after (server/lib/care.js). It is sent instead of this phone's own
  // sign-in, is never stored in place of it, and its renewals go back to
  // whoever asked (`opts.onBearerRefresh`) — so helping someone can never
  // sign this phone into their account, or out of its own.
  const authToken = opts.bearer || (typeof gloobalAuthToken === "function" ? gloobalAuthToken() : null);
  if (authToken && !opts.anonymous) headers.Authorization = `Bearer ${authToken}`;

  try {
    const res = await fetch(gloobalApiUrl(path), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });

    const contentType = res.headers.get("content-type") || "";
    const parsed = contentType.includes("application/json") ? await res.json().catch(() => null) : null;

    // ── THE SLIDING SESSION ──────────────────────────────────────────────
    //
    // The server hands back a fresh token once the one it was given is more
    // than halfway through its seven days (maybeRefreshAuthToken in
    // server/server.js). Storing it here means every authenticated request
    // the app already makes extends the session, so somebody who uses the
    // app keeps working — which is what everybody assumes already happens,
    // and did not.
    //
    // Before and regardless of the response's own status: a refreshed token
    // on a request that failed for some unrelated reason is still a good
    // token, and the next call should carry it.
    //
    // Only when we actually sent one. The header should never arrive
    // otherwise — the server sets it on authenticated routes only — but a
    // token accepted on a call that had no credential of its own would be a
    // session minted by a response, which is not a thing this client should
    // ever let happen.
    if (authToken && !opts.anonymous && (opts.bearer || typeof gloobalAuthTokenSave === "function")) {
      const refreshed = res.headers.get(GLOOBAL_API_TOKEN_REFRESH_HEADER);
      if (opts.bearer) {
        // A helper's session: renewed for whoever holds it, never stored here.
        if (refreshed && refreshed !== authToken && typeof opts.onBearerRefresh === "function") opts.onBearerRefresh(refreshed);
      } else {
        // Only while the token this request went out with is still the one in
        // hand. An answer that comes back after somebody else has signed in on
        // this phone would otherwise put the PREVIOUS account's fresh token
        // over the new session's.
        const stillMine = typeof gloobalAuthToken !== "function" || gloobalAuthToken() === authToken;
        if (refreshed && refreshed !== authToken && stillMine) gloobalAuthTokenSave(refreshed);
      }
    }

    if (!res.ok) {
      // 401 usually means this token is gone — expired, or signed by a key the
      // server no longer has.
      //
      // That parenthesis used to read "AUTH_TOKEN_SECRET is regenerated at
      // boot when the environment does not set one, so a restart invalidates
      // every token", which stopped being true the day the server started
      // refusing to boot in production without it. It was left here long
      // enough to send somebody hunting a cold-start key rotation that
      // cannot happen on a deploy that is running at all — the real cause
      // was the seven-day expiry nothing extended. Corrected rather than
      // deleted, because the wrong explanation is the one worth naming.
      // Dropping it here stops every subsequent call re-sending a credential
      // that is known not to work, and lets the app fall back to its sign-in
      // flow instead of looping on failures it cannot explain.
      //
      // ── Why `credentialCheck` is here (11 September 2026) ────────────────
      //
      // "Usually" is doing real work in that first sentence, and treating it
      // as "always" signed people out for typing a digit wrong.
      //
      // Three routes answer 401 for a reason that has nothing to do with the
      // bearer token: POST /api/pin/verify, POST /api/pin/change and
      // POST /api/login all return 401 when the PIN carried IN THE BODY is
      // wrong. The token on those requests is valid — the server went on
      // using it, and a GET /api/profile with the same token immediately
      // afterwards still answered 200. This branch threw it away anyway,
      // fired GLOOBAL_SESSION_EXPIRED_EVENT, and App.jsx redirected to Login.
      //
      // So one mistyped digit in Change PIN (or in the PIN fallback that
      // backs every biometric gate in the app) signed the person out of a
      // session the server had not revoked, and did it BEFORE the dialog
      // could show the server's own "4 attempts left" message — which is the
      // one thing that tells somebody how close they are to a ten-minute
      // lockout. It also made the lockout budget unusable: each wrong try
      // cost a full sign-in.
      //
      // gloobalApiIsUnreachable's note applies in spirit: a rejection of the
      // credential in the body says nothing about the validity of the token
      // in the header, and conflating the two signs people out for a typo.
      //
      // The callers that submit a credential in the body pass
      // `credentialCheck: true` and keep their session. A dead token on one
      // of those routes still ends the session, because the server marks that
      // case explicitly (`code: "auth_token_invalid"` from requireAuth) — so
      // this stays a narrowing of the rule, not a hole in it.
      // ── THE RULE IS NOW THE SERVER'S EXPLICIT SIGNAL, NOT A GUESS ─────
      //
      // This was `!opts.credentialCheck || code === "auth_token_invalid"`:
      // an ALLOWLIST. Any 401 signed you out unless the caller had
      // remembered to pass `credentialCheck: true`, and three callers had.
      //
      // The founder hit it anyway — "it asks for relogin unnecessarily
      // sometimes" — and the reason is the shape of the rule rather than a
      // missing flag. An opt-in allowlist is wrong by default: the server
      // can answer 401 from EIGHT places and only ONE of them,
      // `requireAuth`, means "your token is dead". The other seven are a
      // wrong OTP, a failed face match, three PIN paths, a project list
      // wanting a signed-in viewer. Every one of them could end a session
      // the server never revoked, and the next route added makes nine.
      //
      // So the test is inverted: the token is cleared only when the server
      // SAYS the token is bad. requireAuth sends `code: "auth_token_invalid"`
      // precisely so this can be asked, and it was being asked in one case
      // out of eight.
      //
      // What this gives up, deliberately: a route that rejects a dead token
      // without sending the code now fails that one call instead of signing
      // out. That is the safe direction — a genuinely dead token reaches a
      // requireAuth route within a tap or two and ends the session then —
      // and it is far better than the alternative, which is a mistyped
      // digit throwing away a working session.
      //
      // `credentialCheck` stays in the signature and is now redundant at
      // this line; it is left for its callers' readability and because
      // removing it is a separate change from fixing the rule.
      const tokenRejected =
        res.status === 401 && Boolean(parsed) && parsed.code === "auth_token_invalid";
      // ── A LATE "NO" TO AN OLD TOKEN IS NOT A "NO" TO THE NEW ONE ────────
      //
      // The refusal is about the token THIS request carried. Requests sent
      // on an old session can still be in the air when the person signs in
      // again (the free server takes up to a minute to wake, so they queue),
      // and each of them comes back 401. This used to clear whatever token
      // was in storage by then — the one the sign-in had just earned — and
      // announce a sign-out: signed in, and thrown out the same moment.
      // So the session ends only if the refused token is still the one held.
      const refusedIsCurrent = !opts.bearer && (typeof gloobalAuthToken !== "function" || gloobalAuthToken() === authToken);
      // The refused token is dead whichever token is held now: it, and any
      // older one, can never be used on this phone again (sessionStore.js,
      // A TOKEN THE SERVER HAS REFUSED NEVER COMES BACK). Marked after
      // refusedIsCurrent is read: once marked, it no longer reads as held.
      if (tokenRejected && authToken && !opts.bearer && typeof gloobalTokenMarkDead === "function") gloobalTokenMarkDead(authToken);
      if (tokenRejected && authToken && refusedIsCurrent && typeof gloobalAuthTokenClear === "function") {
        gloobalAuthTokenClear();
        if (typeof gloobalLocalCopyClear === "function") gloobalLocalCopyClear();
        try { if (parsed && parsed.reason === "replaced") localStorage.setItem(GLOOBAL_SIGNED_OUT_WHY_KEY, "replaced"); } catch (e) { /* private mode */ }
        if (typeof window !== "undefined") {
          // `detail` says which call was refused and why the server says so
          // (requireAuth's `reason`), so a sign-out can be explained.
          window.dispatchEvent(new CustomEvent(GLOOBAL_SESSION_EXPIRED_EVENT, { detail: { path, reason: (parsed && parsed.reason) || "", why: (parsed && parsed.why) || "" } }));
        }
      }
      const message = (parsed && parsed.message) || `Request to ${path} failed with ${res.status}`;
      throw new GloobalApiError(message, res.status, parsed);
    }
    // A good answer about this account's own read-only views is kept on the
    // phone (backend/services/storage/localCopy.js), for when the server
    // can't be reached next time.
    if (gloobalApiKeepsLocalCopy(method, path, authToken, opts)) {
      gloobalLocalCopySave(path, parsed);
      gloobalLocalCopyAnnounce(GLOOBAL_LOCAL_COPY_LIVE_EVENT, { path });
    }
    return parsed;
  } catch (err) {
    let failure = err;
    if (!(err instanceof GloobalApiError)) {
      failure = err && err.name === "AbortError"
        ? new GloobalApiError(`Request to ${path} timed out after ${timeoutMs}ms`, 0, null)
        : new GloobalApiError(`Network error calling ${path}: ${err && err.message}`, 0, null);
    }
    throw failure;
  } finally {
    clearTimeout(timeoutId);
  }
}

// ── THE PHONE AND THE SERVER TOGETHER ───────────────────────────────────
//
// Every call goes to the server. For the reads the phone may keep
// (localCopy.js):
//   - no answer at all (offline, timeout, Render still waking): the phone's
//     copy, with the "Offline · saved at" notice. Only for status 0; a real
//     answer, even a refusal, is never replaced.
//   - a screen that can redraw (gloobalOnFresh) and a server slower than
//     GLOOBAL_LOCAL_COPY_FAST_MS: the phone's copy at once, "Updating…",
//     and the screen reads again when the server's answer lands.
// Everything else, every write included, is the server's answer or its error.
async function gloobalApiRequest(method, path, body, options) {
  const opts = options || {};
  // A helper's session is never kept on, or served from, this phone's copy.
  if (opts.bearer) return gloobalApiRequestNetwork(method, path, body, opts);
  const authToken = typeof gloobalAuthToken === "function" ? gloobalAuthToken() : null;
  if (!gloobalApiKeepsLocalCopy(method, path, authToken, opts)) {
    return gloobalApiRequestNetwork(method, path, body, opts);
  }
  gloobalApiCopyServed.delete(path);
  const live = gloobalApiRequestNetwork(method, path, body, opts);
  if (typeof gloobalLocalCopyHasListener === "function" && gloobalLocalCopyHasListener(path)) {
    const saved = await gloobalLocalCopyRead(path);
    if (saved) {
      const first = await Promise.race([
        live.then((value) => ({ done: true, value }), (error) => ({ done: true, error })),
        new Promise((resolve) => setTimeout(() => resolve({ done: false }), GLOOBAL_LOCAL_COPY_FAST_MS))
      ]);
      if (first.done) {
        if (first.error) return gloobalApiSavedOrThrow(first.error, path, saved);
        return first.value;
      }
      // The server is slow: the phone's copy now, the server's when it lands.
      gloobalLocalCopyAnnounce(GLOOBAL_LOCAL_COPY_UPDATING_EVENT, { path, at: saved.at });
      const landed = (value) => {
        // The network step already said "live" when it saved the answer;
        // that is what clears "Updating…" — whether or not the figure
        // changed. (It used to clear only on a changed figure, so a balance
        // that was the same as the saved copy left the pill up for good.)
        if (JSON.stringify(value) !== JSON.stringify(saved.data)) gloobalLocalCopyAnnounce(GLOOBAL_LOCAL_COPY_FRESH_EVENT, { path });
      };
      live.then(landed, (error) => {
        if (!error || error.status !== 0) return;
        // No answer in 45 s is what Render looks like while it wakes from
        // sleep: the request that woke it is lost, the next one is quick.
        // One retry, a moment later, before calling it offline.
        setTimeout(() => {
          gloobalApiRequestNetwork(method, path, body, opts).then(landed, (again) => {
            if (again && again.status === 0) gloobalLocalCopyAnnounce(GLOOBAL_LOCAL_COPY_EVENT, { path, at: saved.at });
          });
        }, 1500);
      });
      return saved.data;
    }
  }
  try {
    return await live;
  } catch (error) {
    return gloobalApiSavedOrThrow(error, path, null);
  }
}

// When a path was last answered from the phone's copy because the server
// could not be reached: path → the copy's time. A caller that wants to say
// "this is a saved copy" on its own screen asks gloobalApiServedFromCopy.
var gloobalApiCopyServed = new Map();
function gloobalApiServedFromCopy(path) {
  return gloobalApiCopyServed.get(path) || 0;
}
async function gloobalApiSavedOrThrow(error, path, saved) {
  if (error && error.status === 0) {
    const copy = saved || await gloobalLocalCopyRead(path);
    if (copy) {
      gloobalApiCopyServed.set(path, copy.at);
      gloobalLocalCopyAnnounce(GLOOBAL_LOCAL_COPY_EVENT, { path, at: copy.at });
      return copy.data;
    }
  }
  throw error;
}

// Signed-in GETs of the account's own views only; a caller that must have
// the live answer (a balance a payment is about to rely on) passes
// `{ liveOnly: true }`.
function gloobalApiKeepsLocalCopy(method, path, authToken, opts) {
  return Boolean(
    authToken && !opts.anonymous && !opts.liveOnly && !opts.bearer &&
    typeof gloobalLocalCopyWanted === "function" && gloobalLocalCopyWanted(method, path)
  );
}

var gloobalApiClient = {
  get: (path, options) => gloobalApiRequest("GET", path, undefined, options),
  post: (path, body, options) => gloobalApiRequest("POST", path, body, options),
  put: (path, body, options) => gloobalApiRequest("PUT", path, body, options),
  patch: (path, body, options) => gloobalApiRequest("PATCH", path, body, options),
  delete: (path, options) => gloobalApiRequest("DELETE", path, undefined, options)
};

// Fire-and-forget wake-up for Render's cold start. Any request is enough to
// make the proxy spin the sleeping backend up — even one that 404s, since
// there is no dedicated health route. Called once at app mount so the
// backend has a head start while the person is still picking a country and
// typing their number. Never awaited, never surfaces an error: a failed
// warm-up just means no head start.
function gloobalApiWarmUp() {
  try {
    fetch(gloobalApiUrl("/"), { method: "GET" }).catch(() => {});
  } catch (e) {
    /* no-op */
  }
}
