// tests/receipt-sides.test.mjs — the receipt says which side each end was,
// in one plain line (9 Dec 2026, the founder): "Personal → Shop".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../frontend/features/history/rowReceipt.js", import.meta.url), "utf8");
const at = src.indexOf("function receiptSides(");
const sides = new Function(`${src.slice(at, src.indexOf("\n}\n", at) + 2)}; return receiptSides;`)();

test("paid: my side, then theirs", () => {
  assert.equal(sides({ role: "user" }, "sent"), "Personal → Personal");
  assert.equal(sides({ role: "user", creatorHandle: "sharma-store" }, "sent"), "Personal → Shop");
  assert.equal(sides({ role: "merchant" }, "sent"), "Shop → Personal");
  assert.equal(sides({ role: "merchant", creatorHandle: "x" }, "sent"), "Shop → Shop");
});

test("received: their side, then mine", () => {
  assert.equal(sides({ role: "user" }, "received"), "Personal → Personal");
  assert.equal(sides({ role: "merchant" }, "received"), "Personal → Shop");
  assert.equal(sides({ role: "user", fromCreator: true }, "received"), "Shop → Personal");
  assert.equal(sides({ role: "merchant", fromCreator: true }, "received"), "Shop → Shop");
});

test("the receipt shows it under Who, and the server sends what it needs", () => {
  assert.match(readFileSync(new URL("../frontend/components/dialogs/ReceiptModal.jsx", import.meta.url), "utf8"), /\{receipt\.sides && <ReceiptRow label="Side" value=\{receipt\.sides\} testId="receipt-sides" \/>\}/);
  const server = readFileSync(new URL("../server/server.js", import.meta.url), "utf8");
  assert.equal((server.match(/fromCreator: Boolean\(transaction\.metadata\?\.fromCreator\),/g) || []).length, 2);
  assert.match(readFileSync(new URL("../frontend/App.jsx", import.meta.url), "utf8"), /fromCreator: Boolean\(row\.fromCreator\),/);
  assert.match(src, /const sides = receipt && t\.kind !== "share" \? receiptSides\(t, direction\) : "";/);
});
