// Who a receipt says the payment was with — verified in a real browser.
//
//   node --test tests/receipt-counterparty.test.mjs
//
// The requirement:
//
//   sender's receipt    ->  "To"    + the RECEIVER's name, Gloobal ID, flag
//   receiver's receipt  ->  "From"  + the SENDER's name, Gloobal ID, flag
//
// and the same payment reopened from saved history must say exactly the same
// thing as the receipt shown the moment it was paid.
//
// Why all of that is asserted in one walk rather than as separate unit tests:
// the defect was not in any single layer. The server never sent the
// counterparty's country, the client mapper dropped their Gloobal ID, and the
// receipt rendered a flag it was never given — each layer looked locally
// reasonable and the fact was gone by the end of the chain. Only walking
// payment -> history -> reopened receipt catches that, and only doing it as
// both parties catches a direction that has been reversed.
//
// Runs on the same rig as browser.test.mjs: the real bundle, served over http,
// with a controllable fake of the Gloobal API behind it. The fake now keeps a
// ledger and projects it per viewer the way server.js does, so "reopen from
// history" and "log in as the payee" are real round trips rather than stubs.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  ACCOUNTS,
  buildOnce,
  login,
  openPage,
  teardown, skipPaymentUnlock, padFill } from "./browser-harness.mjs";
import { readSource } from "./harness.mjs";

before(async () => {
  await buildOnce();
});

after(async () => {
  await teardown();
});

async function tap(locator) {
  await locator.waitFor({ timeout: 20000 });
  await locator.evaluate((node) => node.click());
}

// Pays `receiverGets` of the payee's own currency, and leaves the immediate
// receipt open. Deliberately the real screens the whole way — a test that
// shortcut to the receipt could not notice the receipt never being reached.
async function pay(page, { sender, receiver, receiverGets }) {
  await page.getByLabel("Send", { exact: true }).click({ force: true });
  await page.getByLabel("Symbol −", { exact: true }).waitFor({ timeout: 25000 });
  for (const symbol of receiver.symbolId) {
    await page.getByLabel(`Symbol ${symbol}`, { exact: true }).click({ force: true });
  }
  await page.getByRole("button", { name: "Search", exact: true }).click({ force: true });

  const field = page.getByLabel(`Amount the receiver gets, in their own currency (${receiver.currency})`);
  await field.waitFor({ timeout: 25000 });
  await padFill(page, field, String(receiverGets));
  await page.waitForTimeout(700);

  await page.getByRole("button", { name: /^(Send|Simulate)\s/ }).last().click({ force: true });

  const paySheet = page.getByRole("dialog", { name: "Choose how to pay" });
  await paySheet.waitFor({ timeout: 20000 });
  await tap(paySheet.getByRole("button", { name: /Bank$/i }).first());

  await page.getByLabel("Digit 1", { exact: true }).waitFor({ timeout: 25000 });
  for (const digit of sender.pin) {
    await tap(page.getByLabel(`Digit ${digit}`, { exact: true }));
  }
  await page.waitForTimeout(2500);

  const biometric = page.getByLabel("Verify with fingerprint and Face ID", { exact: true });
  if (await biometric.count()) {
    await tap(biometric.first());
    await page.waitForTimeout(1500);
    if (await page.getByLabel("Digit 1", { exact: true }).count()) {
      for (const digit of sender.pin) {
        await tap(page.getByLabel(`Digit ${digit}`, { exact: true }));
      }
      const submit = page.getByLabel("Log in", { exact: true });
      if (await submit.count()) await tap(submit.last());
    }
  }

  await skipPaymentUnlock(page);
  await page.getByTestId("receipt-counterparty").waitFor({ timeout: 45000 });
}

// What the open receipt actually says about the other party.
//
// The flag is read as the IMAGE the flag component loads, not as text: the
// receipt used to print the emoji character, which on a headless Chromium (and
// on Windows generally) is not a flag at all but the two regional-indicator
// letters. Asserting on the img `src` is what tells a real flag apart from a
// pair of letters that happen to look right in a font that has them.
async function readReceipt(page) {
  const row = page.getByTestId("receipt-counterparty");
  await row.waitFor({ timeout: 20000 });
  // DIRECT children only. A ReceiptRow is <div><span>label</span><span>value
  // </span></div>, but the Gloobal ID row's label is a <GloobalWordmark>,
  // which is itself made of spans — an unscoped `span` selector walks into it
  // and returns the wordmark's own text instead of the ID.
  const label = (await row.locator("> span").first().innerText()).trim();
  const name = (await row.locator("> span").nth(1).innerText()).trim();

  const idRow = page.getByTestId("receipt-counterparty-id");
  const gloobalId = (await idRow.count())
    ? (await idRow.locator("> span").nth(1).innerText()).replace(/\s+/g, "")
    : "";

  // Defensively, and the race is real: the <img> is there until flagcdn.com
  // refuses the request, and then FlagEmoji swaps it for the emoji. A count()
  // that says "yes" can be followed by a getAttribute that waits thirty
  // seconds for an element that has just been removed.
  const flagImg = page.getByTestId("receipt-flag").locator("img").first();
  const flagSrc = await flagImg.getAttribute("src", { timeout: 2000 }).catch(() => "");
  // The country the badge is actually showing, whichever way it is drawn.
  //
  // FlagEmoji loads the real bitmap from flagcdn.com and falls back to the
  // emoji character when that fails — and on a machine behind an egress proxy
  // (which is where this suite runs) it always fails. Reading ONLY the image
  // made every cross-border case here report "it showed null", which reads as
  // the receipt naming the wrong country when the truth is that somebody
  // else's CDN is unreachable. The emoji carries the same two letters, as
  // regional indicators, so the country is still checkable either way.
  const flagText = (await page.getByTestId("receipt-flag").innerText()).trim();

  return { label, name, gloobalId, flagSrc, flagText };
}

const flagIsoOf = (src) => {
  const m = String(src || "").match(/flagcdn\.com\/w\d+\/([a-z]{2})\.png/);
  return m ? m[1].toUpperCase() : null;
};

// A flag emoji is two regional-indicator letters; this reads them back.
const flagIsoOfEmoji = (text) => {
  const points = [...String(text || "")].map((ch) => ch.codePointAt(0)).filter((cp) => cp >= 0x1f1e6 && cp <= 0x1f1ff);
  if (points.length < 2) return null;
  return points.slice(0, 2).map((cp) => String.fromCharCode(cp - 0x1f1e6 + 65)).join("");
};

// Whichever way the badge was drawn.
const shownIso = (receipt) => flagIsoOf(receipt.flagSrc) || flagIsoOfEmoji(receipt.flagText);

// Closes the receipt and walks Profile -> History, then opens the row for
// `counterpartyName` from the given column.
async function reopenFromHistory(page, { counterpartyName, column }) {
  const done = page.getByRole("dialog", { name: "Transaction receipt" }).getByRole("button", { name: /^Back$/i });
  if (await done.count()) await tap(done.first());
  await page.waitForTimeout(1200);

  await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
  await tap(page.getByRole("button", { name: /^History$/i }).first());
  await page.waitForTimeout(1500);

  // The two columns are scroll-snapped side by side; "receiving" is first.
  if (column === "sending") {
    await page.evaluate(() => {
      const scroller = [...document.querySelectorAll("div")].find(
        (d) => d.scrollWidth > d.clientWidth + 50 && d.clientWidth > 200
      );
      if (scroller) scroller.scrollLeft = scroller.scrollWidth;
    });
    await page.waitForTimeout(900);
  }

  await tap(page.getByRole("button", { name: new RegExp(`^${counterpartyName},`) }).first());
  await page.getByTestId("receipt-counterparty").waitFor({ timeout: 20000 });
}

const openSender = (account) =>
  openPage({
    account,
    permissions: ["geolocation"],
    geolocation: { latitude: 19.076, longitude: 72.8777 }
  });

describe("a receipt names the other party, on both sides and after a reload", () => {
  const corridors = [
    // £20, not £100: the Indian account opens with 10,000 rupees and £100
    // costs about 10,500 of them, so a larger figure is refused for lack of
    // funds before it can ever reach a receipt. The corridor is the point
    // here, not the size of it.
    { from: "india", to: "britain", gets: 20, note: "India -> UK (Example A)" },
    { from: "america", to: "india", gets: 5000, note: "USA -> India (Example B)" },
    { from: "japan", to: "mexico", gets: 500, note: "Japan -> Mexico" },
    { from: "britain", to: "america", gets: 100, note: "UK -> USA" }
  ];

  for (const corridor of corridors) {
    const A = ACCOUNTS[corridor.from];
    const B = ACCOUNTS[corridor.to];

    test(corridor.note, async () => {
      const { page, context } = await openSender(A);
      await login(page, A);
      await pay(page, { sender: A, receiver: B, receiverGets: corridor.gets });

      // ---- 1. THE SEND RECEIPT: To + B's name, B's ID, B's flag
      const sent = await readReceipt(page);
      assert.equal(sent.label, "To", `the sender's receipt must say To, it said "${sent.label}"`);
      assert.equal(sent.name, B.fullName, `it must name the payee, it named "${sent.name}"`);
      assert.equal(sent.gloobalId, B.symbolId, `it must carry the payee's Gloobal ID, it carried "${sent.gloobalId}"`);
      assert.equal(
        shownIso(sent),
        B.countryIso,
        `it must show ${B.countryIso}'s flag, it showed ${shownIso(sent)} (${sent.flagSrc})`
      );
      assert.notEqual(sent.gloobalId, A.symbolId, "the payer's own ID must never appear as the counterparty");
      assert.notEqual(shownIso(sent), A.countryIso, "nor the payer's own flag");

      // ---- 2. THE SAME PAYMENT, REOPENED FROM SAVED HISTORY
      await reopenFromHistory(page, { counterpartyName: B.fullName, column: "sending" });
      const reopened = await readReceipt(page);
      assert.deepEqual(
        { label: reopened.label, name: reopened.name, id: reopened.gloobalId, iso: shownIso(reopened) },
        { label: "To", name: B.fullName, id: B.symbolId, iso: B.countryIso },
        "the reopened receipt must say exactly what the immediate one said"
      );

      await context.close();
    });
  }

  test("the payee's own receipt says From, and names the payer", async () => {
    // The half that could not be reached before: B logs in on the same device
    // and opens what arrived. The direction is decided by the server from the
    // transaction's own sender id, so this is the check that a reversed
    // projection cannot survive.
    const A = ACCOUNTS.india;
    const B = ACCOUNTS.britain;

    const { page, context } = await openSender(A);
    await login(page, A);
    // Same affordability reason as the corridor table above.
    await pay(page, { sender: A, receiver: B, receiverGets: 20 });

    // Sign out of A and in as B, on the same device.
    const done = page.getByRole("dialog", { name: "Transaction receipt" }).getByRole("button", { name: /^Back$/i });
    if (await done.count()) await tap(done.first());
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
    await tap(page.getByRole("button", { name: /^Exit$/i }).first());
    await page.getByLabel("Flip to log in", { exact: true }).waitFor({ timeout: 25000 });
    await tap(page.getByLabel("Flip to log in", { exact: true }));
    await page.getByLabel("Symbol −", { exact: true }).waitFor({ timeout: 25000 });
    for (let i = 0; i < 12; i += 1) {
      await page.getByLabel("Delete last symbol", { exact: true }).click({ force: true });
    }
    for (const symbol of B.symbolId) {
      await page.getByLabel(`Symbol ${symbol}`, { exact: true }).click({ force: true });
    }
    await page.getByLabel("Log in", { exact: true }).click({ force: true });
    await page.getByLabel("Digit 1", { exact: true }).waitFor({ timeout: 25000 });
    for (const digit of B.pin) {
      await page.getByLabel(`Digit ${digit}`, { exact: true }).click({ force: true });
    }
    // The pad sends itself on the sixth digit; a tap here is only for an
    // older build that still waits for it.
    await page.getByLabel("Log in", { exact: true }).click({ force: true, timeout: 2500 }).catch(() => {});
    await page.getByLabel("Send", { exact: true }).waitFor({ timeout: 30000 });

    await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
    await tap(page.getByRole("button", { name: /^History$/i }).first());
    await page.waitForTimeout(1500);
    await tap(page.getByRole("button", { name: new RegExp(`^${A.fullName},`) }).first());

    const received = await readReceipt(page);
    assert.equal(received.label, "From", `the payee's receipt must say From, it said "${received.label}"`);
    assert.equal(received.name, A.fullName, `it must name the payer, it named "${received.name}"`);
    assert.equal(received.gloobalId, A.symbolId, `it must carry the payer's Gloobal ID, it carried "${received.gloobalId}"`);
    assert.equal(
      shownIso(received),
      A.countryIso,
      `it must show ${A.countryIso}'s flag, it showed ${shownIso(received)}`
    );
    // The bug this replaces, stated as an assertion: the receiver's own
    // identity appearing where the sender's belongs.
    assert.notEqual(received.gloobalId, B.symbolId, "the payee's own ID must never appear as the sender");
    assert.notEqual(shownIso(received), B.countryIso, "nor the payee's own flag");
    // (9 Dec) And which side each end was, in one line.
    assert.equal(await page.getByTestId("receipt-sides").innerText().then((t) => t.replace(/\s+/g, " ").trim()), "Side Personal → Personal");
    if (process.env.SHOT) await page.getByRole("dialog", { name: "Transaction receipt" }).screenshot({ path: `${process.env.SHOT}/receipt-sides.png` });

    await context.close();
  });

  test("the Creator Share survives being reopened from history", async () => {
    // The share tab is driven by the share leg's own reference and amount.
    // Those live on the server row; nothing carried them back into a restored
    // history row, so the tab was present on the receipt shown at payment time
    // and simply gone the next time the same payment was opened.
    const A = ACCOUNTS.india;
    const B = ACCOUNTS.america;

    const { page, context } = await openSender(A);
    await login(page, A);
    await pay(page, { sender: A, receiver: B, receiverGets: 100 });

    // On the FRESH receipt the share is behind the coupon, so the tab is not
    // drawn yet — a tab printing the figure two inches above a scratch card
    // is not a scratch card. What the fresh receipt must offer is the way in.
    const reveal = page.getByTestId("receipt-reveal-share");
    await reveal.waitFor({ timeout: 20000 });
    assert.ok(await reveal.count(), "the immediate receipt must offer the share");
    // Left unopened on purpose. Reopened from History the coupon is not
    // offered at all — that is what "it reveals itself quietly" means — so the
    // tab below is the only way the share can be read, which makes it exactly
    // the record this test is about.

    await reopenFromHistory(page, { counterpartyName: B.fullName, column: "sending" });

    const reopenedShareTab = page.getByRole("button", { name: /Creator Share/i });
    assert.ok(
      await reopenedShareTab.count(),
      "the reopened receipt must still offer the Creator Share tab — this is the record that used to vanish"
    );
    await tap(reopenedShareTab.first());
    await page.waitForTimeout(600);

    // Direction: on the payer's side the share came back TO them, so the row
    // reads "Shared back to · You". The counterparty on the share tab is still
    // the payee, never the viewer.
    const shareText = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    assert.match(shareText, /Shared back to/i, `the share tab must state its direction; screen: ${shareText.slice(0, 300)}`);
    assert.match(shareText, /Creator Share rate/i, "and the rate it was shared at");

    await context.close();
  });
});

describe("there is one flag component, cut to different shapes", () => {
  // This suite used to hand-build a copy of the badge's DOM in the page and
  // measure THAT — a span, an inner box at 0.83 x 0.55, an <img> with
  // object-fit: contain — across four flag shapes. It measured the copy
  // accurately and told us nothing about the component: the component could
  // have been deleted outright and every assertion would still have passed.
  // It also needed flagcdn.com to be reachable to prove a geometry fact that
  // has nothing to do with the image bytes.
  //
  // Both are fixed below. The source test pins the decision; the rendered
  // test measures the real badge in a real receipt, and does it without
  // depending on the CDN — a flag that fails to load still occupies the box,
  // so the geometry is checkable either way, and whether the asset arrived is
  // asserted separately so a CDN outage reads as a CDN outage.

  test("FlagCircle is gone; the shape is a prop on the one component", () => {
    // There was never a second flag — FlagCircle wrapped FlagEmoji — but
    // there was a second name and a second set of props for one silhouette
    // of it, reached for by three screens while twenty reached for the
    // other. A component per shape does not scale past the first shape.
    const flags = readSource("frontend/components/cards/flags.jsx");
    const code = flags.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/function FlagCircle\(/.test(code), "FlagCircle is still defined");
    assert.match(code, /shape = "chip"/, "FlagEmoji must default to the chip shape");
  });

  test("nothing in the app still calls it", () => {
    // A component can be deleted and left called; esbuild would not stop
    // it, because the bundle is one scope and the name simply resolves to
    // undefined at render.
    const offenders = [];
    for (const file of [
      "frontend/screens/Dashboard/Dashboard.jsx",
      "frontend/components/dialogs/ReceiptModal.jsx",
      "frontend/components/cards/flags.jsx"
    ]) {
      const code = readSource(file)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      if (/<FlagCircle/.test(code)) offenders.push(file);
    }
    assert.deepEqual(offenders, []);
  });

  test("the circle squares its box and is fully round", () => {
    // A circle asked for with only `size` must not fall through to the
    // chip's width/height handling, or it draws a rounded rectangle with
    // one dimension missing.
    const flags = readSource("frontend/components/cards/flags.jsx");
    assert.match(flags, /const square = shape === "circle" \|\| shape === "square";/);
    assert.match(flags, /\? \(radius != null \? radius : box \/ 2\)/);
  });

  test("the circle's rim is painted inside, not bordered", () => {
    // A 1px border shrinks the content box to size-2, so a flag asked to
    // fill the disc gets flex-shrunk and leaves a hairline of ground at the
    // left and right — the exact defect a filled disc exists to remove. An
    // inset shadow occupies no layout at all.
    const flags = readSource("frontend/components/cards/flags.jsx");
    assert.match(flags, /const rim = shape === "circle" \? \(border \|\| `inset 0 0 0 1px \$\{T\.line\}`\) : null;/);
  });

  test("a caller can still ask for the whole flag inside the disc", () => {
    // `cover` on a square box keeps a 3:2 flag's central two-thirds, and a
    // hoist-side emblem about a third in lands on the crop boundary. That
    // is a real trade, so the escape hatch has to survive the merge of the
    // two components rather than being lost with FlagCircle's inscribe.
    const flags = readSource("frontend/components/cards/flags.jsx");
    assert.match(flags, /fit = "cover"/);
    assert.match(flags, /objectFit: fit/);
  });

  test("the badge in a real receipt is a filled disc in the ticket's corner", async () => {
    // This asserted a landscape chip, in registration's 46x40 proportions,
    // sitting on the seam between the two tabs. Both halves of that are now
    // wrong on purpose: the receipt is a ticket, and the flag is a disc in
    // the corner of its head, opposite our own mark.
    //
    // The disc costs something real and it is worth naming: fit stays
    // "cover", so a 3:2 flag is filled to the circle and its left and right
    // thirds are cropped — for Kuwait, Sudan and the UAE that is the hoist
    // emblem. "contain" would keep the whole flag but letterbox it, putting
    // the rectangular edges back inside the disc, which is the thing the
    // circle exists to remove. Filling wins because the counterparty's
    // country is written out on the receipt too; the flag is a mark here,
    // not the only label.
    const { page, context } = await openSender(ACCOUNTS.america);
    await login(page, ACCOUNTS.america);
    // America -> India, so the badge carries a flag that is not the viewer's.
    await pay(page, { sender: ACCOUNTS.america, receiver: ACCOUNTS.india, receiverGets: 500 });

    const badge = page.getByTestId("receipt-flag");
    await badge.waitFor({ timeout: 20000 });

    const m = await badge.evaluate((el) => {
      const img = el.querySelector("img");
      const box = img ? img.parentElement : null;
      const r = (n) => (n ? n.getBoundingClientRect() : null);
      const cs = (n) => (n ? getComputedStyle(n) : null);
      return {
        circle: r(el),
        box: r(box),
        img: r(img),
        boxRadius: cs(box) && cs(box).borderRadius,
        objectFit: cs(img) && cs(img).objectFit,
        natural: img ? { w: img.naturalWidth, h: img.naturalHeight } : null
      };
    });

    const ratio = m.circle.width / m.circle.height;
    assert.ok(
      ratio > 0.95 && ratio < 1.05,
      `the badge must be a disc; got ${m.circle.width}x${m.circle.height} (${ratio.toFixed(2)})`
    );

    // The rest describes the IMAGE, and the image is somebody else's file.
    //
    // FlagEmoji loads it from flagcdn.com and falls back to the emoji
    // character when that fails; behind an egress proxy — which is where this
    // suite runs — it always fails. Asserting on the <img> there is a test
    // that reports on a CDN's uptime rather than on this app, which is the
    // reasoning the harness already applies to blocked subresources. So the
    // badge's own shape is checked above, always, and the image's fit is
    // checked when there is an image to check.
    if (!m.img) {
      const fallback = (await badge.innerText()).trim();
      assert.match(
        fallback,
        /[\u{1F1E6}-\u{1F1FF}]{2}/u,
        "no flag image and no flag either — the badge is drawing nothing"
      );
    } else {
      // Filled: the image box IS the badge rather than sitting inside it. This
      // is the assertion that caught an inscribed rectangle — 33x22 floating
      // in a 40px box — as a failure, and it still holds.
      assert.ok(
        m.box.width >= m.circle.width - 1 && m.box.height >= m.circle.height - 1,
        `the flag must fill the ${m.circle.width}x${m.circle.height} badge; it is ${m.box.width}x${m.box.height}`
      );

      // Round at the image's own box, not merely clipped by an ancestor.
      const radius = parseFloat(m.boxRadius);
      assert.ok(
        Number.isFinite(radius) && radius >= m.circle.height / 2 - 1,
        `the badge's corners must be fully round; radius is ${m.boxRadius}`
      );

      // Undistorted: `cover` scales and crops, it never stretches. A `fill`
      // here would squash every flag into the box's proportions.
      assert.equal(m.objectFit, "cover", "the flag must be cropped to the badge, never stretched");

      // What the app decides is the SOURCE — that it asks flagcdn for the
      // counterparty's own country. Whether the bytes arrive is the CDN's
      // business and this sandbox's proxy refuses them, so the naturalWidth
      // check that used to live here failed on every run and said nothing
      // about the receipt.
      const src = await badge.locator("img").first().getAttribute("src", { timeout: 2000 }).catch(() => "");
      assert.match(String(src), /^https:\/\/flagcdn\.com\/w\d+\/in\.png$/, `the badge asked for ${src}`);
    }

    await context.close();
  });
});

describe("the Creator Share receipt identifies the other side by ID", () => {
  // A name is not an identifier. The Payment tab has carried the
  // counterparty's Gloobal ID since it was built; the Creator Share tab named
  // a person and stopped, which made it the one document in the app that
  // said who without saying which.
  test("the share tab carries the counterparty's Gloobal ID", () => {
    const modal = readSource("frontend/components/dialogs/ReceiptModal.jsx");
    assert.match(modal, /testId="receipt-share-counterparty-id"/);
  });

  test("the ID sits under the row that names them, never under \"You\"", () => {
    // receipt.id belongs to receipt.name. When the viewer SENT the payment
    // the share came back to them, so the row above reads "Shared back to ·
    // You" — attaching the counterparty's ID to that row would label the
    // viewer with someone else's identifier. Hence the extra naming row in
    // that direction.
    const modal = readSource("frontend/components/dialogs/ReceiptModal.jsx");
    // The condition was `isSent` and is now `shareIsCredit`, which is the
    // same question asked correctly. `isSent` describes the PAYMENT, and on a
    // payment receipt the share always runs the other way — so it happened to
    // be right. It is wrong on a CREATOR SHARE receipt, where `direction`
    // describes the share itself. See creator-share-receipt.test.mjs.
    assert.match(modal, /\{shareIsCredit && <ReceiptRow label="Shared back by" value=\{receipt\.name\} \/>\}/);
    const at = modal.indexOf('label="Shared back by"');
    const idAt = modal.indexOf('testId="receipt-share-counterparty-id"');
    assert.ok(idAt > at, "the ID row must come after the row naming the counterparty");
  });

  test("a receipt with no counterparty ID simply omits the row", () => {
    // Locally-simulated payments to a non-Gloobal payee have no ID to show.
    // An empty "GLOOBAL ID —" row would be worse than none.
    const modal = readSource("frontend/components/dialogs/ReceiptModal.jsx");
    assert.match(modal, /\{receipt\.id && <ReceiptRow\s+testId="receipt-share-counterparty-id"/);
  });
});

describe("the flag belongs to the receipt, not to either tab", () => {
  const modal = () => readSource("frontend/components/dialogs/ReceiptModal.jsx");
  const stripped = () => modal()
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  test("it is drawn once, not once per tab", () => {
    // It used to be a badge pinned to the top edge of each tab's first box,
    // so the source carried two copies of it and the screen carried one at
    // a time. There is only ever ONE counterparty on a receipt — the person
    // named on the Payment tab is the person shared with on the Creator
    // Share tab — so one flag, above both, is the true statement.
    const hits = stripped().match(/data-testid="receipt-flag"/g) || [];
    assert.equal(hits.length, 1, `the flag is rendered ${hits.length} times`);
  });

  test("it sits in the head of the ticket, opposite our own mark", () => {
    // It sat on the seam between the two tabs until the receipt became a
    // ticket. It is now in the corner of the ticket's head — our hallmark in
    // one corner, the counterparty's flag in the other — which is a place on
    // the document rather than a place in the chrome.
    const code = stripped();
    const hero = code.indexOf("background: heroGradient");
    const mark = code.indexOf("<GH2HFlipCircle size={28} />");
    const flag = code.indexOf('data-testid="receipt-flag"');
    const tear = code.indexOf("<ReceiptTicketTear />");
    assert.ok(hero >= 0 && mark >= 0 && flag >= 0 && tear >= 0, "the head of the ticket is not where it was");
    assert.ok(hero < mark && mark < flag && flag < tear, "the flag is not in the head of the ticket");
  });

  test("it is pinned to the corner, not floated in a gap", () => {
    // The badge before this one was position:absolute with a -50% translate,
    // half in a row's margin and half over the box below — an ornament in a
    // gap rather than a fact about the transaction. It is absolute again, and
    // that is fine now, because what it is positioned against is the head of
    // the ticket itself: top-right of a box it is inside, no translate, no
    // overhang.
    const code = stripped();
    const at = code.indexOf('data-testid="receipt-flag"');
    const around = code.slice(at, at + 320);
    assert.match(around, /position: "absolute", right: 0, top: 0/);
    assert.ok(!/transform: "translate/.test(around), "the flag hangs off an edge again");
  });
});

describe("one flag component, taught once", () => {
  test("the receipt uses the same chip the country picker does", () => {
    // The app teaches a person what a flag looks like here on the very
    // first screen — the country picker in registerLogin. A second shape
    // elsewhere for the same thing is a thing to learn twice.
    const modal = readSource("frontend/components/dialogs/ReceiptModal.jsx");
    const register = readSource("frontend/components/dialogs/registerLogin.jsx");
    assert.match(register, /<FlagEmoji/, "registration no longer uses FlagEmoji — this test is out of date");
    assert.match(modal, /<FlagEmoji\s+flag=\{receipt\.flag\}/);
    assert.ok(
      !/<FlagCircle/.test(modal.replace(/\/\*[\s\S]*?\*\//g, "")),
      "the receipt still renders a FlagCircle somewhere"
    );
  });

  test("and is asked for as a disc, at the size of our own mark", () => {
    // The ticket's head carries two round marks, one in each corner: ours
    // flipping through the dial symbols, theirs their country's flag. They
    // are the same diameter because a corner pair at two sizes reads as one
    // of them being an afterthought.
    const modal = readSource("frontend/components/dialogs/ReceiptModal.jsx");
    const at = modal.indexOf("<FlagEmoji");
    const call = modal.slice(at, at + 220);
    assert.match(call, /shape="circle"/, "the flag is not asked for as a disc");
    assert.match(call, /size=\{28\}/, "the flag is not the size of our own mark");
    assert.match(call, /fit="cover"/, "a letterboxed flag puts its own corners back inside the disc");
    assert.match(modal, /<GH2HFlipCircle size=\{28\} \/>/);
  });
});
