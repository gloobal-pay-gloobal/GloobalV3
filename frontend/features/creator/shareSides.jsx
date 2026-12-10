// features/creator/shareSides.jsx — Creator Share for each side (Update 84).
//
// One feature, one name — Creator Share — with two settings:
//
//   Hooman side   paid by GLOOBAL ID, mobile number or personal QR (friends,
//                 family, splitting dinner). Most people keep this at 0%.
//   Creator side  paid at the creator name or creator QR (the shop).
//
// Same 0%–7% range on both. The server stores the creator side in
// cashbackRate (Bazaar reads it) and the hooman side in hoomanShareRate.
//
// No hooks here — the Dashboard owns the state; these only draw it.

const SHARE_SIDES = [
  { key: "hooman", label: "Hooman side", hint: "When someone pays you by GLOOBAL ID, number or personal QR." },
  { key: "creator", label: "Creator side", hint: "When someone pays your shop at its creator name." }
];

function shareSidePct(rate) {
  const n = Number(rate);
  return `${(Number.isFinite(n) ? n : 0).toFixed(2)}%`;
}

function shareSideLabel(side) {
  return side === "creator" ? "Creator side" : "Hooman side";
}

// The two settings, side by side. `rates` is { hooman, creator } in percent.
function ShareSideTabs({ side, rates, onPick }) {
  const current = SHARE_SIDES.find((s) => s.key === side) || SHARE_SIDES[0];
  return <div data-testid="share-sides">
    <div role="tablist" aria-label="Creator Share sides" style={{ display: "flex", gap: 8, padding: 4, borderRadius: 14, background: T.surface, boxShadow: T.shadowCard }}>
      {SHARE_SIDES.map((s) => {
        const on = s.key === current.key;
        return <button
          key={s.key}
          role="tab"
          aria-selected={on}
          data-share-side={s.key}
          onClick={() => onPick && onPick(s.key)}
          className="v2-tap"
          style={{ flex: 1, border: "none", borderRadius: 11, padding: "10px 6px", cursor: "pointer", background: on ? T.accent : "transparent", color: on ? "#fff" : T.inkSoft, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 800 }}>{s.label}</span>
          <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.85, fontVariantNumeric: "tabular-nums" }}>{shareSidePct(rates && rates[s.key])}</span>
        </button>;
      })}
    </div>
    <div style={{ fontSize: 11.5, fontWeight: 600, color: T.inkFaint, textAlign: "center", marginTop: 8, lineHeight: 1.4 }}>{current.hint}</div>
  </div>;
}

// The one-time note, for accounts from before the split: their personal
// side still carries the share they set for everyone. One tap sets it to 0%.
function HoomanShareNotice({ ratePct, busy, onZero, onLater }) {
  return <div data-testid="hooman-share-notice" role="note" style={{ borderRadius: T.radiusLg, background: T.surface, boxShadow: T.shadowCard, padding: "14px 16px", borderLeft: `4px solid ${T.accent}` }}>
    <div style={{ fontSize: 13.5, fontWeight: 800, color: T.ink }}>Your personal side now has its own share</div>
    <div style={{ fontSize: 12.5, fontWeight: 600, color: T.inkSoft, marginTop: 4, lineHeight: 1.45 }}>
      Payments from friends still give back {shareSidePct(ratePct)}. Set it to 0% for payments from friends? Your shop keeps its own Creator Share.
    </div>
    <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
      <button
        onClick={onZero}
        disabled={busy}
        className="v2-tap"
        style={{ flex: 1, border: "none", borderRadius: 11, padding: "11px 0", fontSize: 13, fontWeight: 800, color: "#fff", background: T.gradButton, cursor: busy ? "default" : "pointer", opacity: busy ? 0.65 : 1 }}
      >{busy ? "Saving…" : "Set personal to 0%"}</button>
      <button
        onClick={onLater}
        disabled={busy}
        className="v2-tap"
        style={{ flex: "0 0 auto", border: `1px solid ${T.line}`, borderRadius: 11, padding: "11px 14px", fontSize: 13, fontWeight: 800, color: T.inkSoft, background: T.bg, cursor: "pointer" }}
      >Keep it</button>
    </div>
  </div>;
}
