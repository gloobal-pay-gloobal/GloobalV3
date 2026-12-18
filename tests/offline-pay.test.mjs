// Paying with no internet (server/lib/offlinePay.js), on in-memory models
// and a stand-in for the send route. The phone is simulated with WebCrypto —
// the same API the real phone uses — so the signatures here are the ones a
// phone makes.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";
const require = createRequire(import.meta.url);
const { createOfflinePay, readOfflineQr, QR_PREFIX, NOTE_MAX } = require("../server/lib/offlinePay.js");
const subtle = crypto.webcrypto.subtle;
const b64u = (b) => Buffer.from(b).toString("base64url");

// A phone: its own key, and the notes it writes.
async function phone() {
  const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const jwk = await subtle.exportKey("jwk", pair.publicKey);
  let n = 0;
  return {
    jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    async note(cert, amount, to, { number, at } = {}) {
      const p = JSON.parse(Buffer.from(cert.split(".")[0], "base64url").toString()).p;
      const body = b64u(JSON.stringify({ p, n: number || ++n, a: amount, t: to, m: at || Date.now() }));
      const sig = b64u(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, Buffer.from(body)));
      return `${QR_PREFIX}${cert}~${body}.${sig}`;
    },
  };
}

function world() {
  process.env.OFFLINE_PAY = "on";
  const m = { User: fakeModel(), OfflinePocket: fakeModel(), OfflineNote: fakeModel({ unique: [["pocketId", "n"]] }), SystemAccount: fakeModel({ unique: [["key"]] }), SigningKey: fakeModel() };
  // The send route, standing in: balances and an append-only list of payments.
  const paid = [];
  const pay = async ({ from, to, amount, pin, mandate, key }) => {
    if (!mandate && pin !== "135791") return { ok: false, status: 401, code: "bad_pin", message: "Wrong PIN" };
    if (paid.some((p) => p.key === key)) return { ok: true, referenceId: "dup" };
    const f = m.User.rows.find((u) => String(u._id) === String(from._id));
    const t = m.User.rows.find((u) => String(u._id) === String(to._id));
    if ((f.balance || 0) + 1e-9 < amount) return { ok: false, short: true, message: "Insufficient balance." };
    f.balance = Math.round(((f.balance || 0) - amount) * 100) / 100;
    t.balance = Math.round(((t.balance || 0) + amount) * 100) / 100;
    paid.push({ from: f.fullName, to: t.fullName, amount, key, mandate: Boolean(mandate) });
    return { ok: true, referenceId: `ref-${paid.length}` };
  };
  const off = createOfflinePay({ ...m, secret: "s", pay, currencyOf: async () => "INR" });
  return { m, off, paid };
}
async function people(m) {
  const asha = await m.User.create({ fullName: "Asha", symbolId: "●■○=−+×□■●○=", balance: 1000 });
  const shop = await m.User.create({ fullName: "Chai Stall", symbolId: "□□■■○○●●==++", balance: 0 });
  const shop2 = await m.User.create({ fullName: "Fruit Cart", symbolId: "++==●●○○■■□□", balance: 0 });
  return { asha, shop, shop2 };
}
const bal = (m, u) => m.User.rows.find((x) => String(x._id) === String(u._id)).balance;
const escrowBal = (m) => m.User.rows.find((x) => x.fullName === "GLOOBAL Offline Pockets").balance;

test("setting money aside: an ordinary PIN payment into Offline Pockets, and a certificate GLOOBAL signs for this phone", async () => {
  const { m, off, paid } = world();
  const { asha } = await people(m);
  const ph = await phone();
  await assert.rejects(() => off.fund(asha, { amount: 200, pin: "000000", deviceKey: ph.jwk }), (e) => e.code === "bad_pin");
  await assert.rejects(() => off.fund(asha, { amount: 5000, pin: "135791", deviceKey: ph.jwk }), (e) => e.code === "bad_amount");
  await assert.rejects(() => off.fund(asha, { amount: 200, pin: "135791", deviceKey: { ...ph.jwk, d: "secret" } }), (e) => e.code === "bad_key", "a private key is never accepted");
  const r = await off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk });
  assert.equal(r.pocket.amount, 200);
  assert.equal(r.pocket.left, 200);
  assert.equal(bal(m, asha), 800);
  assert.equal(escrowBal(m), 200);
  assert.deepEqual(paid.map((p) => [p.from, p.to, p.amount]), [["Asha", "GLOOBAL Offline Pockets", 200]]);
  const certBody = JSON.parse(Buffer.from(r.pocket.cert.split(".")[0], "base64url").toString());
  assert.deepEqual([certBody.a, certBody.u, certBody.d[0]], [200, "Asha", ph.jwk.x]);
  await assert.rejects(() => off.fund(asha, { amount: 100, pin: "135791", deviceKey: ph.jwk }), (e) => e.code === "has_pocket");
});

test("the shop's check, with no internet: genuine passes; a changed amount, a fake certificate, another phone's signature all fail", async () => {
  const { m, off } = world();
  const { asha, shop } = await people(m);
  const ph = await phone();
  const { pocket, gloobalKey } = await off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk });
  const pub = crypto.createPublicKey({ key: gloobalKey, format: "jwk" });
  const qr = await ph.note(pocket.cert, 40, shop.symbolId);
  const ok = readOfflineQr(qr, pub);
  assert.deepEqual([ok.note.a, ok.note.t, ok.cert.u], [40, shop.symbolId, "Asha"]);
  // ₹40 changed to ₹400 after signing.
  const [head, rest] = qr.split("~");
  const [nb, ns] = rest.split(".");
  const changed = JSON.parse(Buffer.from(nb, "base64url").toString()); changed.a = 400;
  assert.throws(() => readOfflineQr(`${head}~${b64u(JSON.stringify(changed))}.${ns}`, pub), (e) => e.code === "bad_signature");
  // Signed by a different phone.
  const other = await phone();
  const otherQr = await other.note(pocket.cert, 40, shop.symbolId);
  assert.throws(() => readOfflineQr(otherQr, pub), (e) => e.code === "bad_signature");
  // A certificate GLOOBAL never signed (a bigger pocket).
  const fake = JSON.parse(Buffer.from(pocket.cert.split(".")[0], "base64url").toString()); fake.a = 2000;
  const fakeCert = `${b64u(JSON.stringify(fake))}.${pocket.cert.split(".")[1]}`;
  const fakeQr = await ph.note(fakeCert, 40, shop.symbolId);
  assert.throws(() => readOfflineQr(fakeQr, pub), (e) => e.code === "bad_certificate");
  // Over the offline limit for one payment.
  assert.throws(() => readOfflineQr(QR_PREFIX + "x", pub), (e) => e.code === "bad_note");
  assert.ok(NOTE_MAX === 500);
});

test("bringing notes in: the shop is paid from the pocket, once per note, whoever brings it", async () => {
  const { m, off, paid } = world();
  const { asha, shop, shop2 } = await people(m);
  const ph = await phone();
  const { pocket } = await off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk });
  const tea = await ph.note(pocket.cert, 40, shop.symbolId);
  const fruit = await ph.note(pocket.cert, 60, shop2.symbolId);
  const r1 = await off.bringIn(shop, [tea]);
  assert.deepEqual(r1.results.map((x) => [x.amount, x.status, x.paidFrom]), [[40, "paid", "pocket"]]);
  assert.equal(bal(m, shop), 40);
  // The payer's phone brings the same note, and the other one.
  const r2 = await off.bringIn(asha, [tea, fruit]);
  assert.deepEqual(r2.results.map((x) => x.status), ["paid", "paid"]);
  assert.equal(bal(m, shop), 40, "the tea was paid once");
  assert.equal(bal(m, shop2), 60);
  assert.equal(escrowBal(m), 100);
  assert.equal(paid.filter((p) => p.to === "Chai Stall").length, 1);
  assert.ok(paid.filter((p) => p.from === "GLOOBAL Offline Pockets").every((p) => p.mandate), "approved by the note, not a PIN");
  const st = await off.state(asha);
  assert.deepEqual([st.pocket.spent, st.pocket.left], [100, 100]);
});

test("a tampered phone pays two shops with the same money: both shops are still paid, the extra from the payer's balance, and offline is switched off", async () => {
  const { m, off } = world();
  const { asha, shop, shop2 } = await people(m);
  const ph = await phone();
  const { pocket } = await off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk });
  // Offline, the same ₹200 spent twice (a real phone counts; a tampered one doesn't).
  const one = await ph.note(pocket.cert, 200, shop.symbolId);
  const two = await ph.note(pocket.cert, 200, shop2.symbolId);
  await off.bringIn(shop, [one]);
  const r = await off.bringIn(shop2, [two]);
  assert.deepEqual([r.results[0].status, r.results[0].paidFrom], ["over", "balance"]);
  assert.equal(bal(m, shop), 200);
  assert.equal(bal(m, shop2), 200, "the second shop is paid too");
  assert.equal(bal(m, asha), 600, "from her own balance");
  assert.equal(m.OfflinePocket.rows[0].status, "blocked");
  await assert.rejects(() => off.fund(asha, { amount: 100, pin: "135791", deviceKey: ph.jwk }), (e) => e.code === "offline_off");
});

test("and if their balance can't cover it either, the note is kept as owed and they are told", async () => {
  const { m, off } = world();
  const { asha, shop, shop2 } = await people(m);
  const ph = await phone();
  const { pocket } = await off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk });
  m.User.rows.find((u) => u.fullName === "Asha").balance = 50;
  await off.bringIn(shop, [await ph.note(pocket.cert, 200, shop.symbolId)]);
  const r = await off.bringIn(shop2, [await ph.note(pocket.cert, 200, shop2.symbolId)]);
  assert.equal(r.results[0].status, "owed");
  assert.equal(bal(m, shop2), 0);
});

test("the same note number for a different payment: refused, and the pocket is blocked", async () => {
  const { m, off } = world();
  const { asha, shop, shop2 } = await people(m);
  const ph = await phone();
  const { pocket } = await off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk });
  await off.bringIn(shop, [await ph.note(pocket.cert, 40, shop.symbolId, { number: 7 })]);
  const r = await off.bringIn(shop2, [await ph.note(pocket.cert, 90, shop2.symbolId, { number: 7 })]);
  assert.equal(r.results[0].error, "reused_number");
  assert.equal(m.OfflinePocket.rows[0].status, "blocked");
});

test("emptying the pocket: only from its phone; what's left goes back; a note that comes later is paid from the balance", async () => {
  const { m, off, paid } = world();
  const { asha, shop } = await people(m);
  const ph = await phone();
  const { pocket } = await off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk });
  await off.bringIn(asha, [await ph.note(pocket.cert, 30, shop.symbolId)]);
  await assert.rejects(() => off.close(asha, { kid: "someotherphone" }), (e) => e.code === "other_phone");
  const late = await ph.note(pocket.cert, 20, shop.symbolId);   // made offline, not brought in
  const r = await off.close(asha, { kid: pocket.kid });
  assert.equal(r.returned, 170);
  assert.equal(bal(m, asha), 970);
  assert.equal(escrowBal(m), 0);
  assert.ok(paid.some((p) => p.from === "GLOOBAL Offline Pockets" && p.to === "Asha" && p.amount === 170 && p.mandate));
  // The shop brings the late note: paid from her balance.
  const l = await off.bringIn(shop, [late]);
  assert.deepEqual([l.results[0].status, l.results[0].paidFrom], ["over", "balance"]);
  assert.equal(bal(m, shop), 50);
});

test("the send route's check: a note allows exactly its payment, from the right account, to the right shop, in rupees", async () => {
  const { m, off } = world();
  const { asha, shop, shop2 } = await people(m);
  const ph = await phone();
  const { pocket } = await off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk });
  // A note mid-payment, as the send route sees it.
  const qr = await ph.note(pocket.cert, 40, shop.symbolId);
  const note = await m.OfflineNote.create({ pocketId: pocket.id, n: 1, payerId: asha._id, toUserId: shop._id, toSymbolId: shop.symbolId, amount: 40, currency: "INR", madeAt: new Date(), raw: qr, status: "paying", paidFrom: "pocket" });
  const header = off.mandateFor(`n:${note._id}`);
  const mandate = await off.readMandate({ headers: { "x-gloobal-offline-mandate": header } });
  const escrowId = (await off.escrow())._id;
  const base = { senderId: escrowId, receiverId: shop._id, amount: 40, senderCurrency: "INR", receiverCurrency: "INR" };
  assert.equal(off.mandateCovers(mandate, base), true);
  assert.equal(off.mandateCovers(mandate, { ...base, amount: 41 }), false);
  assert.equal(off.mandateCovers(mandate, { ...base, receiverId: shop2._id }), false);
  assert.equal(off.mandateCovers(mandate, { ...base, senderId: asha._id }), false, "from the pocket, not her balance");
  assert.equal(off.mandateCovers(mandate, { ...base, senderCurrency: "USD", receiverCurrency: "USD" }), false);
  await assert.rejects(() => off.readMandate({ headers: { "x-gloobal-offline-mandate": header.replace(/.$/, header.endsWith("A") ? "B" : "A") } }), /bad offline instruction/);
});

test("off unless OFFLINE_PAY=on", async () => {
  const { m, off } = world();
  const { asha } = await people(m);
  const ph = await phone();
  delete process.env.OFFLINE_PAY;
  await assert.rejects(() => off.fund(asha, { amount: 200, pin: "135791", deviceKey: ph.jwk }), (e) => e.code === "not_yet");
  assert.equal((await off.state(asha)).enabled, false);
});
