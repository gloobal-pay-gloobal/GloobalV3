// src/features/coverage/CoverageDashboard.jsx
//
// GLOOBAL COVERAGE, MADE TRANSPARENT (0186).
//
// The Coverage screen used to be a wall of drifting flags over five single
// numbers. This is the founder's "make GLOOBAL transparent via its analysis
// view": a live map, one period switch for everything, each figure against
// the period before, the trust checks anyone can open (books, data, rates),
// every 100 as a flow, countries ranked, a page per country, My impact for
// the signed-in person only, and the public totals as downloads.
//
// Every figure comes from GET /api/coverage/view (server/lib/coverageView.js)
// and is an aggregate. Nothing here computes a total from local history.
//
// PLAIN WORDS (0188). Everything on these screens is written for someone
// who has never read a bank statement: "Does the money add up?" rather than
// "Books balance", "Money paid" rather than "Money moved", "Counted" rather
// than "Data complete", no "issued", "legs", "custody" or "split". If a
// figure needs a word of finance to explain it, the explanation is wrong.
import { useState as useState76, useEffect as useEffect71, useMemo as useMemo18, useRef as useRef114 } from "react";
import {
  Scale as CovScale, Database as CovData, RefreshCw as CovRates, FlaskConical as CovTest, ChevronRight as CovChevron,
  Download as CovDownload, FileSpreadsheet as CovSheet, ShieldCheck as CovShield, Info as CovInfo, CalendarDays as CovCal,
  Clock as CovClock, Globe2 as CovGlobe, TrendingUp as CovUp, Lock as CovLock, Sparkles as CovSpark, Check as CovCheck,
  Minus as CovMinus, PieChart as CovPie, Building2 as CovProjects, ArrowLeft as CovBack
} from "lucide-react";

var COVERAGE_PERIODS = [["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["all", "All"]];
var COVERAGE_LIT = ["#A78BFA", "#5EEAD4", "#FCA5A5", "#FDE68A", "#93C5FD", "#F9A8D4"];
var COVERAGE_CATEGORY_LABEL = {
  people: "People", food: "Food & Chai", grocery: "Grocery", sweets: "Sweets & Bakery", fashion: "Fashion", beauty: "Beauty & Salon",
  health: "Health & Pharmacy", electronics: "Electronics", repair: "Repair", home: "Home services", education: "Education",
  travel: "Travel", art: "Art & Craft", events: "Events", building: "Building materials", farm: "Farm & Fresh", work: "Daily work & Help", creator: "Creators & Freelance", community: "Community & Giving", other: "Other"
};
var COVERAGE_PALETTE = ["#5B34E6", "#8B5CF6", "#0E7490", "#14B8A6", "#C4B5FD", "#F59E0B"];

function coverageTz() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; }
}
function coverageCountryName(iso) {
  const c = typeof COUNTRY_BY_ISO === "object" && COUNTRY_BY_ISO ? COUNTRY_BY_ISO[iso] : null;
  return c ? c.name : iso;
}
function coverageCountryFlag(iso) {
  const c = typeof COUNTRY_BY_ISO === "object" && COUNTRY_BY_ISO ? COUNTRY_BY_ISO[iso] : null;
  return c ? c.flag : "";
}
// "Sat", "14:00", "Oct" — a bucket key as a chart label.
function coverageBucketLabel(key, bucket, long) {
  if (bucket === "hour") return `${key}:00`;
  if (bucket === "month") {
    const [y, m] = key.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString([], { month: "short", timeZone: "UTC" });
  }
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return long ? dt.toLocaleDateString([], { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }) : dt.toLocaleDateString([], { weekday: "short", timeZone: "UTC" });
}
function coverageHour(h) {
  const x = ((h % 24) + 24) % 24;
  const suffix = x < 12 ? "am" : "pm";
  const n = x % 12 === 0 ? 12 : x % 12;
  return `${n} ${suffix}`;
}
function coverageClock(at) {
  if (!at) return "—";
  const d = new Date(at);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function coverageAgeHours(at) {
  if (!at) return null;
  return Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 3600000));
}

// ── SMALL PIECES ────────────────────────────────────────────────────────
function CoveragePeriodSwitch({ value, onChange, options = COVERAGE_PERIODS }) {
  return <div role="tablist" aria-label="Period" style={{ display: "flex", background: T.surfaceAlt, borderRadius: 12, padding: 3 }}>{options.map(([k, l]) => <button
    key={k}
    role="tab"
    aria-selected={value === k}
    onClick={() => onChange(k)}
    style={{
      flex: 1, border: "none", borderRadius: 9, padding: "7px 0", cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, fontWeight: 800,
      background: value === k ? T.surface : "transparent", color: value === k ? T.ink : T.inkSoft,
      boxShadow: value === k ? `0 2px 6px rgba(${T.inkRgb},0.1)` : "none"
    }}
  >{l}</button>)}</div>;
}
function CoverageCard({ children, style, onClick, label }) {
  const Tag = onClick ? "button" : "div";
  return <Tag
    onClick={onClick}
    aria-label={label}
    className={onClick ? "v2-tap" : undefined}
    style={{ background: T.surface, borderRadius: 20, boxShadow: T.shadowCard, border: "none", textAlign: "left", width: "100%", boxSizing: "border-box", fontFamily: "inherit", cursor: onClick ? "pointer" : "default", padding: 0, display: "block", ...style }}
  >{children}</Tag>;
}
function CoverageSection({ title, action, onAction }) {
  return <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "2px 2px -4px" }}><span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, textTransform: "uppercase", color: T.inkSoft }}>{title}</span>{action ? <button onClick={onAction} style={{ border: "none", background: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, color: T.accent }}>{action}</button> : null}</div>;
}
function CoverageRow({ k, v, strong, color }) {
  return <div style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "10px 14px", borderTop: `1px solid ${T.line}`, fontSize: 13, alignItems: "center" }}><span style={{ color: strong ? T.ink : T.inkSoft, fontWeight: strong ? 800 : 600 }}>{k}</span><b style={{ fontWeight: 800, textAlign: "right", fontVariantNumeric: "tabular-nums", color: color || T.ink }}>{v}</b></div>;
}
function CoveragePill({ tone = "ok", children }) {
  const c = tone === "ok" ? ["#E5F4EC", "#0F8A4F"] : tone === "wait" ? ["#FDF0DE", "#B45309"] : tone === "bad" ? ["#FDE8E8", "#B42318"] : [T.surfaceAlt, T.inkSoft];
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, fontWeight: 800, padding: "3px 8px", borderRadius: 999, background: c[0], color: c[1], whiteSpace: "nowrap" }}>{children}</span>;
}
// A COUNT THAT STAYS IN ITS BOX (30 Nov). Up to 99,999 it is written in
// full with its commas; from a lakh up it is shortened (1.2M, 173.6M, 4.1B)
// so a tile or a third of a row never spills. Tested with 123,456,789
// payments and 173,559,600 an hour at 320 and 360 px.
function coverageCount(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a < 100000) return Math.round(v).toLocaleString("en-US");
  const [d, unit] = a >= 1e12 ? [1e12, "T"] : a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : [1e3, "K"];
  const x = v / d;
  return `${Math.abs(x) >= 100 ? Math.round(x) : Math.round(x * 10) / 10}${unit}`;
}
// A change past 999% says so and stops: "▲ 999%+", never an eight-digit percentage.
function coverageChangeText(pct) {
  const a = Math.abs(pct);
  return a > 999 ? "999%+" : `${a.toFixed(a >= 100 ? 0 : 1)}%`;
}
function CoverageChange({ pct }) {
  if (pct == null) return <span style={{ fontSize: 11, fontWeight: 800, color: T.inkFaint }}>first time</span>;
  const up = pct >= 0;
  return <span style={{ fontSize: 11, fontWeight: 800, color: up ? "#0F8A4F" : "#B42318" }}>{`${up ? "▲" : "▼"} ${coverageChangeText(pct)}`}</span>;
}
// ── MY IMPACT, WHEN THE NUMBERS GET BIG (0206) ──────────────────────────
// Tested at 320, 360 and 390 px with ₹26 lakh, ₹45 crore and ₹987 crore.
// A share is never written "0%" when something is there, and never "100%"
// unless it is everything.
function impactPct(part, whole) {
  const p = Number(part) || 0, w = Number(whole) || 0;
  if (!w || p <= 0) return "0%";
  if (p >= w) return "100%";
  const v = (p / w) * 100;
  if (v < 0.1) return "<0.1%";
  if (v > 99.9) return ">99.9%";
  return `${v.toFixed(1).replace(/\.0$/, "")}%`;
}
// Counts: in full up to 99,999, then 3.5L, 12Cr.
function impactCount(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  try {
    return new Intl.NumberFormat("en-IN", v >= 100000 ? { notation: "compact", maximumFractionDigits: 1 } : {}).format(v).replace(/(\d)T$/, "$1K");
  } catch (e) { return String(v); }
}
// The type steps down as a figure gets longer, so it never leaves its box.
function impactCountPx(text) { return text.length <= 4 ? 22 : text.length <= 5 ? 19 : 16; }
// Of every 100: two decimals each, and the biggest part takes the rounding
// so the chips always add up to exactly 100.
function impactPer100(parts, whole) {
  const w = Number(whole) || 0;
  if (!w) return parts.map(() => 0);
  const raw = parts.map((v) => Math.round(((Number(v) || 0) / w) * 10000) / 100);
  const sum = raw.reduce((a, v) => a + v, 0);
  let big = 0;
  raw.forEach((v, i) => { if (v > raw[big]) big = i; });
  raw[big] = Math.round((raw[big] + 100 - sum) * 100) / 100;
  return raw;
}
// The ring with the total in its hole, written as HTML over the SVG so the
// words can sit on two lines. A part that is there but tiny is drawn at a
// sliver you can see; the figures beside it stay exact.
function ImpactRing({ parts, paid, payments, currency, own = null, size = 184, thickness = 24 }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  const shown = total > 0
    ? parts.filter((p) => p.value > 0).map((p) => ({ ...p, value: Math.max(p.value, total * 0.012) }))
    : [{ value: 1, color: T.surfaceAlt }];
  // 0224: the total carries GEU too, so it is sized on the whole pair — the
  // hole is ~120px and the second name must not push it into the ring.
  const lens = useGeuLens();
  const head = geuTwinText(paid, currency, { lens, own: own || currency });
  const n = Math.max(0, Math.round(Number(payments) || 0));
  return <div data-testid="impact-ring" style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
    <CoverageDonut parts={shown} size={size} thickness={thickness} />
    <div style={{ position: "absolute", inset: thickness + 8, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: 1 }}>
      <b data-testid="impact-ring-paid" style={{ fontFamily: T.fontDisplay, fontWeight: 700, fontSize: head.length <= 11 ? 22 : head.length <= 13 ? 19 : 16, color: T.ink, whiteSpace: "nowrap", lineHeight: 1.1 }}><GeuTwin amount={paid} currency={currency} own={own || currency} compact /></b>
      <span style={{ fontSize: 11.5, fontWeight: 700, color: T.inkFaint, lineHeight: 1.25 }}>you paid</span>
      <span style={{ fontSize: 11.5, fontWeight: 700, color: T.inkFaint, lineHeight: 1.25, whiteSpace: "nowrap" }}>{`${impactCount(n)} payment${n === 1 ? "" : "s"}`}</span>
    </div>
  </div>;
}

// RIGHT NOW (30 Nov): payments in the last second, minute and hour, asked
// for every five seconds while this is on screen, with "last payment N s
// ago" counted up every second in between. Counts only. When the server
// does not answer it says so instead of showing an old figure as live.
function coverageAgoShort(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
function CoverageLive() {
  const [live, setLive] = useState76(null);        // { second, minute, hour, lastAt, skew }
  const [down, setDown] = useState76(false);
  const [tick, setTick] = useState76(0);
  useEffect71(() => {
    let alive = true;
    let timer = 0;
    const ask = () => {
      if (typeof document !== "undefined" && document.hidden) { timer = setTimeout(ask, 5000); return; }
      GloobalApi.getCoverageLive().then((r) => {
        if (!alive) return;
        // skew: the server's clock against this phone's, so "N s ago" is right on a phone whose clock is off.
        if (r) { setLive(Object.assign({}, r, { skew: Date.now() - new Date(r.now).getTime() })); setDown(false); } else setDown(true);
        timer = setTimeout(ask, Math.max(3, Number(r && r.everySeconds) || 5) * 1000);
      });
    };
    ask();
    const second = setInterval(() => setTick((t) => t + 1), 1000);
    return () => { alive = false; clearTimeout(timer); clearInterval(second); };
  }, []);
  const [open, setOpen] = useState76(false);
  const lastAgo = live && live.lastAt ? coverageAgoShort(Date.now() - live.skew - new Date(live.lastAt).getTime()) : "";
  const lastText = down ? "not answering · trying again" : !live ? "checking…" : live.lastAt ? `last payment ${lastAgo}` : "no payments yet";
  // Closed until tapped, like Payment size: one row with a side arrow that
  // still says when the last payment was; open, the three counts one under another.
  return <CoverageCard><div data-testid="coverage-live" data-tick={tick}>
    <button onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="coverage-live-toggle" className="v2-tap" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", boxSizing: "border-box", padding: "12px 14px", border: "none", background: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: down || !live ? "#B45309" : "#22C55E", animation: down || !live ? "none" : "livePulse 1.6s ease-in-out infinite" }} />
      <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 13, color: T.ink }}>Payments right now</b><span data-testid="coverage-live-last" style={{ fontSize: 11, fontWeight: 700, color: T.inkFaint }}>{lastText}</span></span>
      <CovChevron size={16} color={T.inkFaint} style={{ flexShrink: 0, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.18s ease" }} />
    </button>
    {open ? <div data-testid="coverage-live-rows" style={{ padding: "0 14px 12px" }}>{[["This second", live && live.second], ["This minute", live && live.minute], ["This hour", live && live.hour]].map(([label, value]) => <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, padding: "8px 0", borderTop: `1px solid ${T.line}` }}><span style={{ fontSize: 12.5, fontWeight: 700, color: T.inkSoft }}>{label}</span><b style={{ fontFamily: T.fontDisplay, fontSize: 14, color: T.ink }}>{live ? coverageCount(value) : "–"}</b></div>)}</div> : null}
  </div></CoverageCard>;
}

// THE CHART YOU CAN READ (30 Nov).
// The best and the quietest bucket of a series, as one plain line under
// the chart — so the story is there without reading the graph.
function coverageBestQuiet(series, bucket, labelOf, money) {
  const rows = (series || []).filter((s) => s && Number.isFinite(Number(s.money)));
  if (rows.length < 2 || !rows.some((s) => s.money > 0)) return "";
  const best = rows.reduce((a, s) => (s.money > a.money ? s : a), rows[0]);
  const paid = rows.filter((s) => s.money > 0);
  const quiet = paid.reduce((a, s) => (s.money < a.money ? s : a), paid[0]);
  const noun = bucket === "hour" ? "hour" : bucket === "month" ? "month" : "day";
  const empty = rows.length - paid.length;
  const head = `${bucket === "hour" ? "Busiest" : "Best"} ${noun}: ${labelOf(best.key)}, ${money(best.money)}`;
  if (paid.length < 2 || quiet.key === best.key) return empty ? `${head} · ${empty} ${noun}${empty === 1 ? "" : "s"} with no payments` : head;
  return `${head} · Quietest: ${labelOf(quiet.key)}, ${money(quiet.money)}${empty ? ` · ${empty} with none` : ""}`;
}
// The chart on its own screen: slide a finger along it and the row above
// reads that point — which day, how much, how many payments, and against
// the same day before. Bars behind the line are the number of payments.
function CoverageChartReader({ view, metric, money, axisMoney }) {
  const series = view.series || [];
  const values = series.map((s) => Number(s[metric]) || 0);
  const best = values.length ? values.indexOf(Math.max(...values)) : -1;
  const [picked, setPicked] = useState76(null);
  useEffect71(() => { setPicked(null); }, [view.period, view.generatedAt, metric]);
  const at = picked != null && picked < series.length ? picked : best;
  const point = at >= 0 ? series[at] : null;
  const before = point && view.previousSeries ? view.previousSeries[at] : null;
  const change = before && before[metric] > 0 ? Math.round(((point[metric] - before[metric]) / before[metric]) * 100) : null;
  const label = (key) => coverageBucketLabel(key, view.window.bucket);
  // The same geometry CoverageAreaChart draws with: 330 wide, the line from 38 to 312.
  const pick = (e) => {
    const n = Math.max(series.length, 2);
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width || series.length < 2) return;
    const x = ((e.clientX - box.left) / box.width) * 330;
    setPicked(Math.max(0, Math.min(series.length - 1, Math.round((x - 38) / ((330 - 34 - 22) / (n - 1))))));
  };
  return <div data-testid="coverage-chart-reader">
    <div data-testid="coverage-chart-point" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, margin: "8px 0 4px", padding: "8px 10px", borderRadius: 12, background: T.surfaceAlt, minHeight: 20 }}>{point ? <>
      <b style={{ fontSize: 12.5, color: T.ink, whiteSpace: "nowrap" }}>{coverageBucketLabel(point.key, view.window.bucket, true)}</b>
      <span style={{ fontSize: 12, fontWeight: 700, color: T.inkSoft, textAlign: "right", minWidth: 0 }}>{`${money(point.money)} · ${coverageCount(point.payments)} payment${point.payments === 1 ? "" : "s"}`}{change != null ? <span style={{ color: change >= 0 ? "#0F8A4F" : "#B42318", fontWeight: 800 }}>{` · ${change >= 0 ? "+" : "−"}${coverageChangeText(change)}`}</span> : null}</span>
    </> : <span style={{ fontSize: 12, fontWeight: 600, color: T.inkFaint }}>No payments in this period yet</span>}</div>
    <div onPointerDown={pick} onPointerMove={(e) => { if (e.pointerType !== "mouse" || e.buttons) pick(e); }} style={{ touchAction: "pan-y", cursor: "crosshair", userSelect: "none", WebkitUserSelect: "none" }}>
      <CoverageAreaChart series={series} previous={view.previousSeries} value={metric} labelOf={label} money={metric === "money" ? money : (v) => String(Math.round(v))} axis={metric === "money" ? axisMoney : null} highlight={at} tip="" bars={metric === "money" ? "payments" : null} guide />
    </div>
    <div style={{ fontSize: 11, color: T.inkFaint, fontWeight: 600, margin: "2px 0 2px" }}>{series.length > 1 ? "Slide along the chart to read a point." : ""}</div>
  </div>;
}

// PAYMENT SIZE, TODAY, UP TO NOW (30 Nov): lowest, average and highest
// since midnight where the reader is, asked for on opening the screen and
// every five seconds after (9 Dec; it was thirty), so it is the figure for
// the moment they are looking — not for the 7 or 30 days the switch above
// is on. Lowest and highest from the first payment of the day. When a
// figure changes it says which way, ▲ or ▼, for a few seconds: the card
// moves as the day's payments come in. Closed until tapped: one row with a
// side arrow; open, three rows one under another.
function coverageSizeMoves(prev, next) {
  const out = {};
  if (!prev || !next) return out;
  for (const k of ["lowest", "average", "highest"]) {
    const a = prev[k], b = next[k];
    if (a == null || b == null || a === b) continue;
    out[k] = b > a ? "up" : "down";
  }
  return out;
}

function CoverageSizeToday({ currency, tz, fullFig }) {
  const [size, setSize] = useState76(null);
  const [down, setDown] = useState76(false);
  const [open, setOpen] = useState76(false);
  const [moves, setMoves] = useState76({});
  const last = useRef114(null);
  const fade = useRef114(0);
  useEffect71(() => () => clearTimeout(fade.current), []);
  useEffect71(() => {
    let alive = true;
    let timer = 0;
    const ask = () => {
      if (typeof document !== "undefined" && document.hidden) { timer = setTimeout(ask, 5000); return; }
      GloobalApi.getCoverageSize(currency, tz).then((r) => {
        if (!alive) return;
        if (r) {
          // A new day (or another currency) starts fresh, not as a move.
          const same = last.current && last.current.from === r.from && last.current.currency === r.currency;
          const m = same ? coverageSizeMoves(last.current, r) : {};
          last.current = r;
          setSize(r); setDown(false);
          if (Object.keys(m).length) { setMoves(m); clearTimeout(fade.current); fade.current = setTimeout(() => setMoves({}), 6000); }
        } else setDown(true);
        timer = setTimeout(ask, Math.max(5, Number(r && r.everySeconds) || 5) * 1000);
      });
    };
    ask();
    return () => { alive = false; clearTimeout(timer); };
  }, [currency, tz]);
  const asOf = size ? coverageClock(size.asOf).slice(0, 5) : "";
  return <CoverageCard><div data-testid="coverage-size">
    <button onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="coverage-size-toggle" className="v2-tap" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", boxSizing: "border-box", padding: "12px 14px", border: "none", background: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}>
      <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 13, color: T.ink }}>Payment size</b><span data-testid="coverage-size-when" style={{ fontSize: 11, fontWeight: 700, color: T.inkFaint }}>{down && !size ? "not answering · trying again" : !size ? "checking…" : `Today · up to ${asOf}`}</span></span>
      <CovChevron size={16} color={T.inkFaint} style={{ flexShrink: 0, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.18s ease" }} />
    </button>
    {open ? <div data-testid="coverage-size-rows" style={{ padding: "0 14px 12px" }}>
      {[["Lowest", "lowest"], ["Average", "average"], ["Highest", "highest"]].map(([label, k]) => { const value = size && size[k]; const mv = moves[k]; return <div key={label} data-testid={`coverage-size-${k}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, padding: "8px 0", borderTop: `1px solid ${T.line}` }}><span style={{ fontSize: 12.5, fontWeight: 700, color: T.inkSoft, flexShrink: 0 }}>{label}</span><span style={{ display: "flex", alignItems: "baseline", gap: 6, minWidth: 0 }}>{mv ? <span data-testid={`coverage-size-${k}-move`} aria-label={mv === "up" ? "went up" : "went down"} style={{ fontSize: 10, fontWeight: 800, color: T.accent }}>{mv === "up" ? "▲" : "▼"}</span> : null}<b style={{ fontFamily: T.fontDisplay, fontSize: 14, color: mv ? T.accent : T.ink, minWidth: 0, textAlign: "right", overflowWrap: "anywhere", transition: "color 0.6s ease" }}>{value == null ? "–" : fullFig(value)}</b></span></div>; })}
      {!size ? null : size.average == null ? <div style={{ fontSize: 11, fontWeight: 600, color: T.inkFaint, marginTop: 4 }}>No payments today yet · shows here as soon as one is made</div> : <div style={{ fontSize: 11, fontWeight: 600, color: T.inkFaint, marginTop: 4 }}>{`${coverageCount(size.payments)} ${size.payments === 1 ? "payment" : "payments"} today so far · updates every few seconds`}</div>}
    </div> : null}
  </div></CoverageCard>;
}

function CoverageSubScreen({ title, onBack, right, children }) {
  // The map button floats over every screen; a sub-screen is full-page,
  // so it tells the button to step aside, as Pay & Services does.
  // (0231) The map button is an edge tab now and stays here; this tells
  // the map where the person is instead.
  useAppMapHere("coverage");
  return <div style={{ position: "fixed", inset: 0, zIndex: 330, background: T.bg, display: "flex", flexDirection: "column", overflow: "hidden" }}><div style={{ display: "flex", alignItems: "center", gap: 12, padding: "calc(16px + env(safe-area-inset-top, 0px)) 18px 12px", flexShrink: 0 }}><NavBackButton onClick={onBack} /><span style={{ flex: 1, fontSize: 18, fontWeight: 800, color: T.ink, fontFamily: T.fontDisplay }}>{title}</span>{right}</div><div style={{ flex: 1, minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", padding: "2px 18px 30px", display: "flex", flexDirection: "column", gap: 12 }}>{children}</div></div>;
}

// What stands out, in words.
function coverageInsightText(i, view, money) {
  if (i.kind === "busiest") {
    const when = view.window.bucket === "hour" ? `${coverageBucketLabel(i.key, "hour")} was the busiest hour` : view.window.bucket === "month" ? `${coverageBucketLabel(i.key, "month")} was the busiest month` : `${coverageBucketLabel(i.key, "day", true)} was the busiest day`;
    return [CovCal, `${when}: ${money(i.money)} paid${i.vsPreviousPct != null ? `, ${Math.abs(i.vsPreviousPct).toFixed(0)}% ${i.vsPreviousPct >= 0 ? "more" : "less"} than the same day last time` : ""}.`];
  }
  if (i.kind === "peakHours") return [CovClock, `Most payments (${i.share.toFixed(0)}%) happen between ${coverageHour(i.from)} and ${coverageHour(i.to)}.`];
  if (i.kind === "topCountry") return [CovGlobe, `${i.share.toFixed(0)}% of the money was paid in ${coverageCountryName(i.iso)}.`];
  if (i.kind === "growing") return [CovUp, `${coverageCountryName(i.iso)} is growing: ${money(i.money)} paid, up from ${money(i.previous)} last time.`];
  return [CovInfo, ""];
}

// ── THE DASHBOARD ───────────────────────────────────────────────────────
function CoverageDashboard({ currency = "INR", signedIn = false, onOpenProjects, onOpenMyShare }) {
  const tz = useMemo18(coverageTz, []);
  const [period, setPeriod] = useState76("7d");
  const [view, setView] = useState76(null);
  const [failed, setFailed] = useState76(false);
  const [retry, setRetry] = useState76(0);
  const [screen, setScreen] = useState76("");
  const [metric, setMetric] = useState76("money");
  const [countryIso, setCountryIso] = useState76("");
  const [countryFilter, setCountryFilter] = useState76("active");
  const [impact, setImpact] = useState76(null);
  const [impactPeriod, setImpactPeriod] = useState76("30d");
  const [books, setBooks] = useState76([]);

  useEffect71(() => {
    let live = true;
    setFailed(false);
    GloobalApi.getCoverageView(period, currency, tz).then((v) => {
      if (!live) return;
      if (v) setView(v); else setFailed(true);
    });
    return () => { live = false; };
  }, [period, currency, tz, retry]);
  useEffect71(() => {
    if (!signedIn) return undefined;
    let live = true;
    GloobalApi.getMyImpact(impactPeriod, tz).then((v) => { if (live) setImpact(v); });
    return () => { live = false; };
  }, [signedIn, impactPeriod, tz]);
  useEffect71(() => {
    if (screen !== "trust") return undefined;
    let live = true;
    GloobalApi.getBooksHistory().then((h) => { if (live) setBooks(h); });
    return () => { live = false; };
  }, [screen]);

  const cur = view ? view.currency : currency;
  // 0224: every figure here carries GEU beside the money it is in — the
  // viewer's own money by its sign, a currency they picked by its code.
  // Strings for sentences and the map's pins; GeuTwin where a figure stands
  // on its own, so it gets the bright/dimmed look.
  const lens = useGeuLens();
  const own = String(currency || "INR").toUpperCase();
  const money = (v) => geuTwinText(v, cur, { lens, own });
  const full = (v) => geuTwinText(v, cur, { lens, own, compact: false });
  const moneyFig = (v) => <GeuTwin amount={v} currency={cur} own={own} compact />;
  const fullFig = (v) => <GeuTwin amount={v} currency={cur} own={own} />;
  const periodLabel = (COVERAGE_PERIODS.find(([k]) => k === period) || [])[1] || "";

  // Hooman Projects and Creator Share do not depend on the figures, so they
  // stay reachable while the figures load, or when they could not.
  const links = <>
    <CoverageCard onClick={onOpenProjects} label="Hooman Projects" style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}><span style={{ width: 34, height: 34, borderRadius: 11, background: T.accentSoft, display: "grid", placeItems: "center", flexShrink: 0 }}><CovProjects size={17} color={T.accent} /></span><b style={{ flex: 1, fontSize: 13.5, color: T.ink }}>H<SingleOMark before="" after="" /><SingleOMark before="" after="" />man Projects</b><CovChevron size={16} color={T.inkFaint} /></CoverageCard>
    {signedIn ? <CoverageCard onClick={() => setScreen("liquidity")} label="Liquidity" style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}><span style={{ width: 34, height: 34, borderRadius: 11, background: T.accentSoft, display: "grid", placeItems: "center", flexShrink: 0 }}><LiqBank size={17} color={T.accent} /></span><span style={{ flex: 1 }}><b data-testid="coverage-liquidity" style={{ display: "block", fontSize: 13.5, color: T.ink }}>Liquidity</b><span style={{ fontSize: 11.5, fontWeight: 600, color: T.inkSoft }}>Total GLOOBAL bank, who holds the most, and your place</span></span><CovChevron size={16} color={T.inkFaint} /></CoverageCard> : null}
    {onOpenMyShare ? <CoverageCard onClick={onOpenMyShare} label="Creator Share" style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}><span style={{ width: 34, height: 34, borderRadius: 11, background: T.accentSoft, display: "grid", placeItems: "center", flexShrink: 0 }}><CovPie size={17} color={T.accent} /></span><b style={{ flex: 1, fontSize: 13.5, color: T.ink }}>Creator Share</b><CovChevron size={16} color={T.inkFaint} /></CoverageCard> : null}
  </>;

  // ── LIQUIDITY ── who holds what, and where you stand. Signed in only:
  // it is the one Coverage screen with per-person figures. Its own read,
  // so it opens even when the dashboard's figures could not load.
  const liquidity = screen === "liquidity" && signedIn ? <LiquidityBoardScreen currency={cur} onBack={() => setScreen("")} /> : null;
  if (!view) {
    return <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "0 18px 24px" }}>{liquidity}<div role="status" style={{ padding: "32px 0 8px", textAlign: "center", color: T.inkSoft, fontSize: 13, fontWeight: 600 }}>{failed ? "Couldn't load the numbers just now." : "Loading GLOOBAL Coverage…"}{failed ? <button onClick={() => setRetry((n) => n + 1)} style={{ display: "block", margin: "12px auto 0", padding: "8px 16px", borderRadius: 999, border: `1.5px solid ${T.line}`, background: T.surface, color: T.ink, fontWeight: 700, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>Try again</button> : null}</div>{links}</div>;
  }

  const k = view.kpis;
  const t = view.trust;
  const lit = {};
  view.byCountry.filter((c) => c.people > 0 || c.payments > 0).forEach((c, i) => { lit[c.iso] = COVERAGE_LIT[i % COVERAGE_LIT.length]; });
  const top = view.byCountry[0];
  const arcs = (view.corridors || []).map((c) => ({ from: c.from, to: c.to, color: "#FB923C" }));
  const per100 = view.split.per100;
  const splitParts = per100 ? [
    { value: per100.reached, color: "#5B34E6", label: "goes to the person or shop" },
    { value: per100.creatorShare, color: "#0E7490", label: "back to the payer (Creator Share)" },
    { value: per100.gloobal, color: "#C2410C", label: "GLOOBAL keeps" },
    { value: per100.fees, color: "#16A34A", label: "fees" }
  ] : null;
  const ratesAge = coverageAgeHours(t.rates.newestFetchedAt);

  const trustTiles = [
    { key: "books", Icon: CovScale, title: "Adds up", sub: t.books.ok ? "yes ✓" : `${money(Math.abs(t.books.difference))} ${t.books.difference < 0 ? "missing" : "extra"}`, ok: t.books.ok },
    { key: "data", Icon: CovData, title: "Counted", sub: `${coverageCount(t.data.exact)} of ${coverageCount(t.data.rows)}`, ok: t.data.complete && t.data.exact === t.data.rows },
    { key: "rates", Icon: CovRates, title: "Rates", sub: ratesAge == null ? "not yet" : `${ratesAge} h ago`, ok: ratesAge != null && ratesAge <= t.rates.maxAgeHours },
    { key: "test", Icon: CovTest, title: "Test money", sub: "not real yet", ok: null }
  ];

  // ── HOME ──
  const home = <div style={{ display: "flex", flexDirection: "column", gap: 11, padding: "0 18px 30px" }}>
    <div data-testid="coverage-map" style={{ background: "#15112B", color: "#fff", borderRadius: 24, overflow: "hidden", boxShadow: "0 16px 34px rgba(21,17,43,0.35)" }}>
      <div style={{ padding: "12px 14px 0", display: "flex", justifyContent: "space-between", alignItems: "center" }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.8, color: "#86EFAC", background: "rgba(34,197,94,0.12)", padding: "4px 8px", borderRadius: 999 }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#22C55E" }} />LIVE</span><span style={{ fontSize: 11, color: "#A9A3C9", fontWeight: 600 }}>{`updated ${coverageClock(view.generatedAt).slice(0, 5)}`}</span></div>
      <CoverageDotMap lit={lit} arcs={arcs} pins={top && top.people ? [{ iso: top.iso, color: "#8B5CF6", label: `${coverageCountryName(top.iso)} ${money(top.money)}` }] : []} onPick={(iso) => { setCountryIso(iso); setScreen("country"); }} />
      <div style={{ padding: "0 16px 14px", display: "flex", flexWrap: "wrap", gap: "4px 10px", justifyContent: "space-between", alignItems: "flex-end" }}><div><div style={{ fontSize: 11.5, color: "#A9A3C9", fontWeight: 600 }}>{`Money paid · ${periodLabel}`}</div><div style={{ fontFamily: T.fontDisplay, fontWeight: 700, fontSize: 32, lineHeight: 1.1 }} data-testid="coverage-money">{moneyFig(k.money.value)}</div></div>{k.money.previous != null ? <div style={{ textAlign: "right", marginLeft: "auto", minWidth: 110 }}><div style={{ fontSize: 12, fontWeight: 800, color: k.money.changePct == null || k.money.changePct >= 0 ? "#86EFAC" : "#FCA5A5" }}>{k.money.changePct == null ? "first time" : `${k.money.changePct >= 0 ? "▲" : "▼"} ${Math.abs(k.money.changePct) > 999 ? "999%+" : `${Math.abs(k.money.changePct).toFixed(0)}%`}`}</div><div style={{ fontSize: 11, color: "#A9A3C9", fontWeight: 600 }}>{`${money(k.money.previous)} the ${period === "today" ? "day" : periodLabel} before`}</div></div> : null}</div>
    </div>
    <CoveragePeriodSwitch value={period} onChange={setPeriod} />
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>{[
      ["Payments", coverageCount(k.payments.value), k.payments.changePct, () => { setMetric("payments"); setScreen("analyse"); }],
      ["People", coverageCount(k.people.total), null, () => setScreen("countries"), `${coverageCount(k.people.joined)} joined`],
      ["Countries", String(k.countries.active), null, () => setScreen("countries"), `of ${k.countries.total} paying`]
    ].map(([label, value, change, onClick, sub]) => <CoverageCard key={label} onClick={onClick} label={`${label} ${value}`} style={{ padding: "10px 11px" }}><span style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: T.inkSoft }}>{label}</span><b style={{ display: "block", fontFamily: T.fontDisplay, fontSize: 20, color: T.ink, marginTop: 2 }}>{value}</b>{sub ? <span style={{ fontSize: 10.5, fontWeight: 800, color: T.inkFaint }}>{sub}</span> : <CoverageChange pct={change} />}</CoverageCard>)}</div>
    <CoverageCard onClick={() => { setMetric("money"); setScreen("analyse"); }} label="Money over time" style={{ padding: "11px 14px 6px" }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><b style={{ fontSize: 13.5, color: T.ink }}>Money over time</b><span style={{ fontSize: 11, color: T.inkFaint, fontWeight: 600 }}>{view.previousSeries ? "now ━  before ┈" : ""}</span></div><CoverageAreaChart series={view.series} previous={view.previousSeries} labelOf={(key) => coverageBucketLabel(key, view.window.bucket)} money={money} axis={(v) => coverageMoney(v, cur)} bars="payments" />{coverageBestQuiet(view.series, view.window.bucket, (key) => coverageBucketLabel(key, view.window.bucket), money) ? <span data-testid="coverage-home-story" style={{ display: "block", fontSize: 11.5, color: T.inkSoft, fontWeight: 700, margin: "2px 0 6px", lineHeight: 1.4 }}>{coverageBestQuiet(view.series, view.window.bucket, (key) => coverageBucketLabel(key, view.window.bucket), money)}</span> : null}</CoverageCard>
    <CoverageLive />
    <CoverageSizeToday currency={currency} tz={tz} fullFig={fullFig} />
    <CoverageSection title="Can you trust these numbers?" action="See how" onAction={() => setScreen("trust")} />
    <div data-testid="coverage-trust" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>{trustTiles.map((x) => <CoverageCard key={x.key} onClick={() => setScreen("trust")} label={`${x.title}: ${x.sub}`} style={{ padding: "9px 4px 8px", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, textAlign: "center" }}><x.Icon size={18} color={x.ok === true ? "#0F8A4F" : x.ok === false ? "#B45309" : T.inkSoft} /><b style={{ fontSize: 11, color: T.ink }}>{x.title}</b><span style={{ fontSize: 9.5, fontWeight: 700, color: T.inkFaint, lineHeight: 1.2 }}>{x.sub}</span></CoverageCard>)}</div>
    {per100 ? <CoverageCard onClick={() => setScreen("split")} label="Where your money goes" style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}><CoverageDonut parts={splitParts.filter((p) => p.value > 0)} size={54} thickness={9} /><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 13.5, color: T.ink }}>{`Where every ${geuTwinText(100, cur, { lens, own, whole: true })} goes`}</b><span style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600 }}>{`${full(per100.reached)} to the person or shop · ${full(per100.creatorShare)} back to the payer · no fees`}</span></span><CovChevron size={16} color={T.inkFaint} /></CoverageCard> : null}
    {signedIn ? <CoverageCard onClick={() => setScreen("impact")} label="My impact" style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}><span style={{ width: 34, height: 34, borderRadius: 11, background: T.accentSoft, display: "grid", placeItems: "center", flexShrink: 0 }}><CovSpark size={17} color={T.accent} /></span><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 13.5, color: T.ink }}>My impact</b><span style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600 }}>{impact ? `${geuTwinText(impact.paid, impact.currency, { lens, own })} paid · ${impact.projects.length} project${impact.projects.length === 1 ? "" : "s"} helped · only you see this` : "Only you see this"}</span></span><CovChevron size={16} color={T.inkFaint} /></CoverageCard> : null}
    {links}
    {signedIn ? <button onClick={() => setScreen("open")} data-testid="coverage-our-numbers" style={{ border: "none", background: "none", padding: "4px 0", cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, color: T.accent, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}><CovSheet size={15} />See our numbers and check them yourself</button> : null}
  </div>;

  // ── ANALYSE ──
  const analyse = screen === "analyse" ? <CoverageSubScreen title="Money over time" onBack={() => setScreen("")}>
    <div role="tablist" aria-label="Show" style={{ display: "flex", gap: 6 }}>{[["money", "Money paid"], ["payments", "Number of payments"]].map(([kk, l]) => <button key={kk} role="tab" aria-selected={metric === kk} onClick={() => setMetric(kk)} style={{ padding: "7px 13px", borderRadius: 999, fontSize: 12.5, fontWeight: 800, border: `1.5px solid ${metric === kk ? T.ink : T.line}`, background: metric === kk ? T.ink : T.surface, color: metric === kk ? T.surface : T.inkSoft, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>)}</div>
    <CoveragePeriodSwitch value={period} onChange={setPeriod} />
    <CoverageCard style={{ padding: "12px 14px 8px" }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><b style={{ fontFamily: T.fontDisplay, fontSize: 26, color: T.ink }}>{metric === "money" ? moneyFig(k.money.value) : k.payments.value}</b><CoverageChange pct={metric === "money" ? k.money.changePct : k.payments.changePct} /></div><CoverageChartReader view={view} metric={metric} money={money} axisMoney={(v) => coverageMoney(v, cur)} /><div style={{ fontSize: 11, color: T.inkFaint, fontWeight: 600, margin: "2px 0 4px" }}>{`${view.previousSeries ? "Solid line: now. Dashed line: the same days before." : "Since GLOOBAL started, month by month."}${metric === "money" ? " Bars: number of payments." : ""}`}</div>{coverageBestQuiet(view.series, view.window.bucket, (key) => coverageBucketLabel(key, view.window.bucket), money) ? <div data-testid="coverage-chart-story" style={{ fontSize: 12, color: T.ink, fontWeight: 700, margin: "6px 0 6px", lineHeight: 1.45 }}>{coverageBestQuiet(view.series, view.window.bucket, (key) => coverageBucketLabel(key, view.window.bucket), money)}</div> : null}</CoverageCard>
    {view.insights.length ? <CoverageCard><div style={{ padding: "11px 14px 3px", fontSize: 13.5, fontWeight: 800, color: T.ink }}>What we noticed</div>{view.insights.map((i, n) => {
      const [Icon, text] = coverageInsightText(i, view, money);
      return <div key={n} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "9px 14px", borderTop: n ? `1px solid ${T.line}` : "none", fontSize: 12.5, fontWeight: 600, lineHeight: 1.45, color: T.ink }}><span style={{ width: 24, height: 24, borderRadius: 8, background: T.accentSoft, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={13} color={T.accent} /></span><span>{text}</span></div>;
    })}</CoverageCard> : null}
    <CoverageCard style={{ padding: "11px 14px" }}><div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}><b style={{ fontSize: 13, color: T.ink }}>When people pay</b><span style={{ fontSize: 11, color: T.inkFaint, fontWeight: 600 }}>{`darker = more · ${periodLabel}`}</span></div><CoverageHeatGrid rows={view.heat.rows} columns={view.heat.columns} data={view.heat.data} /></CoverageCard>
    <CoverageCard><div style={{ padding: "11px 14px 4px", fontSize: 13.5, fontWeight: 800, color: T.ink }}>How we count</div><CoverageRow k="We count" v="Every payment that went through, in the amount the payer paid" /><CoverageRow k="We leave out" v={`Payments that failed, ${COIN_TICKER} coins, and the Creator Share (it is already inside the payment)`} /><CoverageRow k="Payments counted" v={`${t.data.exact} of ${t.data.rows}`} /><CoverageRow k="Currencies we could not convert" v={t.data.unconvertibleCurrencies.length ? t.data.unconvertibleCurrencies.join(", ") : "None"} color={t.data.unconvertibleCurrencies.length ? "#B45309" : "#0F8A4F"} /></CoverageCard>
  </CoverageSubScreen> : null;

  // ── EVERY 100 ──
  const split = screen === "split" && per100 ? <CoverageSubScreen title={`Where every ${geuTwinText(100, cur, { lens, own, whole: true })} goes`} onBack={() => setScreen("")}>
    <CoveragePeriodSwitch value={period} onChange={setPeriod} />
    <CoverageCard style={{ padding: "14px 10px 6px" }}><CoverageFlow currency={cur} own={own} parts={[splitParts[0], splitParts[1], splitParts[2], splitParts[3]]} /></CoverageCard>
    <CoverageCard><CoverageRow k="Fees you pay" v={fullFig(view.split.fees)} color="#0F8A4F" /><CoverageRow k="GLOOBAL keeps from your payment" v={fullFig(view.split.gloobal)} color="#0F8A4F" /><CoverageRow k="Adds up to" v={`${full(per100.reached + per100.creatorShare + per100.gloobal + per100.fees)} ✓`} /><CoverageRow k="Worked out from" v={`${money(view.split.paid)} paid · ${periodLabel}`} /><CoverageRow k="Extra GLOOBAL gave people" v={money(view.split.payoutsOnTop)} /></CoverageCard>
    <div style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600, textAlign: "center", lineHeight: 1.45 }}>The thicker the band, the bigger the part. The Creator Share comes back to the person who paid and grows in their My Assets. "Extra GLOOBAL gave people" is interest and invite rewards that GLOOBAL pays from its own pocket; it never comes out of a payment.</div>
  </CoverageSubScreen> : null;

  // ── TRUST ──
  const b = t.books;
  const trust = screen === "trust" ? <CoverageSubScreen title="Can you trust these numbers?" onBack={() => setScreen("")}>
    <CoverageCard style={{ padding: 14 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><b style={{ fontSize: 14, color: T.ink }}>Does the money add up?</b><CoveragePill tone={b.ok ? "ok" : "bad"}>{b.ok ? <><CovCheck size={11} strokeWidth={3.5} />Yes, exactly</> : `${money(Math.abs(b.difference))} ${b.difference < 0 ? "missing" : "extra"}`}</CoveragePill></div>
      <div style={{ display: "flex", gap: 14, marginTop: 12, alignItems: "flex-end" }}><div style={{ flex: 1 }}><div style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600, marginBottom: 5 }}>Should be here</div><div style={{ height: 104, borderRadius: 12, background: "linear-gradient(#C4B5FD,#7C3AED)", display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: 8, color: "#fff", fontWeight: 800, fontSize: 12.5 }}><span>{moneyFig(b.should)}</span><span style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.9, marginTop: 2 }}>all money in, minus money out</span></div></div><div style={{ fontFamily: T.fontDisplay, fontWeight: 700, fontSize: 26, color: b.ok ? "#0F8A4F" : "#B42318", paddingBottom: 40 }}>{b.ok ? "=" : "≠"}</div><div style={{ flex: 1 }}><div style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600, marginBottom: 5 }}>Is here</div><div style={{ height: Math.max(40, Math.min(104 * (b.should > 0 ? b.does / b.should : 1), 140)), borderRadius: 12, background: "#5B34E6", display: "flex", alignItems: "flex-end", padding: 8, color: "#fff", fontWeight: 800, fontSize: 12.5 }}>{moneyFig(b.does)}</div></div></div>
      {/* (30 Nov) Three short rows, not a paragraph: what "Is here" is made of. */}
      <div data-testid="coverage-is-here" style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 5 }}>{[["People's accounts", b.parts.balances], ["Country pools · test money", b.parts.pools], ["Creator Share kept for people", b.parts.custody], ...(b.parts.feesHeld ? [["PayLater fees for the partner bank", b.parts.feesHeld]] : []), ...(b.parts.addedAssets ? [["Added to My Assets by people", b.parts.addedAssets]] : [])].map(([label, value]) => <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, fontSize: 12, fontWeight: 600, color: T.inkSoft }}><span>{label}</span><b style={{ color: T.ink, fontWeight: 800, whiteSpace: "nowrap" }}>{money(value)}</b></div>)}</div>
      <div style={{ fontSize: 11, color: T.inkFaint, fontWeight: 600, marginTop: 8, lineHeight: 1.45 }}>{`Checked daily · last ${coverageClock(b.checkedAt).slice(0, 5)} · ${b.currencies} currenc${b.currencies === 1 ? "y" : "ies"}${b.unconvertible.length ? ` · could not convert ${b.unconvertible.join(", ")}` : ""}${b.unopened ? ` · ${b.unopened} corridor${b.unopened === 1 ? "" : "s"} never opened, not counted` : ""}${b.legacy ? ` · ${money(Math.abs(b.legacy))} set aside on ${new Date(b.legacySince).toLocaleDateString([], { day: "numeric", month: "short" })}` : ""}`}</div>
      {books.length ? <div style={{ display: "flex", gap: 4, marginTop: 10 }}>{books.slice().reverse().map((d) => <div key={d.day} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}><span style={{ width: 24, height: 24, borderRadius: "50%", display: "grid", placeItems: "center", background: d.ok ? "#E5F4EC" : "#FDE8E8" }}>{d.ok ? <CovCheck size={12} color="#0F8A4F" strokeWidth={3.5} /> : <CovMinus size={12} color="#B42318" strokeWidth={3.5} />}</span><span style={{ fontSize: 10, color: T.inkFaint, fontWeight: 700 }}>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString([], { weekday: "short" })}</span></div>)}</div> : null}
    </CoverageCard>
    <CoverageCard>{[
      [CovData, t.data.complete ? "#0F8A4F" : "#B45309", "Every payment counted", !t.data.rows ? "No payments in this period yet" : `${coverageCount(t.data.exact)} of ${coverageCount(t.data.rows)} payments counted${t.data.unconvertibleCurrencies.length ? ` · could not convert ${t.data.unconvertibleCurrencies.join(", ")}` : " · every currency converted"}`, t.data.complete ? "ok" : "wait", !t.data.rows ? "—" : t.data.complete ? "✓" : "!"],
      [CovRates, ratesAge != null && ratesAge <= t.rates.maxAgeHours ? "#0F8A4F" : "#B45309", "Currency rates up to date", ratesAge == null ? "No rates yet" : `Last updated at ${coverageClock(t.rates.newestFetchedAt).slice(0, 5)} · we refresh them every ${t.rates.maxAgeHours} hours`, ratesAge != null && ratesAge <= t.rates.maxAgeHours ? "ok" : "wait", ratesAge == null ? "—" : `${ratesAge} h ago`],
      [CovTest, T.inkSoft, "This is test money", "Balances are not real money until a bank partner is connected", "info", "Info"]
    ].map(([Icon, col, title, sub, tone, pill], n) => <div key={title} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", borderTop: n ? `1px solid ${T.line}` : "none" }}><Icon size={18} color={col} /><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 13.5, color: T.ink }}>{title}</b><span style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600 }}>{sub}</span></span><CoveragePill tone={tone}>{pill}</CoveragePill></div>)}</CoverageCard>
    {signedIn ? <CoverageCard onClick={() => setScreen("open")} label="Our numbers" style={{ padding: "11px 14px", display: "flex", alignItems: "center", gap: 10 }}><CovSheet size={18} color={T.accent} /><span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 13, color: T.ink }}>Our numbers</b><span style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600 }}>Weeks, months, every day's check · totals only</span></span><CovChevron size={18} color={T.accent} /></CoverageCard> : null}
  </CoverageSubScreen> : null;

  // ── COUNTRIES ──
  const withPeople = view.byCountry.filter((c) => c.people > 0);
  const active = view.byCountry.filter((c) => c.payments > 0);
  const quiet = withPeople.filter((c) => c.payments === 0);
  const maxMoney = Math.max(1, ...view.byCountry.map((c) => c.money));
  const countryRow = (c, rank) => <button key={c.iso} data-testid={`coverage-country-${c.iso}`} onClick={() => { setCountryIso(c.iso); setScreen("country"); }} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", border: "none", borderTop: rank > 1 ? `1px solid ${T.line}` : "none", background: "none", width: "100%", textAlign: "left", cursor: "pointer", fontFamily: "inherit" }}>{rank ? <span style={{ width: 16, fontWeight: 800, color: T.inkFaint, fontSize: 12 }}>{rank}</span> : null}<FlagEmoji flag={coverageCountryFlag(c.iso)} width={26} height={18} radius={4} /><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b style={{ fontSize: 13.5, color: T.ink }}>{coverageCountryName(c.iso)}</b><b style={{ fontSize: 13.5, color: T.ink }}>{moneyFig(c.money)}</b></span><span style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}><span style={{ flex: 1, height: 6, borderRadius: 3, background: T.surfaceAlt, overflow: "hidden" }}><span style={{ display: "block", width: `${(c.money / maxMoney) * 100}%`, height: "100%", background: T.accent }} /></span><span style={{ fontSize: 10.5, color: T.inkFaint, fontWeight: 700, whiteSpace: "nowrap" }}>{`${c.payments} payments · ${c.people} people`}</span></span></span></button>;
  const allCountries = typeof ALL_COUNTRIES !== "undefined" && Array.isArray(ALL_COUNTRIES) ? ALL_COUNTRIES : [];
  const countries = screen === "countries" ? <CoverageSubScreen title="Countries" onBack={() => setScreen("")}>
    <CoverageCard style={{ padding: "8px 6px 4px", background: "#15112B" }}><CoverageDotMap lit={lit} arcs={arcs} pins={active.slice(0, 1).map((c) => ({ iso: c.iso, color: "#8B5CF6", label: `${coverageCountryName(c.iso)} ${money(c.money)}` }))} onPick={(iso) => { setCountryIso(iso); setScreen("country"); }} /></CoverageCard>
    <CoveragePeriodSwitch value={period} onChange={setPeriod} />
    <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>{[["active", `With payments · ${active.length}`], ["quiet", `No payments yet · ${quiet.length}`], ["all", `All ${k.countries.total}`]].map(([kk, l]) => <button key={kk} onClick={() => setCountryFilter(kk)} aria-pressed={countryFilter === kk} style={{ padding: "7px 12px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, border: `1.5px solid ${countryFilter === kk ? T.ink : T.line}`, background: countryFilter === kk ? T.ink : T.surface, color: countryFilter === kk ? T.surface : T.inkSoft, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>)}</div>
    <CoverageCard>{countryFilter === "active" ? (active.length ? active.map((c, i) => countryRow(c, i + 1)) : <div style={{ padding: 16, fontSize: 12.5, color: T.inkFaint, textAlign: "center" }}>No payments in this period yet.</div>)
      : countryFilter === "quiet" ? (quiet.length ? quiet.map((c, i) => countryRow(c, 0)) : <div style={{ padding: 16, fontSize: 12.5, color: T.inkFaint, textAlign: "center" }}>Every country with people has payments.</div>)
        : allCountries.map((c, i) => countryRow(view.byCountry.find((x) => x.iso === c.iso) || { iso: c.iso, money: 0, payments: 0, people: 0 }, 0))}</CoverageCard>
    {countryFilter === "active" ? <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "11px 14px", borderRadius: 16, background: T.surfaceAlt, fontSize: 12, color: T.inkSoft, fontWeight: 600 }}><CovInfo size={15} />{`${Math.max(0, k.countries.total - withPeople.length)} countries have no one on GLOOBAL yet. You can see them under All ${k.countries.total}.`}</div> : null}
  </CoverageSubScreen> : null;

  // ── ONE COUNTRY ──
  const cRow = view.byCountry.find((c) => c.iso === countryIso) || { iso: countryIso, money: 0, payments: 0, people: 0 };
  const cats = ((view.categories || {})[countryIso] || []);
  const catTotal = cats.reduce((a, c) => a + c.payments, 0);
  const catParts = cats.slice(0, 5).map((c, i) => ({ value: c.payments, color: COVERAGE_PALETTE[i], label: COVERAGE_CATEGORY_LABEL[c.key] || c.key }));
  if (cats.length > 5) catParts.push({ value: cats.slice(5).reduce((a, c) => a + c.payments, 0), color: COVERAGE_PALETTE[5], label: "Everything else" });
  const country = screen === "country" ? <CoverageSubScreen title={coverageCountryName(countryIso)} onBack={() => setScreen("countries")} right={<FlagEmoji flag={coverageCountryFlag(countryIso)} width={30} height={21} radius={4} />}>
    <CoveragePeriodSwitch value={period} onChange={setPeriod} />
    <CoverageCard style={{ padding: "12px 14px", display: "flex", gap: 12, alignItems: "center" }}><div style={{ width: 140, flexShrink: 0, background: "#15112B", borderRadius: 14, overflow: "hidden" }}><CoverageDotMap crop={countryIso} lit={{ [countryIso]: "#A78BFA" }} land="#3A3360" /></div><div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}><div><div style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600 }}>Money paid</div><b style={{ fontFamily: T.fontDisplay, fontSize: 22, color: T.ink }}>{moneyFig(cRow.money)}</b></div><div><div style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600 }}>Payments</div><b style={{ fontFamily: T.fontDisplay, fontSize: 18, color: T.ink }}>{cRow.payments}</b></div><div><div style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600 }}>People</div><b style={{ fontFamily: T.fontDisplay, fontSize: 18, color: T.ink }}>{cRow.people}</b></div></div></CoverageCard>
    <CoverageSection title="What people paid for" />
    {catTotal ? <CoverageCard style={{ padding: "12px 14px", display: "flex", gap: 14, alignItems: "center" }}><CoverageDonut parts={catParts} size={104} thickness={16} center={String(catTotal)} sub="payments" /><div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>{catParts.map((p) => <div key={p.label} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 700, color: T.ink }}><span style={{ width: 9, height: 9, borderRadius: 3, background: p.color, flexShrink: 0 }} /><span style={{ flex: 1, minWidth: 0 }}>{p.label}</span><b>{`${Math.round((p.value / catTotal) * 100)}%`}</b></div>)}</div></CoverageCard> : <CoverageCard style={{ padding: 16, fontSize: 12.5, color: T.inkFaint, textAlign: "center" }}>No payments here in this period.</CoverageCard>}
    <div style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600, textAlign: "center" }}>Share of payments by the kind of shop. We never show what one shop earns.</div>
  </CoverageSubScreen> : null;

  // ── MY IMPACT ──
  const imp = impact;
  const impParts = imp ? [
    { value: imp.split.reached, color: "#5B34E6", label: "Went to people and shops" },
    { value: imp.split.creatorShare, color: "#0E7490", label: "Came back to you (Creator Share)" },
    { value: imp.split.projects, color: "#16A34A", label: "Went to Hooman Projects" },
    { value: imp.split.gloobal + imp.split.fees, color: "#C2410C", label: "Kept by GLOOBAL or fees" }
  ] : [];
  // 0206: the ring, bigger, with the legend as full-width rows under it;
  // "of every ₹100"; three counts; the sum. Figures carry their GEU twin.
  const impCur = imp ? imp.currency : cur;
  const impOwn = String(currency || "INR").toUpperCase();
  // Exact to the paisa below a lakh, then ₹25.8L / ₹44Cr, as Our numbers does.
  const impFig = (v) => { const n = Math.abs(Number(v) || 0); return <GeuTwin amount={v} currency={impCur} own={impOwn} compact={n >= 1e5} />; };
  const impExact = (v) => <GeuTwin amount={v} currency={impCur} own={impOwn} />;
  const impactPeriodWord = { "7d": "7 days", "30d": "30 days", all: "" }[impactPeriod] || "";
  const impKeys = ["reached", "back", "projects", "kept"];
  const impactScreen = screen === "impact" ? <CoverageSubScreen title="My impact" onBack={() => setScreen("")} right={<CoveragePill tone="info"><CovLock size={11} />Only you</CoveragePill>}>
    <CoveragePeriodSwitch value={impactPeriod} onChange={setImpactPeriod} options={[["7d", "7 days"], ["30d", "30 days"], ["all", "All"]]} />
    {!imp ? <div style={{ padding: 20, textAlign: "center", fontSize: 13, color: T.inkFaint }}>Loading…</div> : (() => {
      const parts = [
        { ...impParts[0], label: "Went to people & shops" },
        { ...impParts[1], label: "Came back to you", sub: "Creator Share" },
        { ...impParts[2], label: "Hooman Projects" },
        { ...impParts[3], label: "Kept by GLOOBAL / fees" }
      ];
      const per = impactPer100(parts.map((p) => p.value), imp.paid);
      const per100Money = (v) => geuTwinText(v, impCur, { lens, own: impOwn, compact: false });
      const hundred = geuTwinText(100, impCur, { lens, own: impOwn, whole: true });
      const chips = [
        [0, `${per100Money(per[0])} went to them`],
        [1, `${per100Money(per[1])} came back`],
        ...(per[2] > 0 ? [[2, `${per100Money(per[2])} to projects`]] : []),
        [3, per[3] > 0 ? `${per100Money(per[3])} kept by GLOOBAL` : `${geuTwinText(0, impCur, { lens, own: impOwn, whole: true })} kept by GLOOBAL`]
      ];
      const payTxt = impactCount(imp.payments), payeeTxt = impactCount(imp.payees);
      const growTxt = geuTwinText(imp.growingInMyAssets, impCur, { lens, own: impOwn });
      return <>
        <CoverageCard style={{ padding: "16px 14px 6px", display: "flex", flexDirection: "column", alignItems: "center" }}>
          <ImpactRing parts={parts} paid={imp.paid} payments={imp.payments} currency={impCur} own={impOwn} />
          <div style={{ width: "100%", marginTop: 12 }}>{parts.map((p, i) => <div key={impKeys[i]} data-testid={`impact-row-${impKeys[i]}`} style={{ display: "flex", alignItems: "center", gap: 9, padding: "10px 2px", borderTop: i ? `1px solid ${T.line}` : "none", fontSize: 13, fontWeight: 700, color: T.ink }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: p.color, flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0 }}><span style={{ lineHeight: 1.25, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.label}</span>{p.sub ? <span style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: T.inkFaint }}>{p.sub}</span> : null}</span>
            <span style={{ fontSize: 11, fontWeight: 800, color: T.inkFaint, flexShrink: 0, minWidth: 34, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{impactPct(p.value, imp.paid)}</span>
            <b style={{ flexShrink: 0, fontWeight: 900, fontVariantNumeric: "tabular-nums", color: p.value > 0 ? T.ink : T.inkFaint }}>{impFig(p.value)}</b>
          </div>)}</div>
        </CoverageCard>
        {imp.paid > 0 ? <>
          <CoverageSection title={`Of every ${hundred} you paid`} />
          <div data-testid="impact-per100" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{chips.map(([i, text]) => <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: T.surface, boxShadow: T.shadowCard, borderRadius: 12, padding: "8px 10px", fontSize: 12, fontWeight: 800, color: T.ink, whiteSpace: "nowrap" }}><span style={{ width: 8, height: 8, borderRadius: 3, background: parts[i].color }} />{text}</span>)}</div>
        </> : <div style={{ fontSize: 12.5, color: T.inkFaint, fontWeight: 600, textAlign: "center" }}>{impactPeriodWord ? `No payments in these ${impactPeriodWord}. Pay someone and it shows here.` : "No payments yet. Pay someone and it shows here."}</div>}
        <div data-testid="impact-stats" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>{[
          ["payments", payTxt, Number(imp.payments) === 1 ? "payment" : "payments", T.ink, impactCountPx(payTxt)],
          ["payees", payeeTxt, Number(imp.payees) === 1 ? "person or shop" : "people & shops", T.ink, impactCountPx(payeeTxt)],
          ["growing", <GeuTwin amount={imp.growingInMyAssets} currency={impCur} own={impOwn} compact />, "growing in My Assets", "#0F8A4F", growTxt.length <= 10 ? 15 : growTxt.length <= 13 ? 13 : 11]
        ].map(([key, value, label, color, px]) => <CoverageCard key={key} style={{ padding: "11px 8px", textAlign: "center", minWidth: 0 }}><b data-testid={`impact-stat-${key}`} style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 27, fontFamily: T.fontDisplay, fontWeight: 700, fontSize: px, color, whiteSpace: "nowrap" }}>{value}</b><span style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: T.inkSoft, lineHeight: 1.3 }}>{label}</span></CoverageCard>)}</div>
        <CoverageCard style={{ padding: "11px 14px" }}><div data-testid="impact-adds-up" style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 6, rowGap: 2, fontSize: 13, fontWeight: 800, color: "#0F8A4F" }}><span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><CovCheck size={13} strokeWidth={3.5} />Adds up to</span><span>{impExact(imp.paid)}</span></div></CoverageCard>
        <CoverageSection title="Projects you helped" action="See projects ›" onAction={onOpenProjects} />
        {imp.projects.length ? <CoverageCard>{imp.projects.map((p, i) => <div key={p.id} data-testid="impact-project" style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", borderTop: i ? `1px solid ${T.line}` : "none" }}>
          <span style={{ width: 36, height: 36, borderRadius: 12, background: "#DCFCE7", display: "grid", placeItems: "center", flexShrink: 0 }}><CovProjects size={17} color="#166534" /></span>
          <span style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 13, color: T.ink, lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.title}</b><span style={{ fontSize: 11, color: T.inkFaint, fontWeight: 700 }}>{p.category}</span></span>
          <b style={{ flexShrink: 0, fontSize: 13, fontWeight: 900, color: T.ink }}>{impFig(p.given)}</b>
        </div>)}</CoverageCard>
          : <CoverageCard onClick={onOpenProjects} label="Find a Hooman Project" style={{ padding: "14px", display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ width: 40, height: 40, borderRadius: 13, background: "#DCFCE7", display: "grid", placeItems: "center", flexShrink: 0 }}><CovProjects size={18} color="#166534" /></span>
            <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 13.5, color: T.ink }}>{impactPeriodWord ? `None in these ${impactPeriodWord}` : "None yet"}</b><span style={{ fontSize: 11.5, color: T.inkSoft, fontWeight: 600 }}>A Hooman Project you give to shows here.</span></span>
            <span style={{ fontSize: 12.5, fontWeight: 800, color: T.accent, whiteSpace: "nowrap" }}>Find one ›</span>
          </CoverageCard>}
        <div style={{ fontSize: 11.5, color: T.inkFaint, fontWeight: 600, textAlign: "center", lineHeight: 1.45 }}>Made from your own payments. Only you can see this, and it is never part of the public numbers.</div>
      </>;
    })()}
  </CoverageSubScreen> : null;

  // ── OUR NUMBERS (0197) ──
  // The totals behind this screen, in the app only — the CSV downloads are
  // gone. See features/coverage/OurNumbers.jsx.
  const open = screen === "open" && signedIn ? <OurNumbersScreen currency={cur} onBack={() => setScreen("")} /> : null;

  return <>{home}{analyse}{split}{trust}{countries}{country}{impactScreen}{open}{liquidity}</>;
}
