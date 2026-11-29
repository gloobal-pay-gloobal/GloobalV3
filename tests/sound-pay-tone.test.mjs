// Sound pay: no spoken line any more. A tone before the chirp, picked from
// three; its notes sit under the data band so a listening phone still reads
// the ID, whichever tone is chosen.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const lib = read("frontend/features/nearby/soundPay.js");
const ui = read("frontend/features/nearby/soundPayUi.jsx");
const S = new Function(
  read("backend/utils/gloobalPayLink.js") + lib +
  ";return { soundPayEncode, soundPaySamples, soundPayListener, soundPayToneSamples, soundPayToneFind, SOUND_PAY_TONE_CHOICES, SOUND_PAY_BASE_HZ };"
)();
const ID = "−+×=○□●■−−−+";

test("three tones: the chirp alone, and two short tunes", () => {
  assert.deepEqual(S.SOUND_PAY_TONE_CHOICES.map((t) => t.key), ["classic", "bell", "rise"]);
  assert.equal(S.soundPayToneSamples("classic", 48000).length, 0);
  for (const key of ["bell", "rise"]) {
    const secs = S.soundPayToneSamples(key, 48000).length / 48000;
    assert.ok(secs > 0.4 && secs < 0.8, `${key} is short: ${secs.toFixed(2)} s`);
  }
  assert.equal(S.soundPayToneFind("nonsense").key, "classic", "an unknown choice is the plain chirp");
});

test("every note is well under the data band", () => {
  for (const t of S.SOUND_PAY_TONE_CHOICES) for (const n of t.notes) assert.ok(n[0] <= S.SOUND_PAY_BASE_HZ - 800, `${t.key} ${n[0]} Hz`);
});

test("a listening phone reads the same ID after any tone, and nothing from the tone alone", () => {
  for (const rate of [44100, 48000]) {
    for (const t of S.SOUND_PAY_TONE_CHOICES) {
      const intro = S.soundPayToneSamples(t.key, rate);
      const chirp = S.soundPaySamples(S.soundPayEncode({ gloobalId: ID, side: "person", amount: "500" }), rate);
      const all = new Float32Array(intro.length + chirp.length);
      all.set(intro, 0); all.set(chirp, intro.length);
      const hear = (samples) => { const got = []; const l = S.soundPayListener(rate, (h) => got.push(h)); for (let i = 0; i < samples.length; i += 2048) l.push(samples.subarray(i, i + 2048)); return got; };
      const got = hear(all);
      assert.ok(got.length >= 1, `${t.key} at ${rate}: heard`);
      assert.equal(got[0].gloobalId, ID);
      assert.equal(String(got[0].amount), "500");
      if (intro.length) assert.equal(hear(intro).length, 0, `${t.key}: the tune alone is not an ID`);
    }
  }
});

test("the screen has a tone row and no line to type, record or upload", () => {
  assert.match(ui, /<SoundPayToneRow tone=\{tone\} onPick=\{pickTone\} disabled=\{playing\} \/>/);
  assert.match(ui, /soundPayPlay\(\{ gloobalId, side, amount, tone \}\)/);
  assert.doesNotMatch(ui, /SoundPayLineRow|soundPaySayLine|sound-pay-line|soundPayRecordLine|soundPayClipFromFile/);
  assert.doesNotMatch(lib, /function soundPaySayLine|SOUND_PAY_LINE_PRESETS|function soundPayLineLoad/);
  assert.match(lib, /function soundPayRecordLine\(\)/, "the shop's payment sound still records with it");
  assert.doesNotMatch(ui, /rgba\(124,92,255/, "highlights follow the theme");
});

test("the amount is written as the number, then CEL and the money's sign", () => {
  assert.match(ui, /<GeuTwin amount=\{Number\(amount\) \|\| 0\} currency=\{currency\} own=\{currency\} digits=\{amount\} \/>/);
  assert.doesNotMatch(ui, /\{currencySign\}\{q\}/, "no bare sign in front of the quick amounts");
  assert.doesNotMatch(ui, /Play · \$\{currencySign\}\$\{amount\}/, "nor in front of the amount on Play");
  const dash = read("frontend/screens/Dashboard/Dashboard.jsx");
  assert.match(dash, /currencySign=\{currencySuffix\(collectionCurrency\)\}\s+currency=\{collectionCurrency\}/);
});
