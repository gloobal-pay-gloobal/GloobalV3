// tests/payment-unlock.test.mjs
//
// Reveal my share: the receipt, then the one Hooman question, then the share.
//
// Since 24 Dec 2026 (founder): the Hooman Score screen asks nothing, so this
// question is how the score is built. It is always a Hooman question (five
// faces), picked by the server (GET /api/hooman/next): it fits what the
// payment was for, three a day at most, a topic not again within a week,
// Finance monthly, never "how are you feeling". The scratch coupon is gone:
// the card turns from the question straight to the share.
//
// What this pins:
//   - the receipt is what a payment opens on, with nothing in front of it;
//   - Reveal my share is there only when the payee really shares something;
//   - a face, or Skip, turns the card to the share — the same share either way;
//   - the revealed figure is the receipt's own;
//   - with the Hooman Score saved, the face is stored as a PAYMENT answer
//     naming that payment, in the part the server picked; without it, the
//     tap saves it anyway (auto-save, 25 Dec 2026: the card says so first);
//   - the question fits the My Choices label; after three today, none.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, login, teardown, ACCOUNTS, padFill } from "./browser-harness.mjs";
import { readSource } from "./harness.mjs";

const SENDER = ACCOUNTS.india;
const RECEIVER = ACCOUNTS.japan;
// The same payee, sharing nothing. `cashbackRate` reaches both the resolve
// route (the dot on the Send screen) and the send route (the share leg), so
// this is one number away from a payment that earns nothing back.
const ACCOUNTS_NO_SHARE = { ...ACCOUNTS, japan: { ...ACCOUNTS.japan, cashbackRate: 0 } };

async function tap(locator) {
  await locator.waitFor({ timeout: 20000 });
  await locator.evaluate((node) => node.click());
}

// The real screens the whole way, stopping on the receipt.
async function pay(page, receiverGets = 500, { beforeSend } = {}) {
  await page.getByLabel("Send", { exact: true }).click({ force: true });
  await page.getByLabel("Symbol −", { exact: true }).waitFor({ timeout: 25000 });
  for (const symbol of RECEIVER.symbolId) {
    await page.getByLabel(`Symbol ${symbol}`, { exact: true }).click({ force: true });
  }
  await page.getByRole("button", { name: "Search", exact: true }).click({ force: true });
  const field = page.getByLabel(`Amount the receiver gets, in their own currency (${RECEIVER.currency})`);
  await field.waitFor({ timeout: 25000 });
  await padFill(page, field, String(receiverGets));
  await page.waitForTimeout(700);
  if (beforeSend) await beforeSend();
  await page.getByRole("button", { name: /^(Send|Simulate)\s/ }).last().click({ force: true });
  const paySheet = page.getByRole("dialog", { name: "Choose how to pay" });
  await paySheet.waitFor({ timeout: 20000 });
  await tap(paySheet.getByRole("button", { name: /Bank$/i }).first());
  await page.getByLabel("Digit 1", { exact: true }).waitFor({ timeout: 25000 });
  for (const digit of SENDER.pin) await tap(page.getByLabel(`Digit ${digit}`, { exact: true }));
  await page.waitForTimeout(2500);
  const biometric = page.getByLabel("Verify with fingerprint and Face ID", { exact: true });
  if (await biometric.count()) {
    await tap(biometric.first());
    await page.waitForTimeout(1500);
    if (await page.getByLabel("Digit 1", { exact: true }).count()) {
      for (const digit of SENDER.pin) await tap(page.getByLabel(`Digit ${digit}`, { exact: true }));
      const submit = page.getByLabel("Log in", { exact: true });
      if (await submit.count()) await tap(submit.last());
    }
  }
  await page.getByTestId("receipt-counterparty").waitFor({ timeout: 45000 });
}

// Open the coupon flow from the receipt and answer the question.
// Open the card and skip the question: the share face.
async function revealAndSkip(page) {
  await tap(page.getByTestId("receipt-reveal-share"));
  await page.getByTestId("unlock-skip").waitFor({ timeout: 15000 });
  await tap(page.getByTestId("unlock-skip"));
  await page.getByTestId("unlock-earned").waitFor({ timeout: 15000 });
}

const firstOption = (page) => page.getByTestId("unlock-face-4");
// Paying needs location (the cross-border fraud check); Mumbai, as the
// other payment suites use.
const open = (extra = {}) => openPage({ account: SENDER, permissions: ["geolocation"], geolocation: { latitude: 19.076, longitude: 72.8777 }, ...extra });
const hooman = (api) => api.calls.filter((c) => c.method === "POST" && c.path === "/api/hooman/answers");

before(async () => {
  await buildOnce();
});
after(async () => {
  await teardown();
});

describe("after a payment", () => {
  test("the receipt comes first, and the share is behind the button", async () => {
    const { page, context, errors } = await open();
    try {
      await login(page, SENDER);
      await pay(page);
      // Nothing in front of the receipt.
      assert.equal(await page.getByTestId("payment-unlock").count(), 0, "something opened over the receipt");
      const reveal = page.getByTestId("receipt-reveal-share");
      await reveal.waitFor({ timeout: 10000 });
      // And nothing on the receipt gives the figure away before the coupon.
      assert.equal(await page.getByTestId("receipt-hero-chip").count(), 0, "the head prints the share above the coupon");
      assert.equal(
        await page.getByRole("button", { name: "Creator Share", exact: true }).count(),
        0,
        "the Creator Share tab is offered while the coupon is unopened"
      );
      await tap(reveal);
      await page.getByTestId("unlock-question-text").waitFor({ timeout: 15000 });
      assert.match(await page.getByTestId("unlock-part").innerText(), /^(Self|Community|Environment|Finance) · /i, "the question is not a Hooman one");
      assert.equal(await page.getByTestId("unlock-face-1").count(), 1);
      assert.equal(await page.getByTestId("unlock-face-5").count(), 1);
      assert.ok(!(await page.getByText(/\d+ \+ \d+/).count()), "a sum is back");
      await tap(page.getByTestId("unlock-skip"));
      await page.getByTestId("unlock-earned").waitFor({ timeout: 15000 });
      assert.equal(await page.getByTestId("unlock-scratch").count(), 0, "the scratch coupon is back");
      const earned = (await page.getByTestId("unlock-earned").innerText()).trim();
      assert.match(earned, /^\+/, "the share is not shown as money in");
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  test("a payee who shares nothing is offered no coupon at all", async () => {
    // The button is a promise. A payment at 0% has nothing behind the foil,
    // and a coupon over an empty box is worse than no coupon.
    const { page, context } = await open({ accounts: ACCOUNTS_NO_SHARE });
    try {
      await login(page, SENDER);
      await pay(page);
      assert.equal(await page.getByTestId("receipt-reveal-share").count(), 0, "a 0% payment offered a coupon");
      const dot = page.getByTestId("share-dot");
      if (await dot.count()) assert.equal(await dot.getAttribute("data-shares"), "no");
    } finally {
      await context.close();
    }
  });

  test("the revealed figure is the one on the receipt, and its tab is one tap away", async () => {
    const { page, context } = await open();
    try {
      await login(page, SENDER);
      await pay(page);
      await revealAndSkip(page);
      const earned = (await page.getByTestId("unlock-earned").innerText()).trim();
      await tap(page.getByTestId("unlock-view-share-receipt"));
      await page.getByTestId("receipt-hero-share").waitFor({ timeout: 15000 });
      const hero = (await page.getByTestId("receipt-hero-share").innerText()).trim();
      assert.equal(hero.replace(/\s/g, ""), earned.replace(/\s/g, ""), "the card and the receipt disagree about the share");
      // And the offer is spent: the receipt is a receipt again.
      assert.equal(await page.getByTestId("receipt-reveal-share").count(), 0, "the coupon is offered a second time");
    } finally {
      await context.close();
    }
  });

  test("Skip reaches the same share and saves nothing", async () => {
    const { page, context, api } = await open({ hooman: { [SENDER.symbolId]: { consented: true, answers: [] } } });
    try {
      await login(page, SENDER);
      await pay(page);
      await tap(page.getByTestId("receipt-reveal-share"));
      await page.getByTestId("unlock-face-question").waitFor({ timeout: 15000 });
      await page.getByRole("button", { name: "Skip this one", exact: true }).click();
      await page.getByTestId("unlock-earned").waitFor({ timeout: 15000 });
      await page.waitForTimeout(400);
      assert.equal(hooman(api).length, 0, "skipping saved an answer");
    } finally {
      await context.close();
    }
  });

  test("walking away leaves the share on its tab, and asks nothing next time", async () => {
    const { page, context } = await open();
    try {
      await login(page, SENDER);
      await pay(page);
      await tap(page.getByTestId("receipt-reveal-share"));
      await page.getByTestId("unlock-face-question").waitFor({ timeout: 15000 });
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await page.getByTestId("receipt-counterparty").waitFor({ timeout: 15000 });
      assert.equal(await page.getByTestId("receipt-reveal-share").count(), 0, "the coupon was offered again");
      // The tab is back, because there is nothing left to keep from them.
      const shareTab = page.getByRole("button", { name: "Creator Share", exact: true });
      await shareTab.waitFor({ timeout: 10000 });
      await shareTab.click();
      await page.getByTestId("receipt-hero-share").waitFor({ timeout: 15000 });
    } finally {
      await context.close();
    }
  });

  test("with the Hooman Score saved, the answer is saved as this payment's answer", async () => {
    const { page, context, api } = await open({ hooman: { [SENDER.symbolId]: { consented: true, answers: [] } } });
    try {
      await login(page, SENDER);
      await pay(page);
      await tap(page.getByTestId("receipt-reveal-share"));
      await page.getByTestId("unlock-question-text").waitFor({ timeout: 15000 });
      const part = (await page.getByTestId("unlock-part").innerText()).trim();
      await firstOption(page).click();
      await page.getByTestId("unlock-saved").waitFor({ timeout: 15000 });
      const savedLine = await page.getByTestId("unlock-saved").innerText();
      await page.getByTestId("unlock-earned").waitFor({ timeout: 15000 });
      const sent = hooman(api);
      assert.equal(sent.length, 1, "expected exactly one saved answer");
      assert.equal(sent[0].body.source, "payment");
      const payment = api.state.ledger[api.state.ledger.length - 1];
      assert.equal(sent[0].body.transactionId, payment.referenceId, "the answer names a different payment");
      assert.equal(sent[0].body.points, undefined, "the app sent its own points");
      const stored = api.state.hooman[SENDER.symbolId].answers;
      assert.equal(stored.length, 1);
      assert.equal(stored[0].source, "payment");
      assert.equal(stored[0].kind, "scale");
      assert.equal(stored[0].value, "4");
      assert.notEqual(stored[0].item, "mental");
      assert.ok(part.toLowerCase().startsWith(stored[0].pillar), `the card said ${part} but saved ${stored[0].pillar}`);
      assert.match(savedLine, /^Saved to (Self|Community|Environment|Finance) · /);
    } finally {
      await context.close();
    }
  });

  test("not saved before: the tap saves it (and records the agreement), and Skip sends nothing", async () => {
    const { page, context, api } = await open();
    try {
      await login(page, SENDER);
      await pay(page);
      await tap(page.getByTestId("receipt-reveal-share"));
      await page.getByTestId("unlock-face-question").waitFor({ timeout: 15000 });
      // Auto-save (25 Dec 2026): the card says before the tap that the tap
      // saves; the tap records the agreement and saves the answer.
      assert.match(await page.getByTestId("unlock-question-status").innerText(), /Your tap saves to your Hooman Score/);
      await firstOption(page).click();
      await page.getByTestId("unlock-saved").waitFor({ timeout: 10000 });
      await page.getByTestId("unlock-earned").waitFor({ timeout: 10000 });
      assert.equal(api.calls.filter((c) => c.path === "/api/hooman/consent").length, 1);
      assert.equal(hooman(api).length, 1);
      assert.equal(api.state.hooman[SENDER.symbolId].answers.length, 1);
    } finally {
      await context.close();
    }
  });

  // 25 Dec 2026: the share is full screen; the thanks at the bottom and
  // the two choices are real, not decoration.
  test("full screen: thanks send for this payment, Add to balance claims it, then Done", async () => {
    const { page, context, api } = await open();
    try {
      await login(page, SENDER);
      await pay(page);
      await revealAndSkip(page);
      const box = await page.getByTestId("payment-unlock").boundingBox();
      const view = page.viewportSize();
      assert.ok(box.width >= view.width - 1 && box.height >= view.height - 1, "the share is not full screen");
      assert.match(await page.getByTestId("unlock-headline").innerText(), /Kenji Sato planted this for you/);

      await tap(page.getByTestId("unlock-thanks-heart"));
      await page.getByTestId("unlock-thanks").getByText("Thanks sent").waitFor({ timeout: 5000 });
      const thanks = api.calls.filter((c) => /\/api\/transactions\/[^/]+\/thanks$/.test(c.path));
      assert.equal(thanks.length, 1, "the heart was only an icon");
      const sentBody = typeof thanks[0].body === "string" ? JSON.parse(thanks[0].body) : thanks[0].body;
      assert.equal(sentBody && sentBody.kind, "heart");
      assert.equal(await page.getByTestId("unlock-thanks-heart").getAttribute("aria-pressed"), "true");

      await tap(page.getByTestId("unlock-keep-add"));
      await page.getByTestId("unlock-keep-add").getByText("Added").waitFor({ timeout: 5000 });
      const claims = api.calls.filter((c) => c.path === "/api/assets/claim-interest");
      assert.equal(claims.length, 1, "Add to balance did not claim");
      assert.match(await page.getByTestId("unlock-done").innerText(), /^Done$/);
      await tap(page.getByTestId("unlock-done"));
      await page.getByTestId("payment-unlock").waitFor({ state: "detached", timeout: 5000 });
    } finally {
      await context.close();
    }
  });

  test("after three answers today, Reveal my share opens straight on the share", async () => {
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const three = [["self", "health"], ["community", "trust"], ["environment", "water"]].map(([pillar, item], i) => ({ pillar, item, kind: "scale", value: "4", points: 21, day, source: "payment", transactionId: `earlier-${i}`, createdAt: new Date().toISOString() }));
    const { page, context, api } = await open({ hooman: { [SENDER.symbolId]: { consented: true, answers: three } } });
    try {
      await login(page, SENDER);
      await pay(page);
      await tap(page.getByTestId("receipt-reveal-share"));
      await page.getByTestId("unlock-earned").waitFor({ timeout: 15000 });
      assert.equal(await page.getByTestId("unlock-question-text").count(), 0, "a fourth question today");
      assert.equal(hooman(api).length, 0);
    } finally {
      await context.close();
    }
  });

  test("before paying, a green dot says the receiver shares — the rate is kept for the coupon", async () => {
    const { page, context } = await open();
    try {
      await login(page, SENDER);
      let dot = null;
      await pay(page, 500, {
        beforeSend: async () => {
          const el = page.getByTestId("share-dot");
          dot = { shares: await el.getAttribute("data-shares"), label: await el.getAttribute("aria-label") };
          const row = await el.locator("xpath=..").innerText();
          assert.doesNotMatch(row, /%/, "the rate is still printed beside Creator Share");
        }
      });
      assert.equal(dot.shares, "yes");
      assert.doesNotMatch(dot.label, /\d/, "the dot's label gives the rate away");
      await revealAndSkip(page);
      await page.getByTestId("unlock-rate").waitFor({ timeout: 15000 });
      assert.match(await page.getByTestId("unlock-rate").innerText(), /^\d+(\.\d{1,2})?% back$/);
    } finally {
      await context.close();
    }
  });
});

describe("the questions", () => {
  const SRC = readSource("frontend/components/dialogs/PaymentUnlock.jsx");

  test("the server picks the question, from the payment's My Choices label", () => {
    assert.match(SRC, /GloobalApi\.getHoomanNext\(\(receipt && receipt\.hoomanHint\) \|\| "", today\)/);
    const send = readSource("frontend/screens/SendMoney/SendMoney.jsx");
    assert.match(send, /hoomanHint \? \{ hoomanHint \} : null/);
    const server = readSource("server/server.js");
    assert.match(server, /app\.get\('\/api\/hooman\/next', lookupLimit, requireAuth,/);
  });

  test("no sums and no quiz behind the receipt any more", () => {
    assert.ok(!/paymentUnlockSum|getHoomanQuestion|kind: "math"|kind: "knowledge"/.test(SRC));
    assert.match(SRC, /kind: "scale", value/);
  });

  test("a receiver who shares nothing gets a red dot, one who shares gets a green one", () => {
    const send = readSource("frontend/screens/SendMoney/SendMoney.jsx");
    assert.match(send, /background: \(bottom\.shareRate \?\? 0\) > 0 \? T\.positive : T\.negative/);
    assert.ok(!/ShareRateFlipCircle percent=\{bottom\.shareRate/.test(send), "the percentage pill is back on the Send screen");
  });

  test("the answer never changes the share, and the card says so", () => {
    assert.match(SRC, /Your share stays the same, whatever you pick/);
    assert.ok(!/shareAmount[^;]*picked|picked[^;]*shareAmount/.test(SRC), "the share is read from the answer");
  });

  test("the offer is made by the screen that paid, never by History", () => {
    const send = readSource("frontend/screens/SendMoney/SendMoney.jsx");
    assert.match(send, /onRevealShare=\{unlock \? \(\) => setUnlockOpen\(true\) : void 0\}/);
    const history = readSource("frontend/features/history/TransactionHistoryScreen.jsx");
    assert.ok(!/onRevealShare/.test(history), "History is offering the share");
  });
});
