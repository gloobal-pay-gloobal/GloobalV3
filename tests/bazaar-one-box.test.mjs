// Bazaar search: one plain box. "rasoi ghar" is rasoi.ghar, the list while
// typing is the best seven, and a known place puts nearer shops first
// without leaving anybody out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const bz = require("../server/lib/bazaar.js");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const src = read("frontend/features/bazaar/bazaar.jsx");
const server = read("server/server.js");
const api = read("backend/services/api/gloobalApi.js");

const at = src.indexOf("function bazaarSearchParts");
const parts = new Function(`${src.slice(at, src.indexOf("\n}", at) + 2)}; return bazaarSearchParts;`)();

test("a space or a dot splits the name; one word stays one word", () => {
  assert.deepEqual(parts("rasoi ghar"), { first: "rasoi", last: "ghar" });
  assert.deepEqual(parts("rasoi.ghar"), { first: "rasoi", last: "ghar" });
  assert.deepEqual(parts("  rasoi   ghar "), { first: "rasoi", last: "ghar" });
  assert.deepEqual(parts("rasoi"), { first: "rasoi", last: "" });
  assert.deepEqual(parts("rasoi "), { first: "rasoi", last: "" }, "a space just typed is not a second part yet");
  assert.deepEqual(parts("रसोई घर"), { first: "रसोई", last: "घर" });
  assert.deepEqual(parts(""), { first: "", last: "" });
});

test("while typing the list is the best seven, with the rest one tap away", () => {
  assert.match(src, /var BAZAAR_TYPING_TOP = 7;/);
  assert.match(src, /\(query && !showAllTyped \? shown\.slice\(0, BAZAAR_TYPING_TOP\) : shown\)\.map/);
  assert.match(src, /data-testid="bazaar-show-all"/);
  assert.match(src, /useEffect59\(\(\) => \{ setShowAllTyped\(false\); \}, \[query\]\);/, "a new search starts short again");
});

test("a found shop is written with its dot", () => {
  assert.match(src, /\{query && s\.handle \? s\.handle : creatorDisplayName\(s\)\}/);
});

test("typing never asks for location: it is read only when already allowed", () => {
  const i = src.indexOf("const [quietHere, setQuietHere]");
  const block = src.slice(i, i + 900);
  assert.match(block, /navigator\.permissions\.query\(\{ name: "geolocation" \}\)/);
  assert.match(block, /if \(!p \|\| p\.state !== "granted"\) return;/);
});

test("the place is sent for order only, with a typed search and no circle", () => {
  assert.match(api, /else if \(q && from\) \{ p\.set\("fromLat", String\(from\.lat\)\); p\.set\("fromLng", String\(from\.lng\)\); \}/);
  assert.match(server, /const from = q && !near \? bazaar\.bazaarFrom\(req\.query\) : null;/);
  assert.match(server, /if \(!near && from && p\.addressPublic === true\)/, "only a shop that shows its address gets a distance");
  assert.equal(bz.bazaarFrom({}), null);
  assert.equal(bz.bazaarFrom({ fromLat: "x", fromLng: "1" }), null);
  assert.equal(bz.bazaarFrom({ fromLat: "91", fromLng: "1" }), null);
  assert.deepEqual(bz.bazaarFrom({ fromLat: "19.07", fromLng: "72.87" }), { lat: 19.07, lng: 72.87 });
});

test("from a known place: exact name, then nearest, then the rest by most paid; nobody dropped", () => {
  const rows = [
    { _id: "far", handle: "rasoi.far", distanceM: 9000 },
    { _id: "none", handle: "rasoi.none" },
    { _id: "near", handle: "rasoi.near", distanceM: 300 },
    { _id: "busy", handle: "rasoi.busy" },
    { _id: "exact", handle: "rasoi.ghar", distanceM: 50000 }
  ];
  const vol = new Map([["busy", { d1: 90, d7: 90 }], ["far", { d1: 50, d7: 50 }], ["none", { d1: 1, d7: 1 }]]);
  const from = { lat: 19, lng: 72 };
  assert.deepEqual(bz.bazaarRank(rows, vol, { q: "rasoi.ghar", from }).map((r) => r._id), ["exact", "near", "far", "busy", "none"]);
  // Without a place the order is what it always was.
  assert.deepEqual(bz.bazaarRank(rows, vol, { q: "rasoi.ghar" }).map((r) => r._id), ["exact", "busy", "far", "none", "near"]);
  // A chosen order (Top rated, New...) is not overridden.
  assert.deepEqual(bz.bazaarRank(rows, vol, { q: "rasoi", from, sort: "week" }).map((r) => r._id)[0], "busy");
});
