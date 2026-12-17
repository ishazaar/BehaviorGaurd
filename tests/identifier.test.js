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
