// GLOOBAL Coverage · the chart you can read (30 Nov): bars for the number
// of payments behind the money line, a point read by sliding along the
// chart on its own screen, and one plain line naming the best and the
// quietest day.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ui = read('frontend/features/coverage/CoverageDashboard.jsx');
const charts = read('frontend/features/coverage/coverageCharts.jsx');
const body = ui.slice(ui.indexOf('function coverageBestQuiet('), ui.indexOf('// The chart on its own screen:'));
const coverageBestQuiet = new Function(`${body}; return coverageBestQuiet;`)();
const day = (key, money) => ({ key, money, payments: 1 });
const label = (k) => k; const money = (v) => `₹${v}`;

test('the line under the chart names the best and the quietest day that had payments', () => {
  assert.equal(coverageBestQuiet([day('Sat', 300), day('Sun', 20), day('Mon', 900)], 'day', label, money), 'Best day: Mon, ₹900 · Quietest: Sun, ₹20');
  assert.equal(coverageBestQuiet([day('Sat', 300), day('Sun', 0), day('Mon', 900)], 'day', label, money), 'Best day: Mon, ₹900 · Quietest: Sat, ₹300 · 1 with none');
  assert.equal(coverageBestQuiet([day('09', 5), day('10', 80)], 'hour', label, money), 'Busiest hour: 10, ₹80 · Quietest: 09, ₹5');
  assert.equal(coverageBestQuiet([day('Sat', 0), day('Sun', 0), day('Mon', 900)], 'day', label, money), 'Best day: Mon, ₹900 · 2 days with no payments');
});

test('it says nothing when there is nothing to say', () => {
  assert.equal(coverageBestQuiet([], 'day', label, money), '');
  assert.equal(coverageBestQuiet([day('Mon', 900)], 'day', label, money), '');
  assert.equal(coverageBestQuiet([day('Sun', 0), day('Mon', 0)], 'day', label, money), '');
});

test('bars for payments sit behind the money line; the home chart has them and the line', () => {
  assert.match(charts, /function CoverageAreaChart\(\{ series, previous, value = "money", labelOf, money, axis, highlight, tip, bars, guide \}\)/);
  assert.match(charts, /\{barsEl\}\{guideEl\}\{cur\.length > 1 \? <path/, 'drawn first, so the line is on top');
  assert.match(ui, /money=\{money\} axis=\{\(v\) => coverageMoney\(v, cur\)\} bars="payments" \/>\{coverageBestQuiet\(/, "the short scale in the gutter, so a big figure does not run into the plot");
  assert.match(ui, /data-testid="coverage-home-story"/);
});

test('on its own screen the chart is read by sliding along it', () => {
  assert.match(ui, /<CoverageChartReader view=\{view\} metric=\{metric\} money=\{money\} axisMoney=/);
  assert.match(ui, /onPointerDown=\{pick\} onPointerMove=\{\(e\) => \{ if \(e\.pointerType !== "mouse" \|\| e\.buttons\) pick\(e\); \}\}/);
  assert.match(ui, /touchAction: "pan-y"/, 'the page still scrolls up and down');
  assert.match(ui, /data-testid="coverage-chart-point"/);
  assert.match(ui, /bars=\{metric === "money" \? "payments" : null\} guide \/>/);
});
