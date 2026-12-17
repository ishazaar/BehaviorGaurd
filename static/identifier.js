"use strict";
// Profiles store the existing ten numerical summaries. No name or raw events
// enter training, standardisation, rejection checks or inference.
const Identifier = (() => {
  const minimum = 3;
  const maxSamples = 15;
  const maxPeople = 24;
  const median = (data) => {
    const s = [...data].sort((a, b) => a - b);
    const i = Math.floor(s.length / 2);
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  };
  const spread = (data, centre) => median(data.map((v) => Math.abs(v - centre)));

  // Summarise in memory. Neither key values nor the ordered event stream are saved.
  function summarise(strokes, taps, features) {
    const holds = strokes.map((s) => s.up - s.t);
    const gaps = strokes.slice(1).map((s, i) => s.t - strokes[i].up);
    const intervals = strokes.slice(1).map((s, i) => s.t - strokes[i].t);
    const clicks = taps.map((p) => p.hold);
    const times = taps.slice(1).map((p, i) => p.t - taps[i].t);
    const hold = median(holds);
    const interval = median(intervals);
    return [
      hold,
      spread(holds, hold),
      median(gaps),
      interval,
      spread(intervals, interval),
      median(clicks),
      spread(clicks, median(clicks)),
      median(times),
      features.efficiency,
      features.offset_px,
    ];
  }
  const valid = (v) =>
    Array.isArray(v) &&
    v.length === 10 &&
    v.every((x, i) => Number.isFinite(x) && Math.abs(x) < 1e7 && (i === 2 || x >= 0)) &&
    v[8] <= 1 &&
    v[8] > 0 &&
    v[3] > 0 &&
    v[7] > 0;

  // Express differences in comparable units. Timing features use a log transform
  // to limit the effect of pauses. Flight time can be negative for overlapping keys.
  function transform(v) {
    const log = (i, offset, scale) => Math.log(v[i] + offset) / scale;
    return [
      log(0, 15, 0.22),
      log(1, 10, 0.48),
      Math.asinh(v[2] / 90) / 0.46,
      log(3, 30, 0.24),
      log(4, 18, 0.45),
      log(5, 20, 0.31),
      log(6, 15, 0.48),
      log(7, 80, 0.28),
      v[8] / 0.082,
      v[9] / 5,
    ];
  }
  function distance(a, b) {
    return Math.sqrt(a.reduce((sum, x, i) => sum + (x - b[i]) ** 2, 0) / a.length);
  }
  function mean(rows) {
    return rows[0].map((_, j) => rows.reduce((acc, r) => acc + r[j], 0) / rows.length);
  }
  function predict(groups, sample) {
    if (!valid(sample)) return { reason: "invalid" };
    const ready = groups
      .map((g, index) => ({ g, index }))
      .filter(({ g }) => g.length >= minimum && g.every(valid));
    if (ready.length < 2) return { reason: "insufficient" };
    const points = ready.map(({ g }) => g.map(transform));
    const all = points.flat(),
      centre = mean(all);
    const scales = mean(all.map((v) => v.map((x, i) => (x - centre[i]) ** 2))).map((x) =>
      Math.max(0.47, Math.sqrt(x)),
    );
    const normalise = (v) =>
      v.map((a, i) => Math.max(-4, Math.min(4, (a - centre[i]) / scales[i])));
    const query = transform(sample);
    const net = typeof module !== "undefined" ? require("./hybrid.js") : Hybrid;
    const model = net.train(points.map((g) => g.map(normalise)));
    const scores = net.run(model, normalise(query));
    if (!scores.every(Number.isFinite)) return { reason: "error" };
    const order = Array.from(scores.keys()).sort((a, b) => scores[b] - scores[a]);
    const [best, second] = order;
    // A high softmax output can still occur for unfamiliar behaviour. Use
    // within-profile variation to veto a result, never to select a different name.
    const checks = points.map((g) => {
      const c = mean(g);
      const scatter = median(g.map((v) => distance(v, c)));
      return { d: distance(query, c), radius: Math.max(0.65, Math.min(1.65, 2.25 * scatter)) };
    });
    if (checks.every((c) => c.d > c.radius)) return { reason: "distant" };
    if (checks[best].d > checks[best].radius) return { reason: "conflict" };
    if (
      scores[best] - scores[second] < 0.18 ||
      checks.some((c, i) => i !== best && c.d <= checks[best].d + 0.1)
    )
      return { reason: "overlap" };
    if (scores[best] < 0.65) return { reason: "weak" };
    return { index: ready[best].index };
  }
  return { minimum, maxSamples, maxPeople, summarise, valid, predict };
})();
if (typeof module !== "undefined") module.exports = Identifier;
