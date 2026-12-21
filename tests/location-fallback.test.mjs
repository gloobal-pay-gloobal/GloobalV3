// Reviewer, 21 Dec 2026: "Payment and Bazaar still report location as
// unavailable even when location is enabled." Each check asked one way,
// once: payments a network fix only (fails on Android with Google Location
// Accuracy off, or a laptop with system location off), the Bazaar map GPS
// only (fails indoors). captureBrowserGeoSure asks the other way too.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { loadDomain } from "./harness.mjs";

const d = loadDomain(["captureBrowserGeo", "captureBrowserGeoSure", "LOCATION_STATUS", "LocationObservation"]);

async function withGeo(impl, run) {
  const had = "navigator" in globalThis;
  const prev = had ? globalThis.navigator : undefined;
  Object.defineProperty(globalThis, "navigator", { value: { geolocation: impl }, configurable: true, writable: true });
  try { return await run(); } finally {
    if (had) Object.defineProperty(globalThis, "navigator", { value: prev, configurable: true, writable: true });
    else delete globalThis.navigator;
  }
}
const fix = { coords: { latitude: 14.5995, longitude: 120.9842, accuracy: 20 } };
// A phone that answers only one way. Records what was asked.
const phone = (works, asked) => ({
  getCurrentPosition: (ok, fail, opts) => {
    asked.push(opts);
    const ways = { both: [true, false], gps: [true], network: [false], none: [] }[works];
    if (ways.includes(Boolean(opts.enableHighAccuracy))) ok(fix);
    else fail({ code: 2 });
  }
});

describe("location allowed, one way of finding it broken", () => {
  test("payment: network fix fails, GPS works → location found", async () => {
    const asked = [];
    const o = await withGeo(phone("gps", asked), () => d.captureBrowserGeoSure({ timeoutMs: 200 }));
    assert.equal(o.status, d.LOCATION_STATUS.AVAILABLE);
    assert.deepEqual(asked.map((a) => a.enableHighAccuracy), [false, true], "network first, then GPS");
  });

  test("Bazaar map: GPS fails indoors, network works → location found", async () => {
    const asked = [];
    const o = await withGeo(phone("network", asked), () => d.captureBrowserGeoSure({ timeoutMs: 200, preferHighAccuracy: true }));
    assert.equal(o.status, d.LOCATION_STATUS.AVAILABLE);
    assert.deepEqual(asked.map((a) => a.enableHighAccuracy), [true, false], "GPS first, then network");
  });

  test("a fix from the last minute is accepted (no forced fresh fix)", async () => {
    const asked = [];
    await withGeo(phone("both", asked), () => d.captureBrowserGeoSure({ timeoutMs: 200 }));
    assert.equal(asked.length, 1, "one try is enough when it works");
    assert.ok(asked[0].maximumAge >= 60000, `maximumAge was ${asked[0].maximumAge}`);
  });

  test("a 'no' from the person is final: no second ask", async () => {
    const asked = [];
    const o = await withGeo({ getCurrentPosition: (ok, fail, opts) => { asked.push(opts); fail({ code: 1 }); } },
      () => d.captureBrowserGeoSure({ timeoutMs: 200 }));
    assert.equal(o.status, d.LOCATION_STATUS.DENIED);
    assert.equal(asked.length, 1);
  });

  test("phone location truly off: unavailable, after both ways were tried", async () => {
    const asked = [];
    const o = await withGeo(phone("none", asked), () => d.captureBrowserGeoSure({ timeoutMs: 200 }));
    assert.equal(o.status, d.LOCATION_STATUS.UNAVAILABLE);
    assert.equal(asked.length, 2);
  });

  test("no answer either way: timeout, and it stays within the time it was given", async () => {
    const t0 = Date.now();
    const o = await withGeo({ getCurrentPosition: () => {} }, () => d.captureBrowserGeoSure({ timeoutMs: 300 }));
    assert.equal(o.status, d.LOCATION_STATUS.TIMEOUT);
    assert.ok(Date.now() - t0 < 300 * 2 + 1200, `took ${Date.now() - t0} ms`);
  });
});
