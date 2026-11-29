// tests/creator-page-and-inventory.test.mjs
//
// A CREATOR NAME THAT RESOLVES TO A SCREEN.
//
// 0085 built the lookup — GET /api/creator/resolve/:handle — and
// resolveCreatorHandle in the API client to call it. Then nothing called
// resolveCreatorHandle. The founder typed his own creator name into Pay &
// Services on his phone and got "No matches", because the only thing that
// search had ever searched was TOP_BUSINESSES: a hardcoded list of
// placeholder brands in backend/data/mockData.js that cannot be paid.
//
// So a creator could be created, could be named, could be shown a profile
// screen — and could not be found by anybody, from any country, including
// themselves. The identity existed and the address went nowhere.
//
// These tests pin the wire shut, and pin the three rules the screen behind
// it obeys.
import test from "node:test";
import assert from "node:assert/strict";
import { readSource } from "./harness.mjs";

const page = () => readSource("frontend/features/creator/CreatorPage.jsx");
const dash = () => readSource("frontend/screens/Dashboard/Dashboard.jsx");
const api = () => readSource("backend/services/api/gloobalApi.js");
const server = () => readSource("server/server.js");

test("the search bar actually calls the lookup", () => {
  const src = dash();
  assert.match(src, /GloobalApi\.resolveCreatorHandle\(handle\)/,
    "Pay & Services must look the typed name up on the server, not only filter TOP_BUSINESSES");
  // Debounced and sequence-guarded, or a slow answer for a half-typed name
  // lands after the full one and overwrites it.
  assert.match(src, /creatorLookupSeq/, "the lookup needs a sequence guard against out-of-order answers");
  assert.match(src, /setTimeout\(async \(\) => \{/, "the lookup is debounced rather than fired per keystroke");
});

test("the name is matched WHOLE, never by prefix", () => {
  const src = dash();
  // The founder's rule, and the safe one. A prefix search publishes a
  // browsable directory of every creator and seats a lookalike registered
  // an hour ago next to the real one. The handle is built from both boxes
  // and sent entire.
  assert.match(src, /const handle = last \? `\$\{first\}\.\$\{last\}` : first;/,
    "the two boxes must be joined into one exact handle");
  assert.ok(!/startsWith|\^\s*\+\s*first|regex.*first/i.test(src.slice(src.indexOf("creatorLookupSeq"), src.indexOf("creatorLookupSeq") + 1500)),
    "the lookup must not do prefix matching");
});

test("a failed lookup is not an answer about whether the creator exists", () => {
  const src = dash();
  const block = src.slice(src.indexOf("const timer = setTimeout"), src.indexOf("}, 400);"));
  assert.match(block, /catch \(e\) \{/, "a network failure must be caught");
  // Offline is not "no such creator". The empty state says how to search,
  // it does not assert the name is free.
  assert.match(src, /A creator is found by their exact name\./,
    "the empty state must explain exact matching rather than claim nothing exists");
});

test("the creator row is told from a placeholder brand by what is true of it", () => {
  const src = dash();
  // No "verified" badge — a badge would have to mean something nobody has
  // defined. A real creator carries a handle; a placeholder carries a
  // category. The row shows what each one is.
  assert.match(src, /\{creatorDisplayName\(creatorHit\)\}/, "the row leads with the readable name");
  // It USED to carry the handle under that name, which turned out to be
  // the same word again — creatorDisplayName is the handle's two parts as
  // typed. What tells the two apart is structural and still here: a real
  // creator is their own accent-bordered card ABOVE the list, with their
  // own mark; a placeholder brand is a plain row inside it.
  assert.doesNotMatch(src, /\}\}>\{creatorHit\.handle\}<\/span>/,
    "the creator row prints the brand name and then prints it again");
  const card = src.slice(src.indexOf("const creatorResult"), src.indexOf("const creatorResult") + 1600);
  assert.match(card, /border: `1\.5px solid \$\{T\.accent\}`/,
    "the creator result is no longer set apart from the plain business rows");
  assert.match(card, /<BusinessMark name=\{creatorHit\.handle \|\| ""\}/,
    "and it carries their own mark rather than a category chip");
  assert.ok(!/verified/i.test(src.slice(src.indexOf("const creatorResult"), src.indexOf("const creatorResult") + 1600)),
    "no verified badge");
});

test("the name shown is not the address typed", () => {
  const setup = readSource("frontend/features/creator/CreatorSetupScreen.jsx");
  assert.match(setup, /function creatorDisplayName\(creator, fallbackGloobalId\)/,
    "a display name, distinct from the handle");
  // The RAW parts, not the normalised handle: normalising lower-cases for
  // uniqueness, and a creator's own name is not the place to correct their
  // capitalisation.
  const fn = setup.slice(setup.indexOf("function creatorDisplayName"));
  assert.match(fn.slice(0, 600), /handleFirst/, "built from the parts as typed");
  assert.match(fn.slice(0, 600), /handleLast/);
  assert.match(page(), /const name = creatorDisplayName\(creator\);/,
    "the page shows the display name; the dotted handle lives behind the eye");
});

test("the basket is a calculator and nothing on this page moves money", () => {
  const src = page();
  assert.match(src, /function creatorBasketTotal/);
  // Pay hands off. It must not call a payment route itself — a creator page
  // growing its own way to move money is a second payment path to audit.
  assert.ok(!/GloobalApi\.(send|pay|transfer)/i.test(src),
    "the creator page must not call a payment route; it hands the total to Send");
  assert.match(src, /onPay && onPay\(\{/, "Pay is a handoff");
  assert.match(readSource("frontend/App.jsx"), /setSendPrefillReceiver\(\{[\s\S]{0,700}?prefillAmount/,
    "the handoff fills the Send screen's receiver and amount");
});

test("prices are the creator's own money, never converted on the page", () => {
  const src = page();
  assert.match(src, /<GeuFigure[^>]*amount=\{item\.price\}/, "a price carries both its names");
  assert.ok(!/convert\(|fxRate|exchangeRate/i.test(src),
    "no conversion here — Send does it against a recorded rate");
});

test("the Buying tab is the owner's alone", () => {
  const src = page();
  // Items a creator sells are public; who supplies them is not. Published,
  // it hands a competitor the supply chain.
  assert.match(src, /\{isOwner && tab === "Buying"/, "the Buying tab renders only for the owner");
  const srv = server();
  for (const route of ["/suppliers", "/purchases"]) {
    const at = srv.indexOf(`'/api/creator/:symbolId${route}'`);
    assert.ok(at > 0, `${route} route must exist`);
    const block = srv.slice(at, at + 400);
    assert.match(block, /requireSelf\('symbolId'\)/,
      `${route} must be owner-only on the server, not merely hidden in the UI`);
  }
});

test("the public list route is public and the write route is not", () => {
  const srv = server();
  const read = srv.indexOf("app.get('/api/creator/:symbolId/items'");
  const write = srv.indexOf("app.put(\n  '/api/creator/:symbolId/items'");
  assert.ok(read > 0 && write > 0, "both item routes must exist");
  assert.ok(!/requireSelf/.test(srv.slice(read, read + 260)), "anybody may read a price list");
  assert.match(srv.slice(write, write + 400), /requireSelf\('symbolId'\)/, "only the owner may write it");
});

test("a price's currency comes from the account, never from the request", () => {
  const srv = server();
  const at = srv.indexOf("app.put(\n  '/api/creator/:symbolId/items'");
  const block = srv.slice(at, at + 3400);
  // From the account's COUNTRY. This used to read owner.currency, a field
  // the User model does not have, so every list was stamped USD (0143).
  assert.match(block, /const owner = await User\.findOne\(\{ symbolId \}\)\.select\('_id countryIso mobileNumber'\)/,
    "the currency is read from the account");
  assert.match(block, /const currency = await resolveOwnCurrency\(owner\);/);
  // A price is a claim about money; the client does not get to say which.
  assert.ok(!/raw\.currency|body\.currency/.test(block),
    "the request must not be able to name the currency a price is in");
});

test("an item photo is validated like every other picture in this codebase", () => {
  const srv = server();
  const at = srv.indexOf("app.put(\n  '/api/creator/:symbolId/items'");
  // Several per item now, and EVERY one of them through the validator —
  // not just the first. A list where only the cover is checked is a list
  // with an unchecked upload behind it.
  assert.match(srv.slice(at, at + 6400), /validateProfilePhoto\(candidate\)/,
    "item photos go through the same validator — JPEG/PNG only, magic bytes, 200KB, no SVG");
  assert.match(srv.slice(at, at + 6400), /for \(const candidate of sent\)/,
    "the validator runs over every photo sent, not only the cover");
});

test("the repeat-payer count cannot be typed", () => {
  const srv = server();
  const fn = srv.slice(srv.indexOf("async function creatorRepeatPayers"));
  // It replaced a pin count, which is a tap, which its own subject can run
  // up from throwaway accounts — shown where a reader takes it as standing.
  assert.match(fn.slice(0, 900), /status: 'success'/, "only settled payments count");
  assert.match(fn.slice(0, 900), /\$gte: 2/, "a payer counts once they have come back");
  assert.match(fn.slice(0, 900), /\$group: \{ _id: '\$fromUserId'/, "distinct people, not total payments");
  // And it is decoration on a page whose job is payment.
  assert.match(fn.slice(0, 1400), /return 0;/, "a failed count must not take the page down");
  assert.match(page(), /Number\(creator\.repeatPayers\) >= 10/,
    "hidden below ten, or it reads as a verdict on a creator who started last week");
});

test("a purchase line is written after the money moved, never before", () => {
  const srv = server();
  const at = srv.indexOf("app.post(\n  '/api/creator/:symbolId/purchases'");
  assert.ok(at > 0);
  const block = srv.slice(at, at + 2400);
  assert.match(block, /requireSelf\('symbolId'\)/, "only the buyer writes their own book");
  // Copied, not referenced: a supplier who renames an item later must not
  // rewrite what this merchant's books say they bought.
  assert.match(block, /title: title\.slice\(0, 80\)/);
  assert.match(api(), /Written AFTER the payment succeeds, never before/);
});

test("the creator page keeps the map button, as a tab clear of the steppers (0231)", () => {
  // The old 52px disc landed on an item's stepper, so the page hid it. The
  // edge tab sits in the margin; your own shop tells the map where you are.
  assert.ok(!/gloobal:blockingOverlay/.test(page()), "the page no longer hides the map");
  assert.match(page(), /useAppMapHere\(isOwner && !preview \? "myshop" : null\)/);
});

test("the three corner controls are one component, so they cannot drift", () => {
  const src = page();
  // Back was a 40px circle; the flag and the scanner were hand-rolled 34px
  // rounded squares next to it. Three sizes and two shapes on one row is
  // what "logo icon and name are not aligned" was looking at. Sharing
  // NavIconButton makes alignment structural rather than a number somebody
  // has to keep matching by hand.
  // Since: the flag is NavFlagBadge (the app's flag picture filling the
  // same 40px circle) and the scanner is NavScanButton — both built on the
  // shared circle in navButtons.jsx, so they still cannot drift.
  assert.match(src, /<NavFlagBadge\s+flag=\{creatorFlag\(creator\)\}\s+label=\{`\$\{creatorCountryName\(creator\)\}/,
    "the flag uses the shared nav badge");
  assert.match(src, /<NavScanButton label="Scan a GLOOBAL code"/,
    "and the scanner the shared scan button");
  assert.ok(!/width: 34, height: 34/.test(src), "no hand-rolled corner control sizes remain");
});

test("the flag is derived from the ISO code the server actually sends", () => {
  const src = page();
  // publicCreator carries countryIso and has never carried `flag`. The
  // header asked for creator.flag, got undefined and rendered nothing — so
  // the flag was missing from the built screen while the code that drew it
  // read as correct.
  assert.match(src, /function creatorFlag\(creator\)/);
  assert.match(src, /COUNTRY_BY_ISO\[iso\]/, "the flag comes from the country table");
  assert.ok(!/creator\.flag \?/.test(src), "nothing may read a flag field the server does not send");
  assert.match(server(), /countryIso: user\.countryIso \|\| '',/,
    "and the server must send the ISO code on a public creator");
});

test("every row's control occupies the same width", () => {
  // A bare "+" is 28px and a stepper is 68px. Left to size themselves, a
  // list where one item is in the basket and the next is not puts their
  // right edges 40px apart.
  assert.match(page(), /width: 86, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "flex-end"/,
    "the control column is a fixed width with its contents pushed right");
});

test("no native browser dialog asks for a creator's name", () => {
  // ── WHAT THIS REPLACED ───────────────────────────────────────────────
  //
  // Adding a supplier called window.prompt("Supplier's creator name"). A
  // native dialog ignores the app's type and colours, puts
  // "gloobalv3.netlify.app says" above the question, cannot show whether
  // the name resolves to anybody, cannot show their mark, and on a name
  // typed one character wrong fails only after the fact. It was a
  // shortcut, and the fix is not a nicer prompt — it is the search that
  // already exists in the one other place a creator's name is typed.
  assert.ok(!/window\.prompt/.test(dash()), "a prompt must not ask for a creator's name");
  assert.match(dash(), /<CreatorFinder\s/, "the supplier sheet uses the finder");
  assert.match(dash(), /onAddSupplier=\{\(\) => setShowSupplierFinder\(true\)\}/);
});

test("the finder searches the way the other search does", () => {
  const src = readSource("frontend/features/creator/CreatorFinder.jsx");
  // Two boxes shaped like the name itself. A single box makes somebody
  // type the dot, and a dot in the wrong half is the one thing
  // buildCreatorHandle refuses outright.
  assert.match(src, /placeholder="Shop name"/);
  assert.match(src, /placeholder="second word"/);
  assert.match(src, /last\.trim\(\) \? `\$\{typed\}\.\$\{last\.trim\(\)\}` : typed/,
    "exact name, built from both boxes");
  // Same guards as Pay & Services: debounced, and ordered.
  assert.match(src, /CREATOR_FINDER_DEBOUNCE_MS/);
  assert.match(src, /if \(seq\.current !== mine\) return;/,
    "a slow answer for half a name must not overwrite a fast one for the whole name");
  // And a lookup that could not run is not a creator who does not exist.
  assert.match(src, /catch \(e\) \{/);
  assert.match(src, /A creator is found by their exact name\./);
});

test("the finder shows who it found before anything is added", () => {
  const src = readSource("frontend/features/creator/CreatorFinder.jsx");
  // The whole point over a prompt: you see the shop before you add it —
  // their mark, their name, how many things are on their list — and the
  // button names them, so adding the wrong one takes a deliberate
  // misreading rather than a typo.
  assert.match(src, /creatorDisplayName\(found\)/);
  assert.doesNotMatch(src, /\}\}>\{found\.handle\}<\/span>/,
    "the finder prints the shop's name and then prints it again");
  assert.match(src, /things on their list/,
    "the one line about this shop that its name does not already say");
  assert.match(src, /\$\{actionLabel\} \$\{creatorDisplayName\(found\)\}/);
  // And you cannot add yourself as your own supplier.
  assert.match(src, /const isSelf = Boolean\(found && excludeSymbolId && found\.symbolId === excludeSymbolId\)/);
});

test("the owner has a door into their own page", () => {
  // Without one the inventory existed on the server and nowhere a creator
  // could reach it — which is exactly what the founder reported.
  // The door is the digital address row now: the handle, as a button,
  // opening the page it addresses. It replaced a separate "Your page and
  // what you sell" card rather than joining it — two rows for an address
  // and the place it addresses is two doors to one room.
  assert.match(readSource("frontend/features/creator/CreatorSetupScreen.jsx"),
    /aria-label=\{`Open your page, \$\{handle\}`\}/,
    "the creator profile panel no longer opens the page at all");
  assert.match(dash(), /onOpenPage=\{async \(\) => \{/, "and the dashboard wires it");
});

// 0226: a supplier is shown by its shop NAME — the two words its owner
// typed — on the Buying tab, in "What I bought", and in Sales & purchases'
// Bought tab; never the dotted address, never a twelve-symbol ID.
test("suppliers are named by their shop name, not their address or ID", () => {
  const page = readSource("frontend/features/creator/CreatorPage.jsx");
  const ledger = readSource("frontend/features/creator/CreatorLedger.jsx");
  const server = readSource("server/server.js");
  assert.match(page, /function supplierShownName\(name, handle\)/);
  assert.ok(!/\{s\.handle \|\| s\.symbolId\}/.test(page), "the Buying row no longer prints the address or ID");
  assert.ok(!/p\.supplierHandle \|\| p\.supplierSymbolId/.test(page), "What I bought no longer prints the address or ID");
  assert.match(page, /supplierShownName\(p\.supplierName, p\.supplierHandle\)/);
  assert.match(ledger, /supplierShownName\(row\.supplierName, row\.supplierHandle\)/);
  assert.match(ledger, /row\.paidAt \|\| row\.createdAt/);
  assert.match(server, /function shopNameOf\(u\)/);
  assert.match(server, /supplierName: \(sellerName\[r\.supplierSymbolId\]/);
});
