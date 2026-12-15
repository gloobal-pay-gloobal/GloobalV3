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
  assert.match(src, /if \(!\(nearOn && here\)\) \{\s+setNearByMap\(true\);[\s\S]{0,200}if \(!\(await toggleNear\(\)\)\) return;/, "the map opens only once there is a here");
  assert.match(src, /onBackToList=\{leaveMap\}/);
  assert.match(src, /setRadius\(km\);\s+setNearByMap\(false\);/, "picking a distance makes it the person's own");
});

test("the search box does not read as a person's name", () => {
  assert.match(dash, /placeholder="Search shops and items"/);
  assert.doesNotMatch(dash, /placeholder="(First|Last) name"/);
});
