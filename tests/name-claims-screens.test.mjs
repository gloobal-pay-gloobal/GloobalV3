// tests/name-claims-screens.test.mjs
//
//   node --test tests/name-claims-screens.test.mjs
//   SHOT=/path/prefix node --test tests/name-claims-screens.test.mjs   (pictures too)
//
// "This name is ours" in the app (28 Nov): the way in under a taken name,
// the form, the holder's answer and new name, and the reviewers' desk. The
// rules themselves are checked in tests/name-claims.test.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT_DIR, buildOnce, openPage, teardown, login, ACCOUNTS, API_ORIGIN } from "./browser-harness.mjs";

const SHOT = process.env.SHOT || "";
const view = SHOT ? { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 } : {};
const shot = async (page, name) => { if (SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOT}-${name}.png` }); } };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const tap = async (l) => { await l.waitFor({ timeout: 20000 }); await l.evaluate((n) => n.click()); };
const read = (p) => fs.readFileSync(path.join(ROOT_DIR, p), "utf8");
const PROOF = "Mithai House has sold sweets under this name since 1962; the trademark is registered in India.";
const when = (d) => new Date(Date.UTC(2026, 10, d, 6)).toISOString();

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

test("the pieces are wired in", () => {
  const setup = read("frontend/features/creator/CreatorSetupScreen.jsx");
  assert.match(setup, /<NameTakenCard handle=\{availability\.handle\} onOpen=\{onOpenNameMarket\} \/><NameClaimLink handle=\{availability\.handle\} onOpen=\{onOpenNameMarket\} \/>/);
  assert.match(setup, /A name that belongs to a known brand can be returned to it\./);
  assert.match(setup, /data-testid="creator-hub-name-claims"/);
  assert.match(setup, /data-testid="creator-name-claims-open"/);
  assert.match(read("frontend/screens/Dashboard/Dashboard.jsx"), /nameMarket\.mode === "claim" \|\| nameMarket\.mode === "claims"\) && <ScreenErrorBoundary name="Name claims"/);
  assert.match(read("frontend/features/projects/projectReview.jsx"), /<NameClaimScreen start=\{\{ mode: "desk" \}\}/);
  assert.match(read("build_app.mjs"), /"features\/creator\/nameClaims\.jsx"/);
});

test("a brand asks: the link under a taken name, the form, and what happens next", async () => {
  const { page, context, errors } = await openPage({ ...view, account: ACCOUNTS.india });
  try {
    let sentBody = null;
    await context.route(`${API_ORIGIN}/api/creator/handle-available**`, (r) => json(r, { success: true, available: false, handle: "mithai.house", message: "That name is taken." }));
    await context.route(`${API_ORIGIN}/api/names/mithai.house`, (r) => json(r, { success: true, handle: "mithai.house", taken: true, mine: false, forSale: false, allowAsks: true, price: null, currency: "INR", holder: { name: "mithai house", city: "Pune", since: when(2), payers: 0 }, history: [], myThread: null }));
    await context.route(`${API_ORIGIN}/api/names/mithai.house/claims`, async (r) => { sentBody = r.request().postDataJSON(); return json(r, { success: true, claim: { id: "c1", handle: "mithai", role: "claimant", status: "open" } }); });
    await context.route(`${API_ORIGIN}/api/names/claims`, (r) => json(r, { success: true, noticeDays: 7, claims: [{ id: "c1", handle: "mithai", role: "claimant", status: "open", brand: "Mithai House", proof: PROOF, registration: "TM-123456", holderName: "mithai", holderReply: "", canReply: false, mustPick: false, reason: "", createdAt: when(28) }] }));
    await login(page, ACCOUNTS.india);
    await page.locator('[aria-label="Open app map"]').first().click({ timeout: 20000 });
    await page.getByText("Shop Setup & Name", { exact: true }).first().click();
    const first = page.getByLabel("First part of your creator name", { exact: true });
    await first.waitFor({ timeout: 15000 });
    assert.match(await page.getByTestId("creator-name-brand-note").innerText(), /known brand can be returned to it/);
    await first.click();
    await first.fill("mithai");
    await page.getByLabel("Second part of your creator name", { exact: true }).fill("house");
    await page.getByTestId("name-claim-open").waitFor({ timeout: 15000 });
    await page.getByTestId("name-claim-open").scrollIntoViewIfNeeded();
    await shot(page, "1-taken-name");
    await tap(page.getByTestId("name-claim-open"));
    await page.locator('[data-testid="name-claims"][data-view="claim"]').waitFor({ timeout: 10000 });
    assert.equal(await page.getByTestId("name-claim-handle").innerText(), "mithai.house");
    assert.equal(await page.getByTestId("name-claim-send").isDisabled(), true, "nothing to send yet");
    await page.getByTestId("name-claim-brand").fill("Mithai House");
    await page.getByTestId("name-claim-proof").fill("ours");
    assert.equal(await page.getByTestId("name-claim-send").isDisabled(), true, "a word is not proof");
    await page.getByTestId("name-claim-proof").fill(PROOF);
    await page.getByTestId("name-claim-registration").fill("TM-123456");
    await shot(page, "2-claim-form");
    await tap(page.getByTestId("name-claim-send"));
    await page.getByTestId("name-claim-sent").waitFor({ timeout: 10000 });
    assert.deepEqual(sentBody, { brand: "Mithai House", proof: PROOF, registration: "TM-123456" });
    await shot(page, "3-claim-sent");
    await tap(page.getByTestId("name-claim-see-mine"));
    await page.getByTestId("name-claim-row").waitFor({ timeout: 10000 });
    assert.equal(await page.getByTestId("name-claim-status").getAttribute("data-status"), "open");
    assert.equal(await page.getByTestId("name-claim-withdraw").count(), 1);
    await page.goBack();
    await page.getByTestId("name-claims").waitFor({ state: "detached", timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("the holder: told what the brand says, answers once, then picks a new name", async () => {
  const { page, context, errors } = await openPage({ ...view, account: ACCOUNTS.india });
  try {
    const base = { id: "c9", handle: "mithai", role: "holder", brand: "Mithai House", proof: PROOF, registration: "TM-123456", holderName: "mithai", createdAt: when(28) };
    let state = { ...base, status: "open", holderReply: "", canReply: true, mustPick: false, reason: "" };
    const calls = [];
    await context.route(`${API_ORIGIN}/api/names/claims`, (r) => json(r, { success: true, noticeDays: 7, claims: [state] }));
    await context.route(`${API_ORIGIN}/api/names/claims/c9/reply`, (r) => { const b = r.request().postDataJSON(); calls.push(["reply", b]); state = { ...state, holderReply: b.text, canReply: false }; return json(r, { success: true, claim: state }); });
    await context.route(`${API_ORIGIN}/api/names/claims/c9/next`, (r) => { const b = r.request().postDataJSON(); calls.push(["next", b]); state = { ...state, status: "moved", mustPick: false, holderNewHandle: `${b.first}.${b.last}`, movedAt: when(30) }; return json(r, { success: true, claim: state }); });
    await login(page, ACCOUNTS.india);
    await page.locator('[aria-label="Open app map"]').first().click({ timeout: 20000 });
    await page.getByText("Shop Setup & Name", { exact: true }).first().click();
    await page.getByLabel("First part of your creator name", { exact: true }).waitFor({ timeout: 15000 });
    await tap(page.getByTestId("creator-name-claims-open"));
    await page.getByTestId("name-claim-row").waitFor({ timeout: 10000 });
    assert.match(await page.getByTestId("name-claim-row").innerText(), /Mithai House says this name is theirs/);
    await shot(page, "4-holder-told");
    await page.getByTestId("name-claim-reply").fill("I picked it because I like the sweets.");
    await tap(page.getByTestId("name-claim-reply-send"));
    await page.getByTestId("name-claim-reply").waitFor({ state: "detached", timeout: 10000 });
    assert.deepEqual(calls[0], ["reply", { text: "I picked it because I like the sweets." }]);
    assert.match(await page.getByTestId("name-claim-row").innerText(), /You said\s*I picked it because I like the sweets\./i);
    // GLOOBAL accepts: the holder comes back and picks a new name.
    state = { ...state, status: "accepted", mustPick: true, reason: "A known brand since 1962; the holder has no connection to it.", moveAt: when(35) };
    await page.goBack();
    await page.getByTestId("name-claims").waitFor({ state: "detached", timeout: 5000 });
    await tap(page.getByTestId("creator-name-claims-open"));
    await page.getByTestId("name-claim-pick").waitFor({ timeout: 10000 });
    assert.match(await page.getByTestId("name-claim-row").innerText(), /GLOOBAL's reason\s*A known brand since 1962/i);
    assert.equal(await page.getByTestId("name-claim-next-send").isDisabled(), true);
    await page.getByTestId("name-claim-next-first").fill("ravi");
    await page.getByTestId("name-claim-next-last").fill("sweets");
    await shot(page, "5-holder-picks");
    await tap(page.getByTestId("name-claim-next-send"));
    await page.getByTestId("name-claim-moved").waitFor({ timeout: 10000 });
    assert.deepEqual(calls[1], ["next", { first: "ravi", last: "sweets" }]);
    assert.match(await page.getByTestId("name-claim-moved").innerText(), /Your shop is now ravi\.sweets\./);
    await shot(page, "6-holder-moved");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("GLOOBAL's desk: both sides, the name's facts, and a decision that needs a reason", async () => {
  const { page, context, errors } = await openPage({ ...view, account: ACCOUNTS.india, permissions: ["geolocation"], geolocation: { latitude: 19.07, longitude: 72.87 } });
  try {
    const claim = { id: "c9", handle: "mithai", role: "reviewer", status: "open", brand: "Mithai House", proof: PROOF, registration: "TM-123456", holderName: "mithai", heldSince: when(2), holderShopSince: when(1), holderReply: "I picked it because I like the sweets.", holderPaid: 0, holderPaidCurrency: "", history: [], reason: "", createdAt: when(28) };
    let decided = null;
    await context.route(`${API_ORIGIN}/api/review/me`, (r) => json(r, { success: true, reviewer: true }));
    await context.route(`${API_ORIGIN}/api/review/projects**`, (r) => json(r, { success: true, projects: [], counts: {} }));
    await context.route(`${API_ORIGIN}/api/review/name-claims`, (r) => json(r, { success: true, claims: decided ? [{ ...claim, status: "accepted", reason: decided.reason, moveAt: when(35) }] : [claim] }));
    await context.route(`${API_ORIGIN}/api/review/name-claims/c9/decide`, (r) => { decided = r.request().postDataJSON(); return json(r, { success: true, claim: { ...claim, status: "accepted" } }); });
    await login(page, ACCOUNTS.india);
    await page.getByRole("button", { name: "Accounts", exact: true }).click({ force: true });
    await page.waitForTimeout(1000);
    await tap(page.getByRole("button", { name: /Gloobal coverage/i }).first());
    await page.waitForTimeout(1500);
    await page.evaluate(() => { [...document.querySelectorAll('[role="button"],button')].find((e) => /man Projects/.test(e.textContent || ""))?.click(); });
    await tap(page.getByTestId("open-review-desk"));
    await tap(page.getByTestId("desk-name-claims"));
    await page.getByTestId("name-claim-desk-row").waitFor({ timeout: 10000 });
    const row = await page.getByTestId("name-claim-desk-row").innerText();
    assert.match(row, /Mithai House says/i); assert.match(row, /Registration TM-123456/); assert.match(row, /I picked it because I like the sweets\./);
    assert.match(await page.getByTestId("name-claim-facts").innerText(), /The holder picked it; nothing was paid[\s\S]*Never changed hands/);
    assert.equal(await page.getByTestId("name-claim-accept").isDisabled(), true, "no decision without a reason");
    await page.getByTestId("name-claim-reason").fill("A known brand since 1962; the holder has no connection to it.");
    await shot(page, "7-desk");
    await tap(page.getByTestId("name-claim-accept"));
    await page.waitForFunction(() => document.querySelector("[data-testid=name-claim-status]")?.dataset.status === "accepted", null, { timeout: 10000 });
    assert.deepEqual(decided, { accept: true, reason: "A known brand since 1962; the holder has no connection to it." });
    await shot(page, "8-desk-decided");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
