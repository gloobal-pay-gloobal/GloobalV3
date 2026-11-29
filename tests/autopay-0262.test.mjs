// Autopay (0262): everything that pays by itself, in one place, on the
// engine Rent's "pays by itself" already runs on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const model = read("server/models/RentPlace.js");
const lib = read("server/lib/rent.js");
const api = read("backend/services/api/gloobalApi.js");
const ui = read("frontend/features/autopay/AutopayScreen.jsx");
const dash = read("frontend/screens/Dashboard/Dashboard.jsx");

test("a saved payment says what it is; old ones are rent", () => {
  assert.match(model, /purpose: \{ type: String, enum: \['rent', 'autopay'\], default: 'rent' \}/);
  assert.match(model, /toCreator: \{ type: Boolean, default: false \}/);
});

test("an autopay is always one I pay, and reaches a shop's side only when that account has a shop", () => {
  assert.match(lib, /const purpose = kind === 'live' && req\.body && req\.body\.purpose === 'autopay' \? 'autopay' : 'rent';/);
  assert.match(lib, /const toCreator = purpose === 'autopay' && req\.body\.toCreator === true && Boolean\(other\.creatorProfile && other\.creatorProfile\.handle\);/);
  assert.match(lib, /toCreator: place\.toCreator === true \? true : undefined,/, "the job pays the shop side");
});

test("it is switched on with the PIN, like a place: no PIN, no standing instruction", () => {
  const at = lib.indexOf("app.post('/api/rent/places'");
  const fn = lib.slice(at, lib.indexOf("app.patch('/api/rent/places/:id'"));
  assert.match(fn, /if \(kind === 'live' && c\.mode === 'auto'\) \{\s+const ok = await verifyPin\(req\.authUser, req\.body\.pin\);/);
  assert.match(fn, /mandateAt, purpose, toCreator \}\);/);
});

test("the Rent screen keeps places; the Autopay screen asks for everything", () => {
  assert.match(lib, /const which = req\.query\.purpose === 'all' \? \{\} : \{ purpose: \{ \$ne: 'autopay' \} \};/);
  assert.match(api, /get\("\/api\/rent\/places\?purpose=all"\)/);
  assert.match(api, /\{ \.\.\.body, kind: "live", purpose: "autopay" \}/);
});

test("notes and notices call it what it is", () => {
  assert.match(lib, /const labelOf = \(place\) => \(place && place\.purpose === 'autopay' \? 'Autopay' : 'Rent'\);/);
  assert.doesNotMatch(lib, /title: `Rent (paid|not sent) ·/);
  assert.match(lib, /note: `\$\{labelOf\(place\)\} · \$\{place\.name\}`/);
});

test("the Autopay tile opens the screen instead of saying coming soon", () => {
  assert.doesNotMatch(dash, /Autopay \\u2014 coming soon/);
  assert.match(dash, /setShowAutopay\(true\);/);
  assert.match(dash, /showAutopay && typeof AutopayScreen === "function" && <ScreenErrorBoundary name="Autopay"/);
  assert.match(read("build_app.mjs"), /"features\/autopay\/AutopayScreen\.jsx",/);
});

test("the screen: what pays by itself, each row's state, add, and what is not here yet", () => {
  for (const id of ["autopay-screen", "autopay-hero", "autopay-list", "autopay-row", "autopay-mode", "autopay-add", "autopay-soon", "autopay-kind-", "autopay-shop-name", "autopay-who", "autopay-amount", "autopay-pin", "autopay-save"]) assert.ok(ui.includes(id), id);
  assert.match(ui, /const auto = list\.filter\(\(p\) => p\.mode === "auto"\);/);
  assert.match(ui, /const monthly = auto\.reduce\(\(a, p\) => a \+ rentDue\(p\), 0\);/, "the total is what really pays by itself");
  assert.match(ui, /Connect Essentials/);
  assert.match(ui, /When billers are connected/);
  assert.match(ui, /<RentPlacePage id=\{view\.id\}/, "one page for a saved payment, here and in Rent");
});

test("adding sends the PIN once and keeps nothing of it; a shop autopay is paid to the shop", () => {
  assert.match(ui, /GloobalApi\.addAutopay\(\{ name: name\.trim\(\) \|\| who\.name, counterpartySymbolId: who\.symbolId, amount: Number\(amount\), dueDay: day, mode: "auto", pin, toCreator: Boolean\(who\.shop\), tz: rentTz\(\) \}\);\s+setPin\(""\);/);
  assert.match(ui, /creator: handle \? \{ symbolId: p\.counterparty\.symbolId, handle,/, "Pay now by hand goes to the shop's side too");
  assert.doesNotMatch(ui, /localStorage/);
});

test("the home shows what is next, the month at a glance, and what is already paid", () => {
  for (const id of ["autopay-month", "autopay-progress", "autopay-count", "autopay-done", "autopay-add-"]) assert.ok(ui.includes(id), id);
  assert.match(ui, /const coming = list\.filter\(\(p\) => !isPaid\(p\)\)\.sort\(\(a, b\) => a\.nextDue\.inDays - b\.nextDue\.inDays\);/);
  const at = ui.indexOf("function autopayWhen");
  const when = new Function(`${ui.slice(at, ui.indexOf("\n", at))}; return autopayWhen;`)();
  assert.deepEqual([when(0), when(1), when(6)], ["today", "tomorrow", "in 6 days"]);
});
