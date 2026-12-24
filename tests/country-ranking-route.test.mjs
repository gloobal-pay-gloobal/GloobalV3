// GET /api/stats/countries (24 Dec 2026): what the top 7 is ranked by.
// Recent activity, so a big country does not hold the top forever; country
// totals only, never a person.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../server/server.js", import.meta.url), "utf8");
const at = src.indexOf("app.get('/api/stats/countries'");
const route = src.slice(at, src.indexOf("\n});\n", at));

test("the route exists before /api/stats and is rate limited", () => {
  assert.ok(at > 0);
  assert.ok(at < src.indexOf("app.get('/api/stats', "), "declared after /api/stats");
  assert.match(route, /app\.get\('\/api\/stats\/countries', lookupLimit,/);
});
test("30 days by default: new members since then, payments and money from the Coverage figures", () => {
  assert.match(route, /=== 'all' \? 'all' : '30d'/);
  assert.match(route, /User\.find\(\{ createdAt: \{ \$gte: since \} \}, 'countryIso mobileNumber'\)/);
  assert.match(route, /coverageView\.buildCoverageView\(\{ period, currency: 'INR'/);
});
test("answers country totals only", () => {
  assert.match(route, /json\(\{ period, days: period === 'all' \? null : 30, currency: 'INR', members, payments, money \}\)/);
  assert.ok(!/symbolId|fullName|mobileNumber:/.test(route.replace("'countryIso mobileNumber'", "")), "a person's details in the answer");
});
