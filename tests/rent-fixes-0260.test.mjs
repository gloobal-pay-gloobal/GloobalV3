// Rent, four fixes:
//  1. a payment belongs to exactly one month, in the place's own zone;
//  2. paying less than the bill is a part payment: the month stays unpaid,
//     the readings stay on the bill, and what is left is what is asked;
//  3. the owner's "Received" counts rent, not a purchase from their shop;
//  4. a due day the server slept through is caught up, late, not lost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const lib = read("server/lib/rent.js");
const link = read("server/lib/rentLink.js");
const server = read("server/server.js");
const screen = read("frontend/features/rent/RentScreen.jsx");
const rent = require("../server/lib/rent.js");

test("31 October in India is October's payment and nobody else's", () => {
  const nov = { y: 2026, m: 11 }; const oct = { y: 2026, m: 10 };
  const lastDay = "2026-10-31T12:00:00Z";      // 17:30 on the 31st in India
  assert.equal(rent.inMonth(lastDay, oct, "Asia/Kolkata"), true);
  assert.equal(rent.inMonth(lastDay, nov, "Asia/Kolkata"), false);
  // 20:00 UTC on the 31st is already the 1st in India.
  assert.equal(rent.inMonth("2026-10-31T20:00:00Z", nov, "Asia/Kolkata"), true);
  assert.equal(rent.inMonth("2026-10-31T20:00:00Z", oct, "Asia/Kolkata"), false);
  // The query still reaches a day either side, and every row is then placed.
  const b = rent.monthBounds(2026, 11);
  assert.ok(new Date(lastDay) >= b.from, "the wide window is what made the old count wrong");
  assert.match(lib, /return rows\.filter\(\(r\) => inMonth\(r\.createdAt, t, tz\)\);/);
});

test("a part payment does not settle the month; what came in is added up", () => {
  const part = (amount, rentAmount) => ({ amount, metadata: { rentShort: true, rentAmount } });
  const full = (amount) => ({ amount, metadata: {} });
  assert.deepEqual(rent.monthStateFrom([part(12900, 12900)]), { paid: null, paidSoFar: 12900 });
  assert.deepEqual(rent.monthStateFrom([part(300, 300), part(12900, 12900)]), { paid: null, paidSoFar: 13200 });
  const settled = rent.monthStateFrom([full(360), part(12900, 12900)]);
  assert.equal(settled.paid.amount, 360, "the payment that covered what was left settles it");
  assert.equal(settled.paidSoFar, 0);
  // An old payment, from before part payments were marked, counts as it did.
  assert.equal(rent.monthStateFrom([{ amount: 12000 }]).paid.amount, 12000);
});

test("what is asked is what is left, by hand and by itself", () => {
  assert.match(lib, /const left = \(total\) => Math\.max\(0, round2\(total - sofar\)\);/);
  assert.match(lib, /return \{ amount: worth, short: worth < round2\(due\.amount\) \};/);
  assert.match(lib, /if \(!\(due\.amount > 0\)\) throw new Error\('nothing left to pay for this place'\);/);
  assert.match(screen, /prefillAmount: rentLeft\(p\), rentPlaceId: p\.id/);
  assert.match(screen, /data-testid="rent-part-paid"/);
  assert.match(screen, /rentPartPaid\(p\) \? "Part paid"/);
  assert.match(screen, /data\.history\.filter\(\(h\) => !h\.part && /, "a part payment does not colour the month in");
});

test("the stamp is kept only for the place's own person paying its own payee", () => {
  assert.match(lib, /place\.kind !== 'live' \|\| String\(place\.userId\) !== String\(senderId\) \|\| place\.counterpartySymbolId !== receiverSymbolId\) return null;/);
  assert.match(server, /rentPlaceId: \(rentMandate \|\| rentStampInfo\) && cleanRentPlaceId \? cleanRentPlaceId : null,/);
  assert.match(server, /rentShort: Boolean\(rentStampInfo && rentStampInfo\.short\),/);
});

test("readings stay on the bill until the month is settled", () => {
  assert.match(link, /'metadata\.rentPlaceId': String\(link\.tenantPlaceId\), 'metadata\.rentShort': \{ \$ne: true \} \}/);
});

test("the owner's side counts rent, not shopping", () => {
  const at = lib.indexOf("async function placeFilter");
  const fn = lib.slice(at, lib.indexOf("\n}\n", at));
  assert.match(fn, /RentPlace\.findOne\(\{ linkId: place\.linkId, kind: 'live' \}\)/, "connected: the tenant's own stamped payments");
  assert.match(fn, /\{ amount: \{ \$gte: round2\(place\.amount\) \}, 'metadata\.items': null \}/, "not connected: at least the rent, and not a basket");
});

test("a due day slept through is caught up; a place set up after it waits", () => {
  assert.doesNotMatch(lib, /if \(t\.d !== place\.dueDay \|\| paid\) continue;/);
  assert.match(lib, /if \(t\.d < place\.dueDay \|\| paid \|\| !\(figure > 0\)\) continue;/);
  assert.match(lib, /since\.m === t\.m && since\.d <= place\.dueDay/);
  assert.match(lib, /idempotencyKey: `rent-\$\{place\._id\}-\$\{month\}`/, "and one month is still paid once");
});
