"use strict";
// Profiles contain 10 legacy or 18 current numerical summaries. No name or raw events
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
  function summarise(strokes, taps, features, track) {
    const holds = strokes.map((s) => s.up - s.t);
    const gaps = strokes.slice(1).map((s, i) => s.t - strokes[i].up);
    const intervals = strokes.slice(1).map((s, i) => s.t - strokes[i].t);
    const clicks = taps.map((p) => p.hold);
    const times = taps.slice(1).map((p, i) => p.t - taps[i].t);
    const hold = median(holds);
    const interval = median(intervals);
    const base = [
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
    if (!track) return base;
    // Measure the six journeys after release. Distances use the length of
    // each chord so mirror images and screen size do not change their units.
    const reactions = [],
      transit = [],
      bends = [];
    for (let i = 1; i < taps.length; i++) {
      const a = taps[i - 1],
        b = taps[i],
        release = a.t + a.hold;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        squared = dx * dx + dy * dy;
      if (!(squared > 0)) return [];
      let first = b.t,
        bend = 0;
      for (const pt of track) {
        if (pt.t < release || pt.t >= b.t) continue;
        const x = pt.x - a.x,
          y = pt.y - a.y;
        if (x * x + y * y >= 16) first = Math.min(first, pt.t);
        bend = Math.max(bend, Math.abs(dx * y - dy * x) / squared);
      }
      reactions.push(Math.max(0, first - release));
      transit.push(Math.max(0, b.t - first));
      bends.push(bend);
    }
    const ordered = [...intervals].sort((a, b) => a - b);
    return [
      ...base,
      gaps.filter((t) => t < 0).length / gaps.length,
      ordered[Math.floor((ordered.length - 1) * 0.25)],
      ordered[Math.floor((ordered.length - 1) * 0.75)],
      spread(gaps, base[2]),
      median(reactions),
      median(transit),
      spread(times, base[7]),
      median(bends),
    ];
  }
  const valid = (v) =>
    Array.isArray(v) &&
    (v.length === 10 || (v.length === 18 && v[10] <= 1 && v[11] <= v[12])) &&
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
  const net = () => (typeof module !== "undefined" ? require("./hybrid.js") : Hybrid);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  function expanded(row) {
    const log = (i, floor, width) => Math.log(row[i] + floor) / width;
    const base = transform(row);
    return [
      ...base.slice(0, 5),
      row[10] / 0.18,
      log(11, 25, 0.22),
      log(12, 50, 0.28),
      log(13, 20, 0.45),
      ...base.slice(5),
      log(14, 60, 0.46),
      log(15, 80, 0.39),
      log(16, 50, 0.62),
      Math.asinh(row[17] / 0.09),
    ];
  }
  function centres(points) {
    return points.map((g) => g[0].map((_, j) => median(g.map((v) => v[j]))));
  }
  // Keep the previous ten-feature model intact for paired comparisons.
  function baseline(points) {
    const all = points.flat(),
      centre = mean(all);
    const scales = mean(all.map((v) => v.map((x, i) => (x - centre[i]) ** 2))).map((x) =>
      Math.max(0.47, Math.sqrt(x)),
    );
    const scale = (v) => v.map((x, i) => clamp((x - centre[i]) / scales[i], -4, 4));
    return {
      model: net().train(points.map((g) => g.map(scale))),
      scale,
      points,
      centres: points.map(mean),
    };
  }
  // Estimate signal and variation using only training rows. A single unusual
  // enrolment has bounded influence on the two robust members.
  function robust(points, seed) {
    const typical = centres(points),
      centre = mean(typical);
    const between = mean(typical.map((c) => c.map((x, i) => (x - centre[i]) ** 2)));
    const within = mean(
      points.map((g, k) =>
        typical[k].map((c, j) => (1.4826 * median(g.map((v) => Math.abs(v[j] - c)))) ** 2),
      ),
    );
    const weights = between.map((b, i) => clamp((b + 0.18) / (within[i] + 0.18), 0.2, 3));
    const scales = between.map((b, i) => Math.sqrt(Math.max(0.25, b + within[i])));
    const scale = (v) =>
      v.map((x, i) => clamp((x - centre[i]) / scales[i], -3, 3) * Math.sqrt(weights[i]));
    const groups = points.map((g, k) =>
      g.map((v) =>
        scale(
          v.map((x, i) => typical[k][i] + clamp(x - typical[k][i], -2 * scales[i], 2 * scales[i])),
        ),
      ),
    );
    return { model: net().train(groups, seed), scale, points, centres: typical, weights };
  }
  function checks(view, query) {
    function dist(a, b) {
      if (!view.weights) return distance(a, b);
      let total = 0,
        sum = 0;
      for (let j = 0; j < a.length; j++) {
        total += view.weights[j];
        sum += view.weights[j] * (a[j] - b[j]) ** 2;
      }
      return Math.sqrt(sum / total);
    }
    return view.points.map((g, i) => {
      const c = view.centres[i];
      const scatter = median(g.map((v) => dist(v, c)));
      return { d: dist(query, c), radius: clamp(2.25 * scatter, 0.65, 1.65) };
    });
  }
  function vote(view, q) {
    return Array.from(net().run(view.model, view.scale(q)));
  }
  function decide(scores, ranges) {
    if (!scores.every(Number.isFinite)) throw Error("Non-finite prediction");
    const [best, second] = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
    if (ranges.every((c) => c.d > c.radius)) return { reason: "distant" };
    if (ranges[best].d > ranges[best].radius) return { reason: "conflict" };
    if (
      scores[best] - scores[second] < 0.18 ||
      ranges.some((c, i) => i !== best && c.d <= ranges[best].d + 0.1)
    )
      return { reason: "overlap" };
    if (scores[best] < 0.65) return { reason: "weak" };
    return { index: best };
  }
  function fit(groups, wide) {
    const points = groups.map((g) => g.map(transform));
    const original = baseline(points);
    const stable = robust(points, 17977);
    // No missing dimensions are imputed. All participants must have enough
    // extended observations before training an 18-feature member.
    const extra = robust(
      wide ? groups.map((g) => g.filter((r) => r.length === 18).map(expanded)) : points,
      36911,
    );
    return { original, stable, extra, wide };
  }
  function assess(fitted, queries, ensemble) {
    const { original, stable, extra, wide } = fitted;
    const trials = queries.map((row) => {
      const q = transform(row);
      const base = vote(original, q);
      if (!ensemble) return { scores: base, ranges: checks(original, q) };
      const members = [base, vote(stable, q)];
      if (!wide || row.length === 18) members.push(vote(extra, wide ? expanded(row) : q));
      const ranges = checks(stable, q);
      if (wide && row.length === 18) {
        const detail = checks(extra, expanded(row));
        ranges.forEach((c, i) => {
          c.d = (c.d + detail[i].d) / 2;
          c.radius = (c.radius + detail[i].radius) / 2;
        });
      }
      return { scores: mean(members), ranges };
    });
    const outcomes = trials.map((t) => decide(t.scores, t.ranges));
    if (trials.length === 1) return outcomes[0];
    const named = new Set(outcomes.filter((d) => d.index !== undefined).map((d) => d.index));
    if (named.size > 1) return { reason: "inconsistent" };
    const scores = mean(trials.map((t) => t.scores));
    const combined = decide(
      scores,
      scores.map((_, i) => ({
        d: median(trials.map((t) => t.ranges[i].d)),
        radius: trials[0].ranges[i].radius,
      })),
    );
    if (combined.index === undefined) return combined;
    // Two or more in-range observations must support the same neural winner.
    const support = trials.filter(
      (t) =>
        t.ranges[combined.index].d <= t.ranges[combined.index].radius &&
        t.scores[combined.index] === Math.max(...t.scores),
    ).length;
    if (support < 2 || (named.size && !named.has(combined.index)))
      return { reason: "inconsistent" };
    return combined;
  }
  const emptyCounts = () => ({ correct: 0, wrong: 0, uncertain: 0 });
  function count(tally, result, actual) {
    if (result.index === undefined) tally.uncertain++;
    else if (result.index === actual) tally.correct++;
    else tally.wrong++;
  }
  // The UI owns a separate, transient scorecard. No counter or answer is
  // part of the network input, cross-validation, or retraining.
  function scorecard() {
    const previous = emptyCounts(),
      selected = emptyCounts(),
      combined = emptyCounts();
    let pending;
    function record(attempt, round, actual, baseline, decision) {
      if (actual < 0) return;
      if (round === 1) {
        count(previous, baseline, actual);
        count(selected, decision, actual);
        count(combined, decision, actual);
      } else {
        if (
          !pending ||
          pending.id !== attempt ||
          pending.round + 1 !== round ||
          pending.actual !== actual
        )
          return;
        combined.uncertain--;
        count(combined, decision, actual);
      }
      pending = decision.index === undefined && round < 3 ? { id: attempt, round, actual } : null;
    }
    return { previous, selected, combined, record };
  }
  function selectVariant(base, ensemble) {
    return ensemble.correct >= base.correct && ensemble.wrong <= base.wrong;
  }
  function train(groups) {
    const ready = groups
      .map((g, index) => ({ g, index }))
      .filter(({ g }) => g.length >= minimum && g.every(valid));
    if (ready.length < 2) throw Error("insufficient");
    const rows = ready.map((r) => r.g);
    const wide = rows.every((g) => g.filter((v) => v.length === 18).length >= minimum);
    const base = emptyCounts(),
      ensemble = emptyCounts();
    // Assign rounds by collection order within each feature version so no
    // held-out trial enters the fitted scaling, thresholds or weight updates.
    const folds = rows.map((g) => {
      let old = g.filter((r) => r.length === 18).length,
        fresh = 0;
      return g.map((r) => (r.length === 18 ? fresh++ : old++) % 3);
    });
    for (let fold = 0; fold < 3; fold++) {
      const trainRows = rows.map((g, i) => g.filter((_, j) => folds[i][j] !== fold));
      const model = fit(trainRows, wide);
      rows.forEach((g, i) =>
        g.forEach((sample, j) => {
          if (folds[i][j] !== fold) return;
          count(base, assess(model, [sample], false), i);
          count(ensemble, assess(model, [sample], true), i);
        }),
      );
    }
    const useEnsemble = selectVariant(base, ensemble);
    const model = fit(rows, wide);
    const report = {
      base,
      ensemble,
      useEnsemble,
      wide,
      samples: rows.flat().length,
      people: rows.length,
    };
    return {
      report,
      compare(queries) {
        if (
          !Array.isArray(queries) ||
          !queries.length ||
          queries.length > 3 ||
          !queries.every(valid)
        )
          throw Error("invalid");
        const mapped = (r) => (r.index === undefined ? r : { index: ready[r.index].index });
        const previous = mapped(assess(model, [queries[0]], false));
        const selected = mapped(assess(model, queries, useEnsemble));
        return { previous, selected };
      },
    };
  }
  function predict(groups, sample) {
    if (!valid(sample)) return { reason: "invalid" };
    if (groups.filter((g) => g.length >= minimum && g.every(valid)).length < 2)
      return { reason: "insufficient" };
    return train(groups).compare([sample]).selected;
  }
  return {
    minimum,
    maxPeople,
    maxSamples,
    summarise,
    valid,
    train,
    predict,
    emptyCounts,
    count,
    scorecard,
    selectVariant,
  };
})();
if (typeof module !== "undefined") module.exports = Identifier;
