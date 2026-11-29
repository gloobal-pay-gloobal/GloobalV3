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
  assert.match(steps, /testid="gloobal-join-phone" subtitle="Free · one ID for calls, chats and money"/);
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
  assert.match(pad, /function SymbolDialPad\(\{ value, onChange, length, showLogo = true, soundWhileTyping = false, showDots = true \}\)/);
  assert.match(pad, /\{showDots \? <div data-testid="symbol-dial-dots"/);
  assert.match(steps, /soundWhileTyping showDots=\{false\} \/>/);
});

test("with a suggestion under the field, the space above the pad is shared more evenly", () => {
  assert.match(steps, /lowGap=\{suggestion \? 1\.1 : 2\.2\}/);
  assert.match(steps, /<div style=\{\{ flex: lowGap, minHeight: 6 \}\} \/>/);
});
