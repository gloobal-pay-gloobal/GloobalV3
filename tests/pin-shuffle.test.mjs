// (16 Dec) Shuffled PIN keys, a switch that is off unless turned on, and
// no easy PINs when choosing one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const panel = read("frontend/components/inputs/pinPanel.jsx");

// Pull the plain helpers out of the panel and run them here.
const fn = (name) => { const i = panel.indexOf(`function ${name}(`); assert.ok(i >= 0, name); let d = 0, j = panel.indexOf("{", i); for (let k = j; k < panel.length; k++) { if (panel[k] === "{") d++; else if (panel[k] === "}" && --d === 0) return panel.slice(i, k + 1); } throw new Error(name); };
const store = new Map();
const sandbox = new Function("localStorage", "crypto", `var GLOOBAL_PIN_SHUFFLE_KEY = "gloobal.pin.shuffle.v1";\n${["gloobalPinShuffleOn", "gloobalPinShuffleSet", "gloobalPinShuffleFromAccount", "gloobalPinTooEasy", "gloobalPinDigits"].map(fn).join("\n")}\nreturn { gloobalPinShuffleOn, gloobalPinShuffleSet, gloobalPinShuffleFromAccount, gloobalPinTooEasy, gloobalPinDigits };`)(
  { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) }, globalThis.crypto);

test("off unless the person turns it on; the account's choice wins once known", () => {
  store.clear();
  assert.equal(sandbox.gloobalPinShuffleOn(), false);
  sandbox.gloobalPinShuffleSet(true);
  assert.equal(sandbox.gloobalPinShuffleOn(), true);
  sandbox.gloobalPinShuffleFromAccount({ securitySettings: { pinShuffle: false } });
  assert.equal(sandbox.gloobalPinShuffleOn(), false);
  sandbox.gloobalPinShuffleFromAccount({ securitySettings: {} });
  assert.equal(sandbox.gloobalPinShuffleOn(), false, "no choice on the account changes nothing");
});

test("the shuffle uses every digit once and never the plain order", () => {
  assert.equal(sandbox.gloobalPinDigits(false).join(""), "1234567890");
  for (let i = 0; i < 300; i++) {
    const d = sandbox.gloobalPinDigits(true).join("");
    assert.notEqual(d, "1234567890");
    assert.equal([...d].sort().join(""), "0123456789");
  }
});

test("easy PINs are turned away; ordinary ones are not", () => {
  for (const p of ["111111", "000000", "123456", "654321", "012345", "890123", "121212", "123123", "909090"]) assert.equal(sandbox.gloobalPinTooEasy(p), true, p);
  for (const p of ["135791", "482916", "112358", "907312", "246810"]) assert.equal(sandbox.gloobalPinTooEasy(p), false, p);
});

test("a shuffled pad hides the 'show PIN' eye and pressed keys don't move", () => {
  assert.match(panel, /onToggleReveal && !shuffled/);
  assert.match(panel, /revealed && !shuffled/);
  assert.match(panel, /gpin-still[^}]*transform:none!important/);
});

test("PIN boxes in forms open GLOOBAL's own pad, not the phone keyboard", () => {
  for (const f of ["frontend/features/rent/RentScreen.jsx", "frontend/features/autopay/AutopayScreen.jsx", "frontend/screens/Dashboard/Dashboard.jsx"]) {
    assert.doesNotMatch(read(f), /type="password"\s+inputMode="numeric"/, f);
  }
});

test("the account keeps the choice", () => {
  const server = read("server/server.js");
  assert.match(server, /pinShuffle: user\.securitySettings\?\.pinShuffle === true/);
  assert.match(server, /update\['securitySettings\.pinShuffle'\] = req\.body\.pinShuffle/);
  assert.match(read("server/models/User.js"), /pinShuffle: \{ type: Boolean, default: false \}/);
});
