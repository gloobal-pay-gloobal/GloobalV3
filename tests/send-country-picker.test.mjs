// tests/send-country-picker.test.mjs
//
//   node --test tests/send-country-picker.test.mjs
//
// Choosing who you are paying starts with choosing where they are, and on
// the Send screen that was a six-column grid of 194 unlabelled flags.
//
// ── What was wrong with it ──────────────────────────────────────────────
//
// YOU COULD NOT TELL WHAT YOU WERE PICKING. Typing "ind" left two flags
// side by side with no names — India and Indonesia — and no way to choose
// between them without recognising both at 26 pixels wide.
//
// THE SEARCH COULD NOT FIND THINGS. `name.includes(q)` meant "IN" matched
// Argentina and Finland but not India, and "US" matched Belarus and
// Cyprus but not the United States, because an ISO code was never
// compared. Nothing was ranked either, so "united" buried the United
// Kingdom under whatever the source list happened to hold first.
//
// IT OVERFLOWED ITS OWN BOX. Six 36px cells plus five 6px gaps plus
// padding came to 266px inside a 264px panel, so it grew a horizontal
// scrollbar it could never usefully scroll.
//
// The measurements that caught the last of those came from a browser, not
// from reading the CSS. These tests hold the fixes in place.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { loadDomain, readSource } from "./harness.mjs";

const { ALL_COUNTRIES, countrySearch, countryMatches, countrySearchRank } =
  loadDomain(["ALL_COUNTRIES", "countrySearch", "countryMatches", "countrySearchRank"]);

const SEND = "frontend/screens/SendMoney/SendMoney.jsx";
const code = (relPath) => readSource(relPath)
  .replace(/(^|[\s{(,])\/\*[\s\S]*?\*\//g, "$1")
  .replace(/^\s*\/\/.*$/gm, "");

const names = (query) => countrySearch(ALL_COUNTRIES, query).map((c) => c.name);

describe("the search finds what people actually type", () => {
  test("a two-letter ISO code finds its country, and finds it first", () => {
    assert.equal(names("IN")[0], "India");
    assert.equal(names("in")[0], "India");
    assert.equal(names("US")[0], "United States");
    assert.equal(names("GB")[0], "United Kingdom");
  });

  test("a dialling code finds its country, with or without the plus", () => {
    assert.equal(names("+91")[0], "India");
    assert.equal(names("91")[0], "India");
    assert.equal(names("+44")[0], "United Kingdom");
  });

  test("a name prefix beats a letter sequence buried mid-word", () => {
    // "ind" used to return India and Indonesia in source order, which
    // happened to be right, and "united" put the United Kingdom fifth.
    const ind = names("ind");
    assert.equal(ind[0], "India");
    assert.ok(ind.indexOf("Indonesia") > 0, "Indonesia should still be found");

    const united = names("united");
    assert.ok(united.indexOf("United States") <= 1, `United States came ${united.indexOf("United States")}th`);
    assert.ok(united.indexOf("United Kingdom") <= 1, `United Kingdom came ${united.indexOf("United Kingdom")}th`);
  });

  test("a word inside the name is found", () => {
    assert.equal(names("kingdom")[0], "United Kingdom");
  });

  test("an exact name wins outright", () => {
    assert.equal(names("india")[0], "India");
    assert.equal(names("japan")[0], "Japan");
  });

  test("nothing matching returns nothing, rather than everything", () => {
    assert.deepEqual(names("zzzqqx"), []);
  });

  test("an empty query returns the list as it stands, in its own order", () => {
    // The list's order is a decision of its own — India leads it, see
    // country-order.test.mjs — and searching for nothing must not disturb it.
    assert.deepEqual(countrySearch(ALL_COUNTRIES, ""), ALL_COUNTRIES);
    assert.deepEqual(countrySearch(ALL_COUNTRIES, "   "), ALL_COUNTRIES);
  });

  test("ranking is stable, so results do not reshuffle mid-word", () => {
    // Ties keep source order. Without this a list jumps about while
    // somebody is still typing, and they click the wrong row.
    const tied = countrySearch(ALL_COUNTRIES, "a").filter((c) => countrySearchRank(c, "a") === 5);
    const sourceOrder = ALL_COUNTRIES.filter((c) => tied.includes(c));
    assert.deepEqual(tied, sourceOrder);
  });

  test("countryMatches still answers for the screens that only filter", () => {
    // Coverage and registration call it directly; they gain the ISO match
    // and must not lose anything.
    const india = ALL_COUNTRIES.find((c) => c.iso === "IN");
    assert.equal(countryMatches(india, "ind"), true);
    assert.equal(countryMatches(india, "IN"), true);
    assert.equal(countryMatches(india, "+91"), true);
    assert.equal(countryMatches(india, ""), true);
    assert.equal(countryMatches(india, "zzz"), false);
  });

  test("every country can be found by its own name and its own code", () => {
    // A country nobody can reach is a country nobody can pay.
    for (const country of ALL_COUNTRIES) {
      assert.ok(countryMatches(country, country.name), `${country.name} cannot be found by name`);
      if (country.iso) {
        assert.ok(countryMatches(country, country.iso), `${country.name} cannot be found by ISO`);
      }
    }
  });
});

// (24 Dec 2026) Send's pop-over list overlapped its own dial pad and Search
// button ("the UI is broken here"); Send now opens the same full-screen list
// as sign-in and the home search bar: CountryPickerScreen, seven ranked by
// members on show, every other country by search. What the pop-over got
// right is kept there: rows name their country and code, "not live yet" said
// once and quietly, an empty search says what to try, listbox semantics.
describe("Send uses the full-screen country list", () => {
  const src = code(SEND);
  const picker = (() => { const all = code("frontend/components/dialogs/registerLogin.jsx"); const at = all.indexOf("function CountryPickerScreen("); return all.slice(at, all.indexOf("\n}\n", at)); })();

  test("Send opens CountryPickerScreen, not its own pop-over", () => {
    assert.match(src, /countryDropdownOpen && <div data-testid="send-country-picker"[^>]*><CountryPickerScreen/);
    assert.doesNotMatch(src, /className="country-menu"/, "the pop-over list is back");
    assert.match(src, /onSelect=\{\(c\) => selectSearchCountry\(c\)\}/);
  });
  test("seven on show, ranked by recent activity (members of all time on an older server); the rest by search", () => {
    assert.match(picker, /const top = countryPickerTopSeven\(countries, topCountries, counts\);/);
    assert.match(picker, /api\.getCountryRanking\(rank\.period\)/);
    assert.match(picker, /api\.getPlatformCountryCounts\(\)/);
    assert.match(src, /rankBy="payments"/, "Send ranks by payments");
    assert.match(picker, /Search for any of the other \{others\} countries/);
  });
  test("the seven are drawn as a flower: number 1 in the middle, 2 to 7 around it", () => {
    assert.match(picker, /<CountryTopFlower top=\{top\}/);
    const all = code("frontend/components/dialogs/registerLogin.jsx");
    // (27 Dec 2026) Number 1 in the middle at the biggest size; the sizes
    // step down by rank (COUNTRY_RANK_SIZES).
    assert.match(all, /if \(i === 0\) return \{ x: cx, y: cy, d \};/);
    assert.match(all, /var COUNTRY_RANK_SIZES = \[92, /);
    assert.match(all, /const a = \(-90 \+ \(i - 1\) \* 60\) \* Math\.PI \/ 180;/);
  });
  test("a flag's numbers come on a tap, in one small card; Choose (or a second tap) picks it", () => {
    assert.match(picker, /onSelect=\{\(c\) => \(peekIso === c\.iso \? onSelect\(c\) : setPeekIso\(c\.iso\)\)\}/);
    assert.match(picker, /<CountryPeekCard c=\{top\.find/);
    assert.ok(!/<CountryRaceCard /.test(picker), "the bars card is back on the list");
    const all = code("frontend/components/dialogs/registerLogin.jsx");
    assert.match(all, /is next in line, /);
    assert.match(all, /to pass \{above\.name\} for #\{at\}/);
  });
  test("a row carries a name and a dialling code, not just a flag", () => {
    assert.match(picker, /\{c\.name\}<\/span>/);
    assert.match(picker, /\{c\.dialCode\}<\/span>/);
  });
  test("where Gloobal operates is said once and quietly", () => {
    assert.doesNotMatch(picker, /countryGlowStyle\(ACTIVE_ISO_SET/);
    assert.match(picker, /not live yet/);
  });
  test("an empty result says so, and says what to try", () => {
    assert.match(picker, /No country matches/);
    assert.match(picker, /Try its name, or its dialling code/);
  });
  test("the list is reachable by keyboard and announced as a list", () => {
    assert.match(picker, /role="listbox"/);
    assert.match(picker, /role="option"/);
    assert.match(picker, /aria-selected=\{isActive\}/);
  });
  test("a row's label carries everything its text does", () => {
    assert.match(picker, /aria-label=\{`\$\{rank \? `Number \$\{rank\}, ` : ""\}\$\{c\.name\}, \$\{c\.dialCode\}/);
  });
});

