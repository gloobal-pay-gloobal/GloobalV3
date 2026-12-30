// frontend/features/identity/passkeyRow.jsx
//
// Profile → Security: whether fingerprint / Face ID is on for this account,
// and a way to take it off (audit S2, 3 Dec 2026). Before this there was no
// way to remove one, so a passkey added by somebody else who had got into
// the account could never be taken away. Removing needs the PIN, typed on
// GLOOBAL's own PIN screen; payments that were confirmed with the phone go
// back to the PIN.
import { useState as useStatePk, useEffect as useEffectPk } from "react";

function gloobalPasskeyDate(at) {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function GloobalPasskeyRow({ symbolId, onRemoved }) {
  // null while asking; { has, addedAt } once known; { unknown: true } if the
  // server could not be asked — then the row says so and offers nothing.
  const [status, setStatus] = useStatePk(null);
  const [asking, setAsking] = useStatePk(false);
  const [pin, setPin] = useStatePk("");
  const [busy, setBusy] = useStatePk(false);
  const [error, setError] = useStatePk("");
  const [note, setNote] = useStatePk("");
  useEffectPk(() => {
    let live = true;
    if (!symbolId) { setStatus({ unknown: true }); return undefined; }
    GloobalApi.passkeyStatus(symbolId)
      .then((r) => { if (live) setStatus({ has: Boolean(r && r.hasPasskey), addedAt: r && r.passkeys && r.passkeys[0] ? r.passkeys[0].addedAt : null }); })
      .catch(() => { if (live) setStatus({ unknown: true }); });
    return () => { live = false; };
  }, [symbolId]);
  const close = () => { setAsking(false); setPin(""); setError(""); setBusy(false); };
  // Turning it on from here (30 Dec 2026): Helloo signs in with this
  // fingerprint / face alone, and sends people here to turn it on.
  const [turning, setTurning] = useStatePk(false);
  const turnOn = async () => {
    if (turning) return;
    setTurning(true);
    setNote("");
    const r = typeof gloobalEnrolBiometric === "function" ? await gloobalEnrolBiometric(symbolId) : { ok: false, reason: "Try again." };
    setTurning(false);
    if (r && r.ok) { setStatus({ has: true, addedAt: new Date().toISOString() }); setNote("On. Helloo can now sign you in with your fingerprint or face."); return; }
    setNote((r && r.reason) || "It didn't turn on. Try again.");
  };
  const requestClose = useBackClose(asking, close);
  const submit = async () => {
    if (pin.length !== 6 || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await GloobalApi.passkeyRemove(symbolId, pin);
      gloobalSessionMarkBiometricEnrolled(false);
      setStatus({ has: false, addedAt: null });
      setNote("Removed. Payments that used fingerprint / Face ID now ask for your PIN.");
      close();
      if (onRemoved) onRemoved(r || {});
    } catch (err) {
      setError(gloobalApiIsUnreachable(err) ? "Couldn't reach the server. Try again." : (err && err.message) || "That didn't work. Try again.");
      setPin("");
      setBusy(false);
    }
  };
  const has = Boolean(status && status.has);
  const line = !status
    ? "Checking…"
    : status.unknown
      ? "Couldn't check right now."
      : has
        ? `On for this account${gloobalPasskeyDate(status.addedAt) ? ` · added ${gloobalPasskeyDate(status.addedAt)}` : ""}`
        : "Off. Turn it on to sign in to Helloo with your fingerprint or face.";
  return <div data-testid="security-passkey" style={{ padding: "15px 18px", borderTop: `1px solid ${T.line}` }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <span style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: T.ink }}>Fingerprint / Face ID</div>
        <div data-testid="security-passkey-line" style={{ fontSize: 11.5, color: T.inkFaint, marginTop: 1, lineHeight: 1.4 }}>{line}</div>
      </span>
      {has ? <button
        type="button"
        data-testid="security-passkey-remove"
        onClick={() => { setNote(""); setAsking(true); }}
        className="v2-tap"
        style={{ flexShrink: 0, height: 34, padding: "0 14px", borderRadius: 12, border: `1.5px solid ${T.line}`, background: T.surface, color: T.ink, fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody }}
      >Remove</button> : status && !status.unknown ? <button
        type="button"
        data-testid="security-passkey-on"
        onClick={turnOn}
        disabled={turning}
        className="v2-tap"
        style={{ flexShrink: 0, height: 34, padding: "0 14px", borderRadius: 12, border: "none", background: T.accent, color: "#fff", fontSize: 12.5, fontWeight: 800, cursor: turning ? "default" : "pointer", opacity: turning ? 0.7 : 1, fontFamily: T.fontBody }}
      >{turning ? "Turning on…" : "Turn on"}</button> : null}
    </div>
    {note ? <div data-testid="security-passkey-note" style={{ fontSize: 11.5, fontWeight: 600, color: T.inkSoft, marginTop: 8, lineHeight: 1.45 }}>{note}</div> : null}
    {has ? <div style={{ fontSize: 11, fontWeight: 600, color: T.inkFaint, marginTop: 8, lineHeight: 1.45 }}>If you didn't turn this on yourself, remove it and change your PIN.</div> : null}
    {asking ? <div
      data-testid="security-passkey-pin"
      role="dialog"
      aria-modal="true"
      aria-label="Remove fingerprint / Face ID"
      style={{ position: "fixed", inset: 0, zIndex: 620, background: T.bg, display: "flex", flexDirection: "column", fontFamily: T.fontBody, padding: "calc(14px + env(safe-area-inset-top, 0px)) 18px calc(22px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box", overflowY: "auto" }}
    ><GloobalPinPanel title="Remove fingerprint / Face ID" note="Enter your PIN to take it off this account." length={6} value={pin} onChange={(v) => { setError(""); setPin(v); }} onSubmit={submit} onBack={requestClose} backLabel="Cancel" busy={busy} error={error} /></div> : null}
  </div>;
}

// Profile → Security: sign out of every other phone and browser (audit C6).
// Signing out on one phone used to leave the account signed in everywhere
// else, Helloo included, for up to seven days. This phone stays signed in.
function GloobalSignOutOthersRow({ symbolId, onDone }) {
  const [sure, setSure] = useStatePk(false);
  const [busy, setBusy] = useStatePk(false);
  const [note, setNote] = useStatePk("");
  const go = async () => {
    if (busy) return;
    setBusy(true);
    setNote("");
    try {
      await GloobalApi.signOutOthers(symbolId);
      setNote("Done. Every other phone and browser has to sign in again, Helloo too.");
      setSure(false);
      if (onDone) onDone();
    } catch (err) {
      setNote(gloobalApiIsUnreachable(err) ? "Couldn't reach the server. Try again." : (err && err.message) || "That didn't work. Try again.");
    }
    setBusy(false);
  };
  const btn = (label, onClick, primary, testId) => <button type="button" data-testid={testId} onClick={onClick} disabled={busy} className="v2-tap" style={{ flexShrink: 0, height: 34, padding: "0 14px", borderRadius: 12, border: primary ? "none" : `1.5px solid ${T.line}`, background: primary ? T.ink : T.surface, color: primary ? T.surface : T.ink, fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody }}>{label}</button>;
  return <div data-testid="security-signout-others" style={{ padding: "15px 18px", borderTop: `1px solid ${T.line}` }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <span style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: T.ink }}>Other phones and browsers</div>
        <div style={{ fontSize: 11.5, color: T.inkFaint, marginTop: 1, lineHeight: 1.4 }}>{sure ? "Sign out everywhere except this phone?" : "Sign them out. This phone stays signed in."}</div>
      </span>
      {sure ? null : btn("Sign out", () => { setNote(""); setSure(true); }, false, "security-signout-others-open")}
    </div>
    {sure ? <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>{btn("Cancel", () => setSure(false), false, "security-signout-cancel")}{btn(busy ? "…" : "Sign out the others", go, true, "security-signout-confirm")}</div> : null}
    {note ? <div data-testid="security-signout-note" style={{ fontSize: 11.5, fontWeight: 600, color: T.inkSoft, marginTop: 8, lineHeight: 1.45 }}>{note}</div> : null}
  </div>;
}
