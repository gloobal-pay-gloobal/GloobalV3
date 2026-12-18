// tests/offline-pay-browser.test.mjs
//
// Paying with no internet, on two real phones (browsers): Asha and a shop
// (Ravi). GLOOBAL's real screens, and the REAL offline server code
// (server/lib/offlinePay.js) answering for the API, on in-memory accounts —
// only the send route's money movement is stood in for.
//   1. Asha sets ₹200 aside with her PIN (online).
//   2. BOTH phones go offline.
//   3. Asha pays Ravi ₹40: her phone signs a note and shows it as a QR.
//   4. Ravi's phone reads that QR — from a real picture of Asha's screen,
//      through the scanner's own image decoder — and checks it's genuine
//      with no internet. A tampered picture is refused.
//   5. Ravi comes back online: the note is brought in and he is paid.
//
//   node --test tests/offline-pay-browser.test.mjs
//   SHOT=/some/folder node --test tests/offline-pay-browser.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";
import { buildOnce, openPage, teardown, login, ACCOUNTS, API_ORIGIN } from "./browser-harness.mjs";

const require = createRequire(import.meta.url);
const express = require("../server/node_modules/express");
const { createOfflinePay } = require("../server/lib/offlinePay.js");
const ASHA = ACCOUNTS.india; const RAVI = ACCOUNTS.india2;
const SHOT = process.env.SHOT || "";

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

async function realServer() {
  process.env.OFFLINE_PAY = "on";
  const m = { User: fakeModel(), OfflinePocket: fakeModel(), OfflineNote: fakeModel({ unique: [["pocketId", "n"]] }), SystemAccount: fakeModel({ unique: [["key"]] }), SigningKey: fakeModel() };
  const asha = await m.User.create({ fullName: ASHA.fullName, symbolId: ASHA.symbolId, balance: 1000 });
  const ravi = await m.User.create({ fullName: RAVI.fullName, symbolId: RAVI.symbolId, balance: 0 });
  const paid = [];
  const pay = async ({ from, to, amount, pin, mandate, key }) => {
    const f = m.User.rows.find((u) => String(u._id) === String(from._id));
    if (!mandate && pin !== ASHA.pin) return { ok: false, status: 401, code: "bad_pin", message: "That PIN is not right." };
    if (paid.some((p) => p.key === key)) return { ok: true };
    const t = m.User.rows.find((u) => String(u._id) === String(to._id));
    if (f.balance + 1e-9 < amount) return { ok: false, short: true, message: "Insufficient balance." };
    f.balance -= amount; t.balance += amount; paid.push({ from: f.fullName, to: t.fullName, amount, key });
    return { ok: true, referenceId: `ref-${paid.length}` };
  };
  const off = createOfflinePay({ ...m, secret: "browser", pay, currencyOf: async () => "INR" });
  const app = express();
  app.use(express.json());
  const who = { [ASHA.symbolId]: asha, [RAVI.symbolId]: ravi };
  off.mount(app, (req, res, next) => { req.authUser = who[decodeURIComponent(req.get("x-test-user") || "")]; next(); });
  const server = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  return { m, off, paid, asha, ravi, server, base: `http://127.0.0.1:${server.address().port}` };
}
async function forward(context, base, account) {
  await context.route(`${API_ORIGIN}/api/offline/**`, async (route) => {
    const req = route.request(); const url = new URL(req.url());
    if (process.env.DBG) console.log("ROUTE", req.method(), url.pathname);
    const cors = { "access-control-allow-origin": req.headers().origin || "*", "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-expose-headers": "X-Gloobal-Token" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const res = await fetch(base + url.pathname + url.search, { method: req.method(), headers: { "content-type": "application/json", "x-test-user": encodeURIComponent(account.symbolId) }, body: ["GET", "HEAD"].includes(req.method()) ? undefined : req.postDataBuffer() });
    const buf = Buffer.from(await res.arrayBuffer());
    if (process.env.DBG) console.log("FWD", req.method(), url.pathname, res.status, buf.toString().slice(0, 200));
    return route.fulfill({ status: res.status, contentType: "application/json", headers: cors, body: buf });
  });
}
// Any text as a QR picture (for a forged note): drawn with the same QR
// library the app uses, in a blank page, and photographed.
const uqrEncode = createRequire(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "gloobal-essentials-preview", "package.json"))("uqr").encode;
async function qrPicture(context, text) {
  const m = uqrEncode(text, { ecc: "L", border: 2 });
  let d = ""; for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.data[y][x]) d += `M${x} ${y}h1v1h-1z`;
  const page = await context.newPage();
  await page.setContent(`<body style="margin:0;background:#fff"><svg id="q" viewBox="0 0 ${m.size} ${m.size}" width="560" height="560" shape-rendering="crispEdges"><path d="${d}" fill="#111"/></svg></body>`);
  const png = await page.locator("#q").screenshot();
  await page.close();
  return png;
}
const tap = async (loc) => { await loc.waitFor({ timeout: 20000 }); await loc.evaluate((n) => n.click()); };
async function openOffline(page) {
  if (process.env.DBG) { page.on("pageerror", (e) => console.log("PAGEERR", e.message)); page.on("console", (m) => { if (!/Failed to load resource/.test(m.text())) console.log("CONSOLE", m.type(), m.text().slice(0, 300)); }); }
  await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
  await page.getByRole("button", { name: "Security", exact: true }).click({ force: true });
  await tap(page.getByTestId("security-offline"));
  await page.getByTestId("offline-pocket").waitFor({ timeout: 15000 });
}
// The shop's phone reads a picture of the payer's screen, through the scanner's own decoder.
async function scanPicture(page, png) {
  const file = path.join(os.tmpdir(), `gloobal-offline-${process.pid}-${Date.now()}.png`);
  fs.writeFileSync(file, png);
  const chooser = page.waitForEvent("filechooser");
  await tap(page.getByRole("button", { name: "Upload a QR code from your gallery" }).first());
  await (await chooser).setFiles(file);
  await page.getByTestId("offline-got").waitFor({ timeout: 40000 });
}

test("both phones offline: Asha pays ₹40, the shop's phone checks it's genuine from a picture of her screen, and is paid once online", async () => {
  const srv = await realServer();
  // Phones draw at 2x, as real ones do: the picture the shop reads is a real phone's screen.
  const payer = await openPage({ account: ASHA, deviceScaleFactor: 2 });
  const shop = await openPage({ account: RAVI, deviceScaleFactor: 2 });
  try {
    await forward(payer.context, srv.base, ASHA);
    await forward(shop.context, srv.base, RAVI);
    await login(payer.page, ASHA);
    await login(shop.page, RAVI);

    // 1. Asha sets ₹200 aside, online, with her PIN.
    await openOffline(payer.page);
    if (SHOT) await payer.page.screenshot({ path: `${SHOT}/off-1-start.png` });
    await tap(payer.page.getByTestId("offline-fund"));
    await tap(payer.page.getByTestId("offline-amount-200"));
    await tap(payer.page.getByTestId("offline-pin"));
    for (const d of ASHA.pin) await tap(payer.page.getByTestId(`pin-key-${d}`));
    await payer.page.getByTestId("offline-pin-sheet").waitFor({ state: "detached" });
    await tap(payer.page.getByTestId("offline-fund-go"));
    await payer.page.waitForFunction(() => /₹200/.test(document.querySelector('[data-testid="offline-left"]')?.textContent || ""), null, { timeout: 15000 });
    assert.equal(srv.m.User.rows.find((u) => u.fullName === ASHA.fullName).balance, 800);
    // The shop opens it once online, so its phone keeps GLOOBAL's key.
    await openOffline(shop.page);
    await shop.page.waitForFunction(() => !document.querySelector('[data-testid="offline-receive"]')?.disabled, null, { timeout: 15000 });

    // 2. No internet on either phone.
    await payer.context.setOffline(true);
    await shop.context.setOffline(true);
    await payer.page.waitForFunction(() => /No internet/.test(document.querySelector('[data-testid="offline-status"]')?.textContent || ""));
    if (SHOT) await payer.page.screenshot({ path: `${SHOT}/off-2-offline.png` });

    // 3. Asha pays the shop ₹40.
    await tap(payer.page.getByTestId("offline-pay"));
    await payer.page.getByTestId("offline-to-input").fill(RAVI.symbolId);
    await payer.page.getByTestId("offline-pay-amount").fill("40");
    await tap(payer.page.getByTestId("offline-pay-go"));
    await payer.page.getByTestId("offline-note-qr").waitFor();
    assert.match(await payer.page.getByTestId("offline-note-amount").innerText(), /₹40/);
    if (SHOT) await payer.page.screenshot({ path: `${SHOT}/off-3-note.png` });
    const png = await payer.page.getByTestId("offline-note-qr").screenshot();

    // 4. The shop's phone reads the picture and checks it, offline.
    await tap(shop.page.getByTestId("offline-receive"));
    await scanPicture(shop.page, png);
    assert.equal(await shop.page.getByTestId("offline-got").getAttribute("data-ok"), "yes");
    assert.match(await shop.page.getByTestId("offline-got-amount").innerText(), /₹40/);
    assert.match(await shop.page.getByTestId("offline-got").innerText(), new RegExp(`received from ${ASHA.fullName}`));
    if (SHOT) await shop.page.screenshot({ path: `${SHOT}/off-4-received.png` });
    assert.equal(srv.paid.filter((p) => p.to === RAVI.fullName).length, 0, "nothing paid while both are offline");

    // A tampered note (₹40 made ₹400), shown as a picture: refused on the spot.
    const qr = await payer.page.getByTestId("offline-note").getAttribute("data-qr");
    const [head, rest] = qr.split("~"); const [nb, ns] = rest.split(".");
    const n = JSON.parse(Buffer.from(nb, "base64url").toString()); n.a = 400;
    const forged = `${head}~${Buffer.from(JSON.stringify(n)).toString("base64url")}.${ns}`;
    await tap(shop.page.getByTestId("offline-got-again"));
    await scanPicture(shop.page, await qrPicture(shop.context, forged));
    assert.equal(await shop.page.getByTestId("offline-got").getAttribute("data-ok"), "no");
    assert.match(await shop.page.getByTestId("offline-got-error").innerText(), /Not genuine/);
    if (SHOT) await shop.page.screenshot({ path: `${SHOT}/off-5-forged.png` });
    // The same genuine picture again: counted once.
    await tap(shop.page.getByTestId("offline-got-again"));
    await scanPicture(shop.page, png);
    assert.match(await shop.page.getByTestId("offline-got").innerText(), /already counted/);

    // 5. The shop is back online: the note comes in, and Ravi is paid ₹40.
    await shop.context.setOffline(false);
    await shop.page.evaluate(() => window.dispatchEvent(new Event("online")));
    const settled = await shop.page.waitForFunction(() => true).then(async () => {
      for (let i = 0; i < 40; i++) { if (srv.m.User.rows.find((u) => u.fullName === RAVI.fullName).balance === 40) return true; await new Promise((r) => setTimeout(r, 250)); }
      return false;
    });
    assert.ok(settled, "paid once the shop is online");
    assert.deepEqual(srv.paid.filter((p) => p.to === RAVI.fullName).map((p) => [p.from, p.amount]), [["GLOOBAL Offline Pockets", 40]]);
    // Asha comes online too and brings the same note: still paid once.
    await payer.context.setOffline(false);
    await payer.page.evaluate(() => window.dispatchEvent(new Event("online")));
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(srv.paid.filter((p) => p.to === RAVI.fullName).length, 1);
    assert.deepEqual(payer.errors, []);
    assert.deepEqual(shop.errors, []);
  } finally { srv.server.close(); await payer.context.close(); await shop.context.close(); }
});

test("the phone never lets offline payments add up to more than the pocket", async () => {
  const srv = await realServer();
  const payer = await openPage({ account: ASHA });
  try {
    await forward(payer.context, srv.base, ASHA);
    await login(payer.page, ASHA);
    await openOffline(payer.page);
    await tap(payer.page.getByTestId("offline-fund"));
    await tap(payer.page.getByTestId("offline-pin"));
    for (const d of ASHA.pin) await tap(payer.page.getByTestId(`pin-key-${d}`));
    await payer.page.getByTestId("offline-pin-sheet").waitFor({ state: "detached" });
    await tap(payer.page.getByTestId("offline-fund-go"));
    await payer.page.getByTestId("offline-left").waitFor({ timeout: 15000 });
    await payer.context.setOffline(true);
    const payOnce = async (amt) => {
      await tap(payer.page.getByTestId("offline-pay"));
      await payer.page.getByTestId("offline-to-input").fill(RAVI.symbolId);
      await payer.page.getByTestId("offline-pay-amount").fill(String(amt));
      await tap(payer.page.getByTestId("offline-pay-go"));
    };
    await payOnce(150);
    await payer.page.getByTestId("offline-note-qr").waitFor();
    await tap(payer.page.getByTestId("offline-note-done"));
    assert.match(await payer.page.getByTestId("offline-left").innerText(), /₹50/);
    await payOnce(60);
    await payer.page.getByTestId("offline-msg").waitFor();
    assert.match(await payer.page.getByTestId("offline-msg").innerText(), /Only ₹50 is left in your offline pocket/);
    await payer.page.getByTestId("offline-pay-amount").fill("600");
    await tap(payer.page.getByTestId("offline-pay-go"));
    await payer.page.waitForFunction(() => /Up to ₹500 in one offline payment/.test(document.querySelector('[data-testid="offline-msg"]')?.textContent || ""));
    await payer.page.getByTestId("offline-pay-amount").fill("50");
    await tap(payer.page.getByTestId("offline-pay-go"));
    await payer.page.getByTestId("offline-note-qr").waitFor();
    await tap(payer.page.getByTestId("offline-note-done"));
    assert.match(await payer.page.getByTestId("offline-left").innerText(), /₹0/);
  } finally { srv.server.close(); await payer.context.close(); }
});
