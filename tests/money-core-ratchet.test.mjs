// tests/money-core-ratchet.test.mjs
//
// The ratchet: balances may only change inside the money core
// (server/lib/moneyCore.js). The places that still change them directly are
// listed below with how many each has. The test fails if:
//   • a new file starts changing balances, or a listed file gets more places
//     — move that money through moneyCore.move instead; or
//   • a listed file has FEWER places than listed — good news: lower the
//     number here (or remove the file), so the list only ever shrinks.
// When the list is empty, every rupee in GLOOBAL moves through the core.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "server");

// Still to move behind the core (18 Dec 2026, update 106). Lower, never raise.
const STILL_OUTSIDE = {
  "server.js": 11,
  "lib/addedAssets.js": 4,
  "lib/bankTransfers.js": 4,
  "lib/custody.js": 2,
  "lib/disbursement.js": 2,
  "lib/essentials.js": 2,
  "lib/gloobalCosts.js": 2,
  "lib/names.js": 2,
  "lib/paylaterDaily.js": 6,
  "lib/paylaterPool.js": 2,
  "lib/settlementEngine.js": 5,
  "lib/staffCases.js": 2,
};

const BALANCE = /\b(balance|availableBalance|totalBalance|heldBalance|pendingBalance)\b\s*:/;

// Every write that changes a balance: a $inc or $set naming one, or an
// assignment to `.balance`.
function placesIn(src) {
  let n = 0;
  const re = /\$(inc|set)\s*:\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1;
    while (i < src.length && depth) { if (src[i] === "{") depth++; else if (src[i] === "}") depth--; i++; }
    if (BALANCE.test(src.slice(m.index, i))) n++;
  }
  n += (src.match(/\.(balance|availableBalance|totalBalance)\s*(\+|-)?=(?!=)/g) || []).length;
  return n;
}

function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const rel = path.relative(root, p).split(path.sep).join("/");
    if (/^(node_modules|tests|scripts)(\/|$)/.test(rel) || rel.startsWith(".")) continue;
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".js") && rel !== "lib/moneyCore.js") out.push(rel);
  }
  return out;
}

test("balances change only inside the money core, and the list of places outside it only shrinks", () => {
  const found = {};
  for (const rel of walk(root)) {
    const n = placesIn(fs.readFileSync(path.join(root, rel), "utf8"));
    if (n) found[rel] = n;
  }
  const problems = [];
  for (const [rel, n] of Object.entries(found)) {
    const allowed = STILL_OUTSIDE[rel] || 0;
    if (n > allowed) problems.push(`${rel} changes balances in ${n} place(s), ${allowed} allowed: move the new money through moneyCore.move (server/lib/moneyCore.js)`);
    else if (n < allowed) problems.push(`${rel} is down to ${n} place(s): lower its number in STILL_OUTSIDE to ${n}`);
  }
  for (const rel of Object.keys(STILL_OUTSIDE)) if (!found[rel]) problems.push(`${rel} no longer changes balances: remove it from STILL_OUTSIDE`);
  assert.deepEqual(problems, []);
});

test("the shop sweep moves its money through the core", () => {
  const shops = fs.readFileSync(path.join(root, "lib/shops.js"), "utf8");
  assert.match(shops, /moneyCore\.move\(session, \{\s*reason: 'shop_sweep'/);
  assert.equal(placesIn(shops), 0);
  const srv = fs.readFileSync(path.join(root, "server.js"), "utf8");
  assert.match(srv, /createMoneyCore\(\{/);
  assert.match(srv, /moneyCore\.start\(\);/);
  assert.match(srv, /currencyOfAccount: async \(u\) => localCurrencyFor\(accountCountryIso\(u\)\),\s*moneyCore,/);
});
