// server/scripts/repair-shop-currency.mjs
//
// Shops whose currency is not their owner's (audit F2, 3 Dec 2026).
//
// A shop used to be made with the owner's STORED country, which is 'IN'
// unless set. An owner whose phone number is from elsewhere is read as that
// country, so their shop could be in rupees while they are in dollars, and
// every sweep from shop to owner moved the number across without converting
// it. Update 72 stops new shops from being made that way, and stops a sweep
// when the two currencies differ. This script finds the shops made before.
//
//   node scripts/repair-shop-currency.mjs            (looks only; changes nothing)
//   node scripts/repair-shop-currency.mjs --execute  (fixes the safe ones)
//
// What --execute changes: a mismatched shop that holds NOTHING gets its
// owner's country, so the next payment to it is in the owner's currency and
// sweeps normally. Nothing is moved and no figure changes.
//
// What it never changes: a mismatched shop that still holds money. Its
// balance is in the shop's currency; changing the country would relabel the
// number, which is the very mistake being fixed. Those are listed for a
// person to decide (convert at a rate, or pay out), and a sweep keeps
// holding the money until then.
//
// It also lists the sweeps already made across two currencies, as evidence
// for the books (each one moved a number without converting it).
//
// Needs server/.env (MONGO_URI). Run it by hand, against the database you
// mean; it prints which database it connected to before doing anything.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is not set — this script needs server/.env.");
  process.exit(1);
}
const EXECUTE = process.argv.includes("--execute");

const mongoose = require("mongoose");
const User = require(join(BACKEND, "models/User"));
const LedgerEntry = require(join(BACKEND, "models/LedgerEntry"));
const { accountCountryIso } = require(join(BACKEND, "lib/accountCountry"));
const { localCurrencyFor } = require(join(BACKEND, "lib/countryCurrency"));

await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 30000 });
console.log(`Database: ${mongoose.connection.name}   Mode: ${EXECUTE ? "EXECUTE" : "look only"}\n`);

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const currencyOfIso = new Map();
const currencyOf = async (u) => {
  const iso = accountCountryIso(u);
  if (!currencyOfIso.has(iso)) currencyOfIso.set(iso, (await localCurrencyFor(iso)) || null);
  return { iso, currency: currencyOfIso.get(iso) };
};

const shops = await User.find({ shopOwnerId: { $ne: null } }, "symbolId countryIso balance shopOwnerId").lean();
const owners = new Map((await User.find({ _id: { $in: shops.map((s) => s.shopOwnerId) } }, "symbolId countryIso mobileNumber").lean()).map((o) => [String(o._id), o]));

const safe = [];
const holding = [];
for (const shop of shops) {
  const owner = owners.get(String(shop.shopOwnerId));
  if (!owner) continue;
  const [s, o] = await Promise.all([currencyOf(shop), currencyOf(owner)]);
  if (s.currency && s.currency === o.currency) continue;
  const row = { shop: shop.symbolId, shopCurrency: s.currency, owner: owner.symbolId, ownerCountry: o.iso, ownerCurrency: o.currency, balance: round2(shop.balance) };
  (Math.abs(row.balance) > 0.004 ? holding : safe).push({ ...row, _id: shop._id });
}

console.log(`Shops: ${shops.length}. In a different currency from their owner: ${safe.length + holding.length}.\n`);
if (safe.length) {
  console.log("Holding nothing — safe to give the owner's country:");
  for (const r of safe) console.log(`  ${r.shop}  ${r.shopCurrency || "?"} -> ${r.ownerCurrency || "?"} (${r.ownerCountry})  owner ${r.owner}`);
  console.log("");
}
if (holding.length) {
  console.log("Still holding money — NOT changed; a person decides (convert, or pay out):");
  for (const r of holding) console.log(`  ${r.shop}  holds ${r.balance} ${r.shopCurrency || "?"}  owner ${r.owner} is ${r.ownerCurrency || "?"}`);
  console.log("");
}

// Sweeps already made across two currencies: the shop's debit row and the
// owner's credit row share a transactionId.
const sweepRows = await LedgerEntry.find({ source: "shop_sweep" }, "transactionId userId entryType amount currency createdAt").lean();
const byTx = new Map();
for (const r of sweepRows) {
  const k = String(r.transactionId);
  if (!byTx.has(k)) byTx.set(k, []);
  byTx.get(k).push(r);
}
const across = new Map();
const accountCurrency = new Map();
const userById = new Map();
for (const u of await User.find({ _id: { $in: [...new Set(sweepRows.map((r) => String(r.userId)))] } }, "countryIso mobileNumber").lean()) userById.set(String(u._id), u);
for (const rows of byTx.values()) {
  // One sweep writes a debit (shop) and a credit (owner); pair them in order.
  const sorted = rows.slice().sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt));
  const debits = sorted.filter((r) => r.entryType === "debit");
  const credits = sorted.filter((r) => r.entryType === "credit");
  for (let i = 0; i < Math.min(debits.length, credits.length); i += 1) {
    const debit = debits[i];
    const credit = credits[i];
    for (const id of [String(debit.userId), String(credit.userId)]) {
      if (!accountCurrency.has(id) && userById.get(id)) accountCurrency.set(id, (await currencyOf(userById.get(id))).currency);
    }
    const from = accountCurrency.get(String(debit.userId));
    const to = accountCurrency.get(String(credit.userId));
    if (!from || !to || from === to) continue;
    const key = `${from} -> ${to}`;
    const a = across.get(key) || { count: 0, amount: 0 };
    a.count += 1; a.amount = round2(a.amount + Number(debit.amount || 0));
    across.set(key, a);
  }
}
if (across.size) {
  console.log("Sweeps already made across two currencies (each moved the number unconverted):");
  for (const [k, a] of across) console.log(`  ${k}: ${a.count} sweep(s), ${a.amount} in the shop's currency`);
  console.log("");
} else {
  console.log("No sweeps found across two currencies.\n");
}

if (EXECUTE && safe.length) {
  let changed = 0;
  for (const r of safe) {
    const res = await User.updateOne({ _id: r._id, shopOwnerId: { $ne: null }, balance: { $lte: 0.004, $gte: -0.004 } }, { $set: { countryIso: r.ownerCountry } });
    changed += res.modifiedCount || 0;
  }
  console.log(`Changed ${changed} shop(s) to their owner's country.`);
} else if (safe.length) {
  console.log("Nothing changed. Run again with --execute to fix the shops that hold nothing.");
}

await mongoose.disconnect();
