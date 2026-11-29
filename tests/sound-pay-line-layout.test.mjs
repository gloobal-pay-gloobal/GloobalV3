// Sound pay, "your line" editor: everything fits the phone's width, the
// number pad steps aside while editing, and the colours follow the theme.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../frontend/features/nearby/soundPayUi.jsx", import.meta.url), "utf8");

test("the ready lines wrap instead of scrolling off the side", () => {
  assert.match(src, /data-testid="sound-pay-line-presets" style=\{\{ display: "flex", flexWrap: "wrap", gap: 6 \}\}/);
});

test("Record, Upload and Hear it are three equal buttons that always fit", () => {
  assert.match(src, /data-testid="sound-pay-line-actions" style=\{\{ display: "grid", gridTemplateColumns: "repeat\(3, minmax\(0, 1fr\)\)", gap: 8 \}\}/);
  assert.match(src, /\{recording \? "Stop" : "Record"\}/);
  assert.match(src, /up to 5 seconds\./, "the five seconds are still said, under the buttons");
});

test("the number pad steps aside while the line is edited", () => {
  assert.match(src, /\{editLine \? null : <><div style=\{\{ display: "flex", gap: 8, marginTop: 10 \}\}>\{SOUND_PAY_QUICK_AMOUNTS\.map/);
});

test("highlights use the theme's colour, not a fixed purple", () => {
  assert.doesNotMatch(src, /rgba\(124,92,255/);
});
