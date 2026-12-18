// tests/qr-panel-and-identity.test.mjs
//
// One identity behind every Gloobal QR, and one component that draws it.
//
// ── The Creator ID ───────────────────────────────────────────────────────
//
// It was `genSuggestedId(12)` — twelve random symbols minted in the browser
// on every load, stored nowhere and registered with nothing. The string
// "creatorId" does not appear in server.js at all. So the code shown in
// Creator mode resolved to no account, and the identifier was different
// again next time the app opened.
//
// The split was never needed. Creator Share is a property of the PAYEE'S
// ACCOUNT — the send route reads `receiver.cashbackRate` — so it applies to
// any payment made to that person whichever code was scanned.
//
// ── The QR ───────────────────────────────────────────────────────────────
//
// The static receive QR is drawn by GloobalReceiveQrCard, once, on the
// Receive sheet. The Scan screen's My Code tab and the shared panel with its
// countdown are gone; tests/qr-browser.test.mjs checks the rendered result.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readSource } from "./harness.mjs";

const stripComments = (src) => src.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");

const app = readSource("frontend/App.jsx");
const dash = readSource("frontend/screens/Dashboard/Dashboard.jsx");
const card = readSource("frontend/components/common/gloobalReceiveQrCard.jsx");
const server = readSource("server/server.js");

describe("one identity, both roles", () => {
  test("the Creator ID is the account's own GLOOBAL ID", () => {
    assert.match(app, /const creatorId = secureId;/);
  });

  test("it is no longer randomly minted in the browser", () => {
    const code = stripComments(app);
    assert.ok(
      !/const \[creatorId\] = useState\d+\(\(\) => genSuggestedId\(12\)\)/.test(code),
      "the Creator ID must not be a random client-side value"
    );
  });

  test("the server has never known about a creatorId — which is why it could not be paid", () => {
    // If a real server-side creator identity is ever introduced, this fails
    // and the merge above should be revisited rather than silently kept.
    assert.equal(server.includes("creatorId"), false, "server.js now references creatorId — revisit this");
  });

  test("Creator Share still works, because it lives on the payee's account", () => {
    // Update 84: still the payee's account — now the side of it being paid.
    assert.match(server, /payeeShareFor\(receiver, \{ toCreator, hasCreatorName: hasCreatorName\(receiver\) \}\);\s*const payeeCashbackRate = (?:offlineMandate \? 0 : )?payeeShare\.rate;/);
  });

  test("both roles share and display the same id", () => {
    assert.match(dash, /const activeCreatorId = personalGloobalId;/);
    assert.match(dash, /const shareableGloobalId = personalGloobalId;/);
  });

  test("a rename cannot reintroduce a second identity", () => {
    const code = stripComments(dash);
    assert.ok(!/creatorIdOverride \|\|/.test(code), "nothing may read creatorIdOverride");
    assert.ok(!/if \(isCreatorRename\) setCreatorIdOverride/.test(code), "a creator rename must not stash a separate id");
  });

  test("the Receive QR is built from that same id", () => {
    assert.match(dash, /<GloobalReceiveQrCard gloobalId=\{gloobalIdTag\}/);
    assert.match(dash, /const gloobalIdTag = shareableGloobalId;/);
    // And with the side the Receive screen was opened on, so the personal
    // code and the creator code are different bytes — a scanner used to
    // get identical codes from both and could only guess which it had.
    assert.match(card, /const payload = buildGloobalPayUrl\(gloobalId, side\);/);
    assert.match(dash, /side=\{shareRole === "merchant" \? "shop" : "person"\}/,
      "the Receive screen draws the same code on both sides again");
  });
});

describe("every GLOOBAL QR is drawn by one component", () => {
  test("the Receive sheet is the only place a QR is rendered", () => {
    assert.match(stripComments(dash), /<GloobalReceiveQrCard\b/);
    assert.doesNotMatch(stripComments(app), /<GloobalReceiveQrCard\b|<GloobalQrSvg\b/, "App.jsx must not draw a QR of its own");
  });

  test("the retired panel, countdown and My Code tab are gone from both screens", () => {
    for (const [name, src] of [["App.jsx", app], ["Dashboard.jsx", dash]]) {
      const code = stripComments(src);
      assert.doesNotMatch(code, /GloobalQrPanel|GloobalQRCode|encodeGloobalQR/, `${name} still uses the old QR`);
      assert.doesNotMatch(code, /onSecondsLeftChange|receiveQrSecondsLeft/, `${name} still carries the countdown`);
      assert.doesNotMatch(code, /scanScreenTab === "myCode"/, `${name} still has a My Code tab`);
    }
  });

  test("the card draws a plain, high-recovery symbol with a quiet zone", () => {
    assert.match(card, /uqrEncode\(text, \{ ecc: "H", border: 0 \}\)/);
    assert.match(card, /var GLOOBAL_QR_QUIET_ZONE = 4;/);
    assert.match(card, /aria-label="Gloobal QR code"/);
  });

  test("nothing on the Receive sheet is positioned over the QR", () => {
    // The Creator Share badge used to straddle the QR panel's top edge. My
    // Share now rides in the card's title row (headerAction), beside "Your
    // Gloobal QR" and above the code, so no overlay can cover a module.
    const code = stripComments(dash);
    const at = code.indexOf("<GloobalReceiveQrCard");
    assert.ok(at > 0, "the card was not found");
    const tag = code.slice(at, code.indexOf("/>{", code.indexOf("headerAction", at)));
    assert.match(tag, /headerAction=\{/, "My Share is not in the card's title row");
    assert.match(tag, /My Share, currently/);
    const cardCode = stripComments(card);
    const title = cardCode.indexOf('id="gloobal-receive-qr-title"');
    const action = cardCode.indexOf("{headerAction}");
    const qr = cardCode.indexOf("<GloobalAnimalQrSvg", title);
    assert.ok(title > 0 && action > title && qr > action, "the action is not in the title row above the code");
  });
});

// ── THE BADGE THAT BURST ────────────────────────────────────────────────
//
// The founder photographed My Share's disc squashed into a vertical
// ellipse at 4.56%. It was briefly replaced by an opened-out block; he
// preferred the circle, so it came back with the real fault fixed.
//
// The fault was not the circle and not the number. The BUTTON around the
// disc had no flexShrink, and it is a flex item inside a grid column sized
// 1fr: once its contents outgrew the room the column had, the column won
// and compressed the button. A compressed circle is an ellipse. The disc
// itself always carried flexShrink: 0, which is why the guard looked
// present and was not.
describe("My Share's disc cannot be squashed or burst", () => {
  const dash = readSource("frontend/screens/Dashboard/Dashboard.jsx");
  const badgeLib = () => new Function(`${dash.slice(dash.indexOf("var MY_SHARE_BADGE ="), dash.indexOf("// My Share's preview rows"))}
    return { MY_SHARE_BADGE, MY_SHARE_BADGE_INNER, myShareBadgeFontSize, myShareRateText };`)();

  test("the button holds its width, not just the disc inside it", () => {
    const at = dash.indexOf('aria-label={`My Share, currently');
    assert.ok(at > 0, "the badge is gone");
    const style = dash.slice(at, at + 420);
    assert.match(style, /perspective: 200, flexShrink: 0/,
      "the button can still be compressed by the column it sits in");
  });

  test("the disc is square, from one number", () => {
    // Two literals drift; a width and a height that disagree is an ellipse
    // by construction.
    assert.match(dash, /width: MY_SHARE_BADGE,\s*height: MY_SHARE_BADGE,/);
  });

  test("nothing can spill past the disc's edge", () => {
    const at = dash.indexOf('transform: "rotateY(180deg)"');
    assert.ok(at > 0);
    assert.match(dash.slice(at, at + 700), /overflow: "hidden"/,
      "a long rate would burst the circle instead of being clipped by it");
  });

  test("every rate anybody can set fits inside the disc", () => {
    const lib = badgeLib();
    for (const rate of ["1%", "0%", "0.5%", "1.5%", "4.56%", "12.75%", "100%", "99.99%"]) {
      const size = lib.myShareBadgeFontSize(rate);
      const width = rate.length * 0.58 * size;
      assert.ok(width <= lib.MY_SHARE_BADGE_INNER + 0.5,
        `${rate} needs ${Math.round(width)}px of ${lib.MY_SHARE_BADGE_INNER}`);
      assert.ok(size >= 8, `${rate} would be drawn at ${size}px, too small to read`);
    }
  });

  // ── AND THE STRING THAT ACTUALLY BURST IT ────────────────────────────
  //
  // The rate is a float, and savedPercent is computed as
  // Math.round(saved * 1e4) / 100 — a round undone by the divide. For the
  // rate the founder reported, 0.0456 comes back as 4.5600000000000005,
  // and `${rate}%` is nineteen characters. No font rule and no fixed width
  // survives that; it had to be formatted where it is drawn.
  test("a float rate is drawn as a rate, not as its own rounding error", () => {
    const lib = badgeLib();
    const cases = [
      [1, "1"],
      [4.5600000000000005, "4.56"],
      [7.000000000000001, "7"],
      [1.9999999999999998, "2"],
      [0.35, "0.35"],
      [0, "0"]
    ];
    for (const [input, want] of cases) {
      assert.equal(lib.myShareRateText(input), want, `${input} rendered wrong`);
    }
    for (const junk of [NaN, Infinity, null, undefined, "x"]) {
      assert.equal(lib.myShareRateText(junk), "0", `${junk} was not handled`);
    }
  });

  test("the formatted rate always fits, including the float cases", () => {
    const lib = badgeLib();
    for (const rate of [0, 0.35, 1, 1.9999999999999998, 4.5600000000000005, 7.000000000000001, 12.75, 99.99]) {
      const text = `${lib.myShareRateText(rate)}%`;
      const width = text.length * 0.58 * lib.myShareBadgeFontSize(text);
      assert.ok(width <= lib.MY_SHARE_BADGE_INNER + 0.5,
        `${rate} drew "${text}" needing ${Math.round(width)}px of ${lib.MY_SHARE_BADGE_INNER}`);
    }
  });

  test("the badge draws the formatted rate, not the raw number", () => {
    // Update 84: the Receive disc shows the hooman side's saved rate.
    assert.match(dash, /\$\{myShareRateText\(myShareRates\.hooman\)\}%/,
      "the raw float reaches the disc again");
    assert.doesNotMatch(dash, />\{`\$\{myShareRate\}%`\}</,
      "the raw float is still being drawn somewhere");
  });

  test("the size comes from the string, not from a constant", () => {
    // A fixed size in a fixed circle works until somebody picks a longer
    // rate, which is how this broke the first time.
    assert.match(dash, /fontSize: myShareBadgeFontSize\(`\$\{myShareRateText\(myShareRates\.hooman\)\}%`\)/);
  });
});

// ── TWO MARKS, TWO RULES ────────────────────────────────────────────────
//
// The mark INSIDE the code shows letters only, deliberately: on something
// people photograph, a mark spending half its life showing a stray "×"
// reads as noise ON the code. The mark BESIDE it, in the card's header, is
// in the same context the Send and Receive tiles are in, so it follows the
// tiles' rule instead — letters alternating with dial symbols, in colour.
//
// Easy to collapse the two by accident, in either direction, which is what
// these pin.
describe("the card's hallmark and the code's mark follow different rules", () => {
  const card = readSource("frontend/components/common/gloobalReceiveQrCard.jsx");

  test("the header's hallmark is the app's own flipping mark", () => {
    assert.match(card, /<GH2HFlipCircle size=\{GLOOBAL_QR_HALLMARK_SIZE\} \/>/,
      "the hallmark is a still copy again instead of the shared mark");
  });

  test("it sits in the header's left cell, facing My Share", () => {
    const at = card.indexOf("<GH2HFlipCircle");
    assert.ok(at > 0);
    const row = card.slice(at, at + 700);
    assert.match(row, /Your <GloobalWordmark \/> QR/, "the hallmark is not on the title row");
    assert.ok(
      card.indexOf("<GH2HFlipCircle") < card.indexOf('data-testid="qr-header-action"'),
      "the hallmark is not on the opposite side from My Share"
    );
  });

  test("the code's own mark still carries no symbols", () => {
    // gloobalQrCornerFace is what the in-code disc reads, and it must stay
    // letters-only however the card's mark changes.
    const at = card.indexOf("function gloobalQrCornerFace");
    assert.ok(at > 0, "the code's mark is gone");
    const body = card.slice(at, card.indexOf("\n}", at));
    assert.doesNotMatch(body, /DIAL_SYMBOLS/,
      "the code's mark has started showing dial symbols");
    assert.match(body, /GH2H_LETTERS/, "the code's mark no longer reads the shared letters");
  });
});
