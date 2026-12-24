// tests/hooman-score-screen.test.mjs
//
// The Hooman Score screen, now that answers are saved to the account.
//
// ── What was wrong ───────────────────────────────────────────────────────
//
// Every answer lived in the Dashboard component's state and nowhere else, so
// the score reset to nothing on every reload, on every phone. It was also
// called "Gloobal Human Score" — the name is "Hooman Score".
//
// ── What this pins ───────────────────────────────────────────────────────
//
//   - the name, everywhere a person reads it;
//   - a saved score loads when the screen opens;
//   - nothing is saved before the person agrees, once, in the consent sheet;
//   - the app sends the ANSWER, never its points — the server scores it;
//   - "Not now" keeps answers on this phone, and saving can be turned on later;
//   - "Delete my answers" removes everything and turns saving off.
//
// Since 0180 (founder, 1 Nov): the score shows from the first answer, out of
// 100, in gentle words; a daily check-in of one card per pillar, answered
// with five faces; a weekly attention sum that never counts in a pillar;
// Finance asked monthly; days in a row; a support card.
//
// The fake API scores answers with server/lib/hoomanScore.js itself, so these
// run against the real rules rather than a copy of them.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, login, teardown, ACCOUNTS, text } from "./browser-harness.mjs";
import { readSource } from "./harness.mjs";

const ME = ACCOUNTS.india;
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function openScore(options = {}) {
  const opened = await openPage({ account: ME, ...options });
  await login(opened.page, ME);
  await opened.page.getByRole("button", { name: "Profile", exact: true }).click({ timeout: 15000 });
  await opened.page.getByLabel(/^Hooman Score, (no score yet|\d+ out of 100)/).click({ timeout: 15000 });
  // The circle opens Personal Details now (0245); its Hooman button opens the score.
  await opened.page.locator('[data-pd-action="hooman"]').click({ timeout: 10000 });
  await opened.page.getByText("Hooman Score", { exact: true }).waitFor({ timeout: 10000 });
  return opened;
}

// The harness serves a static build without one start-up asset (a 404 the
// audit traced to the harness, not the app); everything else must be clean.
const pageErrors = (errors) => errors.filter((e) => !/Failed to load resource: .*404/.test(e));

const hoomanCalls = (api, method, path) => api.calls.filter((c) => c.method === method && c.path.split("?")[0] === path);

before(async () => {
  await buildOnce();
});
after(async () => {
  await teardown();
});

describe("the name", () => {
  test("it is Hooman Score, with no Gloobal wordmark in front", () => {
    const dash = readSource("frontend/screens/Dashboard/Dashboard.jsx");
    assert.ok(!dash.includes("Human Score"), "\"Human Score\" is still in the Dashboard");
    assert.ok(!/GloobalWordmark suffix=" Hooman/.test(dash), "the header still carries the Gloobal wordmark");
    const app = readSource("frontend/App.jsx");
    assert.match(app, /key: "ghscore",[^}]*label: "Hooman Score"/);
  });
});

// 24 Dec 2026 (founder): "no question there at all" — the score screen asks
// nothing; every answer comes from the one question behind "Reveal my share"
// (tests/payment-unlock.test.mjs). Four parts, each counted on its own, with
// no combined number; a part says "Getting to know you" until 3 of its 5
// topics are answered.
const ans = (pillar, item, value) => ({ pillar, item, kind: "scale", value, points: [10, 14, 18, 21, 25][Number(value) - 1], day: todayKey(), source: "payment", transactionId: `t-${pillar}-${item}` });

describe("the overview", () => {
  test("first visit: four parts getting to know you, nothing to answer here, never one total", async () => {
    const { page, context, errors } = await openScore();
    try {
      await page.getByTestId("hooman-parts").waitFor({ timeout: 10000 });
      const shown = await text(page);
      assert.match(shown, /Four parts, each counted on its own/);
      assert.match(shown, /Reveal my share/);
      for (const key of ["self", "community", "environment", "finance"]) {
        assert.match(await page.getByTestId(`hooman-part-score-${key}`).innerText(), /Getting to know you/);
      }
      assert.doesNotMatch(shown, /out of 400|Today's check-in/);
      assert.equal(await page.getByRole("button", { name: "Start", exact: true }).count(), 0, "the screen still offers a check-in");
      assert.equal(await page.getByTestId("hooman-overall").count(), 0, "a combined score is back");
      assert.match(shown, /never changes your money or your Creator Share/);
      assert.deepEqual(pageErrors(errors), []);
    } finally {
      await context.close();
    }
  });

  test("each part counts on its own: Self settled at three topics, Community still getting to know you", async () => {
    const { page, context, errors } = await openScore({
      hooman: { [ME.symbolId]: { consented: true, answers: [ans("self", "health", "4"), ans("self", "food", "5"), ans("self", "sleep", "3"), ans("community", "family", "5")] } }
    });
    try {
      await page.getByTestId("hooman-part-score-self").waitFor({ timeout: 10000 });
      await page.waitForFunction(() => /^\d+$/.test((document.querySelector('[data-testid="hooman-part-score-self"]') || {}).innerText || ""), null, { timeout: 10000 });
      assert.equal(await page.getByTestId("hooman-part-score-self").innerText(), "85");
      assert.match(await page.getByTestId("hooman-part-score-community").innerText(), /Getting to know you/, "one topic read as a score");
      const self = await page.getByTestId("hooman-part-self").innerText();
      assert.match(self, /Health · Food · Sleep/);
      assert.match(self, /3 of 5 topics/);
      await page.getByTestId("hooman-saving").getByText("Saved to your account", { exact: false }).waitFor();
      assert.deepEqual(pageErrors(errors), []);
    } finally {
      await context.close();
    }
  });

  test("a part opens to its topics, each with its last answer; none of them asks anything", async () => {
    const { page, context } = await openScore({
      hooman: { [ME.symbolId]: { consented: true, answers: [ans("self", "sleep", "2")] } }
    });
    try {
      await page.getByTestId("hooman-part-self").click();
      await page.getByText("Each answer counts for 30 days", { exact: false }).waitFor();
      const shown = await text(page);
      assert.match(shown, /Sleep[\s\S]*today/);
      assert.match(shown, /Not asked yet/);
      assert.match(shown, /After a payment/);
      assert.match(shown, /Feeling[\s\S]*Not asked after paying/, "Feeling is never asked after a payment, and must not say it is");
      assert.equal(await page.getByRole("button", { name: "Answer", exact: true }).count(), 0);
      assert.match(shown, /Getting to know you/, "the part's header shows a score from one topic");
    } finally {
      await context.close();
    }
  });
});

describe("support", () => {
  test("the lowest face for how you feel shows a gentle card with India's Tele-MANAS line", async () => {
    const { page, context, errors } = await openScore({
      hooman: { [ME.symbolId]: { consented: true, answers: [{ pillar: "self", item: "mental", kind: "scale", value: "1", points: 10, day: todayKey() }] } }
    });
    try {
      const card = page.getByTestId("hooman-support");
      await card.waitFor({ timeout: 10000 });
      const shown = await card.innerText();
      assert.match(shown, /Tele-MANAS · 14416/);
      assert.match(shown, /local emergency number/);
      assert.equal(await card.getByRole("link").getAttribute("href"), "tel:14416");
      await card.getByRole("button", { name: "Not now" }).click();
      assert.equal(await page.getByTestId("hooman-support").count(), 0);
      assert.deepEqual(pageErrors(errors), []);
    } finally {
      await context.close();
    }
  });
});

describe("saying no, and deleting", () => {
  test("before agreeing, nothing is saved; saving can be turned on from the screen", async () => {
    const { page, context, api } = await openScore();
    try {
      await page.getByTestId("hooman-saving").getByText("Answers stay on this phone", { exact: false }).waitFor({ timeout: 10000 });
      assert.equal(hoomanCalls(api, "POST", "/api/hooman/answers").length, 0);
      await page.getByRole("button", { name: "Save to my account" }).click();
      await page.getByTestId("hooman-consent").getByRole("button", { name: "Save my answers" }).click();
      await page.getByTestId("hooman-saving").getByText("Saved to your account", { exact: false }).waitFor({ timeout: 10000 });
      assert.equal(api.state.hooman[ME.symbolId].consented, true);
    } finally {
      await context.close();
    }
  });

  test("Delete my answers removes everything and turns saving off", async () => {
    const { page, context, api } = await openScore({
      hooman: {
        [ME.symbolId]: {
          consented: true,
          answers: [
            { pillar: "self", item: "health", kind: "yesno", value: "yes", points: 25, day: todayKey() },
            { pillar: "community", item: "trust", kind: "yesno", value: "no", points: 10, day: todayKey() }
          ]
        }
      }
    });
    try {
      await page.getByRole("button", { name: "Delete my answers" }).click();
      const sheet = page.getByTestId("hooman-delete");
      await sheet.waitFor();
      await sheet.getByRole("button", { name: "Delete my answers" }).click();
      await page.getByTestId("hooman-saving").getByText("Answers stay on this phone", { exact: false }).waitFor({ timeout: 10000 });
      assert.equal(hoomanCalls(api, "DELETE", "/api/hooman").length, 1);
      assert.deepEqual(api.state.hooman[ME.symbolId], { consented: false, answers: [] });
      await page.getByTestId("hooman-part-score-self").getByText("Getting to know you").waitFor();
    } finally {
      await context.close();
    }
  });
});
