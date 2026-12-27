// The registration screens, 29 Nov: the GLOOBAL ID mark as the header on
// Helloo's number step too, the number in a card like the code and the ID,
// and no second row of twelve dots under the twelve places.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const steps = read("frontend/features/entry/entrySteps.jsx");
const pad = read("frontend/components/inputs/dialPads.jsx");

test("Helloo's number step has the GLOOBAL ID mark as its header, and says Create", () => {
  assert.doesNotMatch(steps, /Get your <GloobalWordmark/);
  assert.match(steps, /testid="gloobal-join-phone" country=\{country\}/);
  assert.match(steps, /title=\{title \|\| <GloobalLoginHead \/>\}/);
  assert.match(steps, /label=\{login \? "Log in" : "Create"\}/);
});

test("the choose step says Choose", () => {
  assert.match(steps, /label=\{login \? "Log in" : referral \? "Continue" : "Choose"\}/);
});

test("the number sits in a card, ringed green when right and red when wrong", () => {
  assert.match(steps, /field=\{<GloobalFieldCard card=\{card\} tone=\{taken \|\| error \? "bad" : complete \? "ok" : ""\}><GloobalPhoneLine/);
  assert.match(steps, /function GloobalFieldCard\(\{ children, card = T\.surface, tone = "" \}\)/);
});

test("the round pad's own dots are hidden where the twelve places already show progress", () => {
  assert.match(pad, /function SymbolDialPad\(\{ value, onChange, length, showLogo = true, soundWhileTyping = false, showDots = true, dotsSlot = null \}\)/);
  assert.match(pad, /\{showDots \? <div data-testid="symbol-dial-dots"/);
  assert.match(steps, /soundWhileTyping showDots=\{false\} dotsSlot=\{dots\} \/>/);
  assert.match(pad, /\/>\)\}<\/div> : dotsSlot\}/, "the screen's own twelve dots take that place");
});

test("with a suggestion under the field, the space above the pad is shared more evenly", () => {
  // (26 Dec 2026: the locked login card is centred, `locked ? 0.9 :` first.)
  assert.match(steps, /lowGap=\{(?:locked \? 0\.9 : )?suggestion \? 1\.1 : 2\.2\}/);
  assert.match(steps, /<div style=\{\{ flex: lowGap, minHeight: 6 \}\} \/>/);
});

test("no line under the header on the number, ID and invited steps (29 Nov); the code step keeps its own", () => {
  for (const gone of ["Your mobile number · then your PIN", "Your mobile number · we send it a code", "Your 12-symbol ID · then your PIN", "12 symbols · where your money arrives", "you can skip this", "Free · one ID for calls, chats and money"]) assert.ok(!steps.includes(gone), gone);
  assert.match(steps, /subtitle=\{subtitle \|\| <>Sent to \{to\}/, "the code step still says where the code went, with Edit number");
});

test("the ID screens say twelve with twelve dots under the header, filling as symbols go in", () => {
  assert.match(steps, /showDots=\{false\} dotsSlot=\{dots\}/, "in the round pad's top row, beside the ear switch");
  assert.match(steps, /\n    subtitle=\{subtitle\}/, "nothing of them under the header");
  assert.match(steps, /aria-label=\{`\$\{Math\.min\(count, length\)\} of \$\{length\} symbols`\}/);
  assert.match(steps, /marginLeft: i > 0 && i % 4 === 0 \? 6 : 0,/, "four, four and four, like the places");
});

test("the join flow keeps the corner explanations: symbols on the ID step, inviting on the invited step (29 Nov)", () => {
  assert.match(steps, /testid="gloobal-join-id"[^\n]*help=\{<HelpCornerButton onClick=\{\(\) => setHelpOpen\("symbols"\)\} label="What the GLOOBAL ID symbols mean" \/>\}/);
  assert.match(steps, /testid="gloobal-join-referral"[^\n]*help=\{<HelpCornerButton onClick=\{\(\) => setHelpOpen\("referral"\)\} label="How inviting works" \/>\}/);
  assert.match(steps, /<SymbolIdHelpSheet open=\{helpOpen === "symbols"\}/);
  assert.match(steps, /<ReferralHelpSheet open=\{helpOpen === "referral"\}/);
});
