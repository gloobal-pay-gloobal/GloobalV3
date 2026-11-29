// Bazaar: an empty Bazaar is not a failed search, a zero is not counted,
// and the map does not leave a distance behind that nobody chose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../frontend/features/bazaar/bazaar.jsx", import.meta.url), "utf8");
const dash = readFileSync(new URL("../frontend/screens/Dashboard/Dashboard.jsx", import.meta.url), "utf8");

test("nothing typed and nothing filtered says the Bazaar is empty, not that a search failed", () => {
  assert.match(src, /!query && !activeCount \? "No shops here yet" : "No shops found"/);
  assert.match(src, /!query \? "Shops show here as they join GLOOBAL\."/);
});

test("the heading shows a count only when there is something to count", () => {
  assert.match(src, /\{heading\}\{shops && shown\.length \? <span/);
});

test("a circle the map switched on is switched off on leaving the map", () => {
  const at = src.indexOf("const leaveMap = () =>");
  const fn = src.slice(at, at + 400);
  assert.match(fn, /setAsMap\(false\)/);
  assert.match(fn, /if \(!nearByMap\) return;/, "a distance the person chose is left alone");
  assert.match(fn, /setNearOn\(false\)/);
  assert.match(src, /if \(!\(nearOn && here\)\) \{ setNearByMap\(true\); await toggleNear\(\); \}/);
  assert.match(src, /onBackToList=\{leaveMap\}/);
  assert.match(src, /setRadius\(km\);\s+setNearByMap\(false\);/, "picking a distance makes it the person's own");
});

test("the search box reads as a shop's name, not a person's", () => {
  assert.match(dash, /placeholder="Shop name"/);
  assert.match(dash, /placeholder="second word"/);
  assert.doesNotMatch(dash, /placeholder="(First|Last) name"/);
});
