// src/features/offline/offlinePay.jsx
//
// Pay with no internet, on the phone (server/lib/offlinePay.js).
//   - This phone makes its own signing key (WebCrypto, P-256). The private
//     half is created unexportable and kept in IndexedDB: it can sign, and
//     can never be read out, by this app or anyone.
//   - The OFFLINE POCKET: money set aside, with the PIN, while online.
//     GLOOBAL signs a certificate naming this phone's key and the amount.
//   - PAY: the shop's GLOOBAL QR (or its GLOOBAL ID) and an amount; the phone
//     writes a numbered note, signs it, and shows certificate + note as a QR.
//     It never lets the notes add up to more than the pocket.
//   - RECEIVE: the shop scans that QR and checks both signatures — GLOOBAL's
//     on the certificate, the payer's phone's on the note — with no internet.
//   - Whichever phone is online first brings the notes in, and GLOOBAL pays.
import { useState as useStateOf, useEffect as useEffectOf, useRef as useRefOf } from "react";
import { WifiOff as OfWifiOff, Wifi as OfWifi, QrCode as OfQr, ScanLine as OfScan, Check as OfCheck, X as OfX, ChevronRight as OfRight, Wallet as OfWallet } from "lucide-react";

var GLOOBAL_OFFLINE_PREFIX = "GLOOBAL-OFFLINE:";
var GLOOBAL_OFFLINE_NOTE_MAX = 500;

// ── A tiny key-value store in IndexedDB (CryptoKeys can only live there) ──
var gloobalOfflineDb = null;
function gloobalOfflineStore() {
  if (gloobalOfflineDb) return gloobalOfflineDb;
  gloobalOfflineDb = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open("gloobal-offline", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  });
  return gloobalOfflineDb;
}
async function gloobalOfflineGet(k) {
  const db = await gloobalOfflineStore();
  return new Promise((resolve, reject) => { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}
async function gloobalOfflineSet(k, v) {
  const db = await gloobalOfflineStore();
  return new Promise((resolve, reject) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); });
}
// Everything kept is for one account: a different sign-in on this phone starts clean.
var gloobalOfflineKey = (k) => `${typeof gloobalActiveSymbolId === "function" ? gloobalActiveSymbolId() || "" : ""}|${k}`;

// ── Bytes ──────────────────────────────────────────────────────────────────
var ofB64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
var ofUnB64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
var ofJsonB64u = (o) => ofB64u(new TextEncoder().encode(JSON.stringify(o)));
var ofReadB64u = (s) => JSON.parse(new TextDecoder().decode(ofUnB64u(s)));
var ofCents = (v) => Math.round(Number(v) * 100) / 100;

// This phone's key: made once, unexportable.
async function gloobalOfflineDeviceKey() {
  let pair = await gloobalOfflineGet("device-key");
  if (!pair) {
    pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    await gloobalOfflineSet("device-key", pair);
  }
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { pair, publicJwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } };
}
async function ofImportVerifyKey(jwk) {
  return crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
}
var ofVerify = async (key, text, sig) => { try { return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, ofUnB64u(sig), new TextEncoder().encode(text)); } catch (e) { return false; } };

// ── The local state ────────────────────────────────────────────────────────
// { pocket: { id, cert, amount, kid, expiresAt }, made: [{ qr, n, amount, to, toName, at }],
//   got: [{ qr, pocket, n, amount, from, at }], gkey: jwk }
async function gloobalOfflineLocal() {
  const [pocket, made, got, gkey] = await Promise.all(["pocket", "made", "got", "gkey"].map((k) => gloobalOfflineGet(gloobalOfflineKey(k))));
  return { pocket: pocket || null, made: made || [], got: got || [], gkey: gkey || null };
}
var gloobalOfflineSpentHere = (local) => ofCents((local.made || []).reduce((s, m) => s + m.amount, 0));

// Pay: one signed, numbered note. Never more than the pocket holds.
async function gloobalOfflineMakeNote({ to, amount }) {
  const local = await gloobalOfflineLocal();
  const p = local.pocket;
  if (!p) throw new Error("Set money aside first.");
  const a = ofCents(amount);
  if (!(a >= 1)) throw new Error("Enter an amount.");
  if (a > GLOOBAL_OFFLINE_NOTE_MAX) throw new Error(`Up to ₹${GLOOBAL_OFFLINE_NOTE_MAX} in one offline payment.`);
  const left = ofCents(p.amount - gloobalOfflineSpentHere(local));
  if (a > left + 1e-9) throw new Error(`Only ₹${left} is left in your offline pocket.`);
  if (Date.now() > Number(p.expiresAt)) throw new Error("Your offline pocket has run out of days. Go online to renew it.");
  if (!/^[−+×=○□●■]{12}$/u.test(String(to || ""))) throw new Error("That is not a GLOOBAL ID.");
  const { pair } = await gloobalOfflineDeviceKey();
  const n = (local.made.reduce((m, x) => Math.max(m, x.n), 0) || 0) + 1;
  const body = ofJsonB64u({ p: p.id, n, a, t: to, m: Date.now() });
  const sig = ofB64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(body)));
  const qr = `${GLOOBAL_OFFLINE_PREFIX}${p.cert}~${body}.${sig}`;
  await gloobalOfflineSet(gloobalOfflineKey("made"), local.made.concat([{ qr, n, amount: a, to, at: Date.now() }]));
  return { qr, n, amount: a, left: ofCents(left - a) };
}

// Receive: everything the shop's phone can check with no internet.
async function gloobalOfflineCheck(text, { me } = {}) {
  const t = String(text || "").trim();
  if (!t.startsWith(GLOOBAL_OFFLINE_PREFIX)) throw new Error("This is not a GLOOBAL offline payment.");
  const local = await gloobalOfflineLocal();
  if (!local.gkey) throw new Error("Open this once with internet first, so the phone has GLOOBAL's key.");
  const [certText, noteText] = t.slice(GLOOBAL_OFFLINE_PREFIX.length).split("~");
  const [cb, cs] = String(certText || "").split(".");
  const [nb, ns] = String(noteText || "").split(".");
  if (!cb || !cs || !nb || !ns) throw new Error("This payment code is damaged.");
  if (!(await ofVerify(await ofImportVerifyKey(local.gkey), cb, cs))) throw new Error("Not genuine: this pocket was not given by GLOOBAL.");
  let cert; let note;
  try { cert = ofReadB64u(cb); note = ofReadB64u(nb); } catch (e) { throw new Error("This payment code is damaged."); }
  if (!Array.isArray(cert.d) || !(await ofVerify(await ofImportVerifyKey({ x: cert.d[0], y: cert.d[1] }), nb, ns))) throw new Error("Not genuine: this payment was not signed by the payer's phone.");
  if (note.p !== cert.p) throw new Error("Not genuine: this payment doesn't belong to that pocket.");
  if (me && note.t !== me) throw new Error("This payment is for someone else.");
  if (!(note.a >= 0.01 && note.a <= GLOOBAL_OFFLINE_NOTE_MAX && note.a <= cert.a)) throw new Error("This amount is not allowed offline.");
  if (Number(note.m) > Number(cert.e)) throw new Error("This payer's offline pocket had run out of days.");
  const seen = local.got.find((g) => g.pocket === note.p && g.n === note.n);
  if (seen) return { already: true, amount: seen.amount, from: seen.from };
  // Never more from one pocket than it holds.
  const fromThis = ofCents(local.got.filter((g) => g.pocket === note.p).reduce((s, g) => s + g.amount, 0));
  if (fromThis + note.a > cert.a + 1e-9) throw new Error("This payer's offline pocket doesn't hold that much.");
  const row = { qr: t, pocket: note.p, n: note.n, amount: ofCents(note.a), from: cert.u, at: Date.now() };
  await gloobalOfflineSet(gloobalOfflineKey("got"), local.got.concat([row]));
  return { amount: row.amount, from: row.from };
}

// Online: bring every note in, and forget the ones GLOOBAL has settled.
var gloobalOfflineSyncing = null;
async function gloobalOfflineSync() {
  if (gloobalOfflineSyncing) return gloobalOfflineSyncing;
  gloobalOfflineSyncing = (async () => {
    if (typeof gloobalApiClient === "undefined" || (typeof navigator !== "undefined" && navigator.onLine === false)) return null;
    const local = await gloobalOfflineLocal();
    const all = local.made.map((m) => m.qr).concat(local.got.map((g) => g.qr));
    let results = [];
    if (all.length) {
      const r = await gloobalApiClient.post("/api/offline/notes", { notes: all });
      results = r.results || [];
      const settled = new Set();
      results.forEach((x, i) => { if (x && ["paid", "over", "owed"].includes(x.status)) settled.add(all[i]); });
      // A payer keeps its own notes until the pocket is emptied (they count
      // against what's left); a shop forgets the ones GLOOBAL has settled.
      await gloobalOfflineSet(gloobalOfflineKey("got"), local.got.filter((g) => !settled.has(g.qr)));
      await gloobalOfflineSet(gloobalOfflineKey("made"), local.made.map((m) => (settled.has(m.qr) ? Object.assign({}, m, { settled: true }) : m)));
    }
    return { results };
  })().finally(() => { gloobalOfflineSyncing = null; });
  return gloobalOfflineSyncing;
}
// Back online: bring the notes in by itself.
try { if (typeof window !== "undefined") window.addEventListener("online", () => { gloobalOfflineSync().catch(() => {}); }); } catch (e) { /* no window */ }

// ── A QR drawn from text (the note) ────────────────────────────────────────
function GloobalOfflineQr({ text, size = 320 }) {
  let m = null;
  // Low error correction keeps the code as light as it can be: it is shown
  // on a bright screen, held still, not printed and scuffed.
  try { m = uqrEncode(text, { ecc: "L", border: 2 }); } catch (e) { m = null; }
  if (!m) return null;
  const n = m.size;
  const rects = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.data[y][x]) rects.push(`M${x} ${y}h1v1h-1z`);
  return <svg data-testid="offline-note-qr" viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges" style={{ display: "block", background: "#fff", borderRadius: 12 }}><path d={rects.join("")} fill="#111" /></svg>;
}

// ── The screen ─────────────────────────────────────────────────────────────
function useOfflineOnline() {
  const [on, setOn] = useStateOf(typeof navigator === "undefined" ? true : navigator.onLine !== false);
  useEffectOf(() => {
    const up = () => setOn(true); const down = () => setOn(false);
    window.addEventListener("online", up); window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return on;
}

function GloobalOfflinePay({ onClose }) {
  const online = useOfflineOnline();
  const [server, setServer] = useStateOf(null);   // GET /api/offline/pocket
  const [local, setLocal] = useStateOf(null);
  const [view, setView] = useStateOf("home");     // home · fund · pay · note · receive · got
  const [amount, setAmount] = useStateOf("200");
  const [pin, setPin] = useStateOf("");
  const [to, setTo] = useStateOf("");
  const [note, setNote] = useStateOf(null);
  const [got, setGot] = useStateOf(null);
  const [msg, setMsg] = useStateOf("");
  const [busy, setBusy] = useStateOf(false);
  const me = typeof gloobalActiveSymbolId === "function" ? gloobalActiveSymbolId() : "";
  const refreshLocal = () => gloobalOfflineLocal().then(setLocal).catch(() => setLocal({ pocket: null, made: [], got: [] }));
  const refresh = async () => {
    await refreshLocal();
    if (!online || typeof gloobalApiClient === "undefined") return;
    try {
      await gloobalOfflineSync().catch(() => {});
      const s = await gloobalApiClient.get("/api/offline/pocket");
      setServer(s);
      if (s.gloobalKey) await gloobalOfflineSet(gloobalOfflineKey("gkey"), s.gloobalKey);
      // The pocket GLOOBAL knows is the one on this phone only if its key is this phone's.
      const loc = await gloobalOfflineLocal();
      if (loc.pocket && (!s.pocket || s.pocket.id !== loc.pocket.id)) { await gloobalOfflineSet(gloobalOfflineKey("pocket"), null); await gloobalOfflineSet(gloobalOfflineKey("made"), []); }
      await refreshLocal();
    } catch (e) { /* offline after all */ }
  };
  useEffectOf(() => { refresh(); }, [online]);
  useEffectOf(() => {
    const go = (e) => { if (e && e.detail) setTo(e.detail); };
    window.addEventListener("gloobal:offline-to", go);
    return () => window.removeEventListener("gloobal:offline-to", go);
  }, []);

  const p = local && local.pocket;
  const leftHere = p ? ofCents(p.amount - gloobalOfflineSpentHere(local)) : 0;
  const waiting = local ? local.made.filter((m) => !m.settled).length + local.got.length : 0;
  const money = (v) => `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

  const fund = async () => {
    setBusy(true); setMsg("");
    try {
      const { publicJwk } = await gloobalOfflineDeviceKey();
      const r = await gloobalApiClient.post("/api/offline/pocket", { amount: Number(amount), pin, deviceKey: publicJwk });
      await gloobalOfflineSet(gloobalOfflineKey("pocket"), { id: r.pocket.id, cert: r.pocket.cert, amount: r.pocket.amount, kid: r.pocket.kid, expiresAt: new Date(r.pocket.expiresAt).getTime() });
      await gloobalOfflineSet(gloobalOfflineKey("made"), []);
      await gloobalOfflineSet(gloobalOfflineKey("gkey"), r.gloobalKey);
      setPin(""); setView("home"); await refresh();
    } catch (e) { setMsg((e && e.body && e.body.message) || e.message || "Couldn't set it aside."); setPin(""); }
    setBusy(false);
  };
  const empty = async () => {
    setBusy(true); setMsg("");
    try {
      await gloobalOfflineSync();
      const r = await gloobalApiClient.post("/api/offline/pocket/close", { kid: p.kid });
      await gloobalOfflineSet(gloobalOfflineKey("pocket"), null); await gloobalOfflineSet(gloobalOfflineKey("made"), []);
      setMsg(`${money(r.returned)} is back in your balance.`); await refresh();
    } catch (e) { setMsg((e && e.body && e.body.message) || e.message || "Couldn't empty it."); }
    setBusy(false);
  };
  const pay = async () => {
    setMsg("");
    try { const r = await gloobalOfflineMakeNote({ to: to.trim(), amount: Number(amount) }); setNote(r); setView("note"); await refreshLocal(); } catch (e) { setMsg(e.message); }
  };
  const received = async (text) => {
    setMsg("");
    try { const r = await gloobalOfflineCheck(text, { me }); setGot(r); setView("got"); await refreshLocal(); if (online) gloobalOfflineSync().then(refreshLocal).catch(() => {}); } catch (e) { setGot({ error: e.message }); setView("got"); }
  };
  const scannedShop = (text) => {
    const read = typeof parseGloobalPayPayload === "function" ? parseGloobalPayPayload(text) : null;
    if (read && read.gloobalId) { setTo(read.gloobalId); setView("pay"); } else setMsg("That is not a shop's GLOOBAL QR.");
  };

  const card = { background: T.surface, borderRadius: 18, boxShadow: T.shadowCard, padding: 16, marginBottom: 12 };
  const big = (label, onClick, testid, icon, disabled) => <button type="button" data-testid={testid} onClick={onClick} disabled={disabled} style={{ flex: 1, height: 50, borderRadius: 15, border: "none", background: T.gradButton || T.accent, color: "#fff", fontWeight: 800, fontSize: 14.5, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.55 : 1, fontFamily: T.fontBody }}>{icon}{label}</button>;
  const quiet = (label, onClick, testid) => <button type="button" data-testid={testid} onClick={onClick} style={{ height: 44, padding: "0 16px", borderRadius: 13, border: `1px solid ${T.line}`, background: T.surface, color: T.ink, fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: T.fontBody }}>{label}</button>;
  const input = { width: "100%", boxSizing: "border-box", height: 48, borderRadius: 13, border: `1px solid ${T.line}`, background: T.surface, color: T.ink, padding: "0 14px", fontSize: 16, fontFamily: T.fontBody, outline: "none" };

  let body;
  if (!local) body = <div style={{ padding: 30, textAlign: "center", color: T.inkSoft }}>Opening…</div>;
  else if (view === "fund") body = <div style={card}>
    <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>Set money aside on this phone</div>
    <div style={{ fontSize: 12.5, color: T.inkSoft, lineHeight: 1.5, marginBottom: 12 }}>It leaves your balance and stays ready on this phone, to pay shops even with no signal. Whatever you don't spend comes back when you empty it.</div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>{[200, 500, 1000, 2000].map((v) => <button key={v} type="button" data-testid={`offline-amount-${v}`} onClick={() => setAmount(String(v))} style={{ height: 38, padding: "0 14px", borderRadius: 999, border: `1.5px solid ${Number(amount) === v ? T.accent : T.line}`, background: Number(amount) === v ? T.accentSoft : T.surface, color: Number(amount) === v ? T.accent : T.ink, fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: T.fontBody }}>{money(v)}</button>)}</div>
    {typeof GloobalPinField === "function" ? <GloobalPinField testid="offline-pin" value={pin} onChange={setPin} title="Set money aside with your PIN" /> : null}
    <div style={{ display: "flex", gap: 8, marginTop: 12 }}>{big(busy ? "Setting aside…" : `Set aside ${money(Number(amount) || 0)}`, fund, "offline-fund-go", <OfWallet size={18} />, busy || pin.length < 6)}{quiet("Cancel", () => { setView("home"); setMsg(""); })}</div>
  </div>;
  else if (view === "pay") body = <div style={card}>
    <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Pay a shop, no internet needed</div>
    {to ? <div data-testid="offline-to" style={{ fontSize: 13, color: T.inkSoft, marginBottom: 10 }}>To <b style={{ color: T.ink, letterSpacing: 1 }}>{to}</b></div> : <div style={{ marginBottom: 12 }}>
      <div style={{ borderRadius: 16, overflow: "hidden", height: 240, background: "#000", marginBottom: 8 }}>{typeof QrCameraScanner === "function" ? <QrCameraScanner onDetected={scannedShop} quiet /> : null}</div>
      <input data-testid="offline-to-input" placeholder="…or type the shop's GLOOBAL ID" onChange={(e) => setTo(e.target.value)} style={input} />
    </div>}
    <input data-testid="offline-pay-amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="Amount" style={input} />
    <div style={{ fontSize: 12, color: T.inkFaint, margin: "6px 2px 12px" }}>{money(leftHere)} left on this phone · up to {money(GLOOBAL_OFFLINE_NOTE_MAX)} a payment</div>
    <div style={{ display: "flex", gap: 8 }}>{big("Make the payment", pay, "offline-pay-go", <OfQr size={18} />, !to || !(Number(amount) > 0))}{quiet("Cancel", () => { setView("home"); setTo(""); setMsg(""); })}</div>
  </div>;
  else if (view === "note" && note) body = <div style={Object.assign({}, card, { display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" })}>
    <div style={{ fontSize: 13, color: T.inkSoft }}>Show this to the shop to scan</div>
    <div data-testid="offline-note-amount" style={{ fontSize: 30, fontWeight: 900, margin: "6px 0 12px" }}>{money(note.amount)}</div>
    <div data-testid="offline-note" data-qr={note.qr}><GloobalOfflineQr text={note.qr} size={Math.min(340, (typeof window !== "undefined" ? window.innerWidth : 360) - 64)} /></div>
    <div style={{ fontSize: 12, color: T.inkFaint, marginTop: 10, lineHeight: 1.5 }}>Signed by this phone, payment number {note.n}. It settles when your phone or the shop's is online. {money(note.left)} left.</div>
    <div style={{ marginTop: 12 }}>{quiet("Done", () => { setView("home"); setTo(""); setNote(null); }, "offline-note-done")}</div>
  </div>;
  else if (view === "receive") body = <div style={card}>
    <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>Receive with no internet</div>
    <div style={{ fontSize: 12.5, color: T.inkSoft, lineHeight: 1.5, marginBottom: 10 }}>Scan the code on the payer's screen. This phone checks it's genuine by itself.</div>
    <div data-testid="offline-receive-scanner" style={{ borderRadius: 16, overflow: "hidden", height: 300, background: "#000" }}>{typeof QrCameraScanner === "function" ? <QrCameraScanner onDetected={received} onUploadRequested={() => { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.setAttribute("data-testid", "offline-receive-file"); i.style.display = "none"; i.onchange = async () => { const t = i.files && i.files[0] ? await decodeGloobalQrFromImageFile(i.files[0]) : null; i.remove(); if (t) received(t); else setGot({ error: "No payment code found in that picture." }); }; document.body.appendChild(i); i.click(); }} /> : null}</div>
    <div style={{ marginTop: 10 }}>{quiet("Cancel", () => setView("home"))}</div>
  </div>;
  else if (view === "got" && got) body = <div data-testid="offline-got" data-ok={got.error ? "no" : "yes"} style={Object.assign({}, card, { textAlign: "center", padding: "26px 16px" })}>
    <div style={{ width: 64, height: 64, borderRadius: "50%", margin: "0 auto 10px", background: got.error ? (T.dangerSoft || "#fde8e8") : (T.successSoft || "#e3f7ec"), color: got.error ? (T.danger || "#c0392b") : (T.success || "#0a8a55"), display: "flex", alignItems: "center", justifyContent: "center" }}>{got.error ? <OfX size={32} /> : <OfCheck size={32} />}</div>
    {got.error ? <><div style={{ fontSize: 17, fontWeight: 800 }}>Don't accept this</div><div data-testid="offline-got-error" style={{ fontSize: 13, color: T.inkSoft, marginTop: 6, lineHeight: 1.5 }}>{got.error}</div></>
      : <><div data-testid="offline-got-amount" style={{ fontSize: 30, fontWeight: 900 }}>{money(got.amount)}</div><div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>received from {got.from}{got.already ? " (already counted)" : ""}</div><div style={{ fontSize: 12.5, color: T.inkSoft, marginTop: 8, lineHeight: 1.5 }}>Genuine: checked on this phone. It settles to your balance when this phone or theirs is online.</div></>}
    <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 14 }}>{quiet("Scan another", () => setView("receive"), "offline-got-again")}{quiet("Done", () => setView("home"), "offline-got-done")}</div>
  </div>;
  else body = <>
    <div data-testid="offline-pocket" style={card}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 800, color: online ? (T.success || "#0a8a55") : T.inkSoft }}>{online ? <OfWifi size={15} /> : <OfWifiOff size={15} />}<span data-testid="offline-status">{online ? "Online" : "No internet: you can still pay and receive"}</span></div>
      {p ? <>
        <div data-testid="offline-left" style={{ fontSize: 32, fontWeight: 900, marginTop: 8 }}>{money(leftHere)}</div>
        <div style={{ fontSize: 13, color: T.inkSoft }}>left in your offline pocket, of {money(p.amount)}, on this phone</div>
      </> : <>
        <div style={{ fontSize: 16, fontWeight: 800, marginTop: 8 }}>Pay even with no signal</div>
        <div style={{ fontSize: 13, color: T.inkSoft, lineHeight: 1.5, marginTop: 4 }}>Set a little money aside on this phone. Then you can pay shops, and they can check it's genuine, with no internet on either side.</div>
      </>}
      {waiting ? <div data-testid="offline-waiting" style={{ fontSize: 12, color: T.inkFaint, marginTop: 8 }}>{waiting} payment{waiting === 1 ? "" : "s"} waiting to settle{online ? "…" : " until you're online"}</div> : null}
    </div>
    {server && server.enabled === false ? <div data-testid="offline-soon" style={Object.assign({}, card, { fontSize: 13, color: T.inkSoft, lineHeight: 1.5 })}>Coming soon. Setting money aside opens once GLOOBAL's bank partner is connected. Receiving and checking payments works already.</div> : null}
    {server && server.blocked ? <div style={Object.assign({}, card, { fontSize: 13, color: T.danger || T.ink })}>Paying offline is switched off on this account. Contact GLOOBAL from Help & Support.</div> : null}
    <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
      {p ? big("Pay a shop", () => { setAmount(""); setTo(""); setMsg(""); setView("pay"); }, "offline-pay", <OfQr size={18} />, leftHere < 1)
        : big("Set money aside", () => { setAmount("200"); setMsg(""); setView("fund"); }, "offline-fund", <OfWallet size={18} />, !online || !server || !server.enabled || server.blocked)}
      {big("Receive", () => { setMsg(""); setView("receive"); }, "offline-receive", <OfScan size={18} />, !local.gkey && !(server && server.gloobalKey))}
    </div>
    {p && online ? <div style={{ textAlign: "center" }}><button type="button" data-testid="offline-empty" onClick={empty} disabled={busy} style={{ border: "none", background: "none", color: T.inkSoft, fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: T.fontBody }}>{busy ? "Emptying…" : "Empty the pocket back to my balance"}</button></div> : null}
  </>;

  return <div role="dialog" aria-modal="true" aria-label="Pay with no internet" data-testid="offline-sheet" style={{ position: "fixed", inset: 0, zIndex: 650, background: T.bg || T.surface, display: "flex", flexDirection: "column", fontFamily: T.fontBody, color: T.ink }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "calc(env(safe-area-inset-top, 0px) + 14px) 14px 10px" }}>
      {typeof GloobalLogo === "function" ? <GloobalLogo size={24} /> : null}
      <span style={{ flex: 1, fontSize: 15, fontWeight: 800 }}>Pay with no internet</span>
      <button type="button" aria-label="Close" data-testid="offline-close" onClick={onClose} style={{ width: 36, height: 36, borderRadius: 12, border: "none", background: T.surfaceSunk || T.line, color: T.ink, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><OfX size={18} /></button>
    </div>
    <div style={{ flex: 1, overflowY: "auto", padding: "4px 16px calc(env(safe-area-inset-bottom, 0px) + 20px)" }}>
      {msg ? <div data-testid="offline-msg" style={{ fontSize: 13, color: T.inkSoft, background: T.surface, borderRadius: 14, padding: "10px 12px", marginBottom: 10, lineHeight: 1.45 }}>{msg}</div> : null}
      {body}
    </div>
  </div>;
}

// Security → "Pay with no internet".
function GloobalOfflineRow() {
  const [open, setOpen] = useStateOf(false);
  return <>
    <button type="button" data-testid="security-offline" onClick={() => setOpen(true)} style={{ width: "100%", padding: "15px 18px", display: "flex", alignItems: "center", gap: 12, background: "none", border: "none", borderTop: `1px solid ${T.line}`, cursor: "pointer", textAlign: "left", fontFamily: T.fontBody, color: T.ink }}>
      <span style={{ width: 36, height: 36, borderRadius: 11, flexShrink: 0, background: T.accentSoft, color: T.accent, display: "flex", alignItems: "center", justifyContent: "center" }}><OfWifiOff size={17} /></span>
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 13.5, fontWeight: 700 }}>Pay with no internet</span><span style={{ display: "block", fontSize: 11.5, color: T.inkFaint, marginTop: 1, lineHeight: 1.4 }}>An offline pocket on this phone. Pay and receive with no signal.</span></span>
      <OfRight size={18} color={T.inkFaint} />
    </button>
    {open ? <GloobalOfflinePay onClose={() => setOpen(false)} /> : null}
  </>;
}
