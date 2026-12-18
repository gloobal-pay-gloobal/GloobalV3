// src/features/tools/signInWithGloobal.jsx
//
// Sign in with GLOOBAL, the person's side (server/lib/signInWithGloobal.js):
//   - GloobalSignInAllow: the "Allow?" screen an app sends people to
//     (?signin=<id>). Says who made the app, what it will know, and asks
//     for the phone's fingerprint / face — never a password.
//   - GloobalConnectedAppsRow: Security → the apps you signed in to, each
//     taken back in one tap.
//   - GloobalBuildRow: Security → "Build with GLOOBAL": a verified GLOOBAL
//     ID registers an app and gets its client ID (and secret, shown once).
import { useState as useStateSw, useEffect as useEffectSw, useRef as useRefSw } from "react";
import { ShieldCheck as SwShield, Fingerprint as SwPrint, X as SwX, Copy as SwCopy, Plus as SwPlus, ChevronRight as SwRight, Code2 as SwCode, AppWindow as SwApp, Check as SwCheck, MessageCircle as SwMsg, BadgePercent as SwOffer } from "lucide-react";

var gloobalToolsHttp = () => (typeof gloobalApiClient !== "undefined" ? gloobalApiClient : null);
var gloobalToolsMsg = (e, fallback) => (e && e.body && e.body.message) || (e && e.message) || fallback;
var GLOOBAL_SIGNIN_SCOPE_WORDS = { profile: "Your name", gloobal_id: "Your GLOOBAL ID" };
// A person's ID in an app: twenty GLOOBAL symbols, shown in fours like a
// transaction ID.
var gloobalAppIdShown = (symbols) => [...String(symbols || "")].join("").replace(/(.{4})(?=.)/gu, "$1 ");
// Drawn in fours that never break apart across lines.
function GloobalAppIdText({ symbols, testid, style }) {
  const groups = gloobalAppIdShown(symbols).split(" ");
  return <span data-testid={testid} aria-label={gloobalAppIdShown(symbols)} style={Object.assign({ display: "flex", flexWrap: "wrap", columnGap: 10, rowGap: 2 }, style || {})}>{groups.map((g, i) => <span key={i} style={{ whiteSpace: "nowrap" }}>{g}</span>)}</span>;
}

// ?signin=<id> — an app sent the person here. Read once on load, and kept
// for this tab (ten minutes, as long as the sign-in itself lasts) so that
// signing in to GLOOBAL first, or a reload on the way, doesn't lose it.
var GLOOBAL_SIGNIN_KEEP = "gloobal.signin.v1";
var gloobalSigninOk = (raw) => !!raw && /^[A-Za-z0-9_-]{10,64}$/.test(raw);
function readSigninFromUrl() {
  if (typeof window === "undefined") return "";
  try {
    const raw = new URLSearchParams(window.location.search).get("signin");
    if (gloobalSigninOk(raw)) {
      try { sessionStorage.setItem(GLOOBAL_SIGNIN_KEEP, JSON.stringify({ id: raw, at: Date.now() })); } catch (e) { /* private mode */ }
      return raw;
    }
    const kept = JSON.parse(sessionStorage.getItem(GLOOBAL_SIGNIN_KEEP) || "null");
    if (kept && gloobalSigninOk(kept.id) && Date.now() - Number(kept.at) < 10 * 60 * 1000) return kept.id;
    sessionStorage.removeItem(GLOOBAL_SIGNIN_KEEP);
  } catch (e) {
    /* nothing kept */
  }
  return "";
}
function forgetSignin() {
  try { sessionStorage.removeItem(GLOOBAL_SIGNIN_KEEP); } catch (e) { /* nothing kept */ }
}

function gloobalToolsDate(at) {
  if (!at) return "";
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// GLOOBAL's real logo (components/common/appLogo.jsx): the white "g" on
// its square, in the colour of the moment, as everywhere else in the app.
function GloobalToolsMark({ size = 22 }) {
  return typeof GloobalLogo === "function" ? <GloobalLogo size={size} title="GLOOBAL" /> : null;
}
function GloobalToolsAppFace({ name, size = 56 }) {
  const letter = String(name || "?").trim().charAt(0).toUpperCase() || "?";
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: size * 0.3, background: T.surfaceSunk || T.accentSoft, color: T.ink, display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: size * 0.44, flexShrink: 0, border: `1px solid ${T.line}` }}>{letter}</span>;
}
function GloobalToolsSwitch({ on, onFlip, label, testid }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} data-testid={testid} onClick={onFlip} style={{ flexShrink: 0, width: 44, height: 26, borderRadius: 13, border: "none", padding: 3, cursor: "pointer", background: on ? T.accent : T.line, display: "flex", justifyContent: on ? "flex-end" : "flex-start" }}><span style={{ width: 20, height: 20, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,0.25)" }} /></button>;
}

// A full-screen sheet over everything (the Allow screen, lists, the builder).
function GloobalToolsSheet({ title, onClose, children, testid }) {
  // Once per sheet (not per render): Escape closes it, and the floating map
  // button stays hidden while it's open.
  const closeRef = useRefSw(onClose);
  closeRef.current = onClose;
  useEffectSw(() => {
    const onKey = (e) => { if (e.key === "Escape" && closeRef.current) closeRef.current(); };
    window.addEventListener("keydown", onKey);
    window.dispatchEvent(new CustomEvent("gloobal:blockingOverlay", { detail: { active: true } }));
    return () => { window.removeEventListener("keydown", onKey); window.dispatchEvent(new CustomEvent("gloobal:blockingOverlay", { detail: { active: false } })); };
  }, []);
  return <div data-testid={testid} role="dialog" aria-modal="true" aria-label={title} style={{ position: "fixed", inset: 0, zIndex: 650, background: T.bg || T.surface, display: "flex", flexDirection: "column", fontFamily: T.fontBody, color: T.ink }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "calc(env(safe-area-inset-top, 0px) + 14px) 14px 10px" }}>
      <GloobalToolsMark size={24} />
      <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span>
      {onClose ? <button type="button" aria-label="Close" data-testid={testid ? `${testid}-close` : undefined} onClick={onClose} style={{ width: 36, height: 36, borderRadius: 12, border: "none", background: T.surfaceSunk || T.line, color: T.ink, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><SwX size={18} /></button> : null}
    </div>
    <div style={{ flex: 1, overflowY: "auto", padding: "4px 16px calc(env(safe-area-inset-bottom, 0px) + 20px)" }}>{children}</div>
  </div>;
}

// ── The "Allow?" screen ─────────────────────────────────────────────────
function GloobalSignInAllow({ reqId, userName = "", onClose }) {
  const [info, setInfo] = useStateSw(null);   // details, or { error }
  const [pick, setPick] = useStateSw({});
  // May it message them on Helloo? Both off unless they turn them on.
  const [msgs, setMsgs] = useStateSw({ needed: false, offers: false });
  const [busy, setBusy] = useStateSw("");
  const [msg, setMsg] = useStateSw(null);
  useEffectSw(() => {
    let live = true;
    const http = gloobalToolsHttp();
    if (!http) { setInfo({ error: "Sign in to GLOOBAL first." }); return undefined; }
    http.get(`/api/tools/signin/${encodeURIComponent(reqId)}`)
      .then((r) => {
        if (!live) return;
        setInfo(r);
        // Ticked the way the person chose last time. On a first visit the
        // name is on and the GLOOBAL ID itself is off: it goes only if the
        // person turns it on.
        const before = Array.isArray(r.before) ? r.before : null;
        const p = {};
        for (const s of r.asks || []) if (GLOOBAL_SIGNIN_SCOPE_WORDS[s]) p[s] = before ? before.includes(s) : s === "profile";
        setPick(p);
        if (r.messages) setMsgs({ needed: Boolean(r.messages.needed), offers: Boolean(r.messages.offers) });
      })
      .catch((e) => { if (live) setInfo({ error: gloobalToolsMsg(e, "Couldn't open this sign-in. Go back to the app and try again.") }); });
    return () => { live = false; };
  }, [reqId]);
  const leave = (url) => { forgetSignin(); try { window.location.assign(url); } catch (e) { /* the app's address */ } };
  const close = () => { forgetSignin(); if (onClose) onClose(); };
  const allow = async () => {
    const http = gloobalToolsHttp();
    if (!http || !info || info.error) return;
    setMsg(null);
    if (!info.checked) {
      setBusy("check");
      const r = typeof gloobalViewCheckNow === "function" ? await gloobalViewCheckNow() : { reason: "Fingerprint / Face ID isn't available here." };
      if (!r.ok) { setBusy(""); setMsg(r); return; }
    }
    setBusy("allow");
    try {
      const r = await http.post(`/api/tools/signin/${encodeURIComponent(reqId)}/allow`, { scopes: Object.keys(pick).filter((k) => pick[k]), messages: msgs });
      setBusy("going");
      leave(r.redirect);
    } catch (e) {
      setBusy("");
      const code = e && e.body && e.body.code;
      if (code === "person_check") setInfo((i) => Object.assign({}, i, { checked: false }));
      setMsg({ reason: gloobalToolsMsg(e, "Couldn't sign you in. Try again.") });
    }
  };
  const deny = async () => {
    const http = gloobalToolsHttp();
    setBusy("deny");
    try { const r = await http.post(`/api/tools/signin/${encodeURIComponent(reqId)}/deny`, {}); leave(r.redirect); } catch (e) { setBusy(""); close(); }
  };
  const turnOn = async () => {
    setBusy("check");
    const e = typeof gloobalEnrolBiometric === "function" ? await gloobalEnrolBiometric() : { ok: false, reason: "Turn on fingerprint / Face ID in Security first." };
    setBusy("");
    if (!e.ok) { setMsg({ reason: e.reason }); return; }
    setMsg(null); allow();
  };

  const row = (icon, title, line, right, testid) => <div key={testid} data-testid={testid} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0", borderTop: `1px solid ${T.line}` }}>
    <span style={{ width: 34, height: 34, borderRadius: 11, background: T.accentSoft, color: T.accent, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{icon}</span>
    <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 14, fontWeight: 700 }}>{title}</span>{line ? <span style={{ display: "block", fontSize: 12, color: T.inkFaint, marginTop: 1, lineHeight: 1.4, overflowWrap: "anywhere" }}>{line}</span> : null}</span>
    {right}
  </div>;

  return <GloobalToolsSheet title="Sign in with GLOOBAL" onClose={busy ? null : deny} testid="signin-allow">
    {!info ? <div data-testid="signin-loading" style={{ padding: "40px 0", textAlign: "center", color: T.inkSoft, fontSize: 14 }}>Opening…</div>
      : info.error ? <div data-testid="signin-error" style={{ padding: "36px 8px", textAlign: "center" }}>
        <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>Can't open this sign-in</div>
        <div style={{ fontSize: 13.5, color: T.inkSoft, lineHeight: 1.5 }}>{info.error}</div>
        <button type="button" data-testid="signin-error-close" onClick={close} style={{ marginTop: 18, height: 44, padding: "0 22px", borderRadius: 14, border: `1px solid ${T.line}`, background: T.surface, color: T.ink, fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: T.fontBody }}>Close</button>
      </div>
      : <div style={{ maxWidth: 460, margin: "0 auto" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "14px 4px 18px" }}>
          <GloobalToolsAppFace name={info.app.name} />
          <div data-testid="signin-app-name" style={{ fontSize: 20, fontWeight: 800, marginTop: 12, overflowWrap: "anywhere" }}>{info.app.name}</div>
          <div style={{ fontSize: 13.5, color: T.inkSoft, marginTop: 4, lineHeight: 1.45 }}>wants to sign you in with your GLOOBAL ID{userName ? <>, <b style={{ color: T.ink }}>{userName}</b></> : null}</div>
          {info.app.about ? <div style={{ fontSize: 12.5, color: T.inkFaint, marginTop: 6, lineHeight: 1.45 }}>{info.app.about}</div> : null}
          <div data-testid="signin-app-by" style={{ fontSize: 12, color: T.inkFaint, marginTop: 8, overflowWrap: "anywhere" }}>{info.app.backTo}{info.app.by ? ` · made by ${info.app.by}, a verified GLOOBAL ID` : ""}</div>
        </div>
        <div style={{ background: T.surface, borderRadius: 18, boxShadow: T.shadowCard, padding: "6px 16px 4px" }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: T.inkFaint, padding: "10px 0 6px" }}>It will know</div>
          {row(<SwShield size={17} />, "You're a real person", info.verified ? "Checked by GLOOBAL: one person, one ID" : "Your GLOOBAL ID", <SwCheck size={18} color={T.accent} />, "signin-knows-human")}
          {row(<SwApp size={17} />, "Your ID in this app", info.appId ? <><GloobalAppIdText testid="signin-app-id" symbols={info.appId} style={{ fontSize: 14, letterSpacing: 1.5, color: T.ink, margin: "2px 0" }} />Only for this app. Other apps get a different one</> : "20 GLOOBAL symbols, made for this app only. Other apps get a different one, so apps can't compare notes about you", <SwCheck size={18} color={T.accent} />, "signin-knows-private")}
          {(info.asks || []).filter((s) => GLOOBAL_SIGNIN_SCOPE_WORDS[s]).map((s) => row(
            s === "profile" ? <span style={{ fontWeight: 800, fontSize: 14 }}>Aa</span> : <GloobalToolsMark size={17} />,
            GLOOBAL_SIGNIN_SCOPE_WORDS[s],
            s === "profile" ? (userName || "As it is on GLOOBAL") : "Your 12-symbol ID. Leave off unless the app needs it",
            <GloobalToolsSwitch on={!!pick[s]} label={`Share ${GLOOBAL_SIGNIN_SCOPE_WORDS[s]}`} testid={`signin-share-${s}`} onFlip={() => setPick((p) => Object.assign({}, p, { [s]: !p[s] }))} />,
            `signin-asks-${s}`
          ))}
        </div>
        <div data-testid="signin-messages" style={{ background: T.surface, borderRadius: 18, boxShadow: T.shadowCard, padding: "6px 16px 4px", marginTop: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: T.inkFaint, padding: "10px 0 6px" }}>Messages on Helloo</div>
          {row(<SwMsg size={17} />, "Messages you need", "Receipts, alerts and replies. It never gets your number", <GloobalToolsSwitch on={msgs.needed} label="Let it send messages you need" testid="signin-msg-needed" onFlip={() => setMsgs((m) => Object.assign({}, m, { needed: !m.needed }))} />, "signin-msg-needed-row")}
          {row(<SwOffer size={17} />, "Offers, paid to read", "It pays you for each offer you read. Nothing else gets through", <GloobalToolsSwitch on={msgs.offers} label="Let it send offers it pays you to read" testid="signin-msg-offers" onFlip={() => setMsgs((m) => Object.assign({}, m, { offers: !m.offers }))} />, "signin-msg-offers-row")}
        </div>
        <div data-testid="signin-never" style={{ fontSize: 12, color: T.inkFaint, lineHeight: 1.5, margin: "12px 4px 0", textAlign: "center" }}>Never shared: your PIN, your phone number or your money. There is no password to give: GLOOBAL doesn't use one.</div>
        {msg ? <div data-testid="signin-msg" style={{ marginTop: 12, fontSize: 12.5, color: T.inkSoft, textAlign: "center", lineHeight: 1.45 }}>{msg.reason}{msg.setup ? <> <button type="button" onClick={turnOn} style={{ border: "none", background: "none", padding: 0, color: T.accent, fontWeight: 800, fontSize: 12.5, cursor: "pointer", fontFamily: T.fontBody }}>Turn it on</button></> : null}</div> : null}
        <button type="button" data-testid="signin-allow-go" onClick={allow} disabled={!!busy} style={{ marginTop: 16, width: "100%", height: 50, borderRadius: 16, border: "none", background: T.gradButton || T.accent, color: "#fff", fontSize: 15, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, cursor: busy ? "default" : "pointer", opacity: busy && busy !== "going" ? 0.75 : 1, fontFamily: T.fontBody }}>
          <SwPrint size={19} />{busy === "check" ? "Checking…" : busy === "allow" ? "Signing in…" : busy === "going" ? `Back to ${info.app.name}…` : info.checked ? "Allow" : "Allow with fingerprint / Face ID"}
        </button>
        <button type="button" data-testid="signin-deny" onClick={deny} disabled={!!busy} style={{ marginTop: 8, width: "100%", height: 44, borderRadius: 14, border: "none", background: "none", color: T.inkSoft, fontSize: 14, fontWeight: 700, cursor: busy ? "default" : "pointer", fontFamily: T.fontBody }}>Don't allow</button>
        <div style={{ fontSize: 11.5, color: T.inkFaint, textAlign: "center", marginTop: 4, lineHeight: 1.45 }}>You can take this back any time in Security → Apps you signed in to.</div>
      </div>}
  </GloobalToolsSheet>;
}

// ── Security: the apps you signed in to ─────────────────────────────────
function GloobalSecurityRowShell({ icon, title, line, onClick, testid }) {
  return <button type="button" data-testid={testid} onClick={onClick} style={{ width: "100%", padding: "15px 18px", borderTop: `1px solid ${T.line}`, display: "flex", alignItems: "center", gap: 12, background: "none", border: "none", borderTopStyle: "solid", borderTopWidth: 1, borderTopColor: T.line, cursor: "pointer", textAlign: "left", fontFamily: T.fontBody, color: T.ink }}>
    <span style={{ width: 36, height: 36, borderRadius: 11, flexShrink: 0, background: T.accentSoft, color: T.accent, display: "flex", alignItems: "center", justifyContent: "center" }}>{icon}</span>
    <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 13.5, fontWeight: 700 }}>{title}</span><span data-testid={testid ? `${testid}-line` : undefined} style={{ display: "block", fontSize: 11.5, color: T.inkFaint, marginTop: 1, lineHeight: 1.4 }}>{line}</span></span>
    <SwRight size={18} color={T.inkFaint} />
  </button>;
}

function GloobalConnectedAppsRow() {
  const [apps, setApps] = useStateSw(null);
  const [open, setOpen] = useStateSw(false);
  const [sure, setSure] = useStateSw("");
  const [err, setErr] = useStateSw("");
  const load = () => {
    const http = gloobalToolsHttp();
    if (!http) return;
    http.get("/api/tools/connected").then((r) => setApps(r.apps || [])).catch(() => setApps((a) => a || []));
  };
  useEffectSw(load, []);
  const remove = async (clientId) => {
    if (sure !== clientId) { setSure(clientId); return; }
    setErr("");
    try { await gloobalToolsHttp().delete(`/api/tools/connected/${encodeURIComponent(clientId)}`); setSure(""); setApps((a) => (a || []).filter((x) => x.clientId !== clientId)); } catch (e) { setErr(gloobalToolsMsg(e, "Couldn't remove it. Try again.")); }
  };
  const n = apps ? apps.length : 0;
  const knows = (s) => ["a verified person", ...(s.includes("profile") ? ["your name"] : []), ...(s.includes("gloobal_id") ? ["your GLOOBAL ID"] : [])].join(", ");
  return <>
    <GloobalSecurityRowShell testid="security-connected-apps" icon={<SwApp size={17} />} title="Apps you signed in to" line={apps === null ? "Apps that use Sign in with GLOOBAL" : n ? `${n} app${n === 1 ? "" : "s"}, no passwords. Take any back in one tap.` : "None yet. Apps you sign in to with GLOOBAL show here."} onClick={() => { setOpen(true); load(); }} />
    {open ? <GloobalToolsSheet title="Apps you signed in to" onClose={() => { setOpen(false); setSure(""); }} testid="connected-apps">
      <div style={{ fontSize: 12.5, color: T.inkSoft, lineHeight: 1.5, margin: "4px 2px 14px" }}>Each app got a private ID made for it alone. Remove one and it can't ask GLOOBAL about you again until you sign in there once more.</div>
      {err ? <div style={{ fontSize: 12.5, color: T.danger || T.ink, marginBottom: 10 }}>{err}</div> : null}
      {!apps || !apps.length ? <div data-testid="connected-apps-empty" style={{ padding: "30px 10px", textAlign: "center", color: T.inkFaint, fontSize: 13.5 }}>{apps ? "No apps yet." : "Loading…"}</div>
        : <div style={{ background: T.surface, borderRadius: 18, boxShadow: T.shadowCard, overflow: "hidden" }}>{apps.map((a, i) => <div key={a.clientId} data-testid="connected-app" style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 14px", borderTop: i ? `1px solid ${T.line}` : "none" }}>
          <GloobalToolsAppFace name={a.name} size={40} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 14, fontWeight: 800, overflowWrap: "anywhere" }}>{a.name}</span>
            <span style={{ display: "block", fontSize: 11.5, color: T.inkFaint, marginTop: 1, overflowWrap: "anywhere" }}>{a.home}{a.lastUsedAt ? ` · last used ${gloobalToolsDate(a.lastUsedAt)}` : ""}</span>
            <span style={{ display: "block", fontSize: 11.5, color: T.inkSoft, marginTop: 2 }}>Knows: {knows(a.scopes || [])}</span>
            {a.appId ? <GloobalAppIdText testid="connected-app-id" symbols={a.appId} style={{ fontSize: 12.5, letterSpacing: 1.2, color: T.ink, marginTop: 4 }} /> : null}
            <GloobalAppMessageSwitches app={a} onChange={(m) => setApps((list) => (list || []).map((x) => (x.clientId === a.clientId ? Object.assign({}, x, { messages: m }) : x)))} />
          </span>
          <button type="button" data-testid="connected-app-remove" onClick={() => remove(a.clientId)} style={{ flexShrink: 0, height: 34, padding: "0 12px", borderRadius: 11, border: `1px solid ${sure === a.clientId ? (T.danger || T.ink) : T.line}`, background: sure === a.clientId ? (T.danger || T.ink) : "none", color: sure === a.clientId ? "#fff" : T.ink, fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody, whiteSpace: "nowrap" }}>{sure === a.clientId ? "Tap to remove" : "Remove"}</button>
        </div>)}</div>}
    </GloobalToolsSheet> : null}
  </>;
}

// An app's two Helloo switches, in "Apps you signed in to".
function GloobalAppMessageSwitches({ app, onChange }) {
  const m = app.messages || { needed: false, offers: false };
  const [busy, setBusy] = useStateSw(false);
  const flip = async (k) => {
    const http = gloobalToolsHttp();
    if (!http || busy) return;
    setBusy(true);
    try { const r = await http.post(`/api/tools/inbox/${encodeURIComponent(app.clientId)}/settings`, { [k]: !m[k] }); if (onChange) onChange(r.settings); } catch (e) { /* stays as it was */ }
    setBusy(false);
  };
  const line = (k, label) => <span style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}><span style={{ flex: 1, minWidth: 0, fontSize: 12, color: T.inkSoft }}>{label}</span><GloobalToolsSwitch on={!!m[k]} label={label} testid={`connected-app-${k}`} onFlip={() => flip(k)} /></span>;
  return <span style={{ display: "block", marginTop: 4 }}>{line("needed", "Messages on Helloo")}{line("offers", "Offers, paid to read")}</span>;
}

// Build with GLOOBAL → an app → offers: sent to the people who allowed
// them, each paid to read it, approved with the PIN.
function GloobalOffersPanel({ app }) {
  const http = gloobalToolsHttp();
  const [data, setData] = useStateSw(null);
  const [form, setForm] = useStateSw(null);
  const [busy, setBusy] = useStateSw(false);
  const [err, setErr] = useStateSw("");
  const [note, setNote] = useStateSw("");
  const load = () => { if (http) http.get(`/api/tools/apps/${encodeURIComponent(app.clientId)}/offers`).then(setData).catch((e) => setErr(gloobalToolsMsg(e, ""))); };
  useEffectSw(load, [app.clientId]);
  const t = data && data.terms;
  // Both names of the money, as everywhere in GLOOBAL (the CEL lens).
  const lens = typeof useGeuLens === "function" ? useGeuLens() : null;
  const money = (v) => (t ? geuLensBarMoney(v, t.currency, lens, t.currency) : "");
  const send = async () => {
    setBusy(true); setErr(""); setNote("");
    try {
      const r = await http.post(`/api/tools/apps/${encodeURIComponent(app.clientId)}/offers`, { title: form.title, text: form.text, link: form.link, budget: Number(form.budget), pin: form.pin });
      setForm(null); setNote(`Sent to ${r.sentTo} ${r.sentTo === 1 ? "person" : "people"}. Each is paid ${money(r.offer.price)} when they read it.`); load();
    } catch (e) { setErr(gloobalToolsMsg(e, "Couldn't send the offer.")); setForm((f) => Object.assign({}, f, { pin: "" })); }
    setBusy(false);
  };
  const stop = async (o) => { try { await http.post(`/api/tools/apps/${encodeURIComponent(app.clientId)}/offers/${o.id}/stop`, {}); load(); } catch (e) { setErr(gloobalToolsMsg(e, "")); } };
  const set = (k) => (e) => setForm((f) => Object.assign({}, f, { [k]: e && e.target ? e.target.value : e }));
  return <div data-testid="tools-offers" style={{ marginTop: 10, paddingTop: 10, borderTop: `1px dashed ${T.line}` }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <SwOffer size={16} color={T.accent} />
      <span style={{ flex: 1, fontSize: 13, fontWeight: 800 }}>Offers on Helloo</span>
      {!form && t ? <button type="button" data-testid="tools-offer-new" onClick={() => { setForm({ title: "", text: "", link: "", budget: "", pin: "" }); setNote(""); setErr(""); }} style={{ height: 32, padding: "0 12px", borderRadius: 10, border: "none", background: T.accentSoft, color: T.accent, fontWeight: 800, fontSize: 12.5, cursor: "pointer", fontFamily: T.fontBody }}>Send an offer</button> : null}
    </div>
    {t ? <div data-testid="tools-offer-terms" style={{ fontSize: 12, color: T.inkSoft, marginTop: 6, lineHeight: 1.45 }}>{t.people} {t.people === 1 ? "person allows" : "people allow"} offers from this app. Each reader is paid {money(t.price)} from your GLOOBAL balance, only when they read it for {t.seconds} seconds.</div> : null}
    {note ? <div data-testid="tools-offer-note" style={{ fontSize: 12.5, color: T.accent, fontWeight: 700, marginTop: 8 }}>{note}</div> : null}
    {err ? <div data-testid="tools-offer-error" style={{ fontSize: 12.5, color: T.danger || T.ink, marginTop: 8 }}>{err}</div> : null}
    {form ? <div data-testid="tools-offer-form" style={{ marginTop: 10 }}>
      <GloobalToolsField label="Offer title"><input data-testid="tools-offer-title" value={form.title} onChange={set("title")} maxLength={80} placeholder="e.g. 20% off this week" style={gloobalToolsInput()} /></GloobalToolsField>
      <GloobalToolsField label="Details"><textarea data-testid="tools-offer-text" value={form.text} onChange={set("text")} rows={3} maxLength={1000} style={Object.assign(gloobalToolsInput(), { resize: "vertical" })} /></GloobalToolsField>
      <GloobalToolsField label="Link (optional)"><input data-testid="tools-offer-link" value={form.link} onChange={set("link")} placeholder="https://" inputMode="url" style={gloobalToolsInput()} /></GloobalToolsField>
      <GloobalToolsField label={`Budget (${t ? t.currency : ""}, at least ${t ? t.budgetMin : 10})`}><input data-testid="tools-offer-budget" value={form.budget} onChange={set("budget")} inputMode="decimal" placeholder={String(t ? t.budgetMin : 10)} style={gloobalToolsInput()} /></GloobalToolsField>
      {t && Number(form.budget) > 0 ? <div style={{ fontSize: 12, color: T.inkSoft, margin: "-4px 0 10px" }}>Reaches up to {Math.min(t.people, Math.floor(Number(form.budget) / t.price))} of the {t.people} who allow offers. Only what readers are paid is taken.</div> : null}
      <GloobalToolsField label="Approve with your PIN">{typeof GloobalPinField === "function" ? <GloobalPinField testid="tools-offer-pin" value={form.pin} onChange={set("pin")} title="Approve this offer with your PIN" /> : null}</GloobalToolsField>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" data-testid="tools-offer-send" onClick={send} disabled={busy || !form.title.trim() || !(Number(form.budget) > 0) || String(form.pin).length < 6} style={{ flex: 1, height: 46, borderRadius: 14, border: "none", background: T.gradButton || T.accent, color: "#fff", fontWeight: 800, fontSize: 14.5, cursor: "pointer", opacity: busy || !form.title.trim() || !(Number(form.budget) > 0) || String(form.pin).length < 6 ? 0.55 : 1, fontFamily: T.fontBody }}>{busy ? "Sending…" : "Send offer"}</button>
        <button type="button" onClick={() => { setForm(null); setErr(""); }} style={{ height: 46, padding: "0 16px", borderRadius: 14, border: `1px solid ${T.line}`, background: "none", color: T.ink, fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: T.fontBody }}>Cancel</button>
      </div>
    </div> : null}
    {data && data.offers && data.offers.length ? <div style={{ marginTop: 10 }}>{data.offers.map((o) => <div key={o.id} data-testid="tools-offer-row" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderTop: `1px solid ${T.line}` }}>
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 13, fontWeight: 700, overflowWrap: "anywhere" }}>{o.title}</span><span style={{ display: "block", fontSize: 11.5, color: T.inkFaint }}>{o.readers} of {o.sentTo} read · {money(o.spent)} of {money(o.budget)} paid · {o.status === "active" ? "running" : "ended"}</span></span>
      {o.status === "active" ? <button type="button" onClick={() => stop(o)} style={{ height: 30, padding: "0 10px", borderRadius: 9, border: `1px solid ${T.line}`, background: "none", color: T.ink, fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: T.fontBody }}>Stop</button> : null}
    </div>)}</div> : null}
  </div>;
}

// ── Security: Build with GLOOBAL ────────────────────────────────────────
function GloobalToolsCopy({ value, testid }) {
  const [done, setDone] = useStateSw(false);
  const copy = () => { try { navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }).catch(() => {}); } catch (e) { /* no clipboard */ } };
  return <button type="button" data-testid={testid} onClick={copy} aria-label="Copy" style={{ flexShrink: 0, width: 34, height: 34, borderRadius: 10, border: `1px solid ${T.line}`, background: T.surface, color: done ? T.accent : T.inkSoft, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>{done ? <SwCheck size={16} /> : <SwCopy size={15} />}</button>;
}
function GloobalToolsField({ label, children }) {
  return <label style={{ display: "block", marginBottom: 12 }}><span style={{ display: "block", fontSize: 12, fontWeight: 800, color: T.inkSoft, marginBottom: 5 }}>{label}</span>{children}</label>;
}
var gloobalToolsInput = () => ({ width: "100%", boxSizing: "border-box", minHeight: 44, borderRadius: 12, border: `1px solid ${T.line}`, background: T.surface, color: T.ink, padding: "10px 12px", fontSize: 14, fontFamily: T.fontBody, outline: "none" });

function GloobalBuildRow() {
  const [open, setOpen] = useStateSw(false);
  const [apps, setApps] = useStateSw(null);
  const [form, setForm] = useStateSw(null);   // the new-app form, or null
  const [made, setMade] = useStateSw(null);   // { app, clientSecret } just made / renewed
  const [busy, setBusy] = useStateSw(false);
  const [err, setErr] = useStateSw("");
  const http = gloobalToolsHttp();
  const load = () => { if (http) http.get("/api/tools/apps").then((r) => setApps(r.apps || [])).catch((e) => { setApps([]); setErr(gloobalToolsMsg(e, "")); }); };
  const conf = typeof gloobalApiUrl === "function" ? gloobalApiUrl("/.well-known/openid-configuration") : "/.well-known/openid-configuration";
  const msgsUrl = typeof gloobalApiUrl === "function" ? gloobalApiUrl("/api/tools/v1/messages") : "/api/tools/v1/messages";
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const r = await http.post("/api/tools/apps", { name: form.name, about: form.about, homeUrl: form.homeUrl, redirectUris: form.redirectUris, publicClient: !!form.publicClient });
      setMade(r); setForm(null); load();
    } catch (e) { setErr(gloobalToolsMsg(e, "Couldn't make the app. Try again.")); }
    setBusy(false);
  };
  const renew = async (app) => {
    setErr("");
    try { const r = await http.post(`/api/tools/apps/${encodeURIComponent(app.clientId)}/secret`, {}); setMade({ app, clientSecret: r.clientSecret, renewed: true }); } catch (e) { setErr(gloobalToolsMsg(e, "Couldn't renew the secret.")); }
  };
  const set = (k) => (e) => setForm((f) => Object.assign({}, f, { [k]: e && e.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e }));
  const mono = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12.5, overflowWrap: "anywhere", flex: 1, minWidth: 0 };
  return <>
    <GloobalSecurityRowShell testid="security-build" icon={<SwCode size={17} />} title="Build with GLOOBAL" line="Add Sign in with GLOOBAL to your own app: no passwords, real people only." onClick={() => { setOpen(true); load(); }} />
    {open ? <GloobalToolsSheet title="Build with GLOOBAL" onClose={() => { setOpen(false); setForm(null); setMade(null); setErr(""); }} testid="tools-build">
      <div style={{ fontSize: 12.5, color: T.inkSoft, lineHeight: 1.5, margin: "4px 2px 14px" }}>Your app gets a "Sign in with GLOOBAL" button. People confirm with fingerprint or face, and your app learns they're a real person, with a private ID for your app alone. It's free, and it uses the same open standard as Sign in with Google (OpenID Connect).</div>
      {err ? <div data-testid="tools-build-error" style={{ fontSize: 12.5, color: T.danger || T.ink, marginBottom: 10, lineHeight: 1.45 }}>{err}</div> : null}
      {made ? <div data-testid="tools-build-made" style={{ background: T.surface, borderRadius: 18, boxShadow: T.shadowCard, padding: 16, marginBottom: 14 }}>
        <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 8 }}>{made.renewed ? "New secret for " : ""}{made.app.name}{made.renewed ? "" : " is ready"}</div>
        <div style={{ fontSize: 11.5, fontWeight: 800, color: T.inkFaint, marginTop: 6 }}>Client ID</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}><span data-testid="tools-build-client-id" style={mono}>{made.app.clientId}</span><GloobalToolsCopy value={made.app.clientId} /></div>
        {made.clientSecret ? <>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: T.inkFaint, marginTop: 10 }}>Client secret</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}><span data-testid="tools-build-secret" style={mono}>{made.clientSecret}</span><GloobalToolsCopy value={made.clientSecret} /></div>
          <div style={{ fontSize: 12, color: T.inkSoft, marginTop: 8, lineHeight: 1.45 }}>Copy it now and keep it on your server only. GLOOBAL keeps just a fingerprint of it, so it can't be shown again. Lost it? Renew it.</div>
        </> : <div style={{ fontSize: 12, color: T.inkSoft, marginTop: 8, lineHeight: 1.45 }}>A page-only app has no secret: it proves itself with PKCE on every sign-in.</div>}
        <button type="button" onClick={() => setMade(null)} style={{ marginTop: 12, height: 38, padding: "0 16px", borderRadius: 12, border: `1px solid ${T.line}`, background: "none", color: T.ink, fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: T.fontBody }}>Done</button>
      </div> : null}
      {form ? <div data-testid="tools-build-form" style={{ background: T.surface, borderRadius: 18, boxShadow: T.shadowCard, padding: 16, marginBottom: 14 }}>
        <GloobalToolsField label="App name"><input data-testid="tools-build-name" value={form.name} onChange={set("name")} maxLength={40} placeholder="e.g. Daily Quiz" style={gloobalToolsInput()} /></GloobalToolsField>
        <GloobalToolsField label="What it does (shown to people)"><input data-testid="tools-build-about" value={form.about} onChange={set("about")} maxLength={200} placeholder="One line" style={gloobalToolsInput()} /></GloobalToolsField>
        <GloobalToolsField label="Website"><input data-testid="tools-build-home" value={form.homeUrl} onChange={set("homeUrl")} placeholder="https://" inputMode="url" style={gloobalToolsInput()} /></GloobalToolsField>
        <GloobalToolsField label="Return addresses (one per line)"><textarea data-testid="tools-build-redirects" value={form.redirectUris} onChange={set("redirectUris")} rows={3} placeholder={"https://yourapp.com/auth/callback"} style={Object.assign(gloobalToolsInput(), { resize: "vertical" })} /></GloobalToolsField>
        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 13, lineHeight: 1.4, margin: "2px 0 14px", cursor: "pointer" }}><input data-testid="tools-build-public" type="checkbox" checked={!!form.publicClient} onChange={set("publicClient")} style={{ marginTop: 2 }} /><span>My app is a web page only, with no server of its own (no secret, PKCE only)</span></label>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" data-testid="tools-build-save" onClick={save} disabled={busy} style={{ flex: 1, height: 46, borderRadius: 14, border: "none", background: T.gradButton || T.accent, color: "#fff", fontWeight: 800, fontSize: 14.5, cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1, fontFamily: T.fontBody }}>{busy ? "Making…" : "Make app"}</button>
          <button type="button" onClick={() => { setForm(null); setErr(""); }} style={{ height: 46, padding: "0 16px", borderRadius: 14, border: `1px solid ${T.line}`, background: "none", color: T.ink, fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: T.fontBody }}>Cancel</button>
        </div>
      </div> : <button type="button" data-testid="tools-build-new" onClick={() => { setForm({ name: "", about: "", homeUrl: "", redirectUris: "", publicClient: false }); setMade(null); setErr(""); }} style={{ width: "100%", height: 48, borderRadius: 16, border: `1.5px dashed ${T.line}`, background: "none", color: T.accent, fontWeight: 800, fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, cursor: "pointer", marginBottom: 14, fontFamily: T.fontBody }}><SwPlus size={17} />New app</button>}
      {apps && apps.length ? <div style={{ background: T.surface, borderRadius: 18, boxShadow: T.shadowCard, overflow: "hidden", marginBottom: 14 }}>{apps.map((a, i) => <div key={a.clientId} data-testid="tools-build-app" style={{ padding: "13px 14px", borderTop: i ? `1px solid ${T.line}` : "none" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <GloobalToolsAppFace name={a.name} size={36} />
          <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 14, fontWeight: 800 }}>{a.name}{a.status === "off" ? " (off)" : ""}</span><span style={{ display: "block", ...mono, fontSize: 11.5, color: T.inkFaint }}>{a.clientId}</span></span>
          <GloobalToolsCopy value={a.clientId} />
        </div>
        <div style={{ fontSize: 11.5, color: T.inkSoft, marginTop: 8, lineHeight: 1.45, overflowWrap: "anywhere" }}>Returns to: {(a.redirectUris || []).join(", ")}</div>
        {!a.publicClient ? <GloobalOffersPanel app={a} /> : null}
        {!a.publicClient ? <button type="button" onClick={() => renew(a)} style={{ marginTop: 8, height: 32, padding: "0 12px", borderRadius: 10, border: `1px solid ${T.line}`, background: "none", color: T.ink, fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: T.fontBody }}>Renew secret</button> : null}
      </div>)}</div> : null}
      <div style={{ background: T.surfaceSunk || T.surface, borderRadius: 16, padding: 14 }}>
        <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 6 }}>For your developer</div>
        <div style={{ fontSize: 12, color: T.inkSoft, lineHeight: 1.5 }}>Any OpenID Connect library works. Point it at this address, use the client ID above, scopes "openid" (plus "profile" for the name), and PKCE (S256):</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}><span data-testid="tools-build-conf" style={mono}>{conf}</span><GloobalToolsCopy value={conf} /></div>
        <div style={{ fontSize: 12, color: T.inkSoft, lineHeight: 1.5, marginTop: 10 }}>To message people on Helloo (only those who allowed it), your server sends POST with your client ID and secret, and "to" set to the person's ID in your app:</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}><span data-testid="tools-build-messages" style={mono}>{msgsUrl}</span><GloobalToolsCopy value={msgsUrl} /></div>
      </div>
    </GloobalToolsSheet> : null}
  </>;
}
