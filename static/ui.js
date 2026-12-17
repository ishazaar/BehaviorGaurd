"use strict";
const $ = (id) => document.getElementById(id);
const icon = (name, size = 18) =>
  '<svg aria-hidden="true" class="icon" width="' +
  size +
  '" height="' +
  size +
  '"><use href="/static/icons.svg#' +
  name +
  '"/></svg>';
try {
  document.documentElement.classList.toggle("dark", localStorage.getItem("bg-theme") === "dark");
} catch {}
$("theme").onclick = () => {
  const dark = document.documentElement.classList.toggle("dark");
  try {
    localStorage.setItem("bg-theme", dark ? "dark" : "light");
  } catch {}
};
document
  .querySelectorAll("[data-open]")
  .forEach((b) => (b.onclick = () => $(b.dataset.open).showModal()));
document
  .querySelectorAll("[data-close]")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));
document.querySelectorAll("[data-confirm]").forEach(
  (f) =>
    (f.onsubmit = (e) => {
      if (!confirm(f.dataset.confirm)) {
        e.preventDefault();
        return;
      }
      f.querySelector("button").disabled = true;
      f.querySelector("button").textContent = "Training…";
    }),
);
document.querySelectorAll(".wave").forEach((c) => {
  function paint() {
    const w = c.clientWidth,
      h = c.clientHeight,
      ctx = c.getContext("2d");
    c.width = w * 2;
    c.height = h * 2;
    ctx.scale(2, 2);
    for (let j = 0; j < 48; j++) {
      const u = j / 47;
      ctx.beginPath();
      for (let i = 0; i <= 420; i++) {
        const t = i / 420,
          x = t * w;
        const y =
          h *
          (0.54 +
            0.42 * Math.sin(2 * Math.PI * (1.08 * t - 0.55 + 0.34 * u)) +
            0.36 * (u - 0.5) +
            0.11 * Math.cos(t * 11 + u));
        if (!i) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle =
        "rgba(" +
        (129 + Math.round(u * 78)) +
        "," +
        (115 + Math.round(u * 67)) +
        ",255," +
        (0.64 - 0.24 * u) +
        ")";
      ctx.lineWidth = 0.95;
      ctx.stroke();
    }
  }
  new ResizeObserver(paint).observe(c);
  paint();
});
