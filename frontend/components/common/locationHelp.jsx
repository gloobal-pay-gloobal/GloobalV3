// src/components/common/locationHelp.jsx
//
// What GLOOBAL says when Near me / My location can't get a location.
//
// The founder (15 Dec): on Android with the phone's location off, Chrome
// shows its own "Location Accuracy" box. Tapping "No thanks" there comes
// back to the page as the same error as a block (code 1), so the app said
// nothing the first time and "Location is blocked for GLOOBAL. Allow it in
// your browser settings" the next. Nothing was blocked: the phone's
// location was simply off, and one more tap fixes it.
//
// So after a "denied" we ask the browser what it really thinks:
//   - permission "denied"            → really blocked for GLOOBAL ("blocked")
//   - permission "prompt"/"granted"  → GLOOBAL is allowed; the phone said no
//                                      ("phone_off"). Trying again makes
//                                      Android offer "Turn on" again.
// and say only what is true, with the one button that helps.
//
// A website can't change a blocked permission itself, so for "blocked" the
// sheet shows the three taps and then carries on BY ITSELF the moment the
// permission turns on (the browser's "change" event, or coming back to the
// tab), with no "I've allowed it" button that may not be telling the truth.
import { useState as useState119, useEffect as useEffect119 } from "react";
import { MapPin as MapPinLocHelp, SlidersHorizontal as SlidersLocHelp, MoreVertical as MoreLocHelp } from "lucide-react";

// "granted" | "prompt" | "denied" | "unknown"
async function gloobalGeoPermissionState() {
  try {
    if (typeof navigator === "undefined" || !navigator.permissions || typeof navigator.permissions.query !== "function") return "unknown";
    const st = await navigator.permissions.query({ name: "geolocation" });
    return st && st.state ? st.state : "unknown";
  } catch (e) {
    return "unknown";
  }
}

// null when there is a location. Otherwise "phone_off" | "blocked" |
// "timeout" | "unavailable".
async function gloobalLocationTrouble(seen) {
  if (!seen) return "unavailable";
  if (seen.status === LOCATION_STATUS.AVAILABLE) return null;
  if (seen.status === LOCATION_STATUS.TIMEOUT) return "timeout";
  if (seen.status !== LOCATION_STATUS.DENIED) return "unavailable";
  const state = await gloobalGeoPermissionState();
  // Without the Permissions API we can't tell; the blocked sheet also says
  // to check the phone's location, so it is right either way.
  return state === "prompt" || state === "granted" ? "phone_off" : "blocked";
}

// Opened as an app from the home screen there is no address bar, so the
// switch is somewhere else.
function gloobalRunsAsApp() {
  try {
    if (typeof window === "undefined") return false;
    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    return Boolean(window.navigator && window.navigator.standalone);
  } catch (e) {
    return false;
  }
}

var GLOOBAL_LOCATION_HELP_ICON = { verticalAlign: -2, background: "rgba(0,0,0,0.06)", borderRadius: 5, padding: 2, width: 18, height: 18 };

function GloobalLocationSteps({ app }) {
  const steps = app
    ? [
      <>Tap <MoreLocHelp size={13} strokeWidth={2.6} style={GLOOBAL_LOCATION_HELP_ICON} aria-label="the menu" /> at the top right</>,
      <>Tap <b>App info</b> or <b>Site settings</b></>,
      <>Tap <b>Permissions</b> and turn <b>Location</b> on</>
    ]
    : [
      <>Tap <SlidersLocHelp size={13} strokeWidth={2.6} style={GLOOBAL_LOCATION_HELP_ICON} aria-label="the settings icon" /> next to the web address</>,
      <>Tap <b>Permissions</b></>,
      <>Turn <b>Location</b> on</>
    ];
  return <ol data-testid="location-help-steps" style={{ margin: "12px 0 0", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 8, fontSize: 13.5, fontWeight: 600, color: T.ink, lineHeight: 1.4 }}>
    {steps.map((s, i) => <li key={i}>{s}</li>)}
  </ol>;
}

var GLOOBAL_LOCATION_HELP_COPY = {
  phone_off: { title: "Your phone's location is off", body: "GLOOBAL is allowed. Your phone just needs its location turned on. Tap below and choose Turn on.", button: "Turn on location" },
  blocked: { title: "Location is off for GLOOBAL", body: "It was turned off for this site, so it has to be turned back on there. We'll carry on by ourselves once it's on.", button: "Try again" },
  timeout: { title: "We couldn't find you yet", body: "This happens indoors or on a train. Move near a window and try again.", button: "Try again" },
  unavailable: { title: "We couldn't get your location", body: "Check that your phone's location is on, then try again.", button: "Try again" }
};

// trouble: one of the keys above, or null (closed).
// why: what location is for here, e.g. "to show shops near you".
function GloobalLocationHelp({ trouble, why, busy, onRetry, onClose }) {
  const copy = trouble ? GLOOBAL_LOCATION_HELP_COPY[trouble] : null;
  const [app] = useState119(gloobalRunsAsApp);

  // Blocked: wait for the switch to be turned on, then carry on.
  useEffect119(() => {
    if (trouble !== "blocked") return undefined;
    let alive = true;
    let status = null;
    const check = async () => {
      if (!alive) return;
      if ((await gloobalGeoPermissionState()) === "granted" && alive) onRetry();
    };
    const onVisible = () => { if (typeof document !== "undefined" && document.visibilityState === "visible") check(); };
    (async () => {
      try {
        if (typeof navigator !== "undefined" && navigator.permissions && navigator.permissions.query) {
          status = await navigator.permissions.query({ name: "geolocation" });
          if (!alive || !status) return;
          try { status.addEventListener("change", check); } catch (e) { status.onchange = check; }
        }
      } catch (e) { /* no Permissions API: coming back to the tab still checks */ }
    })();
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      if (status) { try { status.removeEventListener("change", check); } catch (e) { status.onchange = null; } }
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
    };
  }, [trouble]);

  if (!copy) return null;
  return <HelpSheet open onClose={onClose} title={copy.title}>
    <div data-testid="location-help" data-trouble={trouble} style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
      <div style={{ display: "flex", justifyContent: "center", margin: "4px 0 12px" }}>
        <span style={{ width: 56, height: 56, borderRadius: "50%", background: T.accentSoft || "rgba(0,0,0,0.05)", color: T.accent, display: "flex", alignItems: "center", justifyContent: "center" }}><MapPinLocHelp size={26} /></span>
      </div>
      <div data-testid="location-help-body" style={{ fontSize: 14, lineHeight: 1.5, color: T.inkSoft, textAlign: "center" }}>
        {why ? <>We use it {why}. </> : null}{copy.body}
      </div>
      {trouble === "blocked" ? <>
        <GloobalLocationSteps app={app} />
        <div style={{ marginTop: 12, fontSize: 12.5, lineHeight: 1.45, color: T.inkFaint }}>Also check your phone's location is on (swipe down from the top, tap Location).</div>
      </> : null}
      <button type="button" data-testid="location-help-retry" disabled={busy} onClick={onRetry} style={{ width: "100%", height: 50, marginTop: 18, border: "none", borderRadius: 16, background: busy ? T.gradButtonDisabled : T.gradButton, color: "#fff", fontSize: 15, fontWeight: 800, fontFamily: "inherit", cursor: busy ? "default" : "pointer" }}>{busy ? "Looking…" : copy.button}</button>
      <button type="button" data-testid="location-help-later" onClick={onClose} style={{ marginTop: 8, height: 42, border: "none", background: "transparent", color: T.inkSoft, fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>Not now</button>
    </div>
  </HelpSheet>;
}
