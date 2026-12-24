// The one question behind a receipt's "Reveal my share" (24 Dec 2026): the
// Hooman Score asks nothing on its own screen any more, and these are the
// rules that pick each receipt's question. Pure functions, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const H = require("../lib/hoomanScore.js");
const DAY = "2026-12-24";
const pick = (answers, hint = "") => H.pickReceiptQuestion(answers, { hint, today: DAY });
const ans = (pillar, item, day = DAY, source = "payment", i = 0) => ({ pillar, item, day, source, transactionId: `t${pillar}${item}${day}${i}` });

test("the question fits what was paid for", () => {
  assert.deepEqual(pick([], "Food"), { pillar: "self", item: "food", why: "fits" });
  assert.deepEqual(pick([], "groceries for the week"), { pillar: "self", item: "food", why: "fits" });
  assert.equal(pick([], "electricity bill").item, "energy", "a bill for electricity is about energy, not budgeting");
  assert.equal(pick([], "water bill").item, "water");
  assert.equal(pick([], "Rent").pillar, "finance");
  assert.equal(pick([], "medicine").item, "health");
  assert.equal(pick([], "school fees").item, "education");
  assert.equal(pick([], "for mom").item, "family");
});

test("with no hint (or nothing it fits): the part asked longest ago, its topic asked longest ago", () => {
  assert.deepEqual(pick([]), { pillar: "self", item: "health", why: "next" });
  // Self was asked today; Community never: Community comes next.
  assert.equal(pick([ans("self", "health")]).pillar, "community");
  assert.equal(pick([], "zzz nothing here").why, "next");
});

test("three a day, then straight to the share", () => {
  const three = [ans("self", "health", DAY, "payment", 1), ans("community", "trust", DAY, "payment", 2), ans("environment", "water", DAY, "payment", 3)];
  assert.deepEqual(pick(three, "Food"), { pillar: null, item: null, why: "enough_today" });
  // Yesterday's don't count toward today.
  const yesterday = three.map((a) => ({ ...a, day: "2026-12-23" }));
  assert.notEqual(pick(yesterday).pillar, null);
  assert.equal(H.HOOMAN_RECEIPT_PER_DAY, 3);
});

test("a topic waits a week; the hint then falls back to another topic", () => {
  const food = [ans("self", "food", "2026-12-19", "payment")];
  assert.notEqual(pick(food, "Food").item, "food", "food asked 5 days ago came up again");
  const old = [ans("self", "food", "2026-12-17", "payment")];
  assert.equal(pick(old, "Food").item, "food", "after 7 days it may come back");
});

test("Finance once a month per topic; 'how are you feeling' never after a payment", () => {
  const thisMonth = [ans("finance", "budgeting", "2026-12-02", "payment")];
  assert.notEqual(pick(thisMonth, "rent").item, "budgeting");
  for (let i = 0; i < 40; i += 1) {
    const day = `2026-${String(1 + (i % 12)).padStart(2, "0")}-01`;
    const p = H.pickReceiptQuestion([], { hint: i % 2 ? "feeling" : "", today: day });
    assert.notEqual(`${p.pillar}.${p.item}`, "self.mental");
  }
});

test("each part counts on its own and says when it is settled (three topics)", () => {
  const recs = ["health", "food"].map((item) => ({ pillar: "self", item, kind: "scale", value: "5", points: 25, day: DAY, source: "payment", createdAt: new Date().toISOString() }));
  let score = H.computeHoomanScore(recs, { today: DAY });
  assert.equal(score.categories.self.answered, 2);
  assert.equal(score.categories.self.settled, false);
  recs.push({ ...recs[0], item: "sleep" });
  score = H.computeHoomanScore(recs, { today: DAY });
  assert.equal(score.categories.self.settled, true);
  assert.equal(score.categories.community.score, null, "an unanswered part has no score, rather than borrowing one");
});
