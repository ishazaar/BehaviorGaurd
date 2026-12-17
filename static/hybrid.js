"use strict";
/*
 * Small Transformer-CNN for ordered feature summaries. Rows are feature
 * positions, not raw keys. All seven parameter matrices learn from labels.
 * Float64 arrays + an explicit reverse pass keep this runnable offline.
 */
const Hybrid = (() => {
  const D = 6,
    H = 8;
  const zeros = (n) => new Float64Array(n);
  function softmax(x) {
    const peak = Math.max(...x);
    const ex = x.map((v) => Math.exp(v - peak));
    const sum = ex.reduce((a, b) => a + b, 0);
    return ex.map((v) => v / sum);
  }
  function init(classes, length = 10, seed = 9327) {
    if (length !== 10 && length !== 18) throw Error("Invalid feature vector width");
    const pooled = (length / 2) * H;
    const matrix = (a, b) =>
      Float64Array.from({ length: a * b }, () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return ((2 * seed) / 4294967296 - 1) * Math.sqrt(6 / (a + b));
      });
    return [
      matrix(D, D),
      matrix(D, D),
      matrix(D, D),
      matrix(D, H),
      matrix(H, D),
      matrix(3 * D, H),
      matrix(pooled, classes),
      zeros(classes),
    ];
  }
  function linear(x, w, width) {
    const size = w.length / width,
      result = zeros((x.length / size) * width);
    for (let r = 0; r < x.length / size; r++)
      for (let i = 0; i < size; i++)
        for (let j = 0; j < width; j++) result[r * width + j] += x[r * size + i] * w[i * width + j];
    return result;
  }
  // Accumulate shared gradients and return the input derivative.
  function back(x, w, dy, dw, width) {
    const size = w.length / width,
      dx = zeros(x.length);
    for (let r = 0; r < x.length / size; r++)
      for (let i = 0; i < size; i++)
        for (let j = 0; j < width; j++) {
          const g = dy[r * width + j];
          dx[r * size + i] += g * w[i * width + j];
          dw[i * width + j] += x[r * size + i] * g;
        }
    return dx;
  }
  function run(p, z, grad, label, weight = 1) {
    const L = z.length,
      pooled = (L / 2) * H;
    const classes = p[7].length;
    if (p[6].length !== pooled * classes) throw Error("Model and input widths differ");
    const x = zeros(L * D);
    for (let i = 0; i < L; i++) x.set([z[i], -z[i], Math.sin(i), Math.cos(i), i / L, 1], i * D);
    const q = linear(x, p[0], D),
      k = linear(x, p[1], D),
      v = linear(x, p[2], D);
    const att = [],
      ctx = x.slice(),
      scale = 1 / Math.sqrt(D);
    for (let i = 0; i < L; i++) {
      const logits = zeros(L);
      for (let j = 0; j < L; j++)
        for (let d = 0; d < D; d++) logits[j] += q[i * D + d] * k[j * D + d] * scale;
      const a = softmax(logits);
      att.push(a);
      for (let j = 0; j < L; j++) for (let d = 0; d < D; d++) ctx[i * D + d] += a[j] * v[j * D + d];
    }
    const f = linear(ctx, p[3], H).map(Math.tanh);
    const residual = linear(f, p[4], D).map((a, i) => a + ctx[i]);
    const norm = zeros(L * D),
      inv = zeros(L);
    for (let i = 0; i < L; i++) {
      const row = residual.subarray(i * D, (i + 1) * D);
      const mean = row.reduce((a, b) => a + b, 0) / D;
      inv[i] = 1 / Math.sqrt(row.reduce((a, b) => a + (b - mean) ** 2, 0) / D + 1e-5);
      for (let j = 0; j < D; j++) norm[i * D + j] = (row[j] - mean) * inv[i];
    }
    // Same-padding, stride-one Conv1D with shared width-three filters.
    const padded = zeros((L + 2) * D),
      windows = zeros(L * 3 * D);
    padded.set(norm, D);
    for (let i = 0; i < L; i++) windows.set(padded.subarray(i * D, (i + 3) * D), i * 3 * D);
    const conv = linear(windows, p[5], H).map(Math.tanh);
    const pool = zeros(pooled);
    for (let i = 0; i < L; i++)
      for (let j = 0; j < H; j++) pool[(i >> 1) * H + j] += conv[i * H + j] / 2;
    const probs = softmax(linear(pool, p[6], classes).map((a, i) => a + p[7][i]));
    if (!grad) return probs;

    // Cross-entropy, average pooling, convolution and normalisation.
    const dy = probs.map((a, i) => weight * (a - Number(i === label)));
    for (let i = 0; i < classes; i++) grad[7][i] += dy[i];
    const dp = back(pool, p[6], dy, grad[6], classes);
    const dc = conv.map((a, i) => ((1 - a * a) * dp[Math.floor(i / (2 * H)) * H + (i % H)]) / 2);
    const dw = back(windows, p[5], dc, grad[5], H),
      dn = zeros(L * D);
    for (let i = 0; i < L; i++)
      for (let j = 0; j < 3 * D; j++) {
        const pos = (i - 1) * D + j;
        if (pos >= 0 && pos < dn.length) dn[pos] += dw[i * 3 * D + j];
      }
    const dr = zeros(L * D);
    for (let i = 0; i < L; i++) {
      let m = 0,
        c = 0;
      for (let t = i * D; t < (i + 1) * D; t++) {
        m += dn[t] / D;
        c += (dn[t] * norm[t]) / D;
      }
      for (let t = i * D; t < (i + 1) * D; t++) dr[t] = inv[i] * (dn[t] - m - c * norm[t]);
    }
    const df = back(f, p[4], dr, grad[4], D).map((a, i) => a * (1 - f[i] * f[i]));
    const du = back(ctx, p[3], df, grad[3], H).map((a, i) => a + dr[i]);
    const dq = zeros(q.length),
      dk = zeros(q.length),
      dv = zeros(q.length);
    for (let i = 0; i < L; i++) {
      const da = zeros(L);
      let mean = 0;
      for (let j = 0; j < L; j++) {
        for (let d = 0; d < D; d++) {
          da[j] += du[i * D + d] * v[j * D + d];
          dv[j * D + d] += att[i][j] * du[i * D + d];
        }
        mean += att[i][j] * da[j];
      }
      for (let j = 0; j < L; j++) {
        const g = att[i][j] * (da[j] - mean) * scale;
        for (let d = 0; d < D; d++) {
          dq[i * D + d] += g * k[j * D + d];
          dk[j * D + d] += g * q[i * D + d];
        }
      }
    }
    [dq, dk, dv].forEach((g, i) => back(x, p[i], g, grad[i], D));
    return probs;
  }
  const empty = (p) => p.map((w) => zeros(w.length));
  function train(groups, seed = 9327) {
    const p = init(groups.length, groups[0][0].length, seed),
      m = empty(p),
      v = empty(p);
    for (let step = 1; step <= 55; step++) {
      const grad = empty(p);
      for (const [label, group] of groups.entries()) {
        const n = Math.min(5, group.length);
        for (let i = 0; i < n; i++) {
          const point = group[((step - 1) * n + i) % group.length];
          run(p, point, grad, label, 1 / (n * groups.length));
        }
      }
      p.forEach((w, i) => {
        for (let j = 0; j < w.length; j++) {
          const g = grad[i][j] + 0.0005 * w[j];
          m[i][j] = 0.9 * m[i][j] + 0.1 * g;
          v[i][j] = 0.999 * v[i][j] + 0.001 * g * g;
          w[j] -=
            (0.015 * (m[i][j] / (1 - 0.9 ** step))) /
            (Math.sqrt(v[i][j] / (1 - 0.999 ** step)) + 1e-8);
        }
      });
    }
    return p;
  }
  return { train, run, init, empty };
})();
if (typeof module !== "undefined") module.exports = Hybrid;
