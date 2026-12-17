"use strict";
// A browser-only, two-nearest-examples-per-class classifier. Its inputs have no
// name field. The UI maps a winning index back to its enrolled display name.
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
  function nearest(point, group) {
    const d = group.map((v) => distance(point, v)).sort((a, b) => a - b);
    return (d[0] + d[1]) / 2;
  }
  function predict(groups, sample) {
    if (!valid(sample)) return { reason: "invalid" };
    const query = transform(sample);
    const ranking = [];
    groups.forEach((group, index) => {
      if (group.length < minimum || !group.every(valid)) return;
      const points = group.map(transform);
      const within = points.map((p, i) =>
        nearest(
          p,
          points.filter((_, j) => j !== i),
        ),
      );
      // Classroom heuristics, not calibrated confidence levels.
      const radius = Math.max(0.6, Math.min(1.6, 1.65 * median(within)));
      ranking.push({ index, radius, distance: nearest(query, points) });
    });
    if (ranking.length < 2) return { reason: "insufficient" };
    const [winner, second] = ranking.sort((a, b) => a.distance - b.distance);
    if (winner.distance > winner.radius) return { reason: "distant" };
    if (second.distance - winner.distance < Math.max(0.12, second.distance * 0.16))
      return { reason: "overlap" };
    return { index: winner.index };
  }
  return { minimum, maxSamples, maxPeople, summarise, valid, predict };
})();
if (typeof module !== "undefined") module.exports = Identifier;
