// src/features/autopay/AutopayScreen.jsx
import { useState as useState117, useEffect as useEffect117 } from "react";
import { Home as AutopayHomeIcon, Store as AutopayShopIcon, User as AutopayPersonIcon, Zap as AutopayPowerIcon, Smartphone as AutopayPhoneIcon, Plus as AutopayPlusIcon, ShieldCheck as AutopaySafeIcon, ChevronRight as AutopayNextIcon, Link2 as AutopayLinkIcon, Check as AutopayCheckIcon, Bell as AutopayBellIcon } from "lucide-react";

// ── AUTOPAY: EVERYTHING THAT PAYS BY ITSELF, IN ONE PLACE (0262) ─────────
//
// The Autopay tile in GLOOBAL बाज़ार said "coming soon". It now opens this:
// every regular payment the account has saved — rent for a place, a shop, a
// person — with what each asks for this month, when, and whether it pays
// by itself or asks first. Add one, and it is paid from the GLOOBAL balance
// on its day, approved once with the PIN.
//
// It is the same engine Rent's "pays by itself" has always run on
// (server: lib/rent.js — the saved payment, the PIN-approved standing
// instruction, the hourly job, the same Send route). A rent place shows
// here AND on the Rent screen; an autopay to a shop or a person shows here
// only. Tapping a row opens the same page a place has: Pay now, the
// by-itself switch, the year, the payments.
//
// What is not here yet, and says so on the screen: bills that need a
// biller (electricity, recharge), and connecting Essentials to an autopay.

// A shop's name as typed: "rasoi ghar" or "rasoi.ghar" is rasoi.ghar. The
// first space or dot is where its two parts split.
function autopayShopParts(text) {
  const t = String(text || "").replace(/^[\s.]+/, "");
  const at = t.search(/[\s.]/);
  if (at < 0) return { first: t, last: "" };
  return { first: t.slice(0, at), last: t.slice(at).replace(/^[\s.]+/, "").trim() };
}

function autopayDayWords(p) { return `on the ${rentOrdinal(p.dueDay)}`; }

// "today", "tomorrow", "in 6 days".
function autopayWhen(inDays) { return inDays <= 0 ? "today" : inDays === 1 ? "tomorrow" : `in ${inDays} days`; }
function autopayTint(p) { return p.purpose === "autopay" ? (p.toCreator ? T.positive : "#2563EB") : T.accent; }
function autopayIcon(p) { return p.purpose === "autopay" ? (p.toCreator ? AutopayShopIcon : AutopayPersonIcon) : AutopayHomeIcon; }

// One autopay: the day it falls on as a small calendar leaf, what it is and
// who is paid, the amount, and one quiet word for how it pays.
function AutopayRow({ p, first, onOpen }) {
  const paid = Boolean(p.thisMonth && p.thisMonth.paid);
  const part = rentPartPaid(p);
  const auto = p.mode === "auto";
  const short = p.thisMonth && p.thisMonth.tried && p.thisMonth.tried.outcome === "short";
  const tint = autopayTint(p);
  const Icon = autopayIcon(p);
  const due = new Date(`${p.nextDue.date}T00:00:00`);
  const when = paid ? "paid this month" : short ? "not sent · balance was short" : part ? `part paid · rest ${autopayWhen(p.nextDue.inDays)}` : autopayWhen(p.nextDue.inDays);
  return <button type="button" data-testid="autopay-row" data-purpose={p.purpose} data-paid={paid ? "1" : "0"} onClick={onOpen} className="v2-row" style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "12px 13px", border: "none", borderTop: first ? "none" : `1px solid ${T.line}`, background: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left", opacity: paid ? 0.72 : 1 }}>
    <span aria-hidden="true" style={{ position: "relative", width: 46, height: 50, borderRadius: 13, background: paid ? hexToRgba(T.positive, 0.12) : hexToRgba(tint, 0.12), display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      {paid ? <AutopayCheckIcon size={20} color={T.positive} strokeWidth={3} /> : <>
        <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.6, textTransform: "uppercase", color: tint, lineHeight: 1 }}>{due.toLocaleString("en", { month: "short" })}</span>
        <span style={{ fontSize: 19, fontWeight: 800, color: T.ink, lineHeight: 1.1, fontFamily: T.fontDisplay, fontVariantNumeric: "tabular-nums" }}>{p.dueDay}</span>
      </>}
      <span style={{ position: "absolute", right: -5, bottom: -5, width: 20, height: 20, borderRadius: "50%", background: T.surface, boxShadow: T.shadowCard, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon size={11} color={tint} strokeWidth={2.6} /></span>
    </span>
    <span style={{ flex: 1, minWidth: 0 }}>
      <b style={{ display: "block", fontSize: 14.5, fontWeight: 800, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</b>
      <span style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: T.inkSoft, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.counterparty.name} · <span style={{ color: short ? T.negative : paid ? T.positive : !paid && p.nextDue.inDays <= 2 ? "#B87400" : T.inkSoft, fontWeight: 800 }}>{when}</span></span>
    </span>
    <span style={{ textAlign: "right", flexShrink: 0 }}>
      <b style={{ display: "block", fontSize: 14.5, fontWeight: 800, color: T.ink }}>{rentFigure(paid ? (p.thisMonth.amount || rentDue(p)) : rentLeft(p), p.currency)}</b>
      <span data-testid="autopay-mode" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, fontWeight: 800, color: auto ? T.positive : T.inkFaint, marginTop: 3 }}>{auto ? <AutopayPowerIcon size={11} color={T.positive} strokeWidth={2.8} /> : <AutopayBellIcon size={11} color={T.inkFaint} strokeWidth={2.6} />}{auto ? "by itself" : "asks first"}</span>
    </span>
  </button>;
}

// The month at a glance: one tick per day, a dot on each day something is
// due (green once it is paid), a ring on today.
function AutopayMonth({ list }) {
  const now = new Date();
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const today = now.getDate();
  const byDay = new Map();
  for (const p of list) { const cur = byDay.get(p.dueDay) || { n: 0, paid: true }; byDay.set(p.dueDay, { n: cur.n + 1, paid: cur.paid && Boolean(p.thisMonth && p.thisMonth.paid) }); }
  return <div data-testid="autopay-month" aria-label="This month" style={{ marginTop: 14 }}>
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))`, alignItems: "end", height: 22 }}>{Array.from({ length: days }, (_, i) => {
      const d = i + 1; const hit = byDay.get(d);
      return <span key={d} style={{ display: "flex", justifyContent: "center", alignItems: "flex-end", height: "100%" }}>{hit
        ? <span style={{ width: 9, height: 9, borderRadius: "50%", background: hit.paid ? "#8EF0C0" : "#fff", boxShadow: d === today ? "0 0 0 3px rgba(255,255,255,0.35)" : "none" }} />
        : <span style={{ width: 2, height: d === today ? 14 : 6, borderRadius: 2, background: d === today ? "#fff" : "rgba(255,255,255,0.32)" }} />}</span>;
    })}</div>
    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 10, fontWeight: 800, color: "rgba(255,255,255,0.7)", letterSpacing: 0.4 }}><span>1</span><span>{now.toLocaleString("en", { month: "long" }).toUpperCase()} · TODAY {today}</span><span>{days}</span></div>
  </div>;
}

// ── ADD AN AUTOPAY: who, how much and when, then the PIN once ───────────
function AutopayAdd({ myId, kindStart = "", onCancel, onSaved, onOpenRent, onToast }) {
  const [kind, setKind] = useState117(kindStart);    // "shop" | "person"
  const [step, setStep] = useState117(kindStart ? 1 : 0);
  const [shopText, setShopText] = useState117("");
  const [id, setId] = useState117("");
  const [who, setWho] = useState117(null);
  const [whoErr, setWhoErr] = useState117("");
  const [name, setName] = useState117("");
  const [amount, setAmount] = useState117("");
  const [day, setDay] = useState117(1);
  const [pin, setPin] = useState117("");
  const [busy, setBusy] = useState117(false);
  const [err, setErr] = useState117("");
  // A shop, by its name: "rasoi ghar" is rasoi.ghar.
  useEffect117(() => {
    if (kind !== "shop") return undefined;
    setWho(null); setWhoErr("");
    const parts = autopayShopParts(shopText);
    if (!parts.first || !parts.last) return undefined;
    let alive = true;
    const t = setTimeout(() => {
      GloobalApi.resolveCreatorHandle(`${parts.first}.${parts.last}`.toLowerCase())
        .then((c) => { if (!alive) return; if (c && c.symbolId) { if (c.symbolId === myId) setWhoErr("That is your own shop."); else setWho({ symbolId: c.symbolId, name: creatorDisplayName(c), countryIso: c.countryIso, shop: true }); } else setWhoErr("No shop on GLOOBAL has that name."); })
        .catch(() => { if (alive) setWhoErr("Couldn't look that name up just now."); });
    }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [shopText, kind]);
  // A person, by their GLOOBAL ID.
  useEffect117(() => {
    if (kind !== "person") return undefined;
    setWho(null); setWhoErr("");
    if (id.length !== RENT_ID_LENGTH) return undefined;
    if (id === myId) { setWhoErr("That is your own GLOOBAL ID."); return undefined; }
    let alive = true;
    GloobalApi.resolveUser(id).then((u) => { if (!alive) return; if (u && u.symbolId) setWho({ symbolId: u.symbolId, name: u.fullName && !u.nameIsMobile ? u.fullName : "GLOOBAL User", countryIso: u.countryIso, shop: false }); else setWhoErr("No GLOOBAL account has that ID."); })
      .catch(() => { if (alive) setWhoErr("No GLOOBAL account has that ID."); });
    return () => { alive = false; };
  }, [id, kind]);
  const save = async () => {
    setErr(""); setBusy(true);
    try {
      const place = await GloobalApi.addAutopay({ name: name.trim() || who.name, counterpartySymbolId: who.symbolId, amount: Number(amount), dueDay: day, mode: "auto", pin, toCreator: Boolean(who.shop), tz: rentTz() });
      setPin("");
      onSaved(place);
    } catch (e) {
      setErr((e && e.message) || "Couldn't save this autopay.");
    }
    setBusy(false);
  };
  const back = () => (step <= (kindStart ? 1 : 0) ? onCancel() : setStep(step - 1));
  const shell = (title, body, cta) => <div style={{ display: "flex", flexDirection: "column", gap: 14, minHeight: "100%" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}><NavBackButton onClick={back} /><span style={{ flex: 1, textAlign: "center", fontSize: 16, fontWeight: 800, color: T.ink }}>{title}</span><span style={{ width: 40 }} /></div>
    {step > 0 ? <div style={{ display: "flex", gap: 5 }}>{[1, 2, 3].map((n) => <span key={n} style={{ flex: 1, height: 4, borderRadius: 2, background: n <= step ? T.accent : T.surfaceSunk }} />)}</div> : null}
    {body}
    <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>{err ? <div role="alert" style={{ fontSize: 12.5, fontWeight: 700, color: T.negative, textAlign: "center" }}>{err}</div> : null}{cta}</div>
  </div>;
  const cta = (label, onClick, disabled, testId) => <button type="button" data-testid={testId} disabled={disabled || busy} onClick={onClick} className="v2-tap" style={{ border: "none", borderRadius: 18, padding: 15, background: T.gradButton, color: "#fff", fontSize: 15, fontWeight: 800, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled || busy ? 0.45 : 1 }}>{busy ? "Saving…" : label}</button>;
  const q = (big, small) => <div style={{ fontSize: 21, fontWeight: 800, color: T.ink, letterSpacing: -0.3, lineHeight: 1.25, fontFamily: T.fontDisplay }}>{big}<span style={{ display: "block", fontSize: 13, color: T.inkSoft, fontWeight: 600, marginTop: 6, letterSpacing: 0, fontFamily: "inherit" }}>{small}</span></div>;
  const lbl = (t) => <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6, textTransform: "uppercase", color: T.inkFaint, marginBottom: 6 }}>{t}</div>;
  const found = who ? <div data-testid="autopay-who" style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, background: hexToRgba(T.positive, 0.1), borderRadius: 14, padding: "10px 12px" }}><ProfileAvatar name={who.name} size={36} /><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14, fontWeight: 800, color: T.ink }}>{who.name}</b><span style={{ fontSize: 11.5, color: T.inkSoft, fontWeight: 600 }}>{who.shop ? "Shop on GLOOBAL" : rentMaskId(who.symbolId)}</span></span></div>
    : whoErr ? <div role="alert" style={{ marginTop: 10, fontSize: 12.5, fontWeight: 700, color: T.negative }}>{whoErr}</div> : null;

  // Step 0: what kind.
  if (step === 0) {
    const opt = (key, Icon, tint, title, sub, onClick, soon) => <button key={key} type="button" data-testid={`autopay-kind-${key}`} disabled={soon} onClick={onClick} className="v2-tap" style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", padding: 14, border: "none", borderRadius: 20, background: T.surface, boxShadow: T.shadowCard, cursor: soon ? "default" : "pointer", fontFamily: "inherit", textAlign: "left", opacity: soon ? 0.6 : 1 }}>
      <span style={{ width: 44, height: 44, borderRadius: 14, background: hexToRgba(tint, 0.13), display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon size={20} color={tint} /></span>
      <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 15, fontWeight: 800, color: T.ink }}>{title}{soon ? <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: T.inkSoft, background: T.surfaceAlt, borderRadius: 999, padding: "2px 7px" }}>Soon</span> : null}</b><span style={{ display: "block", fontSize: 12, color: T.inkSoft, fontWeight: 600, marginTop: 2, lineHeight: 1.4 }}>{sub}</span></span>
      {soon ? null : <AutopayNextIcon size={16} color={T.inkFaint} />}
    </button>;
    return shell("Add an autopay", <>
      {q("What should pay by itself?", "Paid from your GLOOBAL balance on its day, every month.")}
      {opt("shop", AutopayShopIcon, T.positive, "A shop", "Milk, school fee, a monthly tab: any shop on GLOOBAL बाज़ार.", () => { setKind("shop"); setStep(1); })}
      {opt("person", AutopayPersonIcon, "#2563EB", "A person", "Someone you pay every month, by their GLOOBAL ID.", () => { setKind("person"); setStep(1); })}
      {opt("rent", AutopayHomeIcon, T.accent, "Rent", "Opens Rent, where a place is connected with its owner.", onOpenRent)}
      {opt("power", AutopayPowerIcon, "#D98A00", "Electricity", "When billers are connected.", null, true)}
      {opt("phone", AutopayPhoneIcon, "#0891B2", "Mobile recharge", "When billers are connected.", null, true)}
    </>, null);
  }

  // Step 1: who.
  if (step === 1) {
    return shell(kind === "shop" ? "A shop" : "A person", <>
      {kind === "shop" ? <>
        {q("Which shop?", "Its name on GLOOBAL बाज़ार, both words.")}
        <div style={{ background: T.surface, borderRadius: 18, padding: 12, boxShadow: T.shadowCard }}>
          <input data-testid="autopay-shop-name" value={shopText} onChange={(e) => setShopText(e.target.value.slice(0, 60))} placeholder="rasoi ghar" autoCapitalize="none" autoCorrect="off" spellCheck={false} style={{ width: "100%", boxSizing: "border-box", border: "none", borderRadius: 14, padding: "13px 14px", fontSize: 16, fontWeight: 700, color: T.ink, background: T.surfaceAlt, fontFamily: "inherit", outline: "none" }} />
          {found}
        </div>
      </> : <>
        {q("Who do you pay?", "Their GLOOBAL ID. Ask them for it.")}
        <div style={{ background: T.surface, borderRadius: 18, padding: 12, boxShadow: T.shadowCard }}>
          <div style={{ fontSize: 12, color: T.inkFaint, fontWeight: 700, marginBottom: 8 }}>{id.length}/{RENT_ID_LENGTH} symbols</div>
          <div data-testid="autopay-id-slots" style={{ display: "grid", gridTemplateColumns: `repeat(${RENT_ID_LENGTH}, minmax(0, 1fr))`, gap: 4 }}>{Array.from({ length: RENT_ID_LENGTH }, (_, i) => <span key={i} style={{ aspectRatio: "1", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 900, background: id[i] ? T.surface : T.surfaceAlt, boxShadow: id[i] ? T.shadowCard : "none", color: T.ink }}>{id[i] || ""}</span>)}</div>
          {found}
        </div>
        <div style={{ display: "flex", justifyContent: "center" }}><SymbolDialPad value={id} onChange={(v) => setId(String(v || "").slice(0, RENT_ID_LENGTH))} length={RENT_ID_LENGTH} showLogo={false} /></div>
      </>}
    </>, cta("Next · how much", () => { if (!name.trim() && who) setName(who.name); setStep(2); }, !who, "autopay-next"));
  }

  // Step 2: what it is called, how much, which day.
  const amt = Number(amount);
  if (step === 2) {
    return shell(kind === "shop" ? "A shop" : "A person", <>
      {q("How much, and on which day?", `Paid to ${who ? who.name : "them"} every month.`)}
      <div>{lbl("Name this autopay")}<input data-testid="autopay-name" value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="Milk · School fee" style={{ width: "100%", boxSizing: "border-box", border: "none", borderRadius: 16, padding: "13px 14px", fontSize: 15, fontWeight: 700, color: T.ink, background: T.surface, boxShadow: T.shadowCard, fontFamily: "inherit", outline: "none" }} /></div>
      <div>{lbl("Each month")}<input data-testid="autopay-amount" inputMode="none" readOnly data-amount-pad="2" data-amount-label="Each month" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").slice(0, 10))} placeholder="0" style={{ width: "100%", boxSizing: "border-box", border: "none", borderRadius: 16, padding: "12px 14px", fontSize: 28, fontWeight: 800, color: T.ink, background: T.surface, boxShadow: T.shadowCard, fontFamily: T.fontDisplay, outline: "none" }} /></div>
      <div>{lbl("Day of the month")}<div style={{ background: T.surface, borderRadius: 18, padding: "12px 12px 10px", boxShadow: T.shadowCard }}>
        <div role="radiogroup" aria-label="Day of the month" style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 3 }}>{Array.from({ length: 28 }, (_, i) => i + 1).map((d) => { const on = d === day; return <button key={d} type="button" role="radio" aria-checked={on} data-testid={`autopay-day-${d}`} onClick={() => setDay(d)} style={{ aspectRatio: "1", border: "none", borderRadius: "50%", background: on ? T.accent : "transparent", color: on ? "#fff" : T.ink, fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>{d}</button>; })}</div>
        <div style={{ fontSize: 11.5, color: T.inkSoft, fontWeight: 600, marginTop: 8, textAlign: "center" }}>The <b style={{ color: T.ink }}>{rentOrdinal(day)}</b> of every month · up to the 28th, so every month has it</div>
      </div></div>
    </>, cta("Next · your PIN", () => setStep(3), !(amt > 0), "autopay-next-pin"));
  }

  // Step 3: the PIN, once, for this exact instruction.
  return shell("Turn it on", <>
    {q("Your PIN, once", "It approves this payment, this amount and this day. Change any of them and it is asked again.")}
    <div data-testid="autopay-summary" style={{ background: T.surface, borderRadius: 18, padding: "14px 14px", boxShadow: T.shadowCard, display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 14px", fontSize: 13, fontWeight: 700, color: T.inkSoft }}>
      <span>To</span><b style={{ color: T.ink, textAlign: "right", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{who ? who.name : ""}</b>
      <span>Each month</span><b style={{ color: T.ink, textAlign: "right" }}>{rentFigure(amt, (typeof geuLensOwnCurrency === "function" && geuLensOwnCurrency()) || "INR")}</b>
      <span>On</span><b style={{ color: T.ink, textAlign: "right" }}>the {rentOrdinal(day)}</b>
      <span>From</span><b style={{ color: T.ink, textAlign: "right" }}>Your GLOOBAL balance</b>
    </div>
    <input data-testid="autopay-pin" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••••" aria-label="Your PIN" style={{ width: "100%", boxSizing: "border-box", border: "none", borderRadius: 16, padding: "13px 14px", fontSize: 22, letterSpacing: 8, fontWeight: 800, textAlign: "center", background: T.surface, boxShadow: T.shadowCard, color: T.ink, outline: "none", fontFamily: "inherit" }} />
    <div style={{ display: "flex", gap: 9, alignItems: "flex-start", background: T.surfaceAlt, borderRadius: 14, padding: "10px 12px", fontSize: 11.5, color: T.inkSoft, fontWeight: 600, lineHeight: 1.45 }}><AutopaySafeIcon size={15} color={T.accent} style={{ flexShrink: 0, marginTop: 1 }} /><span>If your balance is short on the day, nothing is sent and you get a note with a tap to pay. You can switch it to ask you first, or remove it, at any time.</span></div>
  </>, cta("Turn on autopay", save, !/^\d{4,6}$/.test(pin), "autopay-save"));
}

// ── THE SCREEN ──────────────────────────────────────────────────────────
function AutopayScreen({ onClose, onOpenRent, onPayPerson, onToast, myGloobalId }) {
  const [rows, setRows] = useState117(null);
  const [view, setView] = useState117({ name: "home" });
  const load = () => GloobalApi.getAutopays().then(setRows).catch(() => setRows([]));
  useEffect117(() => { load(); }, []);
  // Pay now, by hand: the ordinary Send, with the autopay attached so it
  // counts for the month. An autopay to a shop is paid to the shop's side.
  const pay = (p) => {
    if (!onPayPerson) return;
    const handle = p.toCreator && p.counterparty.handle ? String(p.counterparty.handle) : "";
    const [handleFirst, handleLast] = handle.split(".");
    onPayPerson({ gloobalId: p.counterparty.symbolId, name: p.counterparty.name, countryIso: p.counterparty.countryIso, prefillAmount: rentLeft(p), rentPlaceId: p.id, creator: handle ? { symbolId: p.counterparty.symbolId, handle, handleFirst: handleFirst || "", handleLast: handleLast || "" } : undefined });
  };
  let body;
  if (view.name === "add") {
    body = <AutopayAdd myId={myGloobalId} kindStart={view.kind || ""} onCancel={() => setView({ name: "home" })} onOpenRent={onOpenRent} onToast={onToast} onSaved={(p) => { load(); setView({ name: "home" }); onToast && onToast(p ? `${p.name} pays by itself on the ${rentOrdinal(p.dueDay)}` : "Autopay is on"); }} />;
  } else if (view.name === "one") {
    body = <RentPlacePage id={view.id} onBack={() => { load(); setView({ name: "home" }); }} onPay={pay} onToast={onToast} onChanged={load} />;
  } else {
    const list = (rows || []).filter((p) => p.active !== false);
    const auto = list.filter((p) => p.mode === "auto");
    const monthly = auto.reduce((a, p) => a + rentDue(p), 0);
    const ccy = (list[0] && list[0].currency) || (typeof geuLensOwnCurrency === "function" && geuLensOwnCurrency()) || "INR";
    const isPaid = (p) => Boolean(p.thisMonth && p.thisMonth.paid);
    // Coming up, soonest first; then what this month has already paid.
    const coming = list.filter((p) => !isPaid(p)).sort((a, b) => a.nextDue.inDays - b.nextDue.inDays);
    const done = list.filter(isPaid);
    const total = list.reduce((a, p) => a + rentDue(p), 0);
    const paidSum = list.reduce((a, p) => a + (isPaid(p) ? rentDue(p) : rentPartPaid(p)), 0);
    const next = coming[0] || null;
    const group = (label, items, testId) => (items.length ? <><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "2px 2px -5px" }}><span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.7, textTransform: "uppercase", color: T.inkSoft }}>{label}</span><span style={{ fontSize: 11.5, fontWeight: 800, color: T.inkFaint }}>{items.length}</span></div>
      <div data-testid={testId} style={{ background: T.surface, borderRadius: 20, boxShadow: T.shadowCard, overflow: "hidden", flexShrink: 0 }}>{items.map((p, i) => <AutopayRow key={p.id} p={p} first={i === 0} onOpen={() => setView({ name: "one", id: p.id })} />)}</div></> : null);
    const quick = (key, Icon, tint, label, onClick) => <button key={key} type="button" data-testid={`autopay-add-${key}`} onClick={onClick} className="v2-tap" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 7, border: "none", borderRadius: 16, padding: "12px 4px 10px", background: T.surfaceAlt, cursor: "pointer", fontFamily: "inherit" }}>
      <span style={{ width: 38, height: 38, borderRadius: "50%", background: hexToRgba(tint, 0.14), display: "flex", alignItems: "center", justifyContent: "center" }}><Icon size={18} color={tint} /></span>
      <span style={{ fontSize: 12.5, fontWeight: 800, color: T.ink }}>{label}</span>
    </button>;
    body = <div style={{ display: "flex", flexDirection: "column", gap: 13, minHeight: "100%", flexShrink: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}><NavBackButton onClick={onClose} /><span style={{ flex: 1, textAlign: "center", fontSize: 18, fontWeight: 800, color: T.ink, fontFamily: T.fontDisplay }}>Autopay</span><span style={{ width: 40 }} /></div>
      {rows === null ? <div style={{ padding: 30, textAlign: "center", fontSize: 13, color: T.inkFaint }}>Loading…</div> : null}
      {rows !== null ? <div data-testid="autopay-hero" style={{ borderRadius: 24, background: T.gradWallet, color: "#fff", padding: 18, boxShadow: T.shadowRaised, flexShrink: 0 }}>
        {list.length ? <>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6, textTransform: "uppercase", color: "rgba(255,255,255,0.72)" }}>{next ? `Next · ${autopayWhen(next.nextDue.inDays)}` : "All paid this month"}</div>
              <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: -0.5, marginTop: 5, lineHeight: 1, fontFamily: T.fontDisplay }}>{rentFigure(next ? rentLeft(next) : paidSum, ccy)}</div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: "rgba(255,255,255,0.88)", marginTop: 7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{next ? <>{next.name} · <b style={{ color: "#fff" }}>{next.mode === "auto" ? "pays by itself" : "asks you first"}</b></> : "Nothing more is due until next month."}</div>
            </div>
            <span data-testid="autopay-count" style={{ flexShrink: 0, textAlign: "center", background: "rgba(255,255,255,0.16)", borderRadius: 16, padding: "8px 12px" }}><b style={{ display: "block", fontSize: 20, fontWeight: 800, lineHeight: 1, fontFamily: T.fontDisplay }}>{auto.length}<span style={{ fontSize: 12, fontWeight: 700, opacity: 0.75 }}>/{list.length}</span></b><span style={{ display: "block", fontSize: 9.5, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", marginTop: 4, color: "rgba(255,255,255,0.8)" }}>by itself</span></span>
          </div>
          <AutopayMonth list={list} />
          <div style={{ marginTop: 13, paddingTop: 12, borderTop: "1px solid rgba(255,255,255,0.2)" }}>
            <div style={{ height: 7, borderRadius: 999, background: "rgba(255,255,255,0.22)", overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: `${total > 0 ? Math.min(100, Math.round((paidSum / total) * 100)) : 0}%`, background: "#8EF0C0", borderRadius: 999 }} /></div>
            <div data-testid="autopay-progress" style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 8, fontSize: 11.5, fontWeight: 700, color: "rgba(255,255,255,0.9)" }}><span>{rentFigure(paidSum, ccy)} paid</span><span>of {rentFigure(total, ccy)} this month</span></div>
            {monthly !== total ? <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.72)", marginTop: 5 }}>{rentFigure(monthly, ccy)} of it pays by itself</div> : null}
          </div>
        </> : <>
          <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6, textTransform: "uppercase", color: "rgba(255,255,255,0.72)" }}>Autopay</div>
          <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6, lineHeight: 1.2, fontFamily: T.fontDisplay }}>Nothing pays by itself yet</div>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: "rgba(255,255,255,0.86)", marginTop: 7, lineHeight: 1.45 }}>Add a shop, a person or your rent. It is paid from your GLOOBAL balance on its day, approved once with your PIN.</div>
        </>}
      </div> : null}
      {group("Coming up", coming, "autopay-list")}
      {group("Paid this month", done, "autopay-done")}
      {rows !== null ? <div data-testid="autopay-add" style={{ background: T.surface, borderRadius: 20, boxShadow: T.shadowCard, padding: 10, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "2px 4px 10px" }}><span style={{ width: 30, height: 30, borderRadius: 10, background: T.accent, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}><AutopayPlusIcon size={16} strokeWidth={3} /></span><b style={{ fontSize: 14.5, fontWeight: 800, color: T.ink }}>Add an autopay</b></div>
        <div style={{ display: "flex", gap: 7 }}>
          {quick("shop", AutopayShopIcon, T.positive, "A shop", () => setView({ name: "add", kind: "shop" }))}
          {quick("person", AutopayPersonIcon, "#2563EB", "A person", () => setView({ name: "add", kind: "person" }))}
          {quick("rent", AutopayHomeIcon, T.accent, "Rent", onOpenRent)}
        </div>
      </div> : null}
      {rows !== null ? <div data-testid="autopay-soon" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "2px 2px", flexShrink: 0 }}>
        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: "uppercase", color: T.inkFaint }}>Coming next</span>
        {[[AutopayLinkIcon, "Connect Essentials"], [AutopayPowerIcon, "Electricity"], [AutopayPhoneIcon, "Recharge"]].map(([Icon, label]) => <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 5, height: 26, padding: "0 10px", borderRadius: 999, border: `1px dashed ${T.line}`, color: T.inkSoft, fontSize: 11.5, fontWeight: 700 }}><Icon size={12} color={T.inkFaint} />{label}</span>)}
      </div> : null}
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 14px", borderRadius: 16, background: hexToRgba(T.accent, 0.07), marginTop: "auto" }}>
        <AutopaySafeIcon size={17} color={T.accent} style={{ flexShrink: 0, marginTop: 1 }} />
        <span style={{ fontSize: 12, fontWeight: 600, color: T.inkSoft, lineHeight: 1.5 }}>Autopay pays from your balance, and only what you approved with your PIN. If the balance is short on the day, nothing is sent and you get a note.</span>
      </div>
    </div>;
  }
  return <div data-testid="autopay-screen" style={{ position: "fixed", inset: 0, zIndex: 60, background: T.bg, display: "flex", flexDirection: "column", overflow: "hidden" }}><div style={{ flex: 1, minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", padding: "calc(18px + env(safe-area-inset-top, 0px)) 18px calc(24px + env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column" }}>{body}</div></div>;
}
