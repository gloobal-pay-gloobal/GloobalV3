// src/features/assets/AddedAssets.jsx
//
// Add to Assets: a person adds their own money to My Assets and takes it out
// whenever they like (server lib/addedAssets.js). While it is there it earns a
// share of each day's PayLater fees, like Creator Share seeds, and counts 1:1
// toward the PayLater limit.
//
// ── OFF UNTIL THE SERVER SAYS SO ────────────────────────────────────────
// The server answers `enabled: false` until the partner bank is connected
// (ADD_TO_ASSETS=on). Then nothing here shows at all — unless the person has
// money added, in which case "Take out" still shows, so switching it off never
// traps anybody's money.
//
// What it earned is shown as what the pool REALLY paid over the closed days,
// never as a rate to expect. Bank interest is shown only once the bank
// reports it.
import { useState as useState118, useEffect as useEffect118, useRef as useRef115 } from "react";
import { Plus as PlusAddAst, Minus as MinusAddAst, Building2 as BuildingAddAst, Wallet as WalletAddAst, Info as InfoAddAst, Check as CheckAddAst, Landmark as LandmarkAddAst } from "lucide-react";

function useAddedAssets(symbolId) {
  const [view, setView] = useState118(null);
  const alive = useRef115(true);
  useEffect118(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = async () => {
    if (typeof GloobalApi === "undefined" || !GloobalApi.getAddedAssets) return;
    const v = await GloobalApi.getAddedAssets();
    if (alive.current && v) setView(v);
  };
  useEffect118(() => { if (symbolId) load(); }, [symbolId]);
  return { view, setView, load, alive };
}

// Whether any of it belongs on the screen.
function addedAssetsShown(view) {
  return Boolean(view && (view.enabled || (Number(view.added) || 0) > 0));
}

function addedAssetsPoolLine(view) {
  if (!view || !view.pool || !(view.pool.days > 0)) return null;
  const pct = (Number(view.pool.paid) || 0) * 100;
  return `Pool paid last ${view.pool.days} ${view.pool.days === 1 ? "day" : "days"}: ${pct.toFixed(pct > 0 && pct < 0.1 ? 3 : 2)}%`;
}

function AddedAssetsActions({ view, onAdd, onTakeOut }) {
  if (!addedAssetsShown(view)) return null;
  const added = Number(view.added) || 0;
  const btn = (primary) => ({ flex: 1, minHeight: 48, borderRadius: T.radiusMd, border: primary ? `1.5px solid ${T.accent}` : `1px solid ${T.line}`, background: T.surface, color: primary ? T.accent : T.ink, fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, cursor: "pointer", fontFamily: "inherit" });
  return <><div style={{ display: "flex", gap: 10 }}>{view.enabled && <button type="button" data-testid="assets-add-money" onClick={onAdd} className="v2-tap" style={btn(true)}><PlusAddAst size={17} />Add money</button>}{added > 0 && <button type="button" data-testid="assets-take-out" onClick={onTakeOut} className="v2-tap" style={btn(false)}><MinusAddAst size={17} />Take out</button>}</div>{view.enabled && added === 0 && <div data-testid="assets-add-hint" style={{ display: "flex", gap: 10, alignItems: "flex-start", borderRadius: T.radiusMd, background: T.accentSoft, padding: "12px 14px" }}><InfoAddAst size={16} color={T.accent} style={{ flexShrink: 0, marginTop: 1 }} /><span style={{ fontSize: 12, fontWeight: 600, color: T.inkSoft, lineHeight: 1.45 }}>Add your own money to My Assets. It earns from the same PayLater pool as your Creator Shares, and you can take it out any time.</span></div>}</>;
}

function AddedAssetsSplit({ view, seedAssets, ccyCode, lens }) {
  const added = Number(view && view.added) || 0;
  if (!(added > 0)) return null;
  return <div data-testid="assets-split" style={{ display: "flex", gap: 8, marginTop: 10 }}>{[["From Creator Shares", seedAssets], ["Added by you", added]].map(([l, v]) => <div key={l} style={{ flex: 1, minWidth: 0, borderRadius: 12, background: "rgba(255,255,255,0.14)", padding: "8px 10px" }}><div style={{ fontSize: 10, fontWeight: 700, color: "rgba(255,255,255,0.75)" }}>{l}</div><div style={{ fontSize: 13, fontWeight: 800, color: "#fff", whiteSpace: "nowrap", overflow: "hidden" }}><GeuFigure amount={v} currency={ccyCode} lens={lens} size={13} /></div></div>)}</div>;
}

function AddedAssetsSection({ view, ccyCode, lens }) {
  const added = Number(view && view.added) || 0;
  if (!(added > 0)) return null;
  const held = view.bankName ? `Held at ${view.bankName}` : "Set aside for you, never lent";
  const backing = Math.max(0, added - (Number(view.withdrawable) || 0));
  const row = (label, value, testid) => <div style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "9px 0", borderTop: `1px solid ${T.line}` }}><span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: T.inkSoft }}>{label}</span><span data-testid={testid} style={{ flexShrink: 0, fontSize: 12.5, fontWeight: 800, color: T.ink, whiteSpace: "nowrap" }}>{value}</span></div>;
  return <div><div style={{ fontSize: 11, fontWeight: 800, color: T.inkSoft, textTransform: "uppercase", letterSpacing: 0.4, margin: "2px 2px 8px" }}>Added by you</div><div data-testid="assets-added-section" style={{ borderRadius: T.radiusLg, background: T.surface, boxShadow: T.shadowCard, padding: "12px 16px 4px" }}><div style={{ display: "flex", alignItems: "center", gap: 12, paddingBottom: 10 }}><span style={{ width: 32, height: 32, borderRadius: "50%", background: T.accentSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><WalletAddAst size={15} color={T.accent} /></span><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 15, fontWeight: 800, color: T.ink, whiteSpace: "nowrap", overflow: "hidden" }}><GeuFigure amount={added} currency={ccyCode} lens={lens} size={15} /></span><span style={{ display: "block", fontSize: 11, fontWeight: 600, color: T.inkFaint, marginTop: 1 }}>{held} · take out any time</span></span></div>{row("Earned from the PayLater pool", <GeuFigure amount={Number(view.earnedFromPool) || 0} currency={ccyCode} lens={lens} size={12.5} />, "assets-added-earned")}{row("Bank interest", view.bankInterest != null ? <GeuFigure amount={view.bankInterest} currency={ccyCode} lens={lens} size={12.5} /> : "Once the bank is connected", "assets-added-interest")}{backing > 0 && row("Backing your PayLater now", <GeuFigure amount={backing} currency={ccyCode} lens={lens} size={12.5} />, "assets-added-backing")}</div></div>;
}

function AddedAssetsSheet({ mode, view, ccyCode, lens, onClose, onDone }) {
  const isAdd = mode === "add";
  const added = Number(view.added) || 0;
  const free = Number(view.withdrawable) || 0;
  const [amount, setAmount] = useState118(isAdd ? "" : String(free || ""));
  const [from, setFrom] = useState118("gbank");
  const [pinOpen, setPinOpen] = useState118(false);
  const [busy, setBusy] = useState118(false);
  const [error, setError] = useState118(null);
  useBackClose(!pinOpen, onClose);
  const amt = Math.max(0, Number(amount) || 0);
  const ok = amt > 0 && (isAdd ? from === "gbank" : amt <= free + 1e-9);
  const limitAfter = (Number(view.limit) || 0) + (view.countsForLimit ? (isAdd ? amt : -Math.min(amt, added)) : 0);
  const chips = isAdd ? [1000, 5000, 10000] : [free / 4, free / 2, free].map((v) => Math.floor(v * 100) / 100);
  const submit = async (pin) => {
    setPinOpen(false); setBusy(true); setError(null);
    const r = await GloobalApi.addedAssetsMove(isAdd ? "add" : "take-out", { amount: amt, pin, idempotencyKey: generateRequestId() });
    setBusy(false);
    if (r && r.ok) { onDone(r, mode); } else setError((r && r.message) || "Could not do that just now. Nothing was moved.");
  };
  const opt = (key, Icon, title, sub, disabled) => <button key={key} type="button" disabled={disabled} data-testid={`assets-added-from-${key}`} onClick={() => setFrom(key)} className="v2-tap" style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 14, border: `1.5px solid ${from === key ? T.accent : T.line}`, background: T.surface, cursor: disabled ? "default" : "pointer", textAlign: "left", fontFamily: "inherit", opacity: disabled ? 0.6 : 1 }}><span style={{ width: 36, height: 36, borderRadius: 12, background: T.accentSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon size={17} color={T.accent} /></span><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 13.5, fontWeight: 800, color: T.ink }}>{title}</span><span style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: T.inkSoft, marginTop: 2 }}>{sub}</span></span><span style={{ width: 20, height: 20, borderRadius: "50%", flexShrink: 0, border: from === key ? `6px solid ${T.accent}` : `2px solid ${T.line}` }} /></button>;
  const line = (t) => <div style={{ display: "flex", gap: 8, fontSize: 12, fontWeight: 600, color: T.inkSoft, lineHeight: 1.45 }}><CheckAddAst size={14} color={T.positive} style={{ flexShrink: 0, marginTop: 2 }} /><span>{t}</span></div>;
  const money = (v, size = 12) => <GeuFigure amount={v} currency={ccyCode} lens={lens} size={size} />;
  return <div role="dialog" aria-modal="true" aria-label={isAdd ? "Add money to My Assets" : "Take out of My Assets"} style={{ position: "fixed", inset: 0, zIndex: 320, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}><div onClick={onClose} style={{ position: "absolute", inset: 0, background: `rgba(${T.inkRgb},0.45)` }} /><div data-testid="assets-added-sheet" style={{ position: "relative", background: T.bg, borderRadius: "26px 26px 0 0", padding: "10px 18px calc(18px + env(safe-area-inset-bottom, 0px))", maxHeight: "92vh", overflowY: "auto", boxShadow: `0 -12px 40px rgba(${T.inkRgb},0.25)` }}><div style={{ width: 40, height: 4, borderRadius: 99, background: T.line, margin: "0 auto 14px" }} /><div style={{ fontSize: 18, fontWeight: 800, color: T.ink, fontFamily: T.fontDisplay }}>{isAdd ? "Add money to My Assets" : "Take out of My Assets"}</div><div style={{ marginTop: 12, borderRadius: 18, background: T.gradButton, color: "#fff", padding: "14px 16px" }}><div style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(255,255,255,0.8)" }}>{isAdd ? "Amount to add" : "Amount to take out"}</div><input data-testid="assets-added-amount" readOnly inputMode="none" data-amount-pad="2" data-amount-label={isAdd ? "Amount to add" : "Amount to take out"} aria-label={isAdd ? "Amount to add" : "Amount to take out"} value={amount} placeholder="0" onChange={(e) => setAmount(String(e.target.value || "").replace(/[^0-9.]/g, ""))} style={{ width: "100%", marginTop: 4, border: "none", outline: "none", background: "transparent", color: "#fff", fontSize: 26, fontWeight: 800, fontFamily: T.fontDisplay, padding: 0 }} />{!isAdd && <div style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(255,255,255,0.85)", marginTop: 2 }}>You can take out up to {money(free, 11.5)}. Your Creator Shares stay.</div>}</div><div style={{ display: "flex", gap: 8, marginTop: 10 }}>{chips.map((v, i) => <button key={i} type="button" disabled={!(v > 0)} onClick={() => setAmount(String(v))} className="v2-tap" style={{ flex: 1, minWidth: 0, minHeight: 38, borderRadius: 999, border: `1.5px solid ${amt === v ? T.accent : T.line}`, background: T.surface, color: amt === v ? T.accent : T.inkSoft, fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit", overflow: "hidden", whiteSpace: "nowrap" }}>{!isAdd && i === 2 ? "All" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</button>)}</div><div style={{ fontSize: 11, fontWeight: 800, color: T.inkSoft, textTransform: "uppercase", letterSpacing: 0.4, margin: "16px 2px 8px" }}>{isAdd ? "From" : "To"}</div><div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{opt("gbank", LandmarkAddAst, <span><GloobalWordmark /> Bank</span>, "Your bank balance")}{isAdd && opt("local", BuildingAddAst, "Local Banks", "Add it to GLOOBAL Bank first, then here", true)}</div><div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>{isAdd ? <>{view.poolShare && line("Earns from the same PayLater pool as your Creator Shares")}{line("Shown as what the pool really paid, never a promised rate")}{line("Take it out any time, all or part")}{view.countsForLimit && line(<>Your PayLater limit becomes {money(limitAfter)} (1:1)</>)}</> : <>{line(<>Goes back to your <GloobalWordmark /> Bank balance now</>)}{line("What it already earned stays in My Assets")}{view.countsForLimit && line(<>Your PayLater limit becomes {money(Math.max(0, limitAfter))}</>)}</>}</div>{error && <div data-testid="assets-added-error" role="alert" style={{ marginTop: 14, borderRadius: 12, background: "rgba(220,38,38,0.08)", color: "#B91C1C", padding: "10px 12px", fontSize: 12.5, fontWeight: 700, lineHeight: 1.4 }}>{error}</div>}<div style={{ display: "flex", gap: 10, marginTop: 18 }}><button type="button" onClick={onClose} className="v2-tap" style={{ flex: 1, minHeight: 50, borderRadius: 999, border: `1px solid ${T.line}`, background: T.surface, color: T.inkSoft, fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Not now</button><button type="button" data-testid="assets-added-confirm" disabled={!ok || busy} onClick={() => setPinOpen(true)} className="v2-tap" style={{ flex: 1.4, minHeight: 50, borderRadius: 999, border: "none", background: ok && !busy ? T.gradButton : T.surfaceAlt, color: ok && !busy ? "#fff" : T.inkFaint, fontSize: 14, fontWeight: 800, cursor: ok && !busy ? "pointer" : "default", fontFamily: "inherit" }}>{busy ? "One moment…" : isAdd ? "Add with PIN" : "Take out with PIN"}</button></div></div><PayPinModal open={pinOpen} onClose={() => setPinOpen(false)} amountLabel={geuLensBarMoney(amt, ccyCode, lens, ccyCode)} onVerified={submit} /></div>;
}

function AddedAssetsDone({ done, ccyCode, lens, onClose }) {
  useBackClose(true, onClose);
  const isAdd = done.mode === "add";
  return <div role="dialog" aria-modal="true" aria-label={isAdd ? "Added to My Assets" : "Taken out"} data-testid="assets-added-done" style={{ position: "fixed", inset: 0, zIndex: 330, display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}><div onClick={onClose} style={{ position: "absolute", inset: 0, background: `rgba(${T.inkRgb},0.45)` }} /><div style={{ position: "relative", width: "100%", maxWidth: 360, background: T.surface, borderRadius: 26, padding: "24px 20px 18px", textAlign: "center", boxShadow: `0 20px 50px rgba(${T.inkRgb},0.3)` }}><span style={{ width: 58, height: 58, borderRadius: "50%", margin: "0 auto", background: T.positive, display: "flex", alignItems: "center", justifyContent: "center" }}><CheckAddAst size={30} color="#fff" strokeWidth={3} /></span><div style={{ fontSize: 13, fontWeight: 700, color: T.inkSoft, marginTop: 14 }}>{isAdd ? "Added to My Assets" : <span>Back in <GloobalWordmark /> Bank</span>}</div><div style={{ fontSize: 26, fontWeight: 800, color: T.ink, fontFamily: T.fontDisplay, marginTop: 4, whiteSpace: "nowrap" }}><GeuFigure amount={done.amount} currency={ccyCode} lens={lens} size={26} /></div><div style={{ fontSize: 12.5, fontWeight: 600, color: T.inkSoft, marginTop: 10, lineHeight: 1.5 }}>{isAdd ? "It earns from the PayLater pool from the next day, with your Creator Shares." : "Your Creator Shares stay in My Assets and keep earning."}</div><button type="button" onClick={onClose} data-testid="assets-added-done-ok" className="v2-tap" style={{ width: "100%", minHeight: 50, marginTop: 18, borderRadius: 999, border: "none", background: T.gradButton, color: "#fff", fontSize: 14.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Done</button></div></div>;
}
