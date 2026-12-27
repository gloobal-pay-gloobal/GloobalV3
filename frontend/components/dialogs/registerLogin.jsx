// src/components/dialogs/registerLogin.jsx
import { useState as useState6, useEffect as useEffect6, useRef as useRef4 } from "react";
import {
  Send as SendMomentIcon,
  QrCode as QrMomentIcon,
  Users as PeopleMomentIcon,
  ArrowDownLeft as MoneyInMomentIcon,
  Globe as GlobeMomentIcon,
  ArrowRight as ArrowRightMoment,
  ChevronLeft,
  Search,
  Phone,
  Landmark as Landmark2,
  Plus as Plus2,
  Globe2,
  History as History2,
  Fingerprint,
  ScanFace,
  Car as Car2,
  Bell as Bell4,
  MapPin as MapPin3,
  Contact as Contact3,
  Camera as Camera2,
  Check as Check4
} from "lucide-react";


// The very first screen the app shows — before the phone number, before
// register-or-login is even a choice — asking for the four device
// permissions the rest of the app actually uses: Notifications (payment
// and security alerts), Location (the same country/fraud check the
// provenance layer already does server-side, now also confirmed
// on-device), Contacts (SendMoney's contact picker), and Camera (QR scan
// to pay/receive). Priming these upfront means the first time any of them
// is actually needed — a scan, a payment alert — the browser prompt isn't
// competing with whatever the person is in the middle of doing.
//
// Every one of these is skippable, individually and as a whole. Nothing
// downstream is gated on any of them being granted: Continue always
// works, and a feature whose permission was declined or is unavailable on
// this device already has its own honest fallback where it's actually
// used (SendMoney's contact button toasts instead of silently failing,
// the same pattern here).
//
// Contacts has no persistent grant to request — the Contact Picker API
// prompts fresh on every call, by design, so there is nothing to
// pre-authorize here. Tapping Allow for it only confirms the API exists
// on this device rather than pretending to obtain a permission that
// isn't a real, standing one.
// What Gloobal will ask for, and at what moment — told in pictures.
//
// ── Why this screen has almost no words ──────────────────────────────────
//
// Gloobal is meant to work for someone who reads no English, and the
// product already commits to that everywhere it matters: a Gloobal ID is
// twelve SYMBOLS rather than letters, the dial pad is symbols, money
// direction is green in and red out, a country is a flag. A screen of
// English paragraphs standing in front of that system contradicts it.
//
// The first version of this screen was ninety words. It said the same four
// things this one does, and communicated none of them to most of the world.
//
// So the meaning is carried by a PAIR of icons — the capability, an arrow,
// and the moment it is asked for — read as a sentence without words:
//
//     pin      →  send        "location, when you send"
//     camera   →  qr          "camera, when you scan"
//     contacts →  people      "contacts, when you pick someone"
//     bell     →  money in    "notifications, when money arrives"
//
// One word survives per row, and only because icons are genuinely less
// universal than they feel — a funnel means "filter" only to someone who
// has used software with funnels in it. A single noun is also the unit that
// actually survives translation; a sentence is not.
//
// The one thing NOT reduced to a picture is which permission is required.
// That is a consent boundary, and a pictogram someone has to guess at is
// not consent. It stays as words, deliberately, and is the only sentence
// left on the screen.
function PermissionsGateScreen({ onContinue }) {
  // Each capability gets its OWN colour, drawn from the same twelve-colour
  // palette a Gloobal ID is written in. Four identical white cards made the
  // four things look like one thing repeated; colour is what lets someone
  // hold "the pink one is the camera" without reading anything, and it is
  // already the app's way of distinguishing (the profile rows, the ID dots
  // and the referral marks all key off this palette).
  const PERMISSIONS = [
    { key: "location", label: "Location", Icon: MapPin3, When: SendMomentIcon, tone: POSITION_COLORS[0], required: true },
    { key: "camera", label: "Camera", Icon: Camera2, When: QrMomentIcon, tone: POSITION_COLORS[2] },
    { key: "contacts", label: "Contacts", Icon: Contact3, When: PeopleMomentIcon, tone: POSITION_COLORS[3] },
    // The one card on this screen that actually asks for anything. The
    // other three are still illustrative, because each already requests
    // its own permission at the moment it is used (the map picker, the QR
    // scanner, the contact picker) and asking twice would spend a prompt
    // for nothing. Notifications had no such moment: the only real request
    // lived behind a completed payment, so a new person could not be
    // subscribed until after their first one — and the first payment is
    // exactly the one worth being told about.
    { key: "notifications", label: "Alerts", Icon: Bell4, When: MoneyInMomentIcon, tone: POSITION_COLORS[4], actionable: true }
  ];

  // What the browser says right now, re-read after the prompt closes.
  // "unavailable" covers a browser with no Notification API at all, which
  // must render as an ordinary illustrative card rather than a dead button.
  const [notifyState, setNotifyState] = useState6(
    paymentNotificationsSupported() ? Notification.permission : "unavailable"
  );
  const [notifyBusy, setNotifyBusy] = useState6(false);

  // Deliberate tap only — this screen never prompts on its own. Reuses
  // askForPaymentNotifications(), which owns the once-only guard and
  // already fires gloobalPushSubscribe() on a yes, so a person who says
  // yes here is subscribed before they have sent or received anything.
  // Declining changes nothing else: Continue never consults this.
  const askForAlerts = async () => {
    if (notifyBusy || notifyState === "unavailable") return;
    if (notifyState === "granted") return;
    setNotifyBusy(true);
    try {
      const outcome = await askForPaymentNotifications();
      setNotifyState(paymentNotificationsSupported() ? Notification.permission : outcome);
    } finally {
      setNotifyBusy(false);
    }
  };

  return <div
    style={{
      position: "fixed",
      inset: 0,
      zIndex: 50,
      background: T.bg,
      display: "flex",
      flexDirection: "column",
      fontFamily: T.fontBody
    }}
  >{
    /* FLAGS on the way in.
       ─────────────────────────────────────────────────────────────
       This rendered DashboardAmbientBg — the dashboard's own
       background, on the screen you see before a dashboard exists.
       Registration is where a person picks the country they are
       joining from, so the field is flags; the symbols start once
       they are through.

       No `countries` and no `onPick`, so these are decoration only.
       On Coverage the same component is tappable, and there the
       flags are the content. */
  }<FlagFlowBox count={14} opacityBoost={1.6} varied /><div
    style={{
      position: "relative",
      zIndex: 1,
      flex: 1,
      minHeight: 0,
      overflowY: "auto",
      WebkitOverflowScrolling: "touch",
      padding: "calc(30px + env(safe-area-inset-top, 0px)) 20px 16px",
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      gap: 20
    }}
  >{
    /* Hero. The gradient the wallet card uses, so the screen opens on
       something recognisably Gloobal rather than on a list. The globe and
       the four dots ARE the sentence: one world, four things. */
  }<div
    style={{
      borderRadius: T.radiusXl,
      background: T.gradWallet,
      boxShadow: T.shadowRaised,
      padding: "26px 22px 22px",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: 14,
      flexShrink: 0
    }}
  ><GlobeMomentIcon size={30} color="rgba(255,255,255,0.92)" strokeWidth={1.4} /><span style={{ fontSize: 17, color: "#fff", fontFamily: T.fontDisplay }}><GloobalWordmark withSymbols /></span><span style={{ display: "flex", gap: 7 }}>{PERMISSIONS.map((p) => <span
    key={p.key}
    style={{ width: 7, height: 7, borderRadius: "50%", background: p.tone, boxShadow: `0 0 0 2px rgba(255,255,255,0.18)` }}
  />)}</span></div><div style={{ display: "flex", flexDirection: "column", gap: 9, flexShrink: 0 }}>{PERMISSIONS.map((p) => <div
    key={p.key}
    {...(p.actionable && notifyState !== "unavailable" ? {
      onClick: askForAlerts,
      role: "button",
      tabIndex: 0,
      "aria-pressed": notifyState === "granted",
      onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); askForAlerts(); } }
    } : {})}
    className={p.actionable && notifyState === "default" ? "v2-tap" : undefined}
    style={{
      position: "relative",
      // Only the card that does something looks like it does something.
      cursor: p.actionable && notifyState === "default" ? "pointer" : "default",
      opacity: p.actionable && notifyBusy ? 0.6 : 1,
      borderRadius: T.radiusLg,
      background: T.surface,
      boxShadow: T.shadowCard,
      // A hairline in the row's own colour, so the tint reads as
      // deliberate rather than as a card that failed to load.
      border: `1px solid ${p.tone}22`,
      padding: "12px 14px",
      display: "flex",
      alignItems: "center",
      gap: 12,
      overflow: "hidden"
    }}
  >{
    /* A wash of the row's colour behind the icon end only — enough to
       identify it, never enough to fight the icons for attention. In the
       two-column version this ran across the top of the tile; on a row it
       runs from the leading edge, which is where the colour belongs when
       the eye enters from the left. */
  }<span
    aria-hidden="true"
    style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: 104, background: `linear-gradient(90deg, ${p.tone}16, ${p.tone}00)` }}
  /><span
    style={{
      position: "relative",
      width: 46,
      height: 46,
      borderRadius: 15,
      flexShrink: 0,
      background: `${p.tone}1F`,
      display: "flex",
      alignItems: "center",
      justifyContent: "center"
    }}
  ><p.Icon size={22} color={p.tone} /></span>{
    /* The label, and — for the one that is mandatory — the ring, now
       BESIDE it rather than in the card's far corner. On a 2x2 tile the
       corner was a few millimetres from the word; on a full-width row it
       would have been at the opposite end of the screen from the thing it
       qualifies, which is not a marker anyone would connect. */
  }<span
    style={{ position: "relative", flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 800, color: T.ink }}
  >{p.actionable ? <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}><span>{
    notifyState === "granted" ? "Notifications on" : "Stay updated"
  }</span><span style={{ fontSize: 10.5, fontWeight: 600, color: T.inkFaint, lineHeight: 1.3 }}>{
    notifyState === "granted"
      ? "You'll be told when money arrives."
      : notifyState === "denied"
        ? "Blocked — turn on in browser settings."
        : notifyState === "unavailable"
          ? "Not available in this browser."
          : "Get notified when you receive money, even when GLOOBAL is closed."
  }</span></span> : p.label}{p.required && <span
    aria-hidden="true"
    style={{ width: 9, height: 9, borderRadius: "50%", border: `2.5px solid ${T.txnOut}`, boxSizing: "border-box", flexShrink: 0 }}
  />}</span>{
    /* Dotted, not solid: a dashed run reads as "…and then, later", which
       is exactly the relationship — the capability is asked for AT that
       moment, not now. A row lets this run left-to-right, which is the
       direction the sentence is actually read in; stacked in a tile it
       had to be read downward. */
  }<span style={{ position: "relative", display: "flex", alignItems: "center", gap: 3, flexShrink: 0 }}>{[0, 1, 2].map((d) => <span
    key={d}
    style={{ width: 2.5, height: 2.5, borderRadius: "50%", background: T.inkFaint, opacity: 0.55 }}
  />)}</span><span
    style={{
      position: "relative",
      width: 34,
      height: 34,
      borderRadius: 11,
      flexShrink: 0,
      background: T.surfaceAlt,
      display: "flex",
      alignItems: "center",
      justifyContent: "center"
    }}
  >{
    /* Granted turns the "…and then, later" pictogram into a tick in the
       row's own colour: the moment it was illustrating has happened, so
       showing it still to come would be a lie. Everything else — default,
       denied, unavailable — keeps the pictogram, because for all three the
       capability is still something that gets asked for later (at the
       payment, in browser settings, or never). */
    p.actionable
      ? (notifyState === "granted"
          ? <Check4 size={16} color={p.tone} strokeWidth={2.6} />
          : <p.When size={16} color={T.inkSoft} />)
      : <p.When size={16} color={T.inkSoft} />
  }</span>{
    /* The only affordance on this screen that says "tap me". The other
       three cards are illustrations of a later moment; this one is a
       control, and it has to look like one or nobody will press it —
       which is exactly how the first run of this test failed. */
  }{p.actionable && notifyState === "default" && <span
    className="v2-tap"
    style={{
      position: "relative",
      flexShrink: 0,
      marginLeft: 2,
      borderRadius: 999,
      background: p.tone,
      color: "#fff",
      fontSize: 11,
      fontWeight: 800,
      padding: "6px 12px",
      opacity: notifyBusy ? 0.6 : 1
    }}
  >{notifyBusy ? "…" : "Enable"}</span>}</div>)}</div>{
    /* The one sentence left standing.
       Which permission is mandatory is a consent boundary, and a ring
       nobody can decode is not consent — so it gets exactly one line of
       plain language, and nothing else on the screen competes with it. */
  }<div
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: 9,
      padding: "11px 14px",
      borderRadius: T.radiusMd,
      background: T.surface,
      border: `1px solid ${T.line}`,
      flexShrink: 0
    }}
  ><span
    style={{ width: 9, height: 9, borderRadius: "50%", border: `2.5px solid ${T.txnOut}`, boxSizing: "border-box", flexShrink: 0 }}
  /><span style={{ fontSize: 11.5, color: T.inkSoft, lineHeight: 1.45 }}>
      Required to send money. The rest are optional.
    </span></div></div><div style={{ position: "relative", zIndex: 1, padding: "0 20px calc(20px + env(safe-area-inset-bottom, 0px))", flexShrink: 0 }}>{
    /* The same "I am IN" button the Gloobal Bank and Gloobal Coin screens
       carry, rather than a circular tick of this screen's own.

       The component itself, not a copy of it: `interested` and `busy` are
       always false here, so it renders the plain button and its other two
       states are simply unused. One definition of what the app's commit
       button looks like.

       Worth naming the tension this creates. This screen is deliberately
       almost wordless — single-noun labels, pictograms for when each
       capability is asked for — because Gloobal is meant to work for
       someone who reads no English, and there is a test holding it to
       that. "I am IN" is three English words where a tick was none. It is
       here because consistency with the app's one commit button was judged
       to matter more, and because a bare tick asks a person to agree to
       something without ever saying that they are agreeing. */
  }<GloobalIamInButton interested={false} busy={false} onClick={onContinue} /></div></div>;
}
// src/components/dialogs/registerLogin.jsx
function PhoneConnector({ country, phoneNumber, onOpenPicker, onOpenDial, dialOpen, onActivate, verifying, showLogin, onLoginTap }) {
  const digits = phoneNumber.replace(/\D/g, "");
  const [minLen, maxLen] = mobileDigitRange(country.iso);
  const canActivate = digits.length >= minLen && digits.length <= maxLen && !verifying;
  return <div style={{ display: "flex", alignItems: "center", width: "100%", gap: 10 }}><button
    onClick={onOpenPicker}
    aria-label={`Country: ${country.name}, ${country.dialCode}. Tap to change`}
    style={{
      position: "relative",
      display: "flex",
      alignItems: "center",
      gap: 6,
      padding: 0,
      border: "none",
      background: "none",
      cursor: "pointer",
      flexShrink: 0,
      transition: "transform 0.12s ease"
    }}
  ><FlagEmoji
    flag={country.flag}
    width={46}
    height={40}
    radius={8}
    dropShadow={`drop-shadow(0 4px 10px rgba(${T.accentDeepRgb},0.22))`}
  /><svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke={T.accent} strokeWidth="3"><path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>{
    /* Phone-number entry — the dial code is fixed to the chosen country
       (shown via the flag, not spelled out here); only the national
       number is typed. No native keyboard: tapping opens our own dial
       pad below, same as everywhere else in the app. The real digits
       are shown once, in the dial pad below; this field just mirrors
       progress with big dots so the number isn't shown twice. */
  }<button
    onClick={onOpenDial}
    disabled={verifying}
    aria-label={`Phone number, ${country.dialCode}. Tap to enter with dial pad`}
    style={{
      flex: 1,
      minWidth: 0,
      minHeight: 40,
      display: "flex",
      alignItems: "center",
      justifyContent: digits ? "center" : "flex-start",
      background: T.surfaceAlt,
      borderRadius: T.radiusMd,
      padding: "9px 13px",
      border: `1px solid ${dialOpen ? T.accent : T.line}`,
      cursor: verifying ? "default" : "pointer",
      textAlign: "left"
    }}
  >{digits ? <span
    aria-label={`${digits.length} digits entered`}
    style={{
      fontSize: 20,
      fontWeight: 800,
      letterSpacing: 6,
      color: T.accent,
      lineHeight: 1
    }}
  >{"\u2022".repeat(digits.length)}</span> : <span style={{ fontSize: 14, fontWeight: 600, color: T.inkFaint }}>Phone number</span>}</button>{
    /* The call icon that used to sit here (and call onActivate to jump
       straight to OTP) has been removed — the dial pad below already
       has its own IN key that does the exact same submit, so this was
       a duplicate control. The login flip button still lives in this
       same spot when showLogin is true. */
  }{showLogin && <div style={{ position: "relative", width: 50, height: 50, flexShrink: 0 }}><button
    onClick={onLoginTap}
    aria-label="Log in"
    className="phone-flip-btn"
    style={{
      width: 50,
      height: 50,
      borderRadius: "50%",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      cursor: "pointer",
      border: `1.5px solid ${T.line}`,
      background: T.surface,
      color: T.accent,
      fontSize: 13,
      fontWeight: 800,
      letterSpacing: 0.3,
      boxShadow: T.shadowCard
    }}
  >
            IN
          </button></div>}</div>;
}
// ── THE COUNTRY LIST: SEVEN ON SHOW, THE REST BY SEARCH ────────────────
// (24 Dec 2026, the founder: "show only the top 7 countries' flags, the rest
// searchable — and other countries then make the effort to come into that
// same top 7".) The seven are ranked by how many people from each country
// are on GLOOBAL (GET /api/stats byCountry), so a country climbs by bringing
// its people; each row shows its rank and its members. Every other country
// is one search away. Without the figures (offline, server asleep) the
// seven are the first of TOP_COUNTRIES, as before. A country picked that is
// not in the seven is shown under them, so a choice never disappears.
// Used everywhere a country is chosen: sign-in, the home search bar, Send.
function countryPickerRanked(countries, topCountries, counts) {
  const fallback = new Map((topCountries || []).map((c, i) => [c.iso, i]));
  return countries.slice().sort((a, b) =>
    ((counts && counts[b.iso]) || 0) - ((counts && counts[a.iso]) || 0) ||
    (fallback.has(a.iso) ? fallback.get(a.iso) : 999) - (fallback.has(b.iso) ? fallback.get(b.iso) : 999) ||
    String(a.name).localeCompare(String(b.name))
  );
}
function countryPickerTopSeven(countries, topCountries, counts) {
  if (!counts) return (topCountries || countries).slice(0, 7);
  const fallback = new Map((topCountries || []).map((c, i) => [c.iso, i]));
  return countries.slice().sort((a, b) =>
    (counts[b.iso] || 0) - (counts[a.iso] || 0) ||
    (fallback.has(a.iso) ? fallback.get(a.iso) : 999) - (fallback.has(b.iso) ? fallback.get(b.iso) : 999) ||
    String(a.name).localeCompare(String(b.name))
  ).slice(0, 7);
}
// The seven as a flower (24 Dec 2026, the founder's sketch): number 1 in the
// middle, larger, and 2 to 7 in a ring around it, clockwise from the top —
// the same round shape as the GLOOBAL ID dial. Each flag carries its rank;
// under it its name and members, or "Be the first".
// What the top 7 is ranked by (24 Dec 2026). Recent activity, not all-time
// size, so the race is open every month: sign-in and registration rank by
// new members, Send by payments, and Coverage lets people choose.
function countryRankWords(metric, period) {
  const recent = period !== "all";
  if (metric === "payments") return { one: "payment", many: "payments", money: false, title: recent ? "Most payments in the last 30 days" : "Most payments of all time" };
  if (metric === "money") return { one: "", many: "", money: true, title: recent ? "Most money sent in the last 30 days" : "Most money sent of all time" };
  return recent
    ? { one: "new member", many: "new members", money: false, title: "Most new members in the last 30 days" }
    : { one: "member", many: "members", money: false, title: "Most members of all time" };
}
function countryRankAmount(words, v) {
  const n = Number(v || 0);
  if (words.money) return "\u20B9" + Math.round(n).toLocaleString("en-IN");
  return `${n.toLocaleString("en-IN")} ${n === 1 ? words.one : words.many}`;
}
function CountryRankFilter({ metric, period, onChange }) {
  const chip = (on, label, pick, testid) => <button type="button" key={label} data-testid={testid} aria-pressed={on} onClick={pick} className="v2-tap" style={{
    flex: 1, height: 32, borderRadius: 999, border: on ? "none" : `1px solid ${T.line}`, background: on ? T.accent : T.surface, color: on ? "#fff" : T.inkSoft,
    fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody
  }}>{label}</button>;
  return <div data-testid="country-rank-filter" style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 4px 12px" }}>
    <div style={{ display: "flex", gap: 6 }}>{[["members", "Members"], ["payments", "Payments"], ["money", "Money"]].map(([k, label]) => chip(metric === k, label, () => onChange({ metric: k, period }), `country-rank-${k}`))}</div>
    <div style={{ display: "flex", gap: 6 }}>{[["30d", "Last 30 days"], ["all", "All time"]].map(([k, label]) => chip(period === k, label, () => onChange({ metric, period: k }), `country-rank-period-${k}`))}</div>
  </div>;
}
// The ring's pace: one full circle in 90 seconds (27 Dec 2026, the founder:
// "it needs to cover that distance slowly, very slowly").
var COUNTRY_RING_DEG_PER_MS = 360 / 90000;
// Flag sizes by rank (27 Dec 2026): #1 biggest in the middle, then each
// rank a step smaller round the ring, #7 smallest (still a full tap target
// with its name).
var COUNTRY_RANK_SIZES = [92, 78, 72, 66, 60, 55, 50];
var COUNTRY_RANK_NAME_PX = [13.5, 12.5, 12, 11.5, 11.5, 11, 11];
function CountryTopFlower({ top, counts, selectedIso, peekIso = null, live, onSelect, words = countryRankWords("members", "all") }) {
  const W = 360, H = 370, cx = W / 2, cy = 176, ring = 138;
  const at = (i) => {
    const d = COUNTRY_RANK_SIZES[i] || COUNTRY_RANK_SIZES[COUNTRY_RANK_SIZES.length - 1];
    if (i === 0) return { x: cx, y: cy, d };
    const a = (-90 + (i - 1) * 60) * Math.PI / 180;
    return { x: cx + ring * Math.cos(a), y: cy + ring * Math.sin(a), d };
  };
  // THE SIX GO ROUND, SLOWLY (25 Dec 2026, smoothed 27 Dec). The ring turns
  // continuously, one circle in 90 s, instead of jumping a place every few
  // seconds. A finger turns it like the dial pad: drag round the middle,
  // let go and it glides a little, then carries on by itself after 1.5 s.
  // A tap (no drag) still opens the country's card. Touching stops it at
  // once, it waits while a card is open, and it never turns by itself for
  // reduced motion (a finger can still turn it). The angle lives in a CSS
  // variable written each frame, so React doesn't redraw seven flags 60
  // times a second; each flag turns back by the same amount to stay upright.
  const ringRef = useRef4(null);
  const angleRef = useRef4(0);
  const velRef = useRef4(0);
  const holdUntil = useRef4(0);
  const dragRef = useRef4(null);
  const eatClick = useRef4(false);
  const still = useRef4((() => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })());
  useEffect6(() => {
    let raf = 0, last = 0;
    const tick = (t) => {
      const dt = last ? Math.min(64, t - last) : 0;
      last = t;
      if (!dragRef.current) {
        if (Math.abs(velRef.current) > 0.003) {
          angleRef.current += velRef.current * dt;
          velRef.current *= Math.pow(0.995, dt);
        } else if (!peekIso && !still.current && t >= holdUntil.current) {
          angleRef.current += COUNTRY_RING_DEG_PER_MS * dt;
        }
      }
      const el = ringRef.current;
      if (el) {
        el.style.setProperty("--ring-a", `${angleRef.current}deg`);
        el.dataset.angle = String(Math.round(angleRef.current));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [peekIso]);
  const centreOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + cy }; };
  const angleAt = (e, c) => Math.atan2(e.clientY - c.y, e.clientX - c.x) * 180 / Math.PI;
  const onPointerDown = (e) => {
    const c = centreOf(e.currentTarget);
    eatClick.current = false;
    velRef.current = 0;
    dragRef.current = { c, id: e.pointerId, el: e.currentTarget, x: e.clientX, y: e.clientY, moved: false, lastA: angleAt(e, c), lastT: performance.now(), vel: 0 };
  };
  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
      d.moved = true;
      try { d.el.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
    }
    const a = angleAt(e, d.c);
    let delta = a - d.lastA;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    angleRef.current += delta;
    const now = performance.now();
    d.vel = 0.6 * d.vel + 0.4 * (delta / Math.max(1, now - d.lastT));
    d.lastA = a;
    d.lastT = now;
  };
  const onPointerEnd = () => {
    const d = dragRef.current;
    dragRef.current = null;
    holdUntil.current = performance.now() + 1500;
    if (d && d.moved) {
      eatClick.current = true;
      velRef.current = Math.max(-0.5, Math.min(0.5, d.vel));
    }
  };
  return <div
    data-testid="country-top-seven"
    role="listbox"
    aria-label="Top 7 countries"
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={onPointerEnd}
    onPointerCancel={onPointerEnd}
    onClickCapture={(e) => { if (eatClick.current) { eatClick.current = false; e.preventDefault(); e.stopPropagation(); } }}
    style={{ position: "relative", width: W, maxWidth: "100%", height: H, margin: "0 auto", touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
  >{top[0] ? flag(top[0], 0) : null}<div ref={ringRef} data-testid="country-top-ring" data-angle="0" style={{ position: "absolute", inset: 0, pointerEvents: "none", transformOrigin: `50% ${cy}px`, transform: "rotate(var(--ring-a, 0deg))" }}>{top.slice(1).map((c, j) => flag(c, j + 1))}</div></div>;
  function flag(c, i) {
    const p = at(i);
    const rank = i + 1;
    const members = counts ? counts[c.iso] || 0 : null;
    const chosen = peekIso ? c.iso === peekIso : c.iso === selectedIso;
    const badge = p.d >= 64 ? 22 : 20;
    return <button
      key={c.iso}
      type="button"
      role="option"
      aria-selected={chosen}
      data-testid="country-top-row"
      data-rank={rank}
      onClick={() => onSelect(c)}
      aria-label={`Number ${rank}, ${c.name}, ${c.dialCode}${members != null ? `, ${countryRankAmount(words, members)}` : ""}${live(c) ? "" : ", not live yet"}`}
      className="v2-tap"
      style={{
        position: "absolute", pointerEvents: "auto", left: `${(p.x / W) * 100}%`, top: p.y - p.d / 2, transform: i === 0 ? "translateX(-50%)" : "translateX(-50%) rotate(calc(var(--ring-a, 0deg) * -1))", transformOrigin: `50% ${p.d / 2}px`, width: i === 0 ? 120 : 100,
        display: "flex", flexDirection: "column", alignItems: "center", gap: 4, border: "none", background: "none", padding: 0, cursor: "pointer", fontFamily: T.fontBody, touchAction: "none"
      }}
    ><span data-testid="country-top-flag" style={{ position: "relative", width: p.d, height: p.d, borderRadius: "50%", background: "#fff", padding: p.d >= 64 ? 4 : 3, boxSizing: "border-box",
      boxShadow: chosen ? `0 0 0 3px ${T.accent}, 0 6px 18px rgba(${T.accentDeepRgb},0.25)` : "0 4px 14px rgba(20,33,61,0.16)", animation: `quickPayIn 0.25s ease ${i * 0.03}s both` }}><FlagEmoji flag={c.flag} shape="circle" size={p.d - (p.d >= 64 ? 8 : 6)} /><span style={{
      position: "absolute", top: -2, right: -2, minWidth: badge, height: badge, borderRadius: badge / 2, padding: "0 5px", boxSizing: "border-box",
      display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: badge === 22 ? 11.5 : 10.5, fontWeight: 800,
      color: rank <= 3 ? "#fff" : T.inkSoft, background: rank <= 3 ? T.accent : "#fff", border: rank <= 3 ? "2px solid #fff" : `1px solid ${T.line}`, boxShadow: "0 1px 4px rgba(0,0,0,0.15)"
    }}>{rank}</span></span><span style={{ maxWidth: "100%", fontSize: COUNTRY_RANK_NAME_PX[i] || 11, fontWeight: 800, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span></button>;
  }
}
// The numbers, in one place under the flower (24 Dec 2026: "show the data in
// a better way"). Scattered under seven flags round a circle, 61 and 4 could
// not be compared; here the seven are bars in rank order, then the race the
// founder wants countries to run: who is next in line and how many members
// it needs to enter the seven, and where your own country stands.
function CountryRaceCard({ ranked, counts, selectedIso, onSelect, words = countryRankWords("members", "all") }) {
  const top = ranked.slice(0, 7);
  const most = Math.max(1, ...top.map((c) => counts[c.iso] || 0));
  const next = ranked[7];
  const need = next ? Math.max(1, (counts[top[6].iso] || 0) - (counts[next.iso] || 0) + 1) : 0;
  const mineAt = selectedIso ? ranked.findIndex((c) => c.iso === selectedIso) : -1;
  const mine = mineAt >= 7 ? ranked[mineAt] : null;
  const mineNeed = mine ? Math.max(1, (counts[top[6].iso] || 0) - (counts[mine.iso] || 0) + 1) : 0;
  const n = (v) => Number(v || 0).toLocaleString("en-IN");
  const line = (c, text, testid) => <button type="button" data-testid={testid} onClick={() => onSelect(c)} className="v2-tap" style={{
    width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: "none", borderTop: `1px solid ${T.line}`,
    background: "none", cursor: "pointer", fontFamily: T.fontBody, textAlign: "left"
  }}><FlagEmoji flag={c.flag} shape="circle" size={26} /><span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: T.inkSoft, fontWeight: 600, lineHeight: 1.35 }}>{text}</span></button>;
  return <div data-testid="country-race" style={{ marginTop: 6, background: T.surface, borderRadius: T.radiusMd, boxShadow: T.shadowCard, border: `1px solid ${T.line}`, overflow: "hidden" }}>
    <div style={{ padding: "12px 12px 8px", display: "flex", flexDirection: "column", gap: 7 }}>{top.map((c, i) => {
      const v = counts[c.iso] || 0;
      return <div key={c.iso} data-testid="country-race-bar" style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 14, fontSize: 11, fontWeight: 800, color: i < 3 ? T.accent : T.inkFaint, textAlign: "right" }}>{i + 1}</span><FlagEmoji flag={c.flag} shape="circle" size={18} /><span style={{ flex: 1, height: 8, borderRadius: 4, background: T.surfaceAlt, overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: `${v ? Math.max(4, (v / most) * 100) : 0}%`, borderRadius: 4, background: i < 3 ? T.accent : `rgba(${T.accentDeepRgb},0.35)` }} /></span><span style={{ minWidth: 34, textAlign: "right", fontSize: 12, fontWeight: 800, color: v ? T.ink : T.inkFaint }}>{v ? (words.money ? "\u20B9" + n(Math.round(v)) : n(v)) : "\u2013"}</span></div>;
    })}<div style={{ fontSize: 11, color: T.inkFaint, fontWeight: 600, textAlign: "right" }}>{words.money ? "money sent, \u20B9" : words.many}</div></div>
    {next ? line(next, <><b style={{ color: T.ink }}>{next.name}</b> is next in line: <b style={{ color: T.accent }}>{countryRankAmount(words, need)} more</b> to enter the top 7.</>, "country-race-next") : null}
    {mine && mine.iso !== (next && next.iso) ? line(mine, <><b style={{ color: T.ink }}>{mine.name}</b> is #{mineAt + 1}: {countryRankAmount(words, mineNeed)} more to reach the top 7.</>, "country-race-mine") : null}
  </div>;
}
// One country's numbers, shown when its flag is tapped (24 Dec 2026, the
// founder: "data comes when we tap the individual flag, to get more free
// space and make it less crowded"). Its place, its figure, the gap to the
// country above it, and for number 7 who is next in line. The tap no
// longer picks the country: "Choose" here does, or tapping the flag again.
function CountryPeekCard({ c, ranked, counts, words, period, onChoose, onClose }) {
  const at = ranked ? ranked.findIndex((x) => x.iso === c.iso) : -1;
  const v = counts ? counts[c.iso] || 0 : null;
  const above = at > 0 ? ranked[at - 1] : null;
  const below = at === 0 ? ranked[1] : null;
  const next = at === 6 ? ranked[7] : null;
  const val = (x) => (counts ? counts[x.iso] || 0 : 0);
  const when = period === "all" ? "of all time" : "in the last 30 days";
  const lines = [];
  if (counts && above) lines.push(<><b style={{ color: T.accent }}>{countryRankAmount(words, Math.max(1, val(above) - v + 1))} more</b> to pass {above.name} for #{at}.</>);
  if (counts && below) lines.push(<>Ahead of {below.name} by <b style={{ color: T.accent }}>{countryRankAmount(words, Math.max(0, v - val(below)))}</b>.</>);
  if (counts && at < 0) lines.push(<>Not in the top 7 yet.</>);
  if (counts && next) lines.push(<>{next.name} is next in line, {countryRankAmount(words, Math.max(1, v - val(next) + 1))} behind.</>);
  return <div data-testid="country-peek" role="dialog" aria-label={`${c.name} numbers`} style={{ margin: "4px 2px 0", background: T.surface, borderRadius: T.radiusMd, boxShadow: T.shadowCard, border: `1px solid ${T.line}`, padding: "12px 12px 12px", animation: "quickPayIn 0.2s ease both" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}><FlagEmoji flag={c.flag} shape="circle" size={34} /><div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 800, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{at >= 0 ? `#${at + 1} ` : ""}{c.name}</div>{v != null ? <div data-testid="country-peek-value" style={{ fontSize: 12.5, color: T.inkSoft, fontWeight: 700 }}>{countryRankAmount(words, v)} {when}</div> : null}</div><button type="button" onClick={onClose} aria-label="Close numbers" className="v2-tap" style={{ width: 30, height: 30, borderRadius: "50%", border: "none", background: T.surfaceAlt, color: T.inkSoft, fontSize: 16, cursor: "pointer", flexShrink: 0 }}>{"\u00D7"}</button></div>
    {lines.length ? <div data-testid="country-peek-lines" style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, color: T.inkSoft, fontWeight: 600, lineHeight: 1.4 }}>{lines.map((l, i) => <div key={i}>{l}</div>)}</div> : null}
    <button type="button" data-testid="country-peek-choose" onClick={onChoose} className="v2-tap" style={{ marginTop: 10, width: "100%", height: 40, borderRadius: 999, border: "none", background: T.accent, color: "#fff", fontSize: 13.5, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody }}>Choose {c.name}</button>
  </div>;
}
// rankBy: "joined" (new members in the last 30 days: sign-in, registration)
// or "payments" (payments in the last 30 days: Send). filter: Coverage's
// choice of Members, Payments or Money, for 30 days or all time.
function CountryPickerScreen({ topCountries, countries, search, onSearch, onSelect, onClose, selectedIso, rankBy = "joined", filter = false }) {
  const api = typeof GloobalApi !== "undefined" ? GloobalApi : null;
  const [rank, setRank] = useState6(() => ({ metric: rankBy === "payments" ? "payments" : "members", period: "30d" }));
  const [tables, setTables] = useState6(() => (api && api.peekCountryRanking ? { "30d": api.peekCountryRanking("30d"), all: api.peekCountryRanking("all") } : {}));
  // Members of all time, from the older count, for a server that cannot rank yet.
  const [fallback, setFallback] = useState6(() => (api && api.peekPlatformCountryCounts ? api.peekPlatformCountryCounts() : null));
  useEffect6(() => {
    let live = true;
    if (api && api.getCountryRanking) api.getCountryRanking(rank.period).then((d) => { if (live && d) setTables((t) => ({ ...t, [rank.period]: d })); }).catch(() => {});
    if (api && api.getPlatformCountryCounts && !fallback) api.getPlatformCountryCounts().then((c) => { if (live && c) setFallback(c); }).catch(() => {});
    return () => { live = false; };
  }, [rank.period]);
  const [peekIso, setPeekIso] = useState6(null);
  const table = tables[rank.period];
  const tableCounts = table && table[rank.metric] && Object.values(table[rank.metric]).some((v) => v > 0) ? table[rank.metric] : null;
  const counts = tableCounts || (!table && fallback ? fallback : null);
  const words = tableCounts ? countryRankWords(rank.metric, rank.period) : countryRankWords("members", "all");
  const q = search.trim().toLowerCase();
  const filtered = q ? (typeof countrySearch === "function" ? countrySearch(countries, search) : countries.filter((c) => countryMatches(c, search))) : [];
  const top = countryPickerTopSeven(countries, topCountries, counts);
  const ranked = counts ? countryPickerRanked(countries, topCountries, counts) : null;
  const chosen = !q && selectedIso && !top.some((c) => c.iso === selectedIso) ? countries.find((c) => c.iso === selectedIso) : null;
  const others = Math.max(0, countries.length - top.length);
  // Where GLOOBAL works, said once and quietly: "not live yet" on a row
  // where it does not (ACTIVE_ISO_SET), in words and in the spoken label.
  const live = (c) => typeof ACTIVE_ISO_SET === "undefined" || ACTIVE_ISO_SET.has(c.iso);
  const row = (c, rank) => {
    const isActive = c.iso === selectedIso;
    const members = counts ? counts[c.iso] || 0 : null;
    return <button
      key={c.iso}
      role="option"
      aria-selected={isActive}
      onClick={() => onSelect(c)}
      data-testid={rank ? "country-top-row" : "country-row"}
      aria-label={`${rank ? `Number ${rank}, ` : ""}${c.name}, ${c.dialCode}${members != null && rank ? `, ${countryRankAmount(words, members)}` : ""}${live(c) ? "" : ", not live yet"}`}
      className="v2-row"
      style={{
        width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "11px 12px", border: isActive ? `1.5px solid ${T.accent}` : "1.5px solid transparent",
        background: isActive ? T.accentSoft : T.surface, textAlign: "left", cursor: "pointer", borderRadius: T.radiusMd, fontFamily: T.fontBody
      }}
    >{rank ? <span style={{
      width: 24, height: 24, borderRadius: "50%", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
      fontSize: 12, fontWeight: 800, color: rank <= 3 ? "#fff" : T.inkSoft, background: rank <= 3 ? T.accent : T.surfaceAlt
    }}>{rank}</span> : null}<FlagEmoji flag={c.flag} size={30} radius={9} dropShadow={`drop-shadow(0 1px 3px rgba(${T.accentDeepRgb},0.12))`} /><span style={{ flex: 1, minWidth: 0 }}><span style={{
      display: "block", fontSize: 14.5, color: T.ink, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap"
    }}>{c.name}</span>{!live(c) ? <span style={{ display: "block", fontSize: 11.5, color: T.inkFaint, fontWeight: 600 }}>not live yet</span> : null}{rank && members != null ? <span style={{ display: "block", fontSize: 12, color: T.inkFaint, fontWeight: 600 }}>{members ? countryRankAmount(words, members) : "Be the first"}</span> : null}</span><span style={{
      fontSize: 13, color: T.inkSoft, fontWeight: 700, flexShrink: 0
    }}>{c.dialCode}</span></button>;
  };
  return <div
    style={{
      position: "fixed",
      inset: 0,
      zIndex: 100,
      background: T.bg,
      display: "flex",
      flexDirection: "column",
      fontFamily: T.fontBody
    }}
  ><div
    style={{
      display: "flex",
      alignItems: "center",
      gap: 10,
      padding: "18px 16px 12px",
      background: T.surface,
      borderBottom: `1px solid ${T.line}`
    }}
  ><button
    onClick={onClose}
    style={{
      width: 34,
      height: 34,
      borderRadius: "50%",
      border: "none",
      background: T.surfaceAlt,
      fontSize: 18,
      color: T.ink,
      cursor: "pointer",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
      transition: "background 0.15s ease, transform 0.1s ease"
    }}
    aria-label="Close"
  >
          ‹
        </button><div
    style={{
      flex: 1,
      display: "flex",
      alignItems: "center",
      gap: 9,
      background: T.surfaceAlt,
      borderRadius: T.radiusMd,
      padding: "11px 14px",
      border: `1px solid ${T.line}`
    }}
  ><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke={T.inkFaint} strokeWidth="2.4"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" strokeLinecap="round" /></svg><input
    // No auto-focus (25 Dec 2026, the founder): the keyboard covered the top
    // 7 the moment the picker opened. It comes up when the search is tapped.
    data-testid="country-search"
    value={search}
    onChange={(e) => onSearch(e.target.value)}
    placeholder="Search country or code"
    style={{
      flex: 1,
      border: "none",
      outline: "none",
      background: "none",
      fontSize: 14,
      color: T.ink,
      fontWeight: 500
    }}
  /></div></div><div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 14px 24px" }}>{q ? (filtered.length === 0 ? <div style={{ padding: 32, textAlign: "center", color: T.inkFaint, fontSize: 13 }}>
            No country matches {"\u201C"}{search.trim()}{"\u201D"}. Try its name, or its dialling code.
          </div> : <div role="listbox" aria-label="Choose a country" style={{ display: "flex", flexDirection: "column", gap: 4 }}>{filtered.map((c) => row(c, 0))}</div>) : <>
      <style>{`@keyframes quickPayIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }`}</style><div style={{ padding: "0 4px 14px", textAlign: "center" }}><div style={{ fontSize: 15, fontWeight: 800, color: T.ink }}>Top 7 on <GloobalWordmark /></div><div style={{ fontSize: 12, color: T.inkFaint, fontWeight: 600, marginTop: 2 }}>{counts ? `${words.title}.` : table ? `No ${words.money ? "money sent" : words.many} yet${rank.period === "all" ? "" : " in the last 30 days"}. Be the first.` : "Most used countries."}</div></div>
      {filter ? <CountryRankFilter metric={rank.metric} period={rank.period} onChange={setRank} /> : null}<CountryTopFlower top={top} counts={counts} selectedIso={selectedIso} peekIso={peekIso} live={live} onSelect={(c) => (peekIso === c.iso ? onSelect(c) : setPeekIso(c.iso))} words={words} />
      {peekIso && top.some((c) => c.iso === peekIso) ? <CountryPeekCard c={top.find((c) => c.iso === peekIso)} ranked={ranked} counts={counts} words={words} period={rank.period} onChoose={() => onSelect(top.find((c) => c.iso === peekIso))} onClose={() => setPeekIso(null)} /> : <div data-testid="country-peek-hint" style={{ textAlign: "center", fontSize: 12, color: T.inkFaint, fontWeight: 600, marginTop: -4 }}>Tap a flag to see its numbers</div>}
      {chosen && !ranked ? <><div style={{ padding: "16px 4px 8px", fontSize: 12, fontWeight: 800, color: T.inkFaint, letterSpacing: 0.3, textTransform: "uppercase" }}>Your choice</div>{row(chosen, 0)}</> : null}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 18, padding: "13px 0", borderRadius: T.radiusMd, border: `1px dashed ${T.line}`, color: T.inkSoft, fontSize: 12.5, fontWeight: 700 }}><Globe2 size={14} color={T.accent} />Search for any of the other {others} countries</div>
    </>}</div></div>;
}
function PinScreen({ value, length, onChange, onSubmit, onBack, revealed, onToggleReveal, busy, error = "" }) {
  // The shared PIN screen (components/inputs/pinPanel.jsx).
  return <div
    style={{ position: "fixed", inset: 0, zIndex: 100, background: T.bg, display: "flex", flexDirection: "column", fontFamily: T.fontBody, padding: "calc(14px + env(safe-area-inset-top, 0px)) 18px calc(22px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box", overflowY: "auto" }}
  ><GloobalPinPanel title="Choose your PIN" note="6 digits you'll use to sign in and to confirm payments. Don't share it." length={length} value={value} onChange={onChange} onSubmit={onSubmit} onBack={onBack} revealed={revealed} onToggleReveal={onToggleReveal} busy={busy} error={error} /></div>;
}
// ── SAYING WHAT THE WAIT IS ─────────────────────────────────────────────
//
// `waking` is true once a sign-in has been in flight long enough that the
// API is clearly asleep rather than slow.
//
// The API is on Render's free plan, which spins the service down after
// about fifteen minutes idle. The next request pays for the boot: 20 to 50
// seconds, during which the PIN pad sat there having visibly accepted six
// digits and done nothing. The founder read that as "login speed issue",
// and anybody would — a screen that has stopped responding and a screen
// that is waiting look identical when neither says anything.
//
// This does not make it faster. Only a paid plan does that, and that is the
// founder's call rather than something to work around. What it does is stop
// a known 40-second wait from looking like a fault: the time is the same and
// the person knows what it is, which is the difference between waiting and
// wondering whether to force-quit.
// Under the PIN slots on the sign-in screen, in GLOOBAL and in Helloo alike
// (Helloo is built on top of this bundle and draws this same screen): who
// is signing in, and — where there is somewhere to send them — what to do
// about a forgotten PIN. One screen, so the two apps never drift apart.
function PinSignInNote({ who, forgotHref = "", onForgot = null }) {
  if (!who && !forgotHref && !onForgot) return null;
  const forgotLink = { color: T.accent, fontWeight: 800, textDecoration: "none", background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer" };
  return <div data-testid="pin-signin-note" style={{ textAlign: "center", fontFamily: T.fontBody, lineHeight: 1.5 }}>{who ? <div style={{ fontSize: 12.5, fontWeight: 700, color: T.inkSoft }}>Signing in as {who}</div> : null}{forgotHref || onForgot ? <div style={{ marginTop: 2, fontSize: 12.5, color: T.inkSoft }}>Forgot it? {onForgot ? <button type="button" onClick={onForgot} style={forgotLink}>Reset it</button> : <a href={forgotHref} target="_blank" rel="noopener" style={forgotLink}>Reset it in <GloobalWordmark /></a>}</div> : null}</div>;
}
function LoginAuthScreen({ value, length, onChange, onSubmit, onBack, revealed, onToggleReveal, waking, busy, error = "", note = "The same PIN you pay with on GLOOBAL. Never kept on this phone.", who = null, forgotHref = "", onForgot = null, extra = null }) {
  // The shared PIN screen. `waking` says why a sign-in is slow: the API
  // on Render's free plan sleeps after ~15 minutes, and the first request
  // pays 20–50 seconds to wake it. Saying so turns waiting into knowing.
  return <div
    style={{ position: "fixed", inset: 0, zIndex: 100, background: T.bg, display: "flex", flexDirection: "column", fontFamily: T.fontBody, padding: "calc(14px + env(safe-area-inset-top, 0px)) 18px calc(22px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box", overflowY: "auto" }}
  ><GloobalPinPanel title="Enter your PIN" note={note} length={length} value={value} onChange={onChange} onSubmit={onSubmit} onBack={onBack} revealed={revealed} onToggleReveal={onToggleReveal} busy={busy} error={error} footer={waking ? <div role="status" aria-live="polite" data-testid="login-waking" style={{ marginTop: 4, padding: "10px 14px", borderRadius: T.radiusLg, background: T.accentSoft, color: T.accent, fontSize: 12, fontWeight: 700, lineHeight: 1.45, textAlign: "center", maxWidth: 320 }}>Waking the server {"\u2014"} this can take up to a minute the first time today.</div> : (extra || <PinSignInNote who={who} forgotHref={forgotHref} onForgot={onForgot} />)} /></div>;
}
// `notice` carries whatever the real device check had to say — no sensor
// on this device, a declined prompt, a timed-out one. It is shown on this
// screen rather than through the root error banner because the next
// action (try again, or skip) is here.
//
// `onSkip`, when given, renders a way past this screen. The caller decides
// whether that is allowed: registration always offers it (the PIN is
// already set, and biometrics can be added later), while a login against
// an account that HAS a passkey passes no handler at all, which is what
// makes the check mandatory there rather than advisory.
function BiometricVerifyScreen({ onBack, onVerify, scanning, notice, onSkip, skipLabel }) {
  // ── IT ASKS WITHOUT BEING ASKED ───────────────────────────────────────
  //
  // The screen exists to collect one fingerprint. Making somebody tap a
  // button to be shown the system prompt that collects it is a tap that
  // decides nothing: there is no other thing to do here.
  //
  // So it fires once, on arrival. ONCE is the whole discipline:
  //
  //   A cancelled prompt is a decision. Somebody who dismissed the
  //   sheet wants it gone, and an app that puts it straight back has
  //   stopped asking and started insisting.
  //
  //   Browsers may refuse it anyway. navigator.credentials.get() wants
  //   user activation in some engines — Chrome on Android generally
  //   allows a call this early, iOS Safari often does not — and there
  //   is no way to find out except to try. A refusal is silent, which
  //   is exactly why the button has to stay.
  //
  // So the button is never removed; it becomes the second attempt and
  // says so. Between the automatic try and that button, the screen
  // works without a tap where it can and is never a dead end where it
  // cannot.
  const [autoTried, setAutoTried] = useState6(false);
  useEffect6(() => {
    if (autoTried || !onVerify) return;
    setAutoTried(true);
    // A frame of breathing room: fired inside the same commit that
    // mounts the screen, the system sheet can animate in over a screen
    // that has not finished painting, and the person sees a prompt
    // about an app they cannot yet see.
    const timer = setTimeout(() => { onVerify(); }, 350);
    return () => clearTimeout(timer);
  }, [autoTried, onVerify]);

  // ── THE MARK ──────────────────────────────────────────────────────────
  //
  // (14 Dec 2026) The same face-and-fingerprint mark as Helloo's lock —
  // components/common/unlockMark.jsx — in this side's own colours. It used
  // to be a circle that took turns (fingerprint, a dial symbol, Face ID,
  // the logo); now face and finger are on screen together, and the circle
  // says what is happening: an arc while it checks, red when the phone said
  // no. The button below still does the asking.
  const markState = scanning ? "checking" : notice ? "failed" : "ready";
  const noSensor = Boolean(notice) && /no face id or fingerprint|can't do (biometric|fingerprint)/i.test(String(notice));
  return <div
    style={{
      position: "fixed",
      inset: 0,
      // Needs to sit above every overlay it can be triggered from now —
      // Update Gloobal ID (300), History (320), Receipt (500), etc. —
      // not just the registration flow it started in. 100 was too low
      // and let this render invisibly behind those screens, which is
      // why the Save button and balance reveal looked like they
      // "weren't working."
      zIndex: 600,
      background: T.bg,
      display: "flex",
      flexDirection: "column",
      fontFamily: T.fontBody
    }}
  >{
    /* Rendered only when there is somewhere to go. Registration's
       biometric step is terminal — the account and its PIN already
       exist — and passes no onBack, so no chevron is drawn there. */
  }{onBack && <NavBackButton onClick={onBack} style={{
      position: "absolute",
      top: "calc(18px + env(safe-area-inset-top, 0px))",
      left: "calc(18px + env(safe-area-inset-left, 0px))",
      zIndex: 25
     }} />}<div
    style={{
      flex: 1,
      minHeight: 0,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 28,
      padding: "72px 24px 40px",
      textAlign: "center"
    }}
  ><GloobalUnlockMark testid="biometric-mark" state={markState} pin={noSensor} fill={T.gradPrimary} edge={T.accent} size={180} /><div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%", maxWidth: 260 }}><button
    onClick={onVerify}
    disabled={scanning}
    aria-label="Verify with fingerprint and Face ID"
    className="v2-tap"
    style={{
      width: "100%",
      border: "none",
      borderRadius: T.radiusMd,
      padding: "15px 0",
      color: "#fff",
      fontSize: 14,
      fontWeight: 800,
      background: T.gradButton,
      boxShadow: `0 8px 20px rgba(${T.accentRgb},0.32)`,
      cursor: scanning ? "default" : "pointer",
      opacity: scanning ? 0.7 : 1
    }}
  >{scanning
    ? "Verifying\u2026"
    : autoTried
      // It has already been asked for once. "Verify" on a screen that
      // just asked reads as though the first attempt did not count;
      // "Try again" says what this actually is.
      ? "Try again"
      : "Verify"}</button>{
    /* What the device actually said - no sensor on this device, a
       declined prompt, a timed-out one. Shown on this screen rather
       than through the root error banner because the next move (try
       again, or skip) is right here.

       This replaces a second button that used to sit below and called
       the exact same onVerify as the one above it, so it did nothing
       different. The platform prompt already falls back to the phone's
       own passcode by itself when a face or finger is not recognised;
       there was never a separate path for it to trigger. */
  }{notice && <div
    role="alert"
    style={{
      fontSize: 12,
      fontWeight: 600,
      lineHeight: 1.45,
      color: T.inkSoft,
      textAlign: "center",
      padding: "10px 12px",
      borderRadius: T.radiusMd,
      background: T.surfaceAlt,
      border: `1px solid ${T.line}`
    }}
  >{notice}</div>}{onSkip && <button
    onClick={onSkip}
    disabled={scanning}
    aria-label={skipLabel || "Set this up later"}
    className="v2-tap"
    style={{
      width: "100%",
      border: `1px solid ${T.line}`,
      borderRadius: T.radiusMd,
      padding: "13px 0",
      color: T.inkSoft,
      fontSize: 13,
      fontWeight: 700,
      background: T.surface,
      cursor: scanning ? "default" : "pointer",
      opacity: scanning ? 0.6 : 1
    }}
  >{skipLabel || "Set this up later"}</button>}</div></div></div>;
}

// The PIN fallback behind the biometric gate.
//
// Shown when a guarded action cannot be confirmed with a device biometric:
// either nothing is enrolled yet, or the prompt was declined. It is not a
// way around the gate — the PIN is checked against the backend by
// POST /api/pin/verify, the same route the login flow uses, so a wrong PIN
// fails the action exactly as a wrong fingerprint does.
//
// Deliberately not PayPinModal, which checks its input against a local
// demo constant and never talks to the server.
//
// `onResolve(true|false)` is called exactly once per open — the caller is
// a promise waiting on it (see gloobalRegisterPinFallbackHost), and
// leaving it unresolved would hang whatever action opened this.
function BiometricPinFallbackModal({ open, symbolId, reason, onResolve }) {
  const [pin, setPin] = useState6("");
  const [error, setError] = useState6(null);
  const [checking, setChecking] = useState6(false);
  const PIN_LENGTH = 6;
  useEffect6(() => {
    if (!open) return;
    setPin("");
    setError(null);
    setChecking(false);
  }, [open]);
  // Registered with the shared back stack like every other full-screen
  // overlay in the app. Without it, Android's Back button popped the
  // history entry belonging to whatever overlay sits underneath — firing
  // *that* screen's close handler while this modal stayed mounted and its
  // onResolve promise unresolved, wedging the action that opened it. Back
  // now resolves the gate as "not verified", which is the honest answer
  // for a dismissal.
  const requestCancel = useBackClose(open, () => onResolve(false));
  if (!open) return null;
  const submit = async () => {
    if (pin.length !== PIN_LENGTH || checking) return;
    setChecking(true);
    setError(null);
    try {
      await GloobalApi.verifyPin(symbolId, pin);
      onResolve(true);
    } catch (err) {
      // A backend that never answered has judged nothing, so it must not
      // be reported as a wrong PIN — the person retries rather than being
      // told their own PIN is wrong.
      setError(gloobalApiIsUnreachable(err) ? "Couldn't reach the server. Try again." : err.message);
      setPin("");
    } finally {
      setChecking(false);
    }
  };
  return <div
    style={{ position: "fixed", inset: 0, zIndex: 620, background: T.bg, display: "flex", flexDirection: "column", fontFamily: T.fontBody, padding: "calc(14px + env(safe-area-inset-top, 0px)) 18px calc(22px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box", overflowY: "auto" }}
    role="dialog"
    aria-modal="true"
    aria-label="Confirm with your PIN"
  ><GloobalPinPanel title="Confirm it's you" note={reason ? (() => { const r = String(reason).replace(/^confirm (it's|it’s) you( with your PIN)?\s*/i, ""); return r ? r.charAt(0).toUpperCase() + r.slice(1) : "Enter your PIN to continue."; })() : "Enter your PIN to continue."} length={PIN_LENGTH} value={pin} onChange={(v) => { setError(null); setPin(v); }} onSubmit={submit} onBack={requestCancel} backLabel="Cancel" busy={checking} error={error || ""} /></div>;
}
