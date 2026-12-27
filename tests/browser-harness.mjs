// tests/browser-harness.mjs
//
// The rig the browser tests run on: build the real bundle, serve it over
// http, put a controllable fake of the Gloobal API behind it, and hand back
// a page that is already signed in.
//
// Why http rather than the file:// that render.test.mjs uses. That suite
// only asks "did the app boot", and file:// is enough for that. Everything
// here needs an ORIGIN: localStorage is partitioned by it (the session blob
// and the permission flags live there), and Playwright grants permissions
// per origin — `grantPermissions(["geolocation"], { origin })` has nothing
// to attach to when the origin is the literal string "null". So this serves
// the built page from a throwaway localhost server instead.
//
// Why the API is faked. These tests assert what a person SEES, and the
// number on the screen is only meaningful next to the number the server
// said. A fake lets the test state both halves and compare them, and lets
// a corridor be chosen rather than waited for. The real server keeps its
// own exhaustive coverage in server/tests — this is not a substitute for
// it, and never asserts arithmetic the server owns. It also means no test
// run writes a row to the production database, which running these against
// https://gloobal-pay.onrender.com would.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { ROOT } from "./harness.mjs";

const PREVIEW = path.join(ROOT, "gloobal-essentials-preview");

// The Hooman Score rules the real routes apply — loaded, not copied, so the
// fake below scores answers exactly as server.js does.
const serverRequire = createRequire(path.join(ROOT, "server", "package.json"));
const HOOMAN = serverRequire("./lib/hoomanScore.js");
const HOOMAN_BANK = serverRequire("./data/hoomanQuestionBank.json");

// The coin row's shaper, loaded rather than copied, for the same reason the
// Hooman rules above are: a fake that shapes a Gloobal Coin movement BY HAND
// proves only that the test and the fake agree. These are the two functions
// the real /api/transactions projections call on every coin row, so a browser
// test fed through them is looking at the shape the server actually sends —
// including the detail that matters most here, which is that a buy's
// direction comes from `type` and not from fromUserId.
const COIN_ROW = serverRequire("./lib/coinHistoryRow.js");

// Re-exported so the suites can read repo files (netlify.toml) without
// importing two harnesses.
export const ROOT_DIR = ROOT;
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM_PATH || "";

// The base the bundle talks to when VITE_API_URL is unset, which is the
// case for an esbuild bundle built outside Vite. Every route below is
// registered against it.
export const API_ORIGIN = "https://gloobal-pay.onrender.com";

let built = null;

// Build once per process. Six suites each re-running esbuild and
// build_app.mjs would triple the runtime for an identical artifact.
export async function buildOnce() {
  if (built) return built;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gloobal-browser-"));
  execFileSync(process.execPath, [path.join(ROOT, "build_app.mjs")], { cwd: ROOT });

  // The entry file's name carries this process's pid.
  //
  // `node --test` runs one PROCESS PER TEST FILE and runs several of them
  // at once. Every one of those processes called buildOnce, and every one
  // wrote, built from, and then deleted the SAME path — so on a machine
  // with enough cores to overlap two of them, process A's `finally` block
  // deleted the file process B was about to build from, and B failed with
  // `Could not resolve ".../__browser_entry.jsx"`.
  //
  // It reads as a build error in the suite that happened to lose the race,
  // which is why it looked like a different bug every time it appeared and
  // like no bug at all on a machine that never overlapped them. A unique
  // name per process removes the shared resource rather than trying to
  // sequence access to it.
  const entry = path.join(PREVIEW, "src", `__browser_entry.${process.pid}.jsx`);

  // A process killed between writing the entry and its `finally` leaves one
  // of these behind, in a source directory, where it would eventually get
  // committed. Sweeping them here rather than at exit means the cleanup
  // also runs after the crash that caused the litter.
  //
  // AGE-GATED, and that gate is the whole point: the sibling processes
  // running the other test files have entry files of their own sitting in
  // this directory right now, and an unconditional sweep would delete the
  // file another process is mid-build on — which is precisely the race
  // this pid-naming was introduced to remove. Ten minutes is far longer
  // than the window between writing an entry and building from it, and far
  // shorter than the gap to the next test run.
  const STALE_MS = 10 * 60 * 1000;
  for (const name of fs.readdirSync(path.join(PREVIEW, "src"))) {
    if (!/^__browser_entry\..*\.jsx$/.test(name)) continue;
    const stale = path.join(PREVIEW, "src", name);
    try {
      if (Date.now() - fs.statSync(stale).mtimeMs > STALE_MS) fs.rmSync(stale, { force: true });
    } catch { /* another process cleaned it up first; nothing to do */ }
  }
  fs.writeFileSync(
    entry,
    `import React from "react";
     import ReactDOM from "react-dom/client";
     import GloobalArtifactRoot from "./GloobalApp.jsx";
     ReactDOM.createRoot(document.getElementById("root")).render(<GloobalArtifactRoot />);`
  );
  try {
    const esbuildEntry = createRequire(path.join(PREVIEW, "package.json")).resolve("esbuild");
    const esbuild = (await import(pathToFileURL(esbuildEntry).href)).default;
    esbuild.buildSync({
      entryPoints: [entry],
      bundle: true,
      jsx: "automatic",
      outfile: path.join(tmp, "app.js"),
      absWorkingDir: PREVIEW,
      define: { "process.env.NODE_ENV": '"development"' }
    });
  } finally {
    fs.rmSync(entry, { force: true });
  }

  // No StrictMode here, unlike render.test.mjs. StrictMode double-invokes
  // effects in development, which for this app means every mount-time fetch
  // fires twice — harmless for "did it boot", but it doubles the request
  // log these tests assert on.
  fs.writeFileSync(
    path.join(tmp, "index.html"),
    '<!doctype html><html><head><meta charset="utf-8"><title>Gloobal</title></head>' +
      '<body style="margin:0"><div id="root"></div><script src="/app.js"></script></body></html>'
  );

  // The app's own static files (gloobal-essentials-preview/public) are
  // served too. The tab icon is one of them — GloobalLogoFavicon points
  // <link rel="icon"> at /icons/logo/<colour>-32.png, and with only the
  // bundle served that fetch was a 404 on OUR origin, which "the app
  // starts clean" rightly counts as a fault. It was a fault in this server,
  // not in the app.
  const PUBLIC = path.join(PREVIEW, "public");
  const TYPES = { ".js": "text/javascript", ".html": "text/html; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };
  const server = http.createServer((req, res) => {
    const file = req.url === "/" || req.url.startsWith("/?") ? "index.html" : req.url.replace(/^\//, "").split("?")[0];
    let full = path.join(tmp, file);
    if (!full.startsWith(tmp) || !fs.existsSync(full)) {
      const pub = path.join(PUBLIC, file);
      full = pub.startsWith(PUBLIC) && fs.existsSync(pub) && fs.statSync(pub).isFile() ? pub : "";
    }
    if (!full) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(fs.readFileSync(full));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const { chromium } = await import("playwright");
  let browser;
  try {
    browser = await chromium.launch(CHROMIUM ? { executablePath: CHROMIUM } : {});
  } catch (err) {
    throw new Error(
      "Could not launch Chromium. On a fresh checkout run:  npx playwright install chromium. " +
        "Original error: " + (err && err.message)
    );
  }

  built = { tmp, server, origin, browser };
  return built;
}

export async function teardown() {
  if (!built) return;
  await built.browser.close();
  await new Promise((resolve) => built.server.close(resolve));
  fs.rmSync(built.tmp, { recursive: true, force: true });
  built = null;
}

// ---------------------------------------------------------------------------
// The fake backend
// ---------------------------------------------------------------------------

// Two accounts in different currencies, so nothing can pass by assuming
// India. Balances differ enough that one showing where the other belongs is
// unmissable.
export const ACCOUNTS = {
  india: {
    symbolId: "−−−−−−−−−−−−",
    fullName: "Asha Raman",
    mobileNumber: "919000000001",
    country: "IN",
    countryIso: "IN",
    currency: "INR",
    balance: 10000,
    pin: "123456"
  },
  japan: {
    symbolId: "○○○○○○○○○○○○",
    fullName: "Kenji Sato",
    mobileNumber: "819000000002",
    country: "JP",
    countryIso: "JP",
    currency: "JPY",
    balance: 750000,
    pin: "432156"
  },
  britain: {
    symbolId: "■■■■■■■■■■■■",
    fullName: "Tom Whitfield",
    mobileNumber: "449000000003",
    country: "GB",
    countryIso: "GB",
    currency: "GBP",
    balance: 4200,
    pin: "111222"
  },
  // A second Indian account, so a same-currency payment can be walked
  // without any FX in the way. That matters for the founder's "sent 5000,
  // received 1000" report: with sender and receiver both in INR the
  // conversion is exactly 1, so any discrepancy has nowhere to hide.
  india2: {
    symbolId: "++++++++++++",
    fullName: "Ravi Menon",
    mobileNumber: "919000000005",
    country: "IN",
    countryIso: "IN",
    currency: "INR",
    balance: 2500,
    pin: "345678"
  },
  america: {
    symbolId: "●●●●●●●●●●●●",
    fullName: "Dana Brooks",
    mobileNumber: "19000000006",
    country: "US",
    countryIso: "US",
    currency: "USD",
    balance: 900,
    pin: "456789"
  },
  // Balance headroom for the ceiling tests: the cap is 5,000,000 of the
  // sender's own currency, so proving it needs an account that could
  // otherwise afford the payment.
  treasury: {
    symbolId: "□□□□□□□□□□□□",
    fullName: "Meera Iyer",
    mobileNumber: "919000000007",
    country: "IN",
    countryIso: "IN",
    currency: "INR",
    balance: 20000000,
    pin: "567890"
  },
  // (21 Dec 2026) A reviewer reported INR-to-PHP not working, so the
  // corridor is walked like the others.
  philippines: {
    symbolId: "============",
    fullName: "Maria Santos",
    mobileNumber: "639170000008",
    country: "PH",
    countryIso: "PH",
    currency: "PHP",
    balance: 30000,
    pin: "246813"
  },
  mexico: {
    symbolId: "××××××××××××",
    fullName: "Lucia Ortiz",
    mobileNumber: "529000000004",
    country: "MX",
    countryIso: "MX",
    currency: "MXN",
    balance: 25000,
    pin: "222333"
  }
};

// Deliberately round, made-up rates. The point of a test rate is that the
// expected number can be written down, not that it matches a market.
const RATE = {
  // Around the real corridor, and the one the founder's worked example uses:
  // 5,000 INR should land as roughly 52-54 USD.
  "INR:USD": 1 / 95,
  "USD:INR": 95,
  "USD:JPY": 155,
  "JPY:USD": 1 / 155,
  "GBP:USD": 1.27,
  "USD:GBP": 1 / 1.27,
  "MXN:USD": 0.05,
  "USD:MXN": 20,
  "INR:JPY": 1.8,
  "JPY:INR": 0.5556,
  "INR:GBP": 0.0095,
  "GBP:INR": 105.26,
  "INR:MXN": 0.2,
  "MXN:INR": 5,
  "GBP:JPY": 189.5,
  "JPY:GBP": 0.00528,
  "MXN:JPY": 9,
  "JPY:MXN": 0.1111,
  "GBP:MXN": 22,
  "MXN:GBP": 0.0455,
  "INR:PHP": 0.66,
  "PHP:INR": 1.515,
  "INR:INR": 1
};

// The sixteen zero-decimal currencies matter here for one reason: a UI that
// prints ¥1,234.00 has misunderstood the money it is showing.
const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "XAF", "XOF", "XPF", "BIF", "DJF", "GNF", "KMF", "MGA", "PYG", "RWF", "UGX", "VUV"]);

export function fxRate(from, to) {
  if (from === to) return 1;
  const rate = RATE[`${from}:${to}`];
  if (!rate) throw new Error(`test fixture has no rate for ${from} -> ${to}`);
  return rate;
}

export function convert(amount, from, to) {
  const raw = amount * fxRate(from, to);
  return ZERO_DECIMAL.has(to) ? Math.round(raw) : Number(raw.toFixed(2));
}

// Install the fake API on a context. Returns a log every test can read:
// what the app actually asked the server, in order, with bodies.
export async function installApi(context, options = {}) {
  const accounts = options.accounts || ACCOUNTS;
  const calls = [];
  // `ledger` is every payment this fake has accepted, in the shape the real
  // server stores one: both parties snapshotted at the time, the two sides of
  // the corridor kept apart, and the Creator Share recorded alongside. The
  // history routes below project it per viewer, exactly as server.js does.
  //
  // It used to be absent entirely — both history routes answered with an empty
  // array — which meant no browser test could reach "reopen this payment from
  // history", or "log in as the payee and look at what arrived". Those are the
  // two places the receipt's counterparty identity was actually being lost, so
  // the gap in the fake was also the gap in the coverage.
  //
  // `photos` is the server's ProfilePhoto collection: symbolId → data URL.
  // Seeded from `options.photos` ({ [symbolId]: dataUrl }).
  //
  // `notifications` is the Notification collection: every row carries the
  // `userSymbolId` it belongs to plus the public N shape the routes return
  // ({ id, type, title, message, readAt, createdAt, metadata }). The send
  // route below writes one per party; `options.notifications` seeds rows in
  // the same shape (id/createdAt/readAt/type are filled in when omitted).
  // `hooman` is the HoomanAnswer + HoomanProfile collections, per symbolId:
  // { consented, answers: [{ ...record, createdAt }] }. Seed with
  // `options.hooman` in the same shape (answers may omit createdAt).
  const state = { balances: {}, failNextSend: null, ledger: [], photos: {}, notifications: [], hooman: {}, categories: [], tags: [] };
  // Payments that already happened, on chosen dates (`options.ledger`): each
  // { from, to, amount, createdAt } between two ACCOUNTS, same currency.
  for (const [i, r] of (options.ledger || []).entries()) {
    const party = (a) => ({ symbolId: a.symbolId, fullName: a.fullName, countryIso: a.countryIso, currency: a.currency });
    state.ledger.push({
      id: `seed-${i + 1}`, referenceId: `SEED${i + 1}`, sender: party(r.from), receiver: party(r.to),
      sourceAmount: r.amount, sourceCurrency: r.from.currency, destinationAmount: r.amount, destinationCurrency: r.to.currency,
      rate: 1, cashbackRate: 0, cashback: 0, cashbackCredit: 0, shareReferenceId: null,
      receiptCode: `SEEDCODE${String(i + 1).padStart(2, "0")}`, shareReceiptCode: null, note: "",
      createdAt: new Date(r.createdAt).toISOString()
    });
  }
  // My Choices. Seeded per test through `options.categories`; left empty,
  // the routes still answer and the grid renders its own empty state —
  // which is the behaviour a brand-new account gets before the server has
  // seeded its starting set, so it is worth being reachable.
  //
  // `totals` is the shape the real aggregation returns: an array of
  // per-CURRENCY buckets, never one number. A fake that collapsed it to a
  // scalar would let a client that sums across currencies pass here and
  // fail against the real server, which is the specific bug these buckets
  // exist to make impossible.
  for (const [at, seed] of (options.categories || []).entries()) {
    state.categories.push({
      id: seed.id || `cat-${at + 1}`,
      name: seed.name,
      kind: seed.kind || "expense",
      // Mirrors publicCategory. Left out once already for barColor, and
      // the probe that followed measured the harness instead of the app.
      side: seed.side || "personal",
      icon: seed.icon || "●",
      iconStyle: seed.iconStyle || "emoji",
      shape: seed.shape || "rounded",
      color: seed.color || "#FBD0DC",
      // Mirrors publicCategory: empty means "never chosen", which the
      // client renders as the accent. Dropping the field here instead
      // made every tile in a shape-and-colour probe come back violet,
      // and the probe was measuring the fake rather than the app.
      barColor: seed.barColor || "",
      monthlyBudget: Number(seed.monthlyBudget) || 0,
      budgetCurrency: seed.budgetCurrency || "",
      favorite: Boolean(seed.favorite),
      photo: seed.photo || null,
      archived: Boolean(seed.archived),
      // Mirrors publicCategory. 'essentials' on the one every account has
      // and empty on everything else — the client reads it to withhold
      // the retire control, so a fake that dropped it would let a test
      // pass against a build that offers Delete on an undeletable row.
      systemKey: seed.systemKey || "",
      sortIndex: Number(seed.sortIndex) || at,
      createdAt: seed.createdAt || new Date().toISOString(),
      totals: Array.isArray(seed.totals) ? seed.totals : []
    });
  }
  for (const seed of options.categoryTags || []) {
    state.tags.push({
      referenceId: seed.referenceId,
      categoryId: String(seed.categoryId),
      categoryName: seed.categoryName || ""
    });
  }
  for (const [symbolId, seed] of Object.entries(options.hooman || {})) {
    state.hooman[symbolId] = {
      consented: Boolean(seed.consented),
      answers: (seed.answers || []).map((a) => ({ source: "score", correct: null, ...a, createdAt: a.createdAt || new Date().toISOString() }))
    };
  }
  for (const account of Object.values(accounts)) state.balances[account.symbolId] = account.balance;
  Object.assign(state.photos, options.photos || {});
  for (const seed of options.notifications || []) {
    state.notifications.push({
      type: "payment",
      readAt: null,
      metadata: {},
      ...seed,
      id: seed.id || `ntf-${state.notifications.length + 1}`,
      createdAt: seed.createdAt || new Date(Date.now() - (state.notifications.length + 1) * 60000).toISOString()
    });
  }

  const byId = (id) => Object.values(accounts).find((a) => a.symbolId === id);
  const byIdentifier = (id) =>
    Object.values(accounts).find((a) => a.symbolId === id || a.mobileNumber === id);

  // Who is calling, from the bearer token /api/login minted below
  // (`test-token-<mobileNumber>`). The real server's requireAuth does the
  // same job with an HMAC; the routes that are scoped to "the signed-in
  // account" — photos and notifications — read the caller from here and
  // never from anything in the path or body.
  const callerOf = (request) => {
    const header = request.headers()["authorization"] || "";
    const match = header.match(/^Bearer test-token-(.+)$/);
    return match ? Object.values(accounts).find((a) => a.mobileNumber === match[1]) || null : null;
  };

  // The public N shape: `userSymbolId` is storage, not payload.
  const publicNotification = ({ userSymbolId, ...n }) => n;
  const notificationsOf = (account) =>
    state.notifications
      .filter((n) => n.userSymbolId === account.symbolId)
      // Reversed first so rows written in the same millisecond still come
      // back newest first: the sort is stable.
      .reverse()
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const unreadCountOf = (account) => notificationsOf(account).filter((n) => !n.readAt).length;
  // An account keeps its last five (NOTIFICATION_KEEP in server.js, pruned
  // there after every write). The fake prunes too, or a test could describe an
  // inbox six deep that the real server would never serve.
  const NOTIF_KEEP = 5;
  const pruneNotifications = (userSymbolId) => {
    const mine = state.notifications
      .filter((n) => n.userSymbolId === userSymbolId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    for (const row of mine.slice(NOTIF_KEEP)) {
      state.notifications.splice(state.notifications.indexOf(row), 1);
    }
  };

  // One row per (user, transactionId) — the unique partial index on the real
  // collection. A duplicate is a silent no-op, as E11000 is on the server.
  const addNotification = (userSymbolId, n) => {
    const transactionId = n.metadata && n.metadata.transactionId;
    if (
      transactionId &&
      state.notifications.some((x) => x.userSymbolId === userSymbolId && x.metadata && x.metadata.transactionId === transactionId)
    ) {
      return;
    }
    state.notifications.push({
      id: `ntf-${state.notifications.length + 1}`,
      userSymbolId,
      type: "payment",
      readAt: null,
      createdAt: new Date().toISOString(),
      ...n
    });
    pruneNotifications(userSymbolId);
  };

  // The photo validation PUT /api/profile/:symbolId/photo applies.
  const PHOTO_PATTERN = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;
  const checkPhoto = (photo) => {
    const match = typeof photo === "string" ? photo.match(PHOTO_PATTERN) : null;
    if (!match) return { status: 400, code: "invalid_photo", message: "That photo could not be read." };
    const bytes = Buffer.from(photo.slice(photo.indexOf(",") + 1), "base64");
    if (bytes.length > 200000) return { status: 413, code: "photo_too_large", message: "That photo is too large." };
    const magic =
      match[1] === "jpeg"
        ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    if (!magic) return { status: 400, code: "invalid_photo", message: "That photo could not be read." };
    return null;
  };

  // Update 84 — the hooman side's rate (null/undefined reads as cashbackRate).
  // Saved rates live in state, not on the account objects, because ACCOUNTS
  // is shared between tests.
  const savedRates = (account) => (state.shareRates || {})[account.symbolId] || {};
  const creatorRateOfAccount = (account) => savedRates(account).cashbackRate ?? account.cashbackRate ?? 0.01;
  const hoomanRateOfAccount = (account) => {
    const own = "hoomanShareRate" in savedRates(account) ? savedRates(account).hoomanShareRate : account.hoomanShareRate;
    return own === undefined || own === null ? creatorRateOfAccount(account) : own;
  };
  const publicUser = (account) => ({
    // 0253: how this account confirms payments. options.paymentCheck seeds
    // it; PATCH /api/profile/security changes it.
    securitySettings: { biometricLogin: true, appLock: false, paymentSound: true, paymentCheck: (state.paymentCheck || {})[account.symbolId] || options.paymentCheck || "pin" },
    symbolId: account.symbolId,
    fullName: account.fullName,
    mobileNumber: account.mobileNumber,
    country: account.country,
    countryIso: account.countryIso,
    currency: account.currency,
    balance: state.balances[account.symbolId],
    // The payee's OWN rate, as the real resolve route returns it. It was
    // hardcoded, so no test could describe a payee who shares nothing back —
    // and "shares nothing" is half of what the receipt's Reveal my share
    // button has to get right.
    cashbackRate: creatorRateOfAccount(account),
    // Update 84: each side's own Creator Share, as the real profile route
    // returns them. An account with no hoomanShareRate reads as its
    // cashbackRate on both sides — the real server's null rule.
    creatorShareRate: creatorRateOfAccount(account),
    hoomanShareRate: hoomanRateOfAccount(account),
    hoomanShareRateSet: account.hoomanShareRate != null || savedRates(account).hoomanShareRate != null,
    hoomanShareNotice: Boolean(account.hoomanShareNotice) && !(state.shareNoticeSeen || {})[account.symbolId],
    // The short handle the invite link uses instead of the Gloobal ID. The
    // real publicUserPayload mints one per account (ensureReferralCode in
    // server.js) and carries it on every response that carries a user, so a
    // fake that omitted it would leave the share sheet permanently on its
    // long-link fallback — and a browser test asserting the short link would
    // be asserting against a payload the real server never sends.
    //
    // Derived from the account rather than random, so a test can name the
    // code it expects. Ten characters of the same Crockford-style alphabet
    // the server uses: digits and capitals, no I L O U.
    referralCode: (account.referralCode || `REF${account.countryIso}`)
      .toUpperCase().replace(/[ILOU]/g, "X").padEnd(10, "7").slice(0, 10),
    createdAt: "2026-01-01T00:00:00.000Z"
  });

  await context.route(`${API_ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    let body = null;
    try {
      body = request.postData() ? JSON.parse(request.postData()) : null;
    } catch (e) {
      body = request.postData();
    }
    calls.push({ method: request.method(), path: pathname, query: url.search, body });

    const json = (status, payload) =>
      route.fulfill({
        status,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify(payload)
      });

    if (request.method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "*",
          "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS"
        }
      });
    }

    // --- auth ---
    // The new-phone code (server/lib/trustedDevice.js). options.newDeviceCode
    // turns the gate on: a phone (deviceId) the account has not used needs
    // the code "123456" before the PIN is looked at, as the real server does.
    if (pathname === "/api/login/device-code") {
      const account = byIdentifier(body && body.identifier);
      if (!account) return json(404, { message: "No account found." });
      state.deviceCodesSent = (state.deviceCodesSent || 0) + 1;
      return json(200, { sent: true, sentTo: "+\u2022\u2022\u2022\u2022\u2022\u2022\u2022" + String(account.mobileNumber).slice(-3) });
    }
    if (pathname === "/api/login") {
      const account = byIdentifier(body && (body.identifier || body.symbolId));
      if (options.newDeviceCode && account) {
        state.trustedDevices = state.trustedDevices || {};
        const known = (state.trustedDevices[account.symbolId] || []).includes(body && body.deviceId);
        const sentTo = "+\u2022\u2022\u2022\u2022\u2022\u2022\u2022" + String(account.mobileNumber).slice(-3);
        if (!known) {
          if (!body.deviceCode) return json(403, { code: "new_device", message: "This is a new phone for this GLOOBAL ID. Enter the code sent to your number.", sentTo });
          if (body.deviceCode !== "123456") return json(401, { code: "new_device_code_wrong", message: "That code is not right.", sentTo });
        }
        if (body.pin === account.pin && body.deviceId) state.trustedDevices[account.symbolId] = [...(state.trustedDevices[account.symbolId] || []), body.deviceId];
      }
      if (!account || (body && body.pin) !== account.pin) return json(401, { message: "Invalid credentials" });
      // ASCII only, like the real one. The production token is an HMAC over a
      // base64url payload, so it is Latin-1 by construction — and it has to
      // be: `fetch` refuses outright to build a Request whose header value
      // carries a code point above 255. A first draft of this fake minted
      // `test-token-${symbolId}`, which is twelve Gloobal symbols, and every
      // authenticated call in the app died with "String contains non
      // ISO-8859-1 code point" before it reached the network.
      return json(200, { token: `test-token-${account.mobileNumber}`, user: publicUser(account) });
    }
    if (pathname === "/api/pin/verify") {
      // `verified`, not `valid` — GloobalApi.verifyPin throws on anything
      // whose `verified` is falsy, so a fake answering the wrong key leaves
      // every PIN fallback stuck on "Verifying...".
      const account = byIdentifier(body && body.symbolId);
      const verified = Boolean(account && body.pin === account.pin);
      if (!verified) return json(401, { verified: false, message: "That PIN wasn't recognized." });
      return json(200, { verified: true });
    }
    if (pathname.startsWith("/api/passkey/")) return json(200, { registered: false, enrolled: false, credentials: [] });
    // --- the face check on large payments (server/lib/paymentFace.js) ---
    // options.payFaceAboveInr turns the gate on at that many rupees;
    // options.payFaceAnswer is what the face comparison says: "ok"
    // (default), "no_match" or "locked".
    if (pathname === "/api/face/payment-approval" && request.method() === "POST") {
      const caller = callerOf(request);
      if (!caller) return json(401, { success: false, code: "auth_required" });
      state.payFaceApprovals = (state.payFaceApprovals || 0) + 1;
      if (!body || typeof body.bind !== "string" || !Array.isArray(body.descriptor)) return json(400, { success: false, code: "invalid" });
      const answer = options.payFaceAnswer || "ok";
      if (answer === "locked") return json(423, { success: false, code: "face_locked", message: "Too many tries. Large payments are paused for 10 minutes; smaller ones still work." });
      if (answer === "no_match") return json(401, { success: false, code: "no_match", message: "That didn't match the face on this GLOOBAL ID. Try again in good light.", attemptsRemaining: 2 });
      return json(200, { success: true, approval: "approved:" + body.bind });
    }
    if (pathname.startsWith("/api/face/")) return json(200, { enrolled: false });

    // --- profile photos ---
    // Ahead of the /api/profile/ catch-all below, which would read
    // "<id>/photo" as a Gloobal ID and answer 404.
    const setPhotoMatch = pathname.match(/^\/api\/profile\/([^/]+)\/photo$/);
    if (setPhotoMatch && request.method() === "PUT") {
      const caller = callerOf(request);
      if (!caller) return json(401, { success: false, message: "Authentication required.", code: "auth_required" });
      const id = decodeURIComponent(setPhotoMatch[1]);
      if (caller.symbolId !== id) return json(403, { success: false, message: "Not allowed.", code: "forbidden" });
      const photo = body && body.photo;
      if (photo === null || photo === undefined) {
        delete state.photos[id];
        return json(200, { success: true, hasPhoto: false });
      }
      const problem = checkPhoto(photo);
      if (problem) return json(problem.status, { success: false, message: problem.message, code: problem.code });
      state.photos[id] = photo;
      return json(200, { success: true, hasPhoto: true });
    }
    // --- Security: how payments are confirmed (0253) ---
    const securityMatch = pathname.match(/^\/api\/profile\/security\/([^/]+)$/);
    if (securityMatch && request.method() === "PATCH") {
      const caller = callerOf(request);
      if (!caller) return json(401, { success: false, code: "auth_required" });
      const choice = body && body.paymentCheck;
      if (choice !== undefined) {
        if (!["pin", "device", "face"].includes(choice)) return json(400, { success: false, message: "paymentCheck must be pin, device or face." });
        if (choice === "device" && !options.hasPasskey) return json(409, { success: false, code: "passkey_required", message: "Turn on fingerprint / Face ID for GLOOBAL on this phone first." });
        if (choice === "face" && options.hasFace === false) return json(409, { success: false, code: "face_setup_required", message: "Take your live photo first: Profile, then tap your photo." });
        state.paymentCheck = state.paymentCheck || {};
        state.paymentCheck[caller.symbolId] = choice;
      }
      return json(200, { success: true, user: publicUser(caller) });
    }
    // --- the live photo (server/lib/livePhoto.js) ---
    // options.liveAnswer picks what the "server" decides about the face:
    //   "saved" (default) · "taken" (on another account) · "different"
    //   (needs the PIN, then waits 24 hours).
    const livePhotoMatch = pathname.match(/^\/api\/profile\/([^/]+)\/live-photo(\/pending)?$/);
    if (livePhotoMatch) {
      const caller = callerOf(request);
      if (!caller) return json(401, { success: false, message: "Authentication required.", code: "auth_required" });
      const id = decodeURIComponent(livePhotoMatch[1]);
      if (caller.symbolId !== id) return json(403, { success: false, message: "Not allowed.", code: "forbidden" });
      state.pendingPhotos = state.pendingPhotos || {};
      if (livePhotoMatch[2]) {
        if (request.method() === "DELETE") {
          const had = Boolean(state.pendingPhotos[id]);
          delete state.pendingPhotos[id];
          return json(200, { success: true, cancelled: had });
        }
        return json(200, { success: true, pending: state.pendingPhotos[id] || null });
      }
      if (request.method() !== "POST") return json(405, { success: false });
      const problem = checkPhoto(body && body.photo);
      if (problem) return json(problem.status, { success: false, message: problem.message, code: problem.code });
      if (!Array.isArray(body.descriptor) || body.descriptor.length < 64) {
        return json(400, { success: false, code: "invalid_descriptor", message: "The face check result could not be read." });
      }
      state.livePhotoPosts = (state.livePhotoPosts || 0) + 1;
      const answer = options.liveAnswer || "saved";
      if (answer === "taken") {
        return json(409, { success: false, code: "face_taken", message: "This face is already on another GLOOBAL ID." });
      }
      if (answer === "different") {
        if (!body.pin) return json(403, { success: false, code: "different_face_needs_pin", message: "Different person." });
        if (body.pin !== caller.pin) return json(401, { success: false, code: "wrong_pin", message: "That PIN is wrong." });
        const activateAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
        state.pendingPhotos[id] = { photo: body.photo, activateAt };
        return json(202, { success: true, status: "pending", activateAt });
      }
      state.photos[id] = body.photo;
      return json(200, { success: true, status: "saved", faceChecks: true });
    }
    const getPhotoMatch = pathname.match(/^\/api\/users\/([^/]+)\/photo$/);
    if (getPhotoMatch && request.method() === "GET") {
      if (!callerOf(request)) return json(401, { success: false, message: "Authentication required.", code: "auth_required" });
      // By CURRENT Gloobal ID only — not a mobile number.
      const account = byId(decodeURIComponent(getPhotoMatch[1]));
      if (!account) return json(404, { success: false, message: "No user found.", code: "user_not_found" });
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "private, max-age=300" },
        body: JSON.stringify({ success: true, symbolId: account.symbolId, photo: state.photos[account.symbolId] || null })
      });
    }

    // --- notifications ---
    if (pathname === "/api/notifications" || pathname.startsWith("/api/notifications/")) {
      const caller = callerOf(request);
      if (!caller) return json(401, { success: false, message: "Authentication required.", code: "auth_required" });
      const method = request.method();
      if (pathname === "/api/notifications" && method === "GET") {
        const rawLimit = Number(url.searchParams.get("limit"));
        const limit = Number.isFinite(rawLimit) && url.searchParams.get("limit") !== null
          ? Math.min(NOTIF_KEEP, Math.max(1, Math.floor(rawLimit)))
          : NOTIF_KEEP;
        const beforeTime = Date.parse(url.searchParams.get("before") || "");
        const rows = notificationsOf(caller)
          .filter((n) => !Number.isFinite(beforeTime) || Date.parse(n.createdAt) < beforeTime)
          .slice(0, limit)
          .map(publicNotification);
        return json(200, { success: true, notifications: rows, unreadCount: unreadCountOf(caller) });
      }
      if (pathname === "/api/notifications/unread-count" && method === "GET") {
        return json(200, { success: true, unreadCount: unreadCountOf(caller) });
      }
      if (pathname === "/api/notifications/read-all" && method === "POST") {
        let updated = 0;
        const now = new Date().toISOString();
        for (const n of notificationsOf(caller)) {
          if (n.readAt) continue;
          n.readAt = now;
          updated += 1;
        }
        return json(200, { success: true, updated, unreadCount: unreadCountOf(caller) });
      }
      const readMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (readMatch && method === "PATCH") {
        const id = decodeURIComponent(readMatch[1]);
        const n = state.notifications.find((x) => x.id === id && x.userSymbolId === caller.symbolId);
        if (!n) return json(404, { success: false, message: "Notification not found.", code: "notification_not_found" });
        if (!n.readAt) n.readAt = new Date().toISOString();
        return json(200, { success: true, notification: publicNotification(n), unreadCount: unreadCountOf(caller) });
      }
      return json(404, { success: false, message: "Not found." });
    }

    // --- Hooman Score --- (mirrors the /api/hooman routes in server.js)
    if (pathname === "/api/hooman" || pathname.startsWith("/api/hooman/")) {
      const caller = callerOf(request);
      if (!caller) return json(401, { success: false, message: "Authentication required.", code: "auth_required" });
      const method = request.method();
      const mine = state.hooman[caller.symbolId] || (state.hooman[caller.symbolId] = { consented: false, answers: [] });
      const scoreOf = (today) => HOOMAN.computeHoomanScore(mine.answers, { today: today || url.searchParams.get("day") || null });
      if (pathname === "/api/hooman" && method === "GET") {
        return json(200, { success: true, consented: mine.consented, score: scoreOf() });
      }
      if (pathname === "/api/hooman" && method === "DELETE") {
        const deleted = mine.answers.length;
        mine.answers = [];
        mine.consented = false;
        return json(200, { success: true, deleted, consented: false });
      }
      if (pathname === "/api/hooman/consent" && method === "POST") {
        if (!body || body.accept !== true) return json(400, { success: false, code: "hooman_consent_not_given", message: "Nothing was agreed to." });
        mine.consented = true;
        return json(200, { success: true, consented: true });
      }
      if (pathname === "/api/hooman/next" && method === "GET") {
        const picked = HOOMAN.pickReceiptQuestion(mine.answers, { hint: url.searchParams.get("hint") || "", today: url.searchParams.get("day") || null });
        return json(200, { success: true, question: picked.pillar ? { pillar: picked.pillar, item: picked.item, why: picked.why } : null, why: picked.why });
      }
      if (pathname === "/api/hooman/question" && method === "GET") {
        const recent = new Set(String(url.searchParams.get("exclude") || "").split(",").filter(Boolean));
        const pool = HOOMAN_BANK.questions.filter((q) => !recent.has(q.id));
        return json(200, { success: true, question: HOOMAN.publicQuestion((pool.length ? pool : HOOMAN_BANK.questions)[0]) });
      }
      if (pathname === "/api/hooman/answers" && method === "POST") {
        if (!mine.consented) return json(403, { success: false, code: "hooman_consent_required", message: "Agree to saving your Hooman Score first." });
        const evaluated = HOOMAN.evaluateHoomanAnswer(body, { bank: HOOMAN_BANK });
        if (!evaluated.ok) return json(400, { success: false, code: evaluated.code, message: evaluated.message });
        const record = evaluated.record;
        // After a payment: it has to be one this person made (server.js checks
        // Transaction.referenceId + fromUserId; this fake checks its ledger).
        if (record.source === "payment" && !state.ledger.some((row) => row.referenceId === record.transactionId && row.sender && row.sender.symbolId === caller.symbolId)) {
          return json(400, { success: false, code: "hooman_bad_transaction", message: "That payment was not found on your account." });
        }
        // Three from receipts a day (server.js: hooman_enough_today).
        if (record.source === "payment" && mine.answers.filter((a) => a.source === "payment" && a.day === record.day).length >= HOOMAN.HOOMAN_RECEIPT_PER_DAY
          && !mine.answers.some((a) => a.source === "payment" && a.transactionId === record.transactionId)) {
          return json(409, { success: false, code: "hooman_enough_today", message: "That is three for today." });
        }
        // Finance is asked once a month (server.js: hooman_answered_this_month).
        if (HOOMAN.pillarIsMonthly(record.pillar) && mine.answers.some((a) => a.pillar === record.pillar && a.item === record.item && String(a.day).slice(0, 7) === String(record.day).slice(0, 7))) {
          return json(409, { success: false, code: "hooman_answered_this_month", message: "You have answered this one this month." });
        }
        const now = new Date().toISOString();
        if (record.source === "score") {
          const same = mine.answers.find((a) => a.source === "score" && a.pillar === record.pillar && a.item === record.item && a.day === record.day);
          if (same) Object.assign(same, record);
          else mine.answers.push({ ...record, createdAt: now });
        } else if (!mine.answers.some((a) => a.source === "payment" && a.transactionId === record.transactionId)) {
          mine.answers.push({ ...record, createdAt: now });
        }
        return json(200, { success: true, answer: { points: record.points, correct: record.correct, rightChoice: evaluated.rightChoice }, score: scoreOf(record.day) });
      }
      return json(404, { success: false, message: "Not found." });
    }

    // --- POST /api/contacts/check: which of these numbers are on GLOOBAL ---
    // Every account here is "on GLOOBAL" under +<its mobileNumber>.
    if (pathname === "/api/contacts/check" && method === "POST") {
      const caller = callerOf(request);
      if (!caller) return json(401, { success: false, message: "Authentication required.", code: "auth_required" });
      const asked = body && Array.isArray(body.numbers) ? body.numbers : [];
      const matches = Object.values(accounts)
        .filter((a) => a.symbolId !== caller.symbolId && asked.includes("+" + String(a.mobileNumber).replace(/^\+/, "")))
        .map((a) => ({ number: "+" + String(a.mobileNumber).replace(/^\+/, ""), symbolId: a.symbolId, name: a.fullName, countryIso: a.countryIso }));
      return json(200, { success: true, matches });
    }

    // --- the passport (GET /api/passport/:symbolId) ---
    // options.passport: the server's answer, { paymentsMade, countries,
    // stamps, capped }. Without it the request falls through to the empty
    // 200 at the bottom, as it did before this stub existed.
    const passportMatch = options.passport ? pathname.match(/^\/api\/passport\/([^/]+)$/) : null;
    if (passportMatch) {
      if (!callerOf(request)) return json(401, { success: false, message: "Authentication required.", code: "auth_required" });
      return json(200, typeof options.passport === "function" ? options.passport(decodeURIComponent(passportMatch[1])) : options.passport);
    }

    // --- identity ---
    if (pathname.startsWith("/api/profile/")) {
      const id = decodeURIComponent(pathname.replace("/api/profile/", ""));
      if (id === "count") return json(200, { count: 85 });
      const account = byId(id);
      if (!account) return json(404, { message: "Not found" });
      return json(200, { user: publicUser(account) });
    }
    if (pathname === "/api/users/resolve") {
      const account = byIdentifier(url.searchParams.get("identifier"));
      if (!account) return json(404, { message: "No user found." });
      // Update 84: a lookup pays the person, so the rate is the hooman side's.
      return json(200, { user: Object.assign(publicUser(account), { cashbackRate: hoomanRateOfAccount(account), shareSide: "hooman" }) });
    }
    // An ID that belongs to somebody is by definition NOT available. Getting
    // this backwards makes the login screen answer "No account found for this
    // Gloobal ID" for an account that exists — which is exactly what it did
    // the first time this fake was written.
    // "Is this still their Gloobal ID?", asked by Pay again before it opens
    // the payment screen on an ID that came off a receipt.
    //
    // The fake keeps the real route's three answers and its ORDER, because
    // the order is the design: the rename trail first (an exact recorded
    // link between two IDs), the mobile number only where there is no trail,
    // and a name never. `symbolIdWas` on an account is this fake's
    // symbolIdHistory — a test renames an account by setting the new ID and
    // pushing the old one onto that list, which is what the real
    // change-symbol-id does.
    if (pathname === "/api/payees/current") {
      const wanted = String(url.searchParams.get("gloobalId") || "").trim();
      const phone = String(url.searchParams.get("mobileNumber") || "").trim();
      if (!wanted) return json(400, { success: false, message: "A Gloobal ID is required." });
      const gone = () => json(404, {
        success: false,
        code: "payee_not_found",
        message: "That Gloobal ID has changed and we could not find where it went. Ask them for their current one."
      });
      const all = Object.values(accounts);
      const still = all.find((a) => a.symbolId === wanted);
      if (still) return json(200, { success: true, changed: false, matchedBy: "symbolId", user: publicUser(still) });
      const renamed = all.find((a) => (a.symbolIdWas || []).indexOf(wanted) !== -1);
      if (renamed) {
        return json(200, {
          success: true,
          changed: true,
          matchedBy: "renameTrail",
          previousGloobalId: wanted,
          user: publicUser(renamed)
        });
      }
      if (!phone) return gone();
      const byPhone = all.find((a) => a.mobileNumber && a.mobileNumber === phone);
      if (!byPhone) return gone();
      return json(200, {
        success: true,
        changed: byPhone.symbolId !== wanted,
        matchedBy: "mobileNumber",
        previousGloobalId: wanted,
        user: publicUser(byPhone)
      });
    }
    if (pathname === "/api/users/available") {
      const wanted = url.searchParams.get("symbolId") || url.searchParams.get("identifier");
      return json(200, { available: !byIdentifier(wanted) });
    }
    if (pathname === "/api/stats/countries") {
      const all = url.searchParams.get("period") === "all";
      return json(200, all
        ? { period: "all", currency: "INR", members: { IN: 61, JP: 4, GB: 3, MX: 1 }, payments: { IN: 410, JP: 38, GB: 21, PH: 9, MX: 4 }, money: { IN: 1840000, JP: 520000, GB: 260000, PH: 41000, MX: 12000 } }
        : { period: "30d", days: 30, currency: "INR", members: { IN: 9, PH: 7, JP: 6, NG: 4, GB: 3, BR: 3, MX: 2, US: 1 }, payments: { JP: 31, IN: 28, PH: 14, GB: 9, AE: 6, US: 5, SG: 4, MX: 2 }, money: { JP: 410000, GB: 190000, IN: 160000, AE: 98000, US: 76000, SG: 52000, PH: 21000, MX: 6000 } });
    }
    if (pathname === "/api/stats") return json(200, { totalUsers: 85, byCountry: { IN: 61, JP: 4, GB: 3, MX: 1 } });

    // --- money ---
    // A payment with no PIN: allowed only as the account chose, and only
    // with that check's approval for exactly this payment.
    if (pathname === "/api/transactions/send" && !(body && body.pin)) {
      const s0 = byId(body.senderSymbolId || body.fromSymbolId);
      const choice = (state.paymentCheck || {})[s0 && s0.symbolId] || options.paymentCheck || "pin";
      const typed = Number(body.sourceAmount ?? body.destinationAmount ?? body.amount);
      const bind = `send|${body.receiverSymbolId}|${typed}`;
      state.noPinSends = (state.noPinSends || 0) + 1;
      if (choice === "pin") return json(400, { success: false, code: "pin_required", message: "PIN is required before sending transaction." });
      if (choice === "face" && convert(typed, s0.currency, "INR") > 10000) {
        return json(403, { success: false, code: "pin_required", bind, message: "The face check covers payments up to ₹10,000. Use your PIN for this one." });
      }
      if (body.paymentApproval !== "approved:" + bind) {
        return json(403, { success: false, code: "check_required", method: choice, bind, message: "Confirm it's you." });
      }
    }
    if (pathname === "/api/transactions/send" && options.payFaceAboveInr) {
      const s0 = byId(body.senderSymbolId || body.fromSymbolId);
      const typed = Number(body.sourceAmount ?? body.destinationAmount ?? body.amount);
      const inr = s0 ? convert(typed, s0.currency, "INR") : Infinity;
      const bind = `send|${body.receiverSymbolId}|${typed}`;
      if (inr >= options.payFaceAboveInr && body.faceApproval !== "approved:" + bind) {
        return json(403, { success: false, code: "face_required", bind, thresholdInr: options.payFaceAboveInr, message: "Payments of ₹1 lakh or more need a quick face check." });
      }
    }
    if (pathname === "/api/transactions/send") {
      if (state.failNextSend) {
        const reason = state.failNextSend;
        state.failNextSend = null;
        return json(400, { message: reason });
      }
      const sender = byId(body.senderSymbolId || body.fromSymbolId);
      const receiver = byIdentifier(body.receiverSymbolId || body.toSymbolId || body.recipient);
      if (!sender || !receiver) return json(404, { message: "Account not found" });

      // Mirrors the real contract: the request names both sides and says
      // which one the person typed, and the server computes the other from
      // its own rates. A fake that guessed the basis would prove nothing.
      const basis =
        body.amountBasis === "destination" || body.amountBasis === "source"
          ? body.amountBasis
          : body.sourceAmount !== undefined
            ? "source"
            : "destination";
      const sourceAmount =
        basis === "source"
          ? Number(body.sourceAmount !== undefined ? body.sourceAmount : body.amount)
          : convert(Number(body.destinationAmount !== undefined ? body.destinationAmount : body.amount), receiver.currency, sender.currency);
      const destinationAmount =
        basis === "source"
          ? convert(sourceAmount, sender.currency, receiver.currency)
          : Number(body.destinationAmount !== undefined ? body.destinationAmount : body.amount);

      // The cap, in the sender's own currency, exactly as the server applies
      // it — so the browser tests can prove the ceiling means the same thing
      // in every corridor.
      const maxPrototypeAmount = options.maxPrototypeAmount || 5000000;
      if (sourceAmount > maxPrototypeAmount) {
        return json(400, {
          success: false,
          message: `Prototype transaction limit is ${maxPrototypeAmount} ${sender.currency}.`,
          limit: maxPrototypeAmount,
          limitCurrency: sender.currency,
          limitBasis: "sender-currency"
        });
      }
      state.balances[sender.symbolId] = Number((state.balances[sender.symbolId] - sourceAmount).toFixed(2));
      state.balances[receiver.symbolId] = Number(
        (state.balances[receiver.symbolId] + destinationAmount).toFixed(2)
      );
      const reference = "■×□×+○●=○○□+−−=−+□□×";
      // Recorded before the response is built, so the very next call to a
      // history route sees it — the same ordering the real server has, where
      // the row is committed inside the payment's own transaction.
      // Update 84: the side being paid picks the rate, as server.js does.
      const shareSide = body.toCreator === true ? "creator" : "hooman";
      const cashbackRate = shareSide === "creator" ? creatorRateOfAccount(receiver) : hoomanRateOfAccount(receiver);
      const cashback = Number((destinationAmount * cashbackRate).toFixed(2));
      const cashbackCredit = Number(convert(cashback, receiver.currency, sender.currency).toFixed(2));
      state.ledger.push({
        id: `txn-${state.ledger.length + 1}`,
        referenceId: reference,
        // Both parties as they stood at payment time — the snapshot
        // metadata.parties holds on the real row.
        sender: {
          symbolId: sender.symbolId,
          fullName: sender.fullName,
          countryIso: sender.countryIso,
          currency: sender.currency
        },
        receiver: {
          symbolId: receiver.symbolId,
          fullName: receiver.fullName,
          countryIso: receiver.countryIso,
          currency: receiver.currency
        },
        sourceAmount,
        sourceCurrency: sender.currency,
        destinationAmount,
        destinationCurrency: receiver.currency,
        // In the direction the real server stores `metadata.fxRate`
        // (getRate(destinationCurrency, senderCurrency)): 1 unit of the
        // RECEIVER's currency = rate units of the SENDER's. It was recorded
        // the other way round here, which made the fake disagree with the
        // server on every cross-border receipt's "Rate applied" line.
        rate: fxRate(receiver.currency, sender.currency),
        cashbackRate,
        cashback,
        cashbackCredit,
        // A payee with a share rate produces a share leg, with its own
        // reference — the thing the receipt's Creator Share tab names.
        // Twenty Gloobal symbols, exactly as the real one is minted
        // (server/lib/merchantShareFlow.js, createShareReferenceId). It used
        // to be `SHARE-1`, which is not a reference anyone could ever see —
        // and a receipt printing seven Latin characters where twenty symbols
        // belong hides every layout question the real one asks.
        shareReferenceId: cashbackRate > 0
          ? Array.from({ length: 20 }, (_, i) => "−+×=○□●■"[(state.ledger.length * 7 + i * 3) % 8]).join("")
          : null,
        // The short ASCII handles the two receipt LINKS are addressed by —
        // Transaction.receiptCode, minted server-side. Ten characters of the
        // real alphabet, and distinct per leg, because a link that led from
        // the Creator Share tab to the payment would be the defect.
        receiptCode: `RCPT${String(state.ledger.length + 1).padStart(6, "0")}`,
        shareReceiptCode: cashbackRate > 0 ? `SHRC${String(state.ledger.length + 1).padStart(6, "0")}` : null,
        note: body.note || "",
        createdAt: new Date().toISOString()
      });
      // One notification per party, after the transfer is recorded — as the
      // real route writes them next to recordAudit. The ledger row's own id is
      // the transactionId (the fake's reference is shared by every payment, so
      // it cannot be the de-dup key). Amounts are this fake's own figures:
      // what left the sender in their currency, what reached the receiver in
      // theirs.
      const ledgerRow = state.ledger[state.ledger.length - 1];
      const notificationMeta = {
        transactionId: ledgerRow.id,
        referenceId: ledgerRow.referenceId,
        receiptCode: ledgerRow.receiptCode || null,
        // The rate, as the real notification carries it: 1 unit of the
        // receiver's currency into the sender's, in the direction it is
        // stored, never inverted.
        fxRate: ledgerRow.rate,
        // When the MONEY moved, which is what the card's "Date and time"
        // page prints. Distinct from the row's own createdAt, which is when
        // the inbox heard about it — the same millisecond here, as on the
        // real server, but the card reads this one and the fake has to
        // carry what the card reads.
        occurredAt: ledgerRow.createdAt
      };
      addNotification(sender.symbolId, {
        title: "Money sent",
        message: `You sent ${sourceAmount} ${sender.currency} to ${receiver.fullName}`,
        createdAt: ledgerRow.createdAt,
        metadata: {
          ...notificationMeta,
          direction: "sent",
          amount: sourceAmount,
          currency: sender.currency,
          // Both sides of the payment, as recordPaymentNotifications now
          // records them: the viewer's own figure, and the one the other
          // party saw. A card that shows only one side cannot say what a
          // cross-border payment cost against what arrived.
          counterAmount: destinationAmount,
          counterCurrency: receiver.currency,
          counterpartyName: receiver.fullName,
          counterpartySymbolId: receiver.symbolId,
          counterpartyIso: receiver.countryIso
        }
      });
      addNotification(receiver.symbolId, {
        title: "Money received",
        message: `You received ${destinationAmount} ${receiver.currency} from ${sender.fullName}`,
        createdAt: ledgerRow.createdAt,
        metadata: {
          ...notificationMeta,
          direction: "received",
          amount: destinationAmount,
          currency: receiver.currency,
          counterAmount: sourceAmount,
          counterCurrency: sender.currency,
          counterpartyName: sender.fullName,
          counterpartySymbolId: sender.symbolId,
          counterpartyIso: sender.countryIso
        }
      });
      return json(200, {
        success: true,
        amountBasis: basis,
        sourceAmount,
        sourceCurrency: sender.currency,
        destinationAmount,
        destinationCurrency: receiver.currency,
        // The top-level figures the real route returns (server.js, the 201
        // response of POST /api/transactions/send): what left the sender in
        // their own currency, the rate in its stored direction, where it came
        // from, and what the payee was credited after their Creator Share.
        // Same values the ledger row above records, so a test can compare a
        // receipt against either.
        debitAmount: sourceAmount,
        senderCurrency: sender.currency,
        fxRate: ledgerRow.rate,
        fxRateSource: sender.currency === receiver.currency ? "identity" : "test-fixture",
        // The Creator Share as the real 201 reports it at the top level
        // (server.js): what was credited back to the PAYER, in the payer's own
        // currency, and the rate the payee's account charged. The app takes
        // the rate from here — the server is the authority on it, not the
        // lookup the Send screen did before paying — so a fake that omits it
        // makes every fresh receipt say the payee shares 0.00% while showing a
        // share that plainly came from somewhere.
        cashback: cashbackCredit,
        cashbackCurrency: sender.currency,
        cashbackRate,
        shareSide,
        payeeReceives: ZERO_DECIMAL.has(receiver.currency)
          ? Math.round(destinationAmount - cashback)
          : Number((destinationAmount - cashback).toFixed(2)),
        transaction: {
          referenceId: reference,
          transactionId: reference,
          // The short handle this payment's receipt link uses. Carried
          // alongside the reference, never instead of it.
          receiptCode: `RCPT${String(state.ledger.length).padStart(6, "0")}`,
          amount: destinationAmount,
          currency: receiver.currency,
          sourceAmount,
          sourceCurrency: sender.currency,
          destinationAmount,
          destinationCurrency: receiver.currency,
          exchangeRate: fxRate(sender.currency, receiver.currency),
          status: "success",
          createdAt: new Date().toISOString()
        },
        // The share leg as the real 201 carries it (server.js): its own
        // reference and link handle, the payer's side in amount/currency, and
        // the payee's side in payeeAmount/payeeCurrency (shareLegPayeeSide).
        // It was null here, so no browser test could see the Creator Share
        // tab of a receipt shown straight after paying as it really is.
        shareTransaction: ledgerRow.shareReferenceId
          ? {
              referenceId: ledgerRow.shareReferenceId,
              receiptCode: ledgerRow.shareReceiptCode,
              amount: cashbackCredit,
              currency: sender.currency,
              payeeAmount: cashback,
              payeeCurrency: receiver.currency
            }
          : null,
        senderBalance: state.balances[sender.symbolId],
        receiverBalance: state.balances[receiver.symbolId]
      });
    }
    // Projects the ledger for ONE viewer, the way server.js's history route
    // does: direction from whose id is on the `from` side, and the
    // counterparty being whichever party the viewer is not. Getting this
    // backwards is the exact bug the tests exist to catch, so it is written
    // here the same way it is written in the server — from the row's own
    // sender id, never from anything the caller passes.
    const projectFor = (viewer) =>
      state.ledger
        .filter((row) => row.sender.symbolId === viewer.symbolId || row.receiver.symbolId === viewer.symbolId)
        .map((row) => {
          const isSender = row.sender.symbolId === viewer.symbolId;
          const other = isSender ? row.receiver : row.sender;
          return {
            id: row.id,
            referenceId: row.referenceId,
            direction: isSender ? "sent" : "received",
            amount: row.destinationAmount,
            currency: row.destinationCurrency,
            senderCurrency: row.sourceCurrency,
            debitAmount: row.sourceAmount,
            fxRate: row.rate,
            status: "success",
            note: row.note || "",
            counterparty: {
              fullName: other.fullName,
              symbolId: other.symbolId,
              // The field whose absence was the whole problem: without a
              // country there is no flag to put on a receipt.
              countryIso: other.countryIso,
              currency: other.currency,
              fromSnapshot: true
            },
            cashbackRate: row.cashbackRate,
            cashback: row.cashback,
            cashbackCredit: row.cashbackCredit,
            shareReferenceId: row.shareReferenceId,
            // Where the Creator Share went. The real server reads this off
            // the share leg's own metadata; this fake records it the moment
            // it decides there was a share, which is the same fact at the
            // same point in the flow. Null when there was none.
            cashbackDestination: row.shareReferenceId ? "assets" : null,
            receiptCode: row.receiptCode,
            shareReceiptCode: row.shareReceiptCode,
            createdAt: row.createdAt
          };
        })
        .reverse();

    // GLOOBAL COIN MOVEMENTS, opt-in.
    //
    // Seeded with `options.coinLedger` and absent otherwise, so no existing
    // suite's totals or row counts move. Each seed is
    //
    //   { symbolId, type, coinAmount, fiatAmount, fiatCurrency,
    //     reserveCurrency, geuRate, counterparty?, createdAt? }
    //
    // and is turned into a stored Transaction of the shape the mint, redeem
    // and transfer routes actually write — amount in coin, currency GEU, the
    // fiat leg under `paidAmount`/`paidOutAmount` depending on direction, and
    // `toUserId: null` on a buy or a sell, which is the whole reason a coin
    // row's direction cannot be read off fromUserId.
    //
    // Then projected through the server's OWN shaper, so what the browser
    // receives is what the server sends.
    const coinSeeds = options.coinLedger || [];
    const coinRowsFor = (viewer) =>
      coinSeeds
        .filter((seed) => seed.symbolId === viewer.symbolId || seed.counterparty === viewer.symbolId)
        .map((seed, i) => {
          const holder = seed.symbolId;
          const isSend = seed.type === "coin_send";
          const stored = {
            _id: seed.id || `coin-${i}`,
            referenceId: seed.referenceId || `GLB-COIN-${i + 1}`,
            type: seed.type,
            amount: seed.coinAmount,
            currency: "GEU",
            status: "success",
            note: seed.note || "",
            fromUserId: holder,
            toUserId: isSend ? seed.counterparty : null,
            createdAt: seed.createdAt || new Date().toISOString(),
            metadata: {
              prototype: true,
              reserveCurrency: seed.reserveCurrency || "INR",
              ...(seed.type === "coin_mint"
                ? { paidAmount: seed.fiatAmount, paidCurrency: seed.fiatCurrency }
                : seed.type === "coin_redeem"
                  ? { paidOutAmount: seed.fiatAmount, paidOutCurrency: seed.fiatCurrency }
                  : {}),
              ...(seed.geuRate == null ? {} : { geuRate: seed.geuRate, geuRateSource: "peg" })
            }
          };
          const other = isSend
            // ACCOUNTS is keyed by country name, not an array.
            ? Object.values(accounts).find((a) => a.symbolId === (holder === viewer.symbolId ? seed.counterparty : holder)) || null
            : null;
          return {
            id: stored._id,
            referenceId: stored.referenceId,
            receiptCode: null,
            type: stored.type,
            direction: COIN_ROW.coinPaymentDirectionFor(stored, viewer.symbolId),
            amount: stored.amount,
            currency: stored.currency,
            senderCurrency: null,
            debitAmount: null,
            fxRate: null,
            status: "success",
            note: stored.note,
            counterparty: other
              ? { fullName: other.fullName, symbolId: other.symbolId, countryIso: other.countryIso, currency: other.currency, fromSnapshot: true }
              : null,
            cashbackRate: null,
            cashback: null,
            cashbackCredit: null,
            shareReferenceId: null,
            cashbackDestination: null,
            shareReceiptCode: null,
            paymentReferenceId: null,
            coin: COIN_ROW.coinHistoryRow(stored, { viewerUserId: viewer.symbolId, counterparty: other }),
            createdAt: stored.createdAt
          };
        });

    const projectWithCoin = (viewer) => coinRowsFor(viewer).concat(projectFor(viewer));

    if (pathname.startsWith("/api/transactions/history/")) {
      const viewer = byId(decodeURIComponent(pathname.replace("/api/transactions/history/", "")));
      if (!viewer) return json(404, { message: "Not found" });
      const rows = projectWithCoin(viewer);
      return json(200, { success: true, symbolId: viewer.symbolId, count: rows.length, transactions: rows });
    }
    if (pathname.startsWith("/api/transactions/")) {
      const viewer = byId(decodeURIComponent(pathname.replace("/api/transactions/", "").split("?")[0]));
      if (!viewer) return json(200, { transactions: [], totalSent: 0, totalReceived: 0 });
      // ?ref= — one payment the viewer made, as server.js answers it (a
      // passport stamp older than the page the phone holds). options.olderSent
      // holds rows that exist on the "server" but not in the page.
      const ref = url.searchParams.get("ref");
      if (ref) {
        const pool = [...projectWithCoin(viewer), ...(options.olderSent || [])];
        const one = pool.filter((r) => r.referenceId === ref && r.direction === "sent").slice(0, 1);
        return json(200, { success: true, count: one.length, totalSent: 0, totalReceived: 0, transactions: one });
      }
      const rows = projectWithCoin(viewer);
      return json(200, {
        success: true,
        transactions: rows,
        totalSent: rows.filter((r) => r.direction === "sent").reduce((n, r) => n + r.amount, 0),
        totalReceived: rows.filter((r) => r.direction === "received").reduce((n, r) => n + r.amount, 0)
      });
    }

    // --- everything else the dashboard touches on arrival ---
    if (pathname.startsWith("/api/assets/")) return json(200, { seeds: [], assets: [] });
    if (pathname.startsWith("/api/referrals/")) return json(200, { referrals: [] });
    if (pathname.startsWith("/api/interest")) return json(200, { interested: false, count: 0 });
    if (pathname.startsWith("/api/products/")) return json(200, { product: { waitlist: 0 } });
    if (pathname.startsWith("/api/coin/supply")) {
      // GEU, not "GC". The coin's unit was renamed (see backend/data/
      // currencies.js) and this fake was not told, so every browser test
      // reading a coin ticker saw one the real server has never returned.
      return json(200, { success: true, reserve: 0, issued: 0, heldByAccounts: 0, holders: 0, reserveCurrency: "INR", coinCurrency: "GEU", backed: true });
    }
    if (pathname.startsWith("/api/coin/")) return json(200, { success: true, balance: 0, coin: 0 });
    // A creator whose setup is done (a handle), so the creator side's
    // tiles open instead of stopping at the name gate — what every real
    // creator sees once set up. The handle's first/last words mirror what
    // the setup screen saves.
    // The shop behind a handle (My Shop opens it by its name).
    // Only the test creator's own handle; any other name is unknown, as on
    // the real server (the QR tests rely on an unknown one staying unknown).
    if (/^\/api\/creator\/resolve\/test\.creator$/.test(pathname)) {
      const who = callerOf(request) || ACCOUNTS.india;
      return json(200, { success: true, creator: { symbolId: who.symbolId, handle: "test.creator", first: "test", last: "creator", displayName: who.name || "Test Creator", cashbackRate: 0.01 } });
    }
    if (/^\/api\/creator\/[^/]+\/profile$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split("/")[3]);
      const who = byId(id);
      return json(200, { success: true, creator: { symbolId: id, handle: "test.creator", first: "test", last: "creator", displayName: (who && who.name) || "Test Creator", cashbackRate: 0.01 } });
    }
    // Update 84: the rate route takes a side; the one-time note can be put away.
    if (pathname === "/api/creator/cashback-rate" && request.method() === "PATCH") {
      const body = JSON.parse(request.postData() || "{}");
      const who = byId(body.symbolId);
      const side = body.side == null || body.side === "" ? "creator" : body.side;
      const rate = Number(body.cashbackRate);
      if (side !== "creator" && side !== "hooman") return json(400, { message: "side must be 'hooman' or 'creator'." });
      if (!Number.isFinite(rate) || rate < 0 || rate > 0.07) return json(400, { message: "cashbackRate must be between 0 and 0.07 (0%–7%)." });
      if (!who) return json(404, { message: "No account found for this Gloobal ID." });
      state.shareRateCalls = state.shareRateCalls || [];
      state.shareRateCalls.push({ symbolId: body.symbolId, side, rate });
      state.shareRates = state.shareRates || {};
      const saved = Object.assign({}, savedRates(who));
      if (side === "hooman") {
        saved.hoomanShareRate = rate;
        state.shareNoticeSeen = Object.assign(state.shareNoticeSeen || {}, { [who.symbolId]: true });
      } else {
        if (!("hoomanShareRate" in saved) && (who.hoomanShareRate === undefined || who.hoomanShareRate === null)) saved.hoomanShareRate = hoomanRateOfAccount(who);
        saved.cashbackRate = rate;
      }
      state.shareRates[who.symbolId] = saved;
      return json(200, { side, cashbackRate: creatorRateOfAccount(who), creatorShareRate: creatorRateOfAccount(who), hoomanShareRate: hoomanRateOfAccount(who) });
    }
    if (pathname === "/api/creator/share-notice") {
      const body = JSON.parse(request.postData() || "{}");
      state.shareNoticeSeen = Object.assign(state.shareNoticeSeen || {}, { [body.symbolId]: true });
      return json(200, { ok: true });
    }
    if (pathname.startsWith("/api/creator/")) return json(200, { cashbackRate: 0.01 });

    // The shared-receipt link, mirroring GET /t/ in server.js: a short code
    // (or, for a link shared before codes existed, the transaction's own
    // reference) is resolved to a row, and the visitor is handed to the app
    // with that row's REAL reference in ?txn=. Nothing about the payment is
    // in the answer — the app shows the receipt from the viewer's own
    // history, which is the whole privacy design of the link.
    //
    // Here rather than only in server/tests so a browser test can follow the
    // link it just copied, which is the half of the loop no source-level or
    // API-level assertion reaches.
    // ── My Choices ──────────────────────────────────────────────────────
    //
    // Mirrors server.js: categories and their per-currency totals in one
    // read, the tag map in another, and a PUT that files a payment under a
    // category idempotently. Nothing here touches the ledger, which is the
    // property the feature is built around.
    if (pathname === "/api/categories" && method === "GET") {
      return json(200, {
        success: true,
        monthStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString(),
        categories: state.categories
      });
    }
    if (pathname === "/api/categories/tags" && method === "GET") {
      return json(200, { success: true, tags: state.tags });
    }
    if (pathname === "/api/categories" && method === "POST") {
      const name = String((body || {}).name || "").trim();
      if (!name) return json(400, { success: false, message: "Give this choice a name." });
      const clash = state.categories.some(
        // Per BOOK, like the server: "Vegetables" on the creator side
        // and "Vegetables" on the personal side are two categories.
        (c) => !c.archived
          && c.kind === ((body || {}).kind || "expense")
          && (c.side || "personal") === ((body || {}).side === "creator" ? "creator" : "personal")
          && c.name.toLowerCase() === name.toLowerCase()
      );
      if (clash) return json(400, { success: false, message: `You already have a choice called ${name}.` });
      const created = {
        id: `cat-${state.categories.length + 1}-${Date.now()}`,
        name,
        kind: (body || {}).kind === "income" ? "income" : "expense",
        side: (body || {}).side === "creator" ? "creator" : "personal",
        icon: body.icon || "●",
        iconStyle: body.iconStyle || "emoji",
        shape: (body || {}).shape || "rounded",
        color: body.color || "#FBD0DC",
        barColor: body.barColor || "",
        monthlyBudget: Number(body.monthlyBudget) || 0,
        budgetCurrency: body.budgetCurrency || "",
        favorite: Boolean((body || {}).favorite),
        photo: null,
        archived: false,
        sortIndex: state.categories.length,
        createdAt: new Date().toISOString(),
        totals: []
      };
      state.categories.push(created);
      return json(201, { success: true, category: created });
    }
    if (pathname.startsWith("/api/categories/") && (method === "PATCH" || method === "DELETE")) {
      const id = decodeURIComponent(pathname.slice("/api/categories/".length));
      const at = state.categories.findIndex((c) => String(c.id) === id);
      if (at < 0) return json(404, { success: false, message: "That choice is not one of yours." });
      if (method === "DELETE") {
        const used = state.tags.filter((t) => String(t.categoryId) === id).length;
        if (used > 0) {
          state.categories[at] = { ...state.categories[at], archived: true };
          return json(200, { success: true, archived: true, tagged: used, category: state.categories[at] });
        }
        state.categories.splice(at, 1);
        return json(200, { success: true, archived: false, tagged: 0 });
      }
      // kind is deliberately NOT applied, matching the real PATCH — moving
      // a category across the split would orphan every payment under it.
      const { kind, ...rest } = body || {};
      state.categories[at] = { ...state.categories[at], ...rest };
      return json(200, { success: true, category: state.categories[at] });
    }
    // GET /api/payees/current — who a Gloobal ID belongs to NOW. Pay again
    // calls it before reopening Send Money, and the masked mobile number it
    // answers with is the one the receiver card shows: the full number never
    // leaves the server (GLB-17). A fake that returned the whole number
    // would let a client that renders it pass here and leak in production.
    if (pathname === "/api/payees/current" && method === "GET") {
      const wanted = String(url.searchParams.get("gloobalId") || "");
      const account = Object.values(accounts).find((a) => a.symbolId === wanted);
      if (!account) return json(404, { success: false, code: "payee_not_found", message: "Could not find where it went." });
      const mask = (raw) => {
        const m = /^(\+\d{1,4})(\d+)$/.exec(String(raw || "").replace(/[\s\-()]/g, ""));
        if (!m || m[2].length < 4) return "";
        return `${m[1]}${"\u2022".repeat(Math.max(2, m[2].length - 2))}${m[2].slice(-2)}`;
      };
      return json(200, {
        success: true,
        changed: false,
        user: {
          fullName: account.fullName || "",
          symbolId: account.symbolId,
          mobileNumber: mask(account.mobileNumber),
          countryIso: account.iso || null
        }
      });
    }

    const photoRoute = pathname.match(/^\/api\/categories\/([^/]+)\/photo$/);
    if (photoRoute) {
      const id = decodeURIComponent(photoRoute[1]);
      const at = state.categories.findIndex((c) => String(c.id) === id);
      if (at < 0) return json(404, { success: false, message: "That choice is not one of yours." });
      if (method === "DELETE") {
        const had = Boolean(state.categories[at].photo);
        state.categories[at] = { ...state.categories[at], photo: null };
        return json(200, { success: true, removed: had });
      }
      if (method === "PUT") {
        const photo = (body || {}).photo;
        // The same two checks the real route delegates to
        // validateProfilePhoto: JPEG or PNG only, and a size cap. A fake
        // that accepted anything would let a client that uploads a raw
        // camera file pass here and fail in production.
        if (typeof photo !== "string" || !/^data:image\/(jpeg|png);base64,/.test(photo)) {
          return json(400, { success: false, code: "invalid_photo", message: "Photos must be a JPEG or PNG image." });
        }
        const base64 = photo.slice(photo.indexOf(",") + 1);
        if (Math.floor((base64.length * 3) / 4) > 60000) {
          return json(413, { success: false, code: "photo_too_large", message: "That picture is too large for a category icon." });
        }
        state.categories[at] = { ...state.categories[at], photo };
        return json(200, { success: true, photo });
      }
    }

    const tagRoute = pathname.match(/^\/api\/transactions\/([^/]+)\/tag$/);
    if (tagRoute) {
      const referenceId = decodeURIComponent(tagRoute[1]);
      if (method === "DELETE") {
        const before = state.tags.length;
        state.tags = state.tags.filter((t) => t.referenceId !== referenceId);
        return json(200, { success: true, removed: state.tags.length < before });
      }
      if (method === "PUT") {
        const category = state.categories.find((c) => String(c.id) === String((body || {}).categoryId));
        if (!category) return json(404, { success: false, message: "That choice is not one of yours." });
        // Upsert, never a second row — the real index is unique on
        // { userId, transactionId } and a fake that appended would hide a
        // client that tags twice.
        state.tags = state.tags.filter((t) => t.referenceId !== referenceId);
        const tag = { referenceId, categoryId: String(category.id), categoryName: category.name };
        state.tags.push(tag);
        return json(200, { success: true, tag });
      }
    }

    if (pathname.startsWith("/t/")) {
      const handle = decodeURIComponent(pathname.slice(3));
      const row = state.ledger.find(
        (r) => r.receiptCode === handle.toUpperCase() || r.referenceId === handle
      );
      const shareRow = state.ledger.find((r) => r.shareReceiptCode === handle.toUpperCase());
      const reference = row ? row.referenceId : shareRow ? shareRow.shareReferenceId : null;
      if (!reference) return json(404, { error: "Receipt link is invalid or expired." });
      const { origin: appOrigin } = await buildOnce();
      return route.fulfill({
        status: 302,
        headers: { location: `${appOrigin}/?txn=${encodeURIComponent(reference)}` },
        body: ""
      });
    }

    return json(200, {});
  });

  // `accounts` comes back so a test can move an account's Gloobal ID under
  // the app's feet — which is the only way to exercise Pay again's check
  // that the ID on a receipt is still the one its owner holds. Pass your own
  // `options.accounts` when you intend to mutate: this object is the shared
  // ACCOUNTS module export unless you do, and a rename would leak into every
  // test that ran after yours.
  return { calls, state, accounts };
}

// Seed the device as if this account had signed in here before, and mark the
// permissions explainer as already read. Both are plain localStorage writes
// the app itself makes; doing them here is the difference between a test
// about paying and a test about the registration wizard.
export async function seedSession(context, account, { permissionsGateSeen = true } = {}) {
  const built_ = await buildOnce();
  await context.addInitScript(
    ({ account, gateSeen, origin }) => {
      if (window.location.origin !== origin) return;
      window.localStorage.setItem(
        "gloobal.session.v1",
        JSON.stringify({
          user: {
            symbolId: account.symbolId,
            fullName: account.fullName,
            mobileNumber: account.mobileNumber,
            country: account.country,
            countryIso: account.countryIso,
            currency: account.currency
          },
          phoneNumber: account.mobileNumber,
          token: null,
          savedAt: Date.now(),
          loggedInAt: new Date().toISOString(),
          biometricEnrolled: false
        })
      );
      if (gateSeen) window.localStorage.setItem("gloobal.permissionsGateSeen.v1", "1");
      window.localStorage.setItem("gloobal.hasRegistered.v1", "1");
    },
    { account, gateSeen: permissionsGateSeen, origin: built_.origin }
  );
}

// A page that records everything worth asserting on later: JS faults,
// console errors, and the fake API's call log.
export async function openPage(options = {}) {
  const { origin, browser } = await buildOnce();
  const context = await browser.newContext({
    viewport: options.viewport || { width: 390, height: 844 },
    permissions: options.permissions || [],
    geolocation: options.geolocation,
    locale: "en-GB",
    // A screenshot a person will look at is taken at 2x; checks stay at 1.
    ...(options.deviceScaleFactor ? { deviceScaleFactor: options.deviceScaleFactor } : {})
  });
  const api = await installApi(context, options);
  if (options.account) await seedSession(context, options.account, options);
  // A script that runs before the app, for a device the browser cannot
  // otherwise imitate (a phone that finds itself only by GPS, say).
  if (options.initScript) await context.addInitScript(options.initScript);

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // A subresource that failed to load is not a JavaScript fault, and the
    // suites that assert `deepEqual(errors, [])` mean the latter.
    //
    // The page pulls flag bitmaps from flagcdn.com and a webfont from
    // Google's font hosts. Neither is code, nothing here asserts on either,
    // and both are third parties: on a machine behind an egress proxy —
    // which is where this suite is run — every one of those requests fails,
    // and "the app booted cleanly" fails with it. That is a test that
    // reports on somebody else's uptime, not on this app.
    //
    // Only loads from OUR OWN origins are still faults, because a 404 on
    // the bundle or a failed API call is a real one.
    if (m.text().startsWith("Failed to load resource")) {
      const url = m.location()?.url || "";
      if (!url.startsWith(origin) && !url.startsWith(API_ORIGIN)) return;
    }
    errors.push(m.text());
  });
  await page.goto(origin + "/");
  await page.waitForSelector("#root *", { timeout: 15000 });
  return { page, context, errors, api, origin };
}

// Drive the real login UI: the PIN pad, the login button, and the wait for
// the dashboard. Deliberately not a shortcut past the screen — a test that
// skips the login cannot notice the login breaking.
export async function login(page, account) {
  // The restored session lands on the Gloobal ID screen with the ID already
  // filled in, so the ID step is one tap. Then the six-digit PIN, then the
  // same button again. Deliberately the real screens rather than a shortcut
  // that writes a token straight into storage: a test that skips the login
  // cannot notice the login breaking.
  await page.getByLabel("Log in", { exact: true }).click({ timeout: 15000 });
  await page.getByLabel("Digit 1", { exact: true }).waitFor({ timeout: 15000 });
  for (const digit of account.pin) {
    await page.getByLabel(`Digit ${digit}`, { exact: true }).click({ timeout: 10000 });
  }
  // ── THE PAD SENDS ITSELF NOW ──────────────────────────────────────────
  //
  // There used to be a second click on "Log in" here, and it broke the
  // day the pad started submitting on its own: by the time Playwright
  // reached the button it was already disabled and mid-swap for the
  // waiting state, so the click retried against a detached element
  // until it timed out.
  //
  // Nothing replaces it, deliberately. Waiting for the dashboard below
  // is the assertion that the PIN went — if auto-submit ever stopped
  // working, this would hang exactly as a person's login would, which
  // is the failure worth having.
  // The dashboard's own Send button, not a word in the copy: the balance
  // line reads "Balance unavailable" when the server read fails and a
  // currency figure when it works, so waiting on text would go green on the
  // failure this suite exists to catch.
  await page.getByLabel("Send", { exact: true }).waitFor({ timeout: 30000 });
}


// Reveal the masked balance. The dashboard hides it behind the same
// biometric gate every guarded action uses; in a headless browser there is
// no platform authenticator, so the gate falls back to the account PIN,
// which is the path this drives.
//
// force: true throughout because the dashboard's drifting currency marks
// sit above the controls in the stacking order and Playwright refuses a
// click it thinks something else would receive. They are decorative and
// pointer-events-none in effect; the tap does reach the button.
export async function revealBalance(page, account) {
  // The balance card is drawn twice as the dashboard arrives: a 32-px
  // placeholder first, then, about a tenth of a second later, the real
  // button as a NEW element. A tap aimed at the first lands on an element
  // that has just gone ("Element is not visible"), which is why B and C
  // failed at random. No person taps that fast, so wait for the button to
  // hold still (the same element, the same width, two looks 150 ms apart).
  await page.waitForFunction(() => {
    const b = document.querySelector('[aria-label="Show balance"]');
    if (!b) return false;
    const w = Math.round(b.getBoundingClientRect().width);
    const still = window.__showBalanceEl === b && window.__showBalanceW === w;
    window.__showBalanceEl = b;
    window.__showBalanceW = w;
    return still;
  }, null, { polling: 150, timeout: 15000 });
  await page.getByLabel("Show balance", { exact: true }).click({ force: true });
  await page.getByLabel("Verify with fingerprint and Face ID", { exact: true }).click({ force: true });
  await page.getByLabel("Digit 1", { exact: true }).waitFor({ timeout: 15000 });
  for (const digit of account.pin) {
    await page.getByLabel(`Digit ${digit}`, { exact: true }).click({ force: true });
  }
  // The fallback sheet reuses the login pad, which now sends itself on
  // the sixth digit — so the click that used to be here is gone for the
  // same reason it went from login(): by the time Playwright reaches
  // the button it is disabled and mid-swap for the waiting state.
  //
  // Wait on the balance arriving rather than on the sheet's copy: that
  // copy contains a typographic apostrophe, and matching it from a test
  // is a trap that fails silently the day somebody rewrites the
  // sentence.
  //
  // And not on the dots disappearing either, which is what this used to
  // do — a hidden balance is a FACE now, not seven bullets, so that
  // condition was true before the PIN was even typed. It waits for the
  // eye to flip instead, which is the state actually being changed.
  await page.getByLabel("Hide balance", { exact: true }).waitFor({ timeout: 25000 });
}

// The balance as a person reads it, currency and all.
//
// AMOUNT FIRST, currency after — "10,000.00₹", not "₹10,000.00". This
// matcher was written symbol-first and stayed that way through the change
// to fmtMoney, so it stopped matching anything and every suite that reads
// a balance through it started asserting against `null`. The failure looks
// like the app not rendering a balance, which is why it survived: the
// message a stale matcher produces is indistinguishable from the bug it is
// supposed to catch.
//
// Currency codes that are letters ("1,450.25 CHF") are spaced; glyphs are
// tight. Both shapes are matched, and the space is kept — dropping it would
// make "1,450.25 CHF" and a hypothetical "1,450.25CHF" compare equal.
// The balance reads in both names now, "10,000.00 CEL │ ₹" (the display
// lens): the figure is the account's own money and the sign after the bar
// says which. Returned as figure + sign, the shape the suites compare; a
// plain "10,000.00₹" (lens off) still matches the second pattern.
export async function shownBalance(page) {
  return page.evaluate(() => {
    const t = document.body.innerText;
    const pair = t.match(/([\d,]+(?:\.\d+)?)\s*CEL\s*[│|]\s*([₹¥£$€])/);
    if (pair) return pair[1] + pair[2];
    const m = t.match(/[\d,]+(?:\.\d+)?(?:[₹¥£$€]| ?[A-Z]{3}\b)/);
    return m ? m[0] : null;
  });
}

export const text = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").trim());

// After a settled payment the app opens the question-and-scratch card
// (PaymentUnlock) before the receipt. Suites that are about the receipt, not
// the card, pass it with Skip — the same button a person uses. Returns true
// if the card was there. tests/payment-unlock.test.mjs tests the card itself.
export async function skipPaymentUnlock(page, { timeout = 45000 } = {}) {
  // Kept as the one place the suites wait for a payment to land, but there is
  // nothing to skip any more: the receipt comes first now, and the question
  // and its coupon are behind "Reveal my share" underneath it. Callers that
  // used this to get past the old gate still work unchanged.
  await page.getByTestId("receipt-counterparty").waitFor({ timeout });
  return false;
}

// 0229: amounts are typed on the app's own number pad (amountPad.jsx), not
// the phone's keyboard, so an amount field is read-only to `fill`. This
// taps it the way a person does: open the pad from the field, clear it,
// press each key, Done.
export async function padFill(page, field, text) {
  await field.click({ force: true });
  const pad = page.getByTestId("amount-pad");
  await pad.waitFor({ timeout: 10000 });
  for (let i = 0; i < 16; i += 1) await page.getByTestId("amount-key-back").click();
  for (const ch of String(text)) await page.getByTestId(`amount-key-${ch === "." ? "dot" : ch}`).click();
  await page.getByTestId("amount-pad-done").click();
  await pad.waitFor({ state: "detached", timeout: 10000 });
}
