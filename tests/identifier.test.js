"use strict";
// Numeric fixtures exercise classification logic only. They never enter the app.
const test = require("node:test");
const assert = require("node:assert/strict");
const model = require("../static/identifier.js");
const a = [80, 13, 60, 140, 32, 82, 8, 460, 0.96, 7];
const b = [143, 24, 118, 261, 45, 136, 17, 840, 0.82, 11];
function group(v) {
  return [-2, 0, 2].map((d) => v.map((x, i) => (i === 8 ? x : x + d)));
}
test("summaries use key holds, overlaps, rhythm and movement without raw events", () => {
  const keys = [
    { t: 0, up: 100 },
    { t: 90, up: 180 },
    { t: 165, up: 245 },
  ];
  const taps = [
    { t: 10, hold: 90 },
    { t: 390, hold: 100 },
    { t: 810, hold: 120 },
  ];
  const vector = model.summarise(keys, taps, { efficiency: 0.95, offset_px: 8 });
  assert.deepEqual(vector, [90, 10, -12.5, 82.5, 7.5, 100, 10, 400, 0.95, 8]);
  assert.ok(model.valid(vector));
});
test("requires two ready profiles and ignores incomplete profiles", () => {
  assert.deepEqual(model.predict([group(a), group(b).slice(0, 2)], a), { reason: "insufficient" });
  assert.deepEqual(model.predict([[b], group(a), group(b)], b), { index: 2 });
});
test("ordering changes only the returned index and never adds the query", () => {
  const query = [81, 13, 60, 141, 33, 82, 9, 465, 0.97, 7];
  const profiles = [group(a), group(b)];
  const snapshot = JSON.stringify(profiles);
  assert.deepEqual(model.predict(profiles, query), { index: 0 });
  assert.deepEqual(model.predict([...profiles].reverse(), query), { index: 1 });
  assert.equal(JSON.stringify(profiles), snapshot);
});
test("refuses to name a winner for overlapping profiles", () => {
  assert.deepEqual(model.predict([group(a), group(a)], a), { reason: "overlap" });
});
test("rejects a distant sample even if one profile is closer", () => {
  assert.deepEqual(
    model.predict([group(a), group(b)], [300, 65, 640, 940, 200, 410, 75, 2350, 0.45, 18]),
    { reason: "distant" },
  );
});
test("malformed input is rejected", () => {
  for (const sample of [null, [], [1, 2], a.concat(3), [NaN, ...a.slice(1)], a.with(8, 1.1)]) {
    assert.deepEqual(model.predict([group(a), group(b)], sample), { reason: "invalid" });
  }
});

const net = require("../static/hybrid.js");
test("attention, feed-forward and convolution gradients agree with finite differences", () => {
  const p = net.init(3),
    dz = net.empty(p);
  const x = Array.from({ length: 10 }, (_, i) => Math.sin(i * 2));
  const loss = () => -Math.log(net.run(p, x)[1]);
  net.run(p, x, dz, 1);
  for (let i = 0; i < p.length; i++) {
    for (const j of [0, Math.floor(p[i].length / 2), p[i].length - 1]) {
      const w = p[i][j],
        eps = 1e-5;
      p[i][j] = w + eps;
      const high = loss();
      p[i][j] = w - eps;
      const low = loss();
      p[i][j] = w;
      assert.ok(Math.abs((high - low) / (2 * eps) - dz[i][j]) < 1e-6, "layer " + i);
    }
  }
});
test("new samples update the hybrid model and the classifier supports three people", () => {
  const c = [38, 7, 10, 48, 11, 52, 3, 330, 0.9, 10];
  const sets = [group(a), group(b), group(c)];
  assert.deepEqual(model.predict(sets, c), { index: 2 });
  const w = net.init(3),
    fit = net.train(sets.map((g) => g.map((row) => row.map((v) => v / 100))));
  fit.forEach((matrix, i) => assert.notDeepEqual(matrix, w[i]));
});

test("extended timing and curvature summaries exclude event coordinates and key content", () => {
  const keys = [
    { t: 0, up: 100 },
    { t: 90, up: 180 },
    { t: 165, up: 245 },
  ];
  const taps = [
    { t: 0, hold: 20, x: 0, y: 0 },
    { t: 300, hold: 20, x: 100, y: 0 },
    { t: 600, hold: 20, x: 200, y: 0 },
  ];
  const track = [taps[0], { x: 40, y: 10, t: 70 }, taps[1], { x: 140, y: -10, t: 370 }, taps[2]];
  const sample = model.summarise(keys, taps, { efficiency: 0.91, offset_px: 8 }, track);
  assert.ok(model.valid(sample));
  assert.equal(sample.length, 18);
  assert.deepEqual(sample.slice(10), [1, 75, 75, 2.5, 50, 230, 0, 0.1]);
  assert.ok(!model.valid(sample.with(10, 2)));
  assert.ok(!model.valid(sample.with(12, 1)));
});
const extended = (row, k) => [...row, 0.17, 95, 160, 39, 132 + k, 236 + k, 38, 0.08];
test("every eligible enrolment round is evaluated once, and held-out queries cannot train", () => {
  const ga = group(a).map((v, j) => extended(v, j));
  const gb = group(b).map((v, j) => extended(v, j + 125));
  const groups = [ga, [a], gb];
  const snapshot = JSON.stringify(groups);
  const fit = model.train(groups);
  assert.equal(fit.report.samples, 6);
  assert.equal(fit.report.wide, true);
  assert.equal(fit.report.people, 2);
  for (const t of [fit.report.base, fit.report.ensemble])
    assert.equal(t.correct + t.wrong + t.uncertain, 6);
  const report = structuredClone(fit.report);
  const trial = extended(b, 130);
  assert.equal(fit.compare([trial]).selected.index, 2);
  assert.equal(fit.compare([trial, trial]).selected.index, 2);
  assert.equal(fit.compare([extended(a, 1), trial]).selected.reason, "inconsistent");
  assert.throws(() => fit.compare([trial, trial, trial, trial]), /invalid/);
  assert.throws(() => fit.compare([]), /invalid/);
  assert.deepEqual(fit.report, report);
  assert.equal(JSON.stringify(groups), snapshot);
});
test("old samples continue working even during an upgrade", () => {
  const ga = group(a);
  ga[1] = extended(a, 2);
  const fit = model.train([ga, group(b).map((v, j) => extended(v, 100 + j))]);
  assert.equal(fit.report.wide, false);
  assert.equal(fit.compare([extended(a, 5)]).selected.index, 0);
});
test("selection will not trade more wrong names for fewer uncertain decisions", () => {
  const base = { correct: 3, wrong: 1, uncertain: 2 };
  assert.ok(!model.selectVariant(base, { correct: 4, wrong: 2, uncertain: 0 }));
  assert.ok(!model.selectVariant(base, { correct: 2, wrong: 0, uncertain: 4 }));
  assert.ok(model.selectVariant(base, { correct: 4, wrong: 1, uncertain: 1 }));
  const counts = model.emptyCounts();
  model.count(counts, { index: 1 }, 1);
  model.count(counts, { index: 1 }, 0);
  model.count(counts, { reason: "weak" }, 1);
  assert.deepEqual(counts, { correct: 1, wrong: 1, uncertain: 1 });
});
test("combined outcomes update one result without inflating fresh accuracy", () => {
  const book = model.scorecard(),
    trial = Symbol();
  const pending = { reason: "weak" },
    right = { index: 2 },
    wrong = { index: 1 };
  book.record(trial, 1, 2, wrong, pending);
  book.record(trial, 2, 2, wrong, pending);
  book.record(trial, 3, 2, wrong, right);
  book.record(trial, 3, 2, wrong, right);
  book.record(Symbol(), 1, -1, wrong, wrong);
  assert.deepEqual(book.previous, { correct: 0, wrong: 1, uncertain: 0 });
  assert.deepEqual(book.selected, { correct: 0, wrong: 0, uncertain: 1 });
  assert.deepEqual(book.combined, { correct: 1, wrong: 0, uncertain: 0 });
  const reset = model.scorecard();
  reset.record(trial, 2, 2, wrong, right);
  assert.deepEqual(reset.combined, model.emptyCounts());
});
