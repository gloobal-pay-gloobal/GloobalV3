// tests/api-routes-exist.test.mjs
//
// Every server address the app calls exists on the server (audit, 3 Dec
// 2026). The app called GET /api/geo/search for months while no such route
// existed: the 404 was caught and every place search quietly found nothing.
// This reads the code only — no server, no database:
//
//   - the server's routes: every app.get/post/put/patch/delete in
//     server/server.js and server/lib/*.js ("/:id" and "${…}" parts match
//     any one segment);
//   - the app's calls: every "/api/…" address in the API client and the
//     screens ("${…}" parts are one segment, a "?…" query is dropped).
//
//   node --test tests/api-routes-exist.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(ROOT, p), "utf8");
const walk = (dir) => readdirSync(path.join(ROOT, dir)).flatMap((n) => {
  const p = path.join(dir, n);
  return statSync(path.join(ROOT, p)).isDirectory() ? walk(p) : [p];
});

// Addresses still in the client for history but called by nothing: the
// GLOOBAL Coin routes were removed from the server when Coin was retired
// (server.js says so); only Coin history is still read, and it is served.
const KNOWN_UNSERVED = new Set([
  "GET /api/coin/*", "GET /api/coin/supply", "GET /api/coin/holders", "GET /api/coin/holders/*",
  "POST /api/coin/mint", "POST /api/coin/redeem", "POST /api/coin/send",
]);

function serverRoutes() {
  const files = ["server/server.js", ...walk("server/lib").filter((f) => f.endsWith(".js"))];
  const routes = [];
  const re = /app\.(get|post|put|patch|delete)\(\s*(['`])(\/[^'`]*)\2/g;
  for (const f of files) {
    const src = read(f);
    let m;
    while ((m = re.exec(src))) {
      const method = m[1].toUpperCase();
      const raw = m[3];
      // `/api/admin/reports/:kind/:id/${action}` and similar: a ":name" or
      // "${…}" segment is any one segment.
      const segs = raw.replace(/\/+$/, "").split("/").map((seg) => (seg.startsWith(":") || seg.includes("${") ? "*" : seg.toLowerCase()));
      routes.push({ method, raw, segs, file: f });
    }
  }
  return routes;
}

function clientCalls() {
  const files = ["backend/services/api/gloobalApi.js", ...walk("frontend").filter((f) => /\.(js|jsx)$/.test(f))];
  const calls = [];
  // gloobalApiClient.get("/api/…") / .post(`/api/…`, …) and fetch-style
  // helpers that take the address first.
  const re = /\.(get|post|put|patch|delete)\(\s*(["'`])(\/api\/[^"'`]*)\2/g;
  for (const f of files) {
    const src = read(f);
    let m;
    while ((m = re.exec(src))) {
      const method = m[1].toUpperCase();
      // A "${…}" right after a "/" is a segment; anywhere else it adds a
      // query (`/api/projects${query ? …}`), so the address ends there.
      let address = m[3].split("?")[0];
      address = address.replace(/([^/])\$\{.*$/, "$1").replace(/\$\{[^}]*\}?/g, "*").replace(/\/+$/, "");
      calls.push({ method, address, segs: address.split("/").map((x) => (x.includes("*") ? "*" : x.toLowerCase())), file: f, line: src.slice(0, m.index).split("\n").length });
    }
  }
  return calls;
}

test("the server's routes are found", () => {
  const routes = serverRoutes();
  assert.ok(routes.length > 300, `only ${routes.length} routes found — this test needs updating`);
});

test("the app's calls are found", () => {
  const calls = clientCalls();
  assert.ok(calls.length > 150, `only ${calls.length} calls found — this test needs updating`);
});

test("every address the app calls has a server route with the same method", () => {
  const routes = serverRoutes();
  const missing = [];
  for (const c of clientCalls()) {
    const key = `${c.method} ${c.address}`;
    if (KNOWN_UNSERVED.has(key)) continue;
    // Segment by segment; "*" on either side is any one segment.
    const served = routes.some((r) => r.method === c.method && r.segs.length === c.segs.length && r.segs.every((seg, i) => seg === "*" || c.segs[i] === "*" || seg === c.segs[i]));
    if (!served) missing.push(`${key}   (${c.file}:${c.line})`);
  }
  assert.deepEqual([...new Set(missing)], [], `calls with no server route:\n${[...new Set(missing)].join("\n")}`);
});

test("the place search the maps use is served", () => {
  const routes = serverRoutes();
  assert.ok(routes.some((r) => r.method === "GET" && r.segs.join("/") === "/api/geo/search".split("/").join("/")));
});
