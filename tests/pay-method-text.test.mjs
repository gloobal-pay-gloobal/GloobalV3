// tests/pay-method-text.test.mjs — older Helloo payments read as what paid
// them (9 Dec 2026): "helloo" → "GLOOBAL Bank · via Helloo".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../frontend/App.jsx", import.meta.url), "utf8");
const line = app.match(/payMethodLabel: (String\(row\.payMethod \|\| ""\)\.trim\(\)\.toLowerCase\(\) === "helloo" \? "GLOOBAL Bank · via Helloo" : row\.payMethod \|\| ""),/);
const label = (payMethod) => new Function("row", `return ${line[1]};`)({ payMethod });

test("a payment Helloo recorded as \"helloo\" shows the bank it came from", () => {
  assert.ok(line, "history reads the method through the Helloo rule");
  assert.equal(label("helloo"), "GLOOBAL Bank · via Helloo");
  assert.equal(label("Helloo"), "GLOOBAL Bank · via Helloo");
  assert.equal(label("GLOOBAL PayLater · via Helloo"), "GLOOBAL PayLater · via Helloo");
  assert.equal(label("Gloobal Bank"), "Gloobal Bank");
  assert.equal(label(null), "");
});
