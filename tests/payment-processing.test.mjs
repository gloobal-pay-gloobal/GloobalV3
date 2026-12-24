// tests/payment-processing.test.mjs
//
// The screen between "verified" and the receipt.
//
// ── What was actually missing ────────────────────────────────────────────
//
// Not a state machine. SendMoney has set `transactionStatus` to idle /
// processing / failed / completed since it was written, and the only thing
// that ever read it was a re-entry guard stopping a double-tap on Pay.
// Nothing rendered it. So a payment ran: verify, blank, receipt — where the
// blank is `await onRemoteSend(...)`, a real network call that on a sleeping
// Render instance takes tens of seconds.
//
// ── The rule this suite enforces ─────────────────────────────────────────
//
// Everything on that screen must be true.
//
// A staged checklist — "Verified / Sending / Confirming" — would look more
// informative and would be a lie: there are exactly TWO transitions this side
// of the wire, posting and posted, so a third tick could only be a timer
// impersonating progress. That is the defect this codebase already named,
// about a biometric prompt that "was a 700ms setTimeout that always
// succeeded". The tests below are mostly there to stop that arriving later as
// a UX improvement.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readSource } from "./harness.mjs";

const SCREEN = "frontend/components/dialogs/PaymentProcessing.jsx";
const SEND = "frontend/screens/SendMoney/SendMoney.jsx";
const UNLOCK = "frontend/components/dialogs/PaymentUnlock.jsx";

const code = (p) => readSource(p)
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

describe("it renders the state that was already being tracked", () => {
  test("the screen is driven by transactionStatus, not by its own timer", () => {
    const s = code(SEND);
    assert.match(s, /<PaymentProcessing\s+status=\{transactionStatus\}/);
  });

  test("it draws nothing except while processing or failed", () => {
    // Including "completed": the receipt is what shows then, and this screen
    // sits at a higher z-index than the receipt does.
    //
    // The two states are named once, as `blocking`, because a second thing
    // now depends on the same condition — the app map's floating launcher is
    // hidden for exactly as long as this screen is up. Two copies of the
    // predicate would eventually disagree, and the way they would disagree is
    // a navigation button reappearing on top of a payment in flight.
    const s = code(SCREEN);
    assert.match(s, /const blocking = status === "processing" \|\| status === "failed";/);
    assert.match(s, /if \(!blocking\) return null;/);
  });

  test("it tells the app a blocking screen is up, and takes it back down", () => {
    // The app map's launcher sits at z-index 10000 so it is always reachable,
    // which is right on an ordinary screen and wrong here: the only thing it
    // does is jump elsewhere, and doing that mid-payment abandons a POST that
    // is already on the wire. It was visibly hovering over this screen.
    const s = code(SCREEN);
    assert.match(s, /gloobal:blockingOverlay/);
    // Fired on mount AND on unmount — a signal with no matching clear leaves
    // the launcher gone for the rest of the session.
    assert.match(s, /fire\(true\);/);
    assert.match(s, /return \(\) => fire\(false\);/);
  });

  test("it sits above the receipt, and the receipt is what follows it", () => {
    const s = code(SEND);
    const proc = s.indexOf("<PaymentProcessing");
    const receipt = s.indexOf("<ReceiptModal");
    assert.ok(proc !== -1 && receipt !== -1);
    assert.ok(proc < receipt, "the processing screen is no longer ahead of the receipt");
  });
});

describe("nothing on the screen is invented", () => {
  test("it says one true thing while waiting, and lists no stages", () => {
    // 0189 took the three-row checklist out: the founder asked for the
    // screen to say less. What is left is the one sentence that is true for
    // as long as this screen is up — keep it open — and nothing that could
    // tick on a clock.
    const s = code(SCREEN);
    assert.match(s, /Keep this open &middot; a few seconds/);
    assert.ok(!/ProcessingStage/.test(s), "a stage list came back");
    for (const staged of ["Confirming", "Step 1", "step:", "Settling"]) {
      assert.ok(!s.includes(staged), `a fabricated stage appeared: ${staged}`);
    }
  });

  test("a failure says the money is safe before it says why", () => {
    const s = code(SCREEN);
    const safe = s.indexOf("Your money is safe");
    const why = s.indexOf('reason || "The payment could not be completed."');
    assert.ok(safe > 0 && why > safe, "the reassurance does not come first");
    assert.match(s, /Nothing left your account\./);
  });

  test("the person paid is shown by their photo, with their flag in the corner", () => {
    const s = code(SCREEN);
    assert.match(s, /useCounterpartyPhoto\(recipientId \|\| ""\)/);
    assert.match(s, /<ProfileAvatar photo=\{photo\}/);
    assert.match(s, /data-testid="processing-flag"/);
    assert.match(s, /position: "absolute", top: 2, right: 0/, "the flag is not in the top-right corner");
  });

  test("a stage's state comes from the payment, never from a clock", () => {
    // The one setTimeout in the file is asserted below; this is the other
    // half of it — no stage is a piece of state that something advances.
    const s = code(SCREEN);
    assert.ok(!/setStage|setStep|stageIndex/.test(s), "a stage is being advanced by something");
  });

  test("everything sits in one card in the middle of the screen", () => {
    const s = code(SCREEN);
    assert.match(s, /data-testid="processing-card"/);
    assert.match(s, /borderRadius: T\.radiusXl/);
  });

  test("no timer advances anything except the slow notice", () => {
    // One setTimeout in the file, and all it can do is ADD a true sentence.
    // A second one would almost certainly be progress theatre.
    const s = code(SCREEN);
    const timers = s.match(/setTimeout\(/g) || [];
    assert.equal(timers.length, 1, `${timers.length} timers in a screen that should have one`);
    assert.match(s, /const id = setTimeout\(\(\) => setSlow\(true\), PROCESSING_SLOW_AFTER_MS\);/);
  });

  test("the slow notice appears only after a genuinely slow call", () => {
    const s = code(SCREEN);
    assert.match(s, /var PROCESSING_SLOW_AFTER_MS = 6000;/);
    assert.match(s, /\{!failed && slow \?/);
  });

  test("and the timer is cleared when the status leaves processing", () => {
    // Otherwise a fast payment on a slow-feeling connection could flash the
    // notice after the receipt had already opened.
    const s = code(SCREEN);
    assert.match(s, /if \(status !== "processing"\) \{\s*setSlow\(false\);/);
    assert.match(s, /return \(\) => clearTimeout\(id\);/);
  });

  test("the ring makes no claim about progress", () => {
    // No percentage, no width, no fill fraction — there is nothing on this
    // side that knows how far along a POST is.
    const s = code(SCREEN);
    assert.ok(!/%\s*`/.test(s) || !/width:\s*`\$\{/.test(s), "the ring is claiming a percentage");
    assert.ok(!/progress/i.test(s.replace(/PROCESSING_SLOW_AFTER_MS/g, "")), "something claims progress");
  });
});

describe("a failure is shown and waited on, not flashed", () => {
  test("the server's own words reach the screen", () => {
    // The server's message is more specific than anything the client could
    // write: "That amount is too small to convert into the recipient's
    // currency", "Account locked", "Insufficient balance".
    const s = code(SEND);
    assert.match(s, /setFailureReason\(remote\.reason \|\| "The server rejected this payment\."\);/);
    assert.match(s, /setFailureReason\(result\.reason \|\| "Insufficient balance"\);/);
    assert.match(code(SCREEN), /reason \|\| "The payment could not be completed\."/);
  });

  test("neither failure path winds itself back on a timer any more", () => {
    // A toast that clears after 1.8 seconds is the wrong carrier for "your
    // money did not move": look away, and a failure is indistinguishable
    // from a success.
    const s = code(SEND);
    assert.ok(
      !/setTimeout\(\(\) => setTransactionStatus\("idle"\), \d+\)/.test(s),
      "a failure still returns itself to idle on a timer"
    );
  });

  test("a failure is acknowledged by a tap", () => {
    const s = code(SCREEN);
    assert.match(s, /onClick=\{onRetry\}/);
    assert.match(s, /onClick=\{onClose\}/);
    assert.match(s, />Try again</);
  });

  test("a stale reason cannot appear under a new attempt", () => {
    const s = code(SEND);
    const at = s.indexOf('setTransactionStatus("processing")');
    assert.ok(at > 0);
    assert.match(s.slice(Math.max(0, at - 120), at), /setFailureReason\(null\);/);
  });

  test("retrying returns to the amount, rather than re-posting from here", () => {
    // Both failure paths return before anything moved, and the verified PIN
    // was dropped when the attempt failed — so a retry needs a fresh
    // verification and a fresh idempotency key, not a second POST.
    const s = code(SEND);
    const at = s.indexOf("onRetry={");
    assert.ok(at > 0);
    const body = s.slice(at, at + 260);
    assert.match(body, /setTransactionStatus\("idle"\)/);
    assert.ok(!/completePayment\(/.test(body), "retry re-posts the payment directly");
  });
});

describe("the figure on screen is the one leaving the balance", () => {
  test("it shows the sender's amount, not the receiver's face value", () => {
    // On a cross-border payment the two are different numbers, and the one a
    // person is waiting to lose is theirs. senderAmount is what the Send
    // button and the local ledger leg already read.
    assert.match(
      code(SEND),
      /amount=\{geuLensBarParts\(senderAmount, top\.currency, lens, top\.currency\)\}/
    );
  });

  test("it names the currency the way every other screen does", () => {
    // This was the one money line in the app built with fmtMoney alone, so
    // it showed "−250.00₹" with no "│ GEU" beside it — on the screen
    // somebody stares at for thirty seconds, between a Send screen and a
    // receipt that both carry the bar.
    const s = code(SCREEN);
    // 0224: the name read in at ¾ (GeuLead), the bar and the other name at
    // ¾ and dimmed (geuLensTrailStyle) — sized from the figure's own size.
    assert.match(s, /geuLensTrailStyle\(PROCESSING_AMOUNT_SIZE/,
      "the unit is set at the same size as the figure");
    // 0189: no minus. While it sends nothing has left yet, and on a failure
    // nothing left at all — the minus is what made a failed payment look
    // like lost money. The receipt carries it once the money has gone.
    assert.match(s, /\}<GeuLead parts=\{amount\} px=\{PROCESSING_AMOUNT_SIZE\} \/>\{amount\.trail/,
      "the figure and its unit are not drawn together");
    assert.doesNotMatch(s, /\{"\u2212"\}\{amount\.lead\}|<GeuLead parts=\{amount\}[^>]*sign=/, "the minus is back on a payment that has not left");
    assert.doesNotMatch(s, /fmtMoney/, "the dialog formats money of its own again");
  });

  test("the recipient is named", () => {
    const s = code(SEND);
    assert.match(s, /recipientName=\{bottom\.name\}/);
    assert.match(s, /flag=\{bottom\.flag\}/);
  });
});

describe("it behaves for someone who cannot use motion", () => {
  test("reduced motion stops the ring rather than removing it", () => {
    // The ring is the thing on screen saying work is still happening, so it
    // has to stay drawn even when it stops turning.
    const s = readSource(SCREEN);
    assert.match(s, /prefers-reduced-motion: reduce/);
    assert.match(s, /\[data-gp-ring\] \{ animation: none !important; \}/);
  });

  test("the screen announces itself to a screen reader", () => {
    const s = code(SCREEN);
    assert.match(s, /aria-live="polite"/);
    assert.match(s, /aria-label=\{failed \? "Payment not completed" : "Processing payment"\}/);
  });
});

// ── WHAT ARRIVES, NOT ONLY WHAT LEAVES ──────────────────────────────────
//
// Send ₹302.14 to Japan and ¥500 lands there. For most of this screen's
// life only the first of those two numbers was on it, and the second is
// usually the one the payer is waiting on: it is the figure they quoted
// and the figure the receipt gets checked against.
describe("a cross-border payment shows both sides", () => {
  test("the receiver's own figure is passed, in the receiver's own currency", () => {
    assert.match(
      code(SEND),
      /receives=\{top\.currency === bottom\.currency\s*\?\s*null\s*:\s*geuLensBarParts\(receiverAmount, bottom\.currency, lens, top\.currency\)\}/,
      "the arriving figure is not the receiver's amount in the receiver's currency"
    );
  });

  test("it is withheld when both sides are in the same currency", () => {
    // Otherwise it is the same number said twice, under a figure that
    // already said it.
    const s = code(SEND);
    const at = s.indexOf("receives={");
    assert.ok(at > 0, "nothing is passed at all");
    assert.match(s.slice(at, at + 160), /top\.currency === bottom\.currency\s*\?\s*null/,
      "a same-currency payment prints the figure twice");
  });

  test("the screen draws nothing when it is not passed", () => {
    assert.match(code(SCREEN), /\{receives && receives\.lead \?/,
      "an absent arriving figure would render an empty line");
  });
});

// ── THE FIGURES DO NOT SHRINK AS THE CARD TURNS ─────────────────────────
//
// The coupon shows the share behind a foil, then the card turns and shows
// it again on the green head. Those two sizes have to move together: make
// the head smaller on its own and the money appears to get smaller the
// moment it is revealed, which is the one thing a reward screen must
// never look like.
describe("the Creator Share figures keep their order", () => {
  test("the revealed figure is larger than the one on the coupon", () => {
    const s = code(UNLOCK);
    const read = (name) => {
      const hit = s.match(new RegExp(`var ${name} = (\\d+(?:\\.\\d+)?);`));
      assert.ok(hit, `${name} is not declared`);
      return Number(hit[1]);
    };
    const coupon = read("PAYMENT_UNLOCK_FIGURE_COUPON");
    const head = read("PAYMENT_UNLOCK_FIGURE_HEAD");
    assert.ok(head > coupon, `the share shrinks on reveal: ${coupon} then ${head}`);
  });

  test("both faces read their size from the constants, not from a literal", () => {
    const s = code(UNLOCK);
    // (24 Dec 2026: the coupon face is gone; the share face is the one left.)
    assert.match(s, /shareFigure\(PAYMENT_UNLOCK_FIGURE_HEAD\)/);
    assert.doesNotMatch(s, /shareFigure\(\d/, "a face is sized with a loose number again");
  });

  test("where it is leads, and why it exists follows", () => {
    const s = code(UNLOCK);
    const at = s.indexOf("Planted in My Assets");
    assert.ok(at > 0, "the line no longer says where the share went");
    const after = s.slice(at, at + 420);
    assert.match(after, /shares part of every payment back/,
      "the reason the share exists was dropped rather than moved");
    assert.ok(
      after.indexOf("Planted in My Assets") < after.indexOf("shares part of every payment back"),
      "the payee's name is back in front of the useful half"
    );
    assert.match(after, /color: T\.inkFaint/, "both halves carry the same weight");
  });
});
