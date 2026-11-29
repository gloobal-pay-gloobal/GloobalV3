// Helloo from GLOOBAL: a Helloo row in the Profile list that opens Helloo,
// and a Helloo button on the GLOOBAL QR card that opens Helloo's "Send to…"
// with the pay link — beside Share, which still opens the phone's own sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSource } from "./harness.mjs";

const qr = readSource("frontend/components/common/gloobalReceiveQrCard.jsx");
const dash = readSource("frontend/screens/Dashboard/Dashboard.jsx");

test("the QR card has a Helloo button that sends the pay link to Helloo", () => {
  assert.match(qr, /var GLOOBAL_HELLOO_APP = "https:\/\/gloobalhelloo\.netlify\.app";/);
  assert.match(qr, /p\.set\("sharetext", String\(text\)\.slice\(0, 1500\)\)/);
  assert.match(qr, /data-testid="qr-share-helloo"[\s\S]{0,200}gloobalOpenHelloo\(`[\s\S]{0,140}\$\{payload\}`, \{ value: payload, style: animalLayout \? qrStyle : "classic", color: discColor \}\)/);
  assert.match(qr, /onClick=\{handleShare\}/, "the phone's own share sheet is still there");
});

test("the Profile list has a Helloo row with Helloo's mark, opening Helloo", () => {
  assert.match(dash, /\["My data", "Helloo", "Sound pay", "Complaints & reports"\]/);
  assert.match(dash, /label === "Helloo"\s*\?\s*gloobalOpenHelloo\(""\)/);
  assert.match(dash, /label === "Helloo" && <GloobalHellooMark/);
});

test("Helloo is told which code to draw, so the picture goes with the link", () => {
  const at = qr.indexOf("function gloobalOpenHelloo");
  const open = new Function("GLOOBAL_HELLOO_APP", "window", `${qr.slice(at, qr.indexOf("\n}", at) + 2)}; return gloobalOpenHelloo;`);
  let went = "";
  const fn = open("https://gloobalhelloo.netlify.app", { open: (u) => { went = u; } });
  fn("Pay me on GLOOBAL: https://gloobalv3.netlify.app/u/111", { value: "https://gloobalv3.netlify.app/u/111", style: "lion", color: "#C2185B" });
  const u = new URL(went);
  assert.equal(u.searchParams.get("sharetext"), "Pay me on GLOOBAL: https://gloobalv3.netlify.app/u/111");
  assert.equal(u.searchParams.get("shareqr"), "https://gloobalv3.netlify.app/u/111");
  assert.equal(u.searchParams.get("qrstyle"), "lion");
  assert.equal(u.searchParams.get("qrcolor"), "#C2185B");
  fn("", null);
  assert.equal(went, "https://gloobalhelloo.netlify.app/", "no words: Helloo just opens");
});

test("the card has two ways out, as icons: Helloo and Share. No Copy button", () => {
  assert.doesNotMatch(qr, /aria-label="Copy Gloobal ID"/);
  assert.match(qr, /<GloobalHellooMark size=\{26\} \/>\s*<\/button>/, "the Helloo mark alone, no word");
  assert.match(qr, /<Share23 size=\{22\} aria-hidden="true" \/>\s*<\/button>/, "the share mark alone, no word");
});
