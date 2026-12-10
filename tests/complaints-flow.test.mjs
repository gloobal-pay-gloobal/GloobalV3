// tests/complaints-flow.test.mjs — a complaint, end to end, on the real
// screens, with both people (10 Dec 2026).
//
// complaints.test.mjs checks the pieces: the server's shapes, the routes'
// rules, the close-on-return logic. Nothing walked the screens. This does:
//
//   1. Asha pays Ravi, opens the receipt, taps Complain, picks a reason,
//      adds a note, raises it — "Complaint raised" — and opens the chat.
//   2. Ravi signs in on the same phone, finds it under Profile →
//      Complaints & reports, reads it, replies, and taps "Send back": the
//      Send screen opens with the amount already in it, he pays with his
//      PIN, and the payment carries the case so the server can close it.
//   3. A second case: Asha marks it solved; and one raised 49 hours ago
//      can be handed to GLOOBAL support.
//
// The complaint routes are played by a small fake that keeps the server's
// rules (only the payer raises, only the parties read, only the reporter
// solves or escalates, 48 hours before support) — the browser harness has
// no complaint routes of its own.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { ACCOUNTS, buildOnce, login, openPage, teardown, skipPaymentUnlock, padFill } from "./browser-harness.mjs";

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

const A = ACCOUNTS.india;
const B = ACCOUNTS.india2;
const SHOT = process.env.SHOT || "";

async function tap(locator) {
  await locator.waitFor({ timeout: 20000 });
  await locator.evaluate((node) => node.click());
}

async function pin(page, account) {
  await page.getByLabel("Digit 1", { exact: true }).waitFor({ timeout: 25000 });
  for (const d of account.pin) await tap(page.getByLabel(`Digit ${d}`, { exact: true }));
}

// From the Send screen with the payee already chosen: amount (unless it is
// already there), Send, Bank, PIN, and the receipt.
async function finishSend(page, account, amount) {
  const field = page.getByLabel(/^Amount the receiver gets, in their own currency/);
  await field.waitFor({ timeout: 25000 });
  if (amount != null) await padFill(page, field, String(amount));
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: /^(Send|Simulate)\s/ }).last().click({ force: true });
  const sheet = page.getByRole("dialog", { name: "Choose how to pay" });
  await sheet.waitFor({ timeout: 20000 });
  await tap(sheet.getByRole("button", { name: /Bank$/i }).first());
  await pin(page, account);
  await page.waitForTimeout(2500);
  const biometric = page.getByLabel("Verify with fingerprint and Face ID", { exact: true });
  if (await biometric.count()) {
    await tap(biometric.first());
    await page.waitForTimeout(1500);
    if (await page.getByLabel("Digit 1", { exact: true }).count()) {
      for (const d of account.pin) await tap(page.getByLabel(`Digit ${d}`, { exact: true }));
      const submit = page.getByLabel("Log in", { exact: true });
      if (await submit.count()) await tap(submit.last());
    }
  }
  try {
    await skipPaymentUnlock(page);
    await page.getByTestId("receipt-counterparty").waitFor({ timeout: 45000 });
  } catch (e) {
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/fail-send.png` });
    throw e;
  }
}

async function pay(page, sender, receiver, amount) {
  await page.getByLabel("Send", { exact: true }).click({ force: true });
  await page.getByLabel("Symbol −", { exact: true }).waitFor({ timeout: 25000 });
  for (const s of receiver.symbolId) await page.getByLabel(`Symbol ${s}`, { exact: true }).click({ force: true });
  await page.getByRole("button", { name: "Search", exact: true }).click({ force: true });
  await finishSend(page, sender, amount);
}

async function signInAs(page, account) {
  await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
  await tap(page.getByRole("button", { name: /^Exit$/i }).first());
  await page.getByLabel("Flip to log in", { exact: true }).waitFor({ timeout: 25000 });
  await tap(page.getByLabel("Flip to log in", { exact: true }));
  await page.getByLabel("Symbol −", { exact: true }).waitFor({ timeout: 25000 });
  for (let i = 0; i < 12; i += 1) await page.getByLabel("Delete last symbol", { exact: true }).click({ force: true });
  for (const s of account.symbolId) await page.getByLabel(`Symbol ${s}`, { exact: true }).click({ force: true });
  await page.getByLabel("Log in", { exact: true }).click({ force: true });
  await pin(page, account);
  await page.getByLabel("Log in", { exact: true }).click({ force: true, timeout: 2500 }).catch(() => {});
  await page.getByLabel("Send", { exact: true }).waitFor({ timeout: 30000 });
}

// Back out of whatever is open (case, list, receipt) to the home screen.
async function home(page) {
  for (let i = 0; i < 6; i += 1) {
    if (await page.getByLabel("Send", { exact: true }).isVisible().catch(() => false)) return;
    const homeTab = page.getByRole("button", { name: "Home", exact: true });
    const back = page.getByRole("button", { name: /^Back$/i });
    if (await back.count()) await back.last().evaluate((n) => n.click()).catch(() => {});
    else if (await homeTab.count()) await homeTab.first().evaluate((n) => n.click()).catch(() => {});
    else await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
  }
  const homeTab = page.getByRole("button", { name: "Home", exact: true });
  if (!(await page.getByLabel("Send", { exact: true }).isVisible().catch(() => false)) && (await homeTab.count())) await homeTab.first().evaluate((n) => n.click());
  await page.getByLabel("Send", { exact: true }).waitFor({ timeout: 15000 });
}

async function closeReceipt(page) {
  const back = page.getByRole("dialog", { name: "Transaction receipt" }).getByRole("button", { name: /^Back$/i });
  if (await back.count()) await tap(back.first());
  await page.waitForTimeout(800);
}

// ── The fake complaint server ───────────────────────────────────────────
function complaintServer(context, accounts) {
  const store = { cases: [], who: null, sends: [] };
  const H = 3600 * 1000;
  const nameOf = (key) => accounts[key].fullName;
  const shown = (c, viewer) => {
    const mine = c.reporter === viewer;
    const msgs = c.messages.map((m) => ({ id: m.id, from: m.from == null ? "system" : m.from === viewer ? "me" : "them", text: m.text, at: m.at }));
    const lastOther = [...c.messages].reverse().find((m) => m.from == null || m.from !== viewer);
    const readAt = mine ? c.reporterReadAt : c.receiverReadAt;
    return {
      id: c.id, ref: c.ref, txnId: c.txnId, myRole: mine ? "reporter" : "receiver",
      otherName: nameOf(mine ? c.receiver : c.reporter), otherSymbolId: accounts[mine ? c.receiver : c.reporter].symbolId, otherCountryIso: "IN",
      amount: c.amount, currency: "INR", returnAmount: c.amount, returnCurrency: "INR", paidAt: c.paidAt,
      reason: c.reason, note: c.note, status: c.status, openedAt: c.openedAt, escalatedAt: c.escalatedAt || null, closedAt: c.closedAt || null,
      canEscalateAt: new Date(new Date(c.openedAt).getTime() + 48 * H).toISOString(),
      unread: Boolean(lastOther && (!readAt || new Date(lastOther.at) > new Date(readAt))), messages: msgs,
    };
  };
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  let n = 0;
  const say = (c, from, text) => c.messages.push({ id: `m${++n}`, from, text, at: new Date().toISOString() });
  context.on("request", (req) => {
    if (/\/api\/transactions\/send$/.test(new URL(req.url()).pathname) && req.method() === "POST") {
      try { const b = JSON.parse(req.postData() || "{}"); if (b.pin) store.sends.push(b); } catch { /* ignore */ }
    }
  });
  context.on("response", async (res) => {
    // A send-back that the payment server accepted closes the case, as
    // server.js's closeComplaintByReturn does after the payment commits.
    if (!/\/api\/transactions\/send$/.test(new URL(res.url()).pathname) || ![200, 201].includes(res.status())) return;
    let b = {}; try { b = JSON.parse(res.request().postData() || "{}"); } catch { /* ignore */ }
    const c = store.cases.find((x) => x.id === b.complaintId);
    if (!c || !["open", "replied", "escalated"].includes(c.status)) return;
    say(c, null, `${nameOf(c.receiver)} sent back ${Number(b.destinationAmount ?? b.amount ?? c.amount).toFixed(2)} INR`);
    c.status = "returned"; c.closedAt = new Date().toISOString();
    c.receiverReadAt = new Date(Date.now() + 1000).toISOString();
  });
  context.route("**/api/complaints**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const body = req.method() === "GET" ? {} : JSON.parse(req.postData() || "{}");
    const viewer = store.who;
    if (path === "/api/complaints" && req.method() === "POST") {
      if (!body.txnId) return json(route, 400, { success: false, message: "Which payment is this about?" });
      if (!["wrong_person", "wrong_amount", "paid_twice", "not_received", "not_me", "other"].includes(body.reason)) return json(route, 400, { success: false, message: "Pick a reason." });
      if (body.reason === "other" && String(body.note || "").trim().length < 3) return json(route, 400, { success: false, message: "Tell them what went wrong." });
      const existing = store.cases.find((c) => c.txnId === body.txnId);
      if (existing) return json(route, 200, { success: true, existing: true, complaint: shown(existing, viewer) });
      const c = { id: `case${store.cases.length + 1}`, ref: `CP-${1000 + store.cases.length}`, txnId: body.txnId, reporter: viewer, receiver: store.payee, amount: store.amount, paidAt: new Date().toISOString(), reason: body.reason, note: String(body.note || ""), status: "open", openedAt: new Date().toISOString(), messages: [], reporterReadAt: new Date().toISOString() };
      const LABEL = { wrong_person: "Sent to the wrong person", wrong_amount: "Wrong amount", paid_twice: "Paid twice", not_received: "Didn't get the item or service", not_me: "I didn't make this payment", other: "Something else" };
      say(c, null, `Complaint raised · ${LABEL[body.reason]}`);
      if (c.note) say(c, viewer, c.note);
      store.cases.push(c);
      return json(route, 201, { success: true, complaint: shown(c, viewer) });
    }
    if (path === "/api/complaints" && req.method() === "GET") {
      return json(route, 200, { success: true, complaints: store.cases.filter((c) => c.reporter === viewer || c.receiver === viewer).map((c) => shown(c, viewer)) });
    }
    const m = path.match(/^\/api\/complaints\/([^/]+)(?:\/(messages|solve|escalate))?$/);
    const c = m && store.cases.find((x) => x.id === decodeURIComponent(m[1]));
    if (!c || (c.reporter !== viewer && c.receiver !== viewer)) return json(route, 404, { success: false, message: "Complaint not found." });
    const isReporter = c.reporter === viewer;
    const open = ["open", "replied", "escalated"].includes(c.status);
    if (!m[2]) { c[isReporter ? "reporterReadAt" : "receiverReadAt"] = new Date().toISOString(); return json(route, 200, { success: true, complaint: shown(c, viewer) }); }
    if (m[2] === "messages") {
      if (!open) return json(route, 400, { success: false, message: "This case is closed." });
      const text = String(body.text || "").trim();
      if (!text) return json(route, 400, { success: false, message: "Type a message first." });
      say(c, viewer, text);
      if (!isReporter && c.status === "open") c.status = "replied";
      return json(route, 200, { success: true, complaint: shown(c, viewer) });
    }
    if (!isReporter) return json(route, 403, { success: false, message: "Only the person who raised it can do that." });
    if (m[2] === "solve") {
      if (!open) return json(route, 400, { success: false, message: "This case is already closed." });
      c.status = "solved"; c.closedAt = new Date().toISOString(); say(c, null, "Marked solved"); c.reporterReadAt = new Date(Date.now() + 1000).toISOString();
      return json(route, 200, { success: true, complaint: shown(c, viewer) });
    }
    if (!["open", "replied"].includes(c.status)) return json(route, 400, { success: false, message: "This case can no longer be escalated." });
    if (Date.now() - new Date(c.openedAt).getTime() < 48 * H) return json(route, 400, { success: false, message: "Support can step in 48 hours after the complaint was raised." });
    c.status = "escalated"; c.escalatedAt = new Date().toISOString(); say(c, null, "Escalated to GLOOBAL support. Support can now read this chat."); c.reporterReadAt = new Date(Date.now() + 1000).toISOString();
    return json(route, 200, { success: true, complaint: shown(c, viewer) });
  });
  return store;
}

async function openComplaints(page) {
  await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
  await tap(page.getByRole("button", { name: /Complaints/i }).first());
  await page.getByText("Complaints & reports").first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
}

test("a complaint, both sides: raise, chat, send back with the PIN, closed", async () => {
  const { page, context } = await openPage({ account: A, permissions: ["geolocation"], geolocation: { latitude: 19.076, longitude: 72.8777 } });
  const store = complaintServer(context, { A, B });
  store.who = "A"; store.payee = "B"; store.amount = 50;
  // Reverse lookup for the fake: which test account is this person.
  const keyOf = { [A.fullName]: "A", [B.fullName]: "B" };
  void keyOf;

  await login(page, A);
  await pay(page, A, B, 50);

  // 1. Asha: Complain from the receipt.
  const receipt = page.getByRole("dialog", { name: "Transaction receipt" });
  await tap(receipt.getByRole("button", { name: /^Complain$/ }).first());
  const sheet = page.getByRole("dialog", { name: "What went wrong?" });
  await sheet.waitFor({ timeout: 10000 });
  assert.equal(await sheet.locator("[data-complaint-reason]").count(), 6, "six reasons");
  // "Something else" needs a note before it can be raised.
  await tap(sheet.locator('[data-complaint-reason="other"]'));
  assert.equal(await sheet.locator("[data-complaint-raise]").isDisabled(), true, "Something else without a note can't be raised");
  await tap(sheet.locator('[data-complaint-reason="wrong_amount"]'));
  await sheet.locator("#complaint-note").fill("I meant to send 5, not 50");
  if (SHOT) await page.screenshot({ path: `${SHOT}/c1-reason.png` });
  await tap(sheet.locator("[data-complaint-raise]"));
  const raised = page.getByRole("dialog", { name: "Complaint raised" });
  await raised.waitFor({ timeout: 10000 });
  assert.equal(store.cases.length, 1, "one case on the server");
  assert.equal(store.cases[0].reason, "wrong_amount");
  assert.equal(store.cases[0].note, "I meant to send 5, not 50");
  assert.ok(store.cases[0].txnId, "it names the payment");
  if (SHOT) await page.screenshot({ path: `${SHOT}/c2-raised.png` });
  await tap(raised.getByRole("button", { name: /Open chat/ }));
  await page.getByText(`CASE ${store.cases[0].ref}`).first().waitFor({ timeout: 10000 });
  await page.getByText("I meant to send 5, not 50").first().waitFor({ timeout: 10000 });
  await page.getByLabel("Message", { exact: true }).fill("Please send it back when you can");
  await tap(page.getByRole("button", { name: "Send", exact: true }).last());
  await page.waitForTimeout(800);
  assert.ok(store.cases[0].messages.some((m) => m.from === "A" && m.text === "Please send it back when you can"), "Asha's message reached the case");
  if (SHOT) await page.screenshot({ path: `${SHOT}/c3-chat.png` });
  // Raising again on the same payment answers with the same case.
  const again = await page.evaluate(async (txnId) => (await GloobalApi.raiseComplaint({ txnId, reason: "paid_twice", note: "" })).id, store.cases[0].txnId).catch(() => null);
  if (again) assert.equal(again, store.cases[0].id, "a second complaint about one payment is the same case");
  assert.equal(store.cases.length, 1);

  // 2. Ravi: finds it, replies, sends it back.
  await home(page);
  store.who = "B";
  await signInAs(page, B);
  await openComplaints(page);
  await page.getByText(A.fullName).first().waitFor({ timeout: 10000 });
  if (SHOT) await page.screenshot({ path: `${SHOT}/c4-list.png` });
  await tap(page.getByText(A.fullName).first());
  await page.getByText("Please send it back when you can").first().waitFor({ timeout: 10000 });
  assert.equal(await page.getByRole("button", { name: /^Mark solved$/ }).count(), 0, "only the person who raised it can mark it solved");
  await page.getByLabel("Message", { exact: true }).fill("Sorry, sending it back now");
  await tap(page.getByRole("button", { name: "Send", exact: true }).last());
  await page.waitForTimeout(800);
  assert.equal(store.cases[0].status, "replied", "a reply moves it to In chat");
  const sendBack = page.getByRole("button", { name: /^Send back/ }).first();
  await sendBack.waitFor({ timeout: 10000 });
  if (SHOT) await page.screenshot({ path: `${SHOT}/c5-case-receiver.png` });
  await tap(sendBack);
  // The Send screen, with the amount already in it, to Asha.
  const field = page.getByLabel(/^Amount the receiver gets, in their own currency/);
  await field.waitFor({ timeout: 25000 });
  assert.match(await field.inputValue().catch(async () => (await field.textContent()) || ""), /50/, "the amount is already filled in");
  await finishSend(page, B, null);
  const back = store.sends.find((s) => s.complaintId === store.cases[0].id);
  assert.ok(back, "the send-back payment carries the case");
  assert.equal(back.receiverSymbolId, A.symbolId, "and goes to the person who complained");
  await page.waitForTimeout(800);
  assert.equal(store.cases[0].status, "returned", "the case closes as Money sent back");
  if (SHOT) await page.screenshot({ path: `${SHOT}/c6-sent-back.png` });
  await home(page);
  await openComplaints(page);
  await tap(page.getByText("Against me").first());
  await page.waitForTimeout(400);
  if (SHOT) await page.screenshot({ path: `${SHOT}/c6b-list-after.png` });
  await tap(page.getByText(A.fullName).first());
  await page.getByText("The money was sent back. This case is closed.").first().waitFor({ timeout: 10000 });
  assert.equal(await page.getByLabel("Message", { exact: true }).count(), 0, "a closed case takes no more messages");
  if (SHOT) await page.screenshot({ path: `${SHOT}/c7-closed.png` });
  await context.close();
});

test("the person who complained marks it solved; after 48 hours, support", async () => {
  const { page, context } = await openPage({ account: A, permissions: ["geolocation"], geolocation: { latitude: 19.076, longitude: 72.8777 } });
  const store = complaintServer(context, { A, B });
  store.who = "A"; store.payee = "B"; store.amount = 20;
  await login(page, A);
  await pay(page, A, B, 20);
  const receipt = page.getByRole("dialog", { name: "Transaction receipt" });
  await tap(receipt.getByRole("button", { name: /^Complain$/ }).first());
  const sheet = page.getByRole("dialog", { name: "What went wrong?" });
  await tap(sheet.locator('[data-complaint-reason="paid_twice"]'));
  await tap(sheet.locator("[data-complaint-raise]"));
  await page.getByRole("dialog", { name: "Complaint raised" }).waitFor({ timeout: 10000 });
  await tap(page.getByRole("dialog", { name: "Complaint raised" }).getByRole("button", { name: /Open chat/ }));
  // Not yet 48 hours: support is not offered as a button that works.
  await page.getByText(/Support in \d+h/).first().waitFor({ timeout: 10000 });
  // 49 hours on: support can be asked.
  store.cases[0].openedAt = new Date(Date.now() - 49 * 3600 * 1000).toISOString();
  await home(page);
  await openComplaints(page);
  await tap(page.getByText(B.fullName).first());
  const support = page.getByRole("button", { name: "Ask support", exact: true }).first();
  await support.waitFor({ timeout: 10000 });
  await tap(support);
  await page.waitForTimeout(800);
  assert.equal(store.cases[0].status, "escalated", "handed to GLOOBAL support");
  await page.getByText(/Support can now read this chat/).first().waitFor({ timeout: 10000 });
  if (SHOT) await page.screenshot({ path: `${SHOT}/c8-escalated.png` });
  await tap(page.getByRole("button", { name: /^Mark solved$/ }).first());
  await page.waitForTimeout(800);
  assert.equal(store.cases[0].status, "solved", "Asha marks it solved");
  await page.getByText("Marked solved. This case is closed.").first().waitFor({ timeout: 10000 });
  if (SHOT) await page.screenshot({ path: `${SHOT}/c9-solved.png` });
  await context.close();
});
