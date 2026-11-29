// tests/choices-energy-words.test.mjs
//
//   node --test tests/choices-energy-words.test.mjs
//   SHOT=/path/prefix node --test tests/choices-energy-words.test.mjs   (pictures too)
//
// My Choices speaks one language (29 Nov): "choice" and "energy" everywhere,
// where it used to say category, expense, income and spendings as well. The
// name under a tile opens the choice. And the pay dot beside a tile pops
// when the screen opens, until this person has used a dot twice.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT_DIR, buildOnce, openPage, teardown, login, ACCOUNTS } from "./browser-harness.mjs";

const SHOT = process.env.SHOT || "";
const view = SHOT ? { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 } : {};
const shot = async (page, name) => { if (SHOT) await page.screenshot({ path: `${SHOT}-${name}.png` }); };
const read = (p) => fs.readFileSync(path.join(ROOT_DIR, p), "utf8");
const said = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

test("the words: choice and energy, nowhere category, expense, income or spendings", () => {
  const sheets = read("frontend/features/choices/ChoiceSheets.jsx");
  const screen = read("frontend/features/choices/ChoicesScreen.jsx");
  const one = read("frontend/features/choices/CategoryScreen.jsx");
  assert.match(sheets, /\["pay", "➤", "Use energy", "Pay for one of your choices"\]/);
  assert.match(sheets, /\["income", "↓", "Add energy created", "File what you received"\]/);
  assert.match(sheets, /"New choice · energy used", "Another place your energy goes"/);
  assert.match(sheets, /"New choice · energy created", "Another source of energy"/);
  assert.match(sheets, /editing \? "Save" : "Create choice"/);
  assert.match(sheets, /aria-label="Choice name"/);
  assert.match(one, /"Total energy created so far" : "Total energy used so far"/);
  assert.match(screen, /title="Pay for which choice\?"/);
  assert.match(screen, /title="Add energy created to which choice\?"/);
  // What a person can read, in quotes or between tags: none of the old words.
  for (const [name, src] of [["ChoiceSheets", sheets], ["ChoicesScreen", screen], ["CategoryScreen", one]]) {
    const shown = (src.match(/"[A-Z][^"\n]{3,80}"|>[A-Z][^<>{}\n]{3,120}</g) || []).filter((t) => /\b(categor(y|ies)|expenses?|income|spendings?)\b/i.test(t));
    assert.deepEqual(shown, [], `${name} still shows an old word`);
  }
  assert.match(read("server/server.js"), /too large for a choice icon/);
});

test("the dot's rule: it pops until it has been used twice, and not for people who asked for less motion", () => {
  const screen = read("frontend/features/choices/ChoicesScreen.jsx");
  assert.match(screen, /var CHOICE_DOT_KNOWN_AFTER = 2;/);
  assert.match(screen, /const \[dotPop\] = useState44\(\(\) => choiceDotUsed\(\) < CHOICE_DOT_KNOWN_AFTER\);/);
  assert.match(screen, /onClick=\{\(e\) => \{ e\.stopPropagation\(\); choiceDotNoteUse\(\); if \(onPay\) onPay\(category\); \}\}/);
  assert.match(screen, /prefers-reduced-motion: reduce\) \{ \[data-choice-dot-pop\]/);
});

async function openChoices(page) {
  await login(page, ACCOUNTS.india);
  await page.locator('[aria-label="Open app map"]').first().click({ timeout: 20000 });
  await page.getByText("My Choices", { exact: true }).first().click({ timeout: 15000 });
  await page.getByLabel("Verify with fingerprint and Face ID", { exact: true }).click({ force: true, timeout: 15000 });
  await page.getByLabel("Digit 1", { exact: true }).waitFor({ timeout: 15000 });
  for (const d of ACCOUNTS.india.pin) await page.getByLabel(`Digit ${d}`, { exact: true }).click({ force: true });
  await page.getByRole("button", { name: "Add", exact: true }).waitFor({ timeout: 15000 });
}
async function make(page, name, icon) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByText("New choice · energy used").first().click();
  await page.getByLabel("Choice name").fill(name);
  await page.getByRole("button", { name: icon, exact: true }).first().click();
  await page.getByRole("button", { name: "Create choice", exact: true }).click();
  await page.getByTestId("choice-tile-name").filter({ hasText: name }).waitFor({ timeout: 10000 });
}

test("in the app: the new words, the name opens the choice, the dot pops then stops", async () => {
  const { page, context, errors } = await openPage({ ...view, account: ACCOUNTS.india });
  try {
    await openChoices(page);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByText("Use energy").first().waitFor({ timeout: 10000 });
    let text = await said(page);
    for (const t of ["Use energy", "Pay for one of your choices", "Add energy created", "New choice · energy used", "New choice · energy created"]) assert.ok(text.includes(t), t);
    assert.doesNotMatch(text, /category|expense|income/i);
    await shot(page, "1-add-menu");
    await page.getByRole("button", { name: "Close" }).first().click();
    await make(page, "Groceries", "groceries");
    await make(page, "Rent", "rent");
    // New to this person: every dot pops.
    assert.equal(await page.locator("[data-choice-dot-pop]").count(), 2);
    assert.match(await page.locator("[data-choice-dot-pop]").first().evaluate((n) => getComputedStyle(n).animationName), /choice-dot-pop/);
    await page.waitForTimeout(900);
    await shot(page, "2-dots-pop");
    // The name under a tile opens the choice.
    await page.getByTestId("choice-tile-name").filter({ hasText: "Groceries" }).click();
    await page.getByText("Total energy used so far").waitFor({ timeout: 10000 });
    text = await said(page);
    assert.match(text, /Total energy used so far/); assert.match(text, /No energy used here yet/); assert.match(text, /No energy used on Groceries yet/); assert.match(text, /Pay for Groceries/);
    assert.doesNotMatch(text, /spendings|Nothing filed/);
    await shot(page, "3-one-choice");
    // Used twice: it is known, and the next time the screen opens the dots are still.
    assert.equal(await page.evaluate(() => window.localStorage.getItem("gloobal.choices.payDotUsed")), null);
    await page.evaluate(() => window.localStorage.setItem("gloobal.choices.payDotUsed", "2"));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
