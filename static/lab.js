"use strict";
// Capture is scoped to the visible typing field and target board. Key names and
// pointer coordinates are transient. Only numerical summaries leave this page.
const mode = $("lab").dataset.mode,
  practice = mode === "practice";
const stories = [
  "a tiny alien ordered pancakes for dinner",
  "the moon is made of cookies and stardust",
  "our little spaceship runs on mango juice",
  "a little fox just won a trip to the moon",
  "a space pirate just stole my lucky socks",
  "a tiny robot made me a galaxy of waffles",
  "this little comet has a pocket of wishes",
];
let phrase = stories[0],
  route;
function nextMission() {
  // Keep sentence lengths and the seven-star path length comparable.
  let lastStory = phrase,
    lastPath = -1;
  try {
    lastStory = sessionStorage.getItem("bg-story") || lastStory;
    lastPath = Number(sessionStorage.getItem("bg-orbit") ?? -1);
  } catch {}
  const choices = stories.filter((s) => s !== lastStory);
  phrase = choices[Math.floor(Math.random() * choices.length)];
  const path = (lastPath + 1 + Math.floor(Math.random() * 7)) % 8;
  try {
    sessionStorage.setItem("bg-story", phrase);
    sessionStorage.setItem("bg-orbit", String(path));
  } catch {}
  route = [
    [15, 29],
    [54, 78],
    [84, 32],
    [44, 19],
    [22, 78],
    [58, 47],
    [83, 79],
  ].map(([x, y]) => [path & 1 ? 100 - x : x, path & 2 ? 100 - y : y]);
  if (path & 4) route.reverse();
  entry.setAttribute("aria-label", "Type " + phrase);
}
const entry = $("entry"),
  board = $("keyboard"),
  field = $("field"),
  target = $("target");
const average = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => Math.sqrt(average(a.map((x) => (x - average(a)) ** 2)));
const delta = (a) => a.slice(1).map((v, i) => v - a[i]);
const fmt = (v) => (Number.isFinite(v) ? v.toFixed(1).replace(/\.0$/, "") : "—");
const keyboardMetrics = [
  ["Typing speed", "WPM", "Gauge", "purple", "Five characters count as one word."],
  [
    "Accuracy",
    "%",
    "Target",
    "green",
    "Correct first attempts divided by all letter and space presses.",
  ],
  ["Dwell time", "ms", "Timer", "orange", "Average time holding a key down."],
  [
    "Flight time",
    "ms",
    "Zap",
    "blue",
    "Average time from a release to the next press. Overlapping keys can give a negative gap.",
  ],
];
const mouseMetrics = [
  [
    "Movement speed",
    "px/s",
    "MousePointer2",
    "purple",
    "Total path length divided by elapsed time.",
  ],
  ["Path efficiency", "%", "Route", "green", "Direct distances divided by actual path length."],
  ["Click duration", "ms", "Timer", "orange", "Average time holding the mouse button."],
  ["Click interval", "ms", "Clock3", "blue", "Average time between target presses."],
];
let letters,
  strokes,
  held,
  wrong,
  presses,
  corrections,
  finished,
  nonce,
  serial = 0;
let taps, track, last, down, speedSeq, distance, direct, typingValues, keyboardStats;
let submitting = false;
const rows = [
  ["~", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", "backspace"],
  ["tab", ..."qwertyuiop", "[", "]", "\\"],
  ["caps", ..."asdfghjkl", ";", "'", "enter"],
  ["shift", ..."zxcvbnm", ",", ".", "/", "shift"],
  ["ctrl", "fn", "alt", "space", "alt", "ctrl", "left", "up", "down", "right"],
];
const keyIcons = {
  backspace: "Delete",
  enter: "CornerDownLeft",
  left: "MoveLeft",
  up: "MoveUp",
  down: "MoveDown",
  right: "MoveRight",
};
const keys = new Map();
for (const layout of rows) {
  const r = document.createElement("div");
  r.className = "keyrow";
  for (const v of layout) {
    const key = document.createElement("div");
    key.className = "key " + (v.length > 1 ? "mod k-" + v : "");
    if (keyIcons[v]) key.innerHTML = icon(keyIcons[v], 17);
    else key.textContent = v.length === 1 ? v.toUpperCase() : v === "space" ? "" : v;
    r.append(key);
    keys.set(v === "space" ? " " : v, key);
  }
  board.append(r);
}
function setStep(n) {
  document.querySelectorAll("#steps li").forEach((el, i) => {
    el.className = i < n ? "done" : i === n ? "on" : "";
    el.querySelector("b").innerHTML = i < n ? icon("Check", 15) : String(i + 1);
  });
}
function createMetrics(schema) {
  $("readings").innerHTML = schema
    .map(
      ([label, unit, ico, col, tip], i) =>
        '<div class="measure"><span class="tile ' +
        col +
        '">' +
        icon(ico, 21) +
        '</span><div><span class="metricName">' +
        label +
        ' <button type="button" aria-label="About ' +
        label +
        '" class="explain">' +
        icon("Info", 14) +
        '<span role="tooltip">' +
        tip +
        '</span></button></span><div class="value"><b id="val' +
        i +
        '">—</b> <small>' +
        unit +
        "</small></div></div></div>",
    )
    .join("");
}
function values(numbers) {
  numbers.forEach((v, i) => ($("val" + i).textContent = fmt(v)));
}
function statusText(text, live = false) {
  if ($("status").textContent !== text) $("status").textContent = text;
  $("status").parentElement.classList.toggle("live", live);
}
function warn(message) {
  $("problem").textContent = message || "";
  $("problem").hidden = !message;
}
async function post(path, payload = {}) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "X-CSRF-Token": $("lab").dataset.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ mode, ...payload }),
  });
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error("Your session may have expired. Reload this page.");
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Request failed. Restart the test.");
  return data;
}
async function start(focus = true) {
  const attempt = ++serial;
  nextMission();
  nonce = null;
  letters = [];
  strokes = [];
  held = new Map();
  wrong = 0;
  presses = 0;
  corrections = 0;
  finished = false;
  submitting = false;
  down = null;
  entry.value = "";
  board.querySelectorAll(".pressed").forEach((k) => k.classList.remove("pressed"));
  $("tasks").hidden = false;
  $("results").hidden = true;
  $("typing").hidden = false;
  $("pointer").hidden = true;
  $("next").hidden = true;
  $("taskIcon").classList.remove("mouse");
  $("taskTitle").textContent = "Space stories";
  $("restart").disabled = false;
  entry.disabled = true;
  createMetrics(keyboardMetrics);
  statusText("Waiting for input");
  setStep(0);
  warn();
  paintTyping();
  if (!practice) {
    try {
      const d = await post("/challenge");
      if (attempt !== serial) return;
      nonce = d.nonce;
    } catch (e) {
      warn(e.message);
      return;
    }
  }
  entry.disabled = false;
  if (focus && matchMedia("(pointer:fine)").matches) entry.focus({ preventScroll: true });
}
function paintTyping() {
  const chars = $("phrase");
  chars.replaceChildren();
  let pos = 0;
  for (const word of phrase.split(" ")) {
    const block = document.createElement("span");
    block.className = "word";
    for (const c of word + (pos + word.length < phrase.length ? " " : "")) {
      const span = document.createElement("span");
      span.textContent = c;
      span.className =
        pos < letters.length
          ? letters[pos] === c
            ? "right"
            : "incorrect"
          : pos === letters.length
            ? "cursor"
            : "";
      block.append(span);
      pos++;
    }
    chars.append(block);
  }
  const error = letters.some((c, i) => c !== phrase[i]);
  const next = error ? "backspace" : phrase[letters.length];
  board.querySelector(".lit")?.classList.remove("lit");
  keys.get(next)?.classList.add("lit");
  $("counter").textContent = letters.length + " / " + phrase.length;
  $("typehint").textContent = error
    ? "Use Backspace to correct the highlighted text"
    : finished
      ? "Sentence complete"
      : letters.length
        ? "Keep typing"
        : "Start typing to begin";
  $("typehint").classList.toggle("bad", error);
}
function refreshTyping() {
  const closed = strokes.filter((s) => s.up != null);
  const holds = closed.map((s) => s.up - s.t);
  const gaps = strokes
    .slice(1)
    .map((s, i) => s.t - strokes[i].up)
    .filter(Number.isFinite);
  const duration = strokes.length
    ? Math.max(...closed.map((s) => s.up), strokes.at(-1).t) - strokes[0].t
    : 0;
  typingValues = [
    duration > 0 ? (12000 * letters.length) / duration : NaN,
    presses ? 100 * (1 - wrong / presses) : NaN,
    average(holds),
    average(gaps),
  ];
  values(typingValues);
  if (letters.join("") === phrase && held.size === 0) {
    finished = true;
    const intervals = delta(strokes.map((s) => s.t));
    keyboardStats = {
      hold_ms: average(holds),
      hold_sd: sd(holds),
      flight_ms: average(gaps),
      flight_sd: sd(gaps),
      interval_ms: average(intervals),
      interval_sd: sd(intervals),
      typing_ms: duration,
      corrections,
    };
    $("next").hidden = false;
    statusText("Typing complete", true);
    entry.disabled = true;
    $("toMouse").focus({ preventScroll: true });
  }
  paintTyping();
}
entry.addEventListener("keydown", (e) => {
  if (
    !e.isTrusted ||
    finished ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.isComposing ||
    e.key === "Tab"
  )
    return;
  const c = e.key.toLowerCase();
  if (c !== "backspace" && c.length !== 1) return;
  e.preventDefault();
  if (e.repeat || held.has(e.code)) return;
  warn();
  if (c === "backspace") {
    letters.pop();
    corrections++;
    paintTyping();
    refreshTyping();
    return;
  }
  if (letters.length >= phrase.length) return;
  if (presses >= 123 || corrections >= 80) {
    warn("Too many corrections. Restart the test.");
    return;
  }
  presses++;
  if (c !== phrase[letters.length]) wrong++;
  const s = { t: e.timeStamp };
  strokes.push(s);
  held.set(e.code, { s, c });
  letters.push(c);
  keys.get(c)?.classList.add("pressed");
  statusText("Measuring keystrokes", true);
  refreshTyping();
});
entry.addEventListener("keyup", (e) => {
  if (!e.isTrusted || finished || !held.has(e.code)) return;
  const { s, c } = held.get(e.code);
  s.up = e.timeStamp;
  keys.get(c)?.classList.remove("pressed");
  held.delete(e.code);
  refreshTyping();
});
entry.addEventListener("blur", () => {
  if (held.size && !finished) {
    start(false);
    warn("A key release was missed. Click the sentence to try again.");
  }
});
for (const event of ["paste", "drop", "beforeinput"])
  entry.addEventListener(event, (e) => {
    e.preventDefault();
    warn("Please use a physical keyboard and type each character yourself.");
  });
board.onclick = () => {
  if (!finished) entry.focus();
};
$("restart").onclick = () => start();
$("toMouse").onclick = () => {
  setStep(1);
  warn();
  $("typing").hidden = true;
  $("pointer").hidden = false;
  $("taskTitle").textContent = "Star hunt";
  $("taskIcon").classList.add("mouse");
  statusText("Waiting for first click");
  createMetrics(mouseMetrics);
  taps = [];
  track = [];
  last = null;
  distance = direct = 0;
  speedSeq = [];
  down = null;
  $("pointerhint").textContent = "Catch the first star";
  $("targetsDone").textContent = "0 / 7";
  target.hidden = false;
  place();
  draw();
};
function place() {
  const i = taps.length;
  target.querySelector("span").textContent = String(i + 1);
  const [x, y] = route[i];
  target.style.left = x + "%";
  target.style.top = y + "%";
  target.setAttribute("aria-label", "Target " + (i + 1));
}
function draw() {
  const c = $("trail"),
    ctx = c.getContext("2d");
  c.width = field.clientWidth * 2;
  c.height = field.clientHeight * 2;
  ctx.scale(2, 2);
  ctx.strokeStyle = "#9ceaff";
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.beginPath();
  track.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  for (const p of taps) {
    ctx.fillStyle = "#ffdf83";
    ctx.shadowColor = "#f7bf52";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    for (let j = 0; j < 10; j++) {
      const a = ((j - 2.5) * Math.PI) / 5,
        r = j % 2 ? 5 : 11;
      ctx.lineTo(p.x + r * Math.cos(a), p.y + r * Math.sin(a));
    }
    ctx.fill();
  }
}
const lengthOf = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
function point(e) {
  const rect = field.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top, t: e.timeStamp };
}
let frame = 0;
function move(pt) {
  if (last) {
    const d = lengthOf(last, pt),
      dt = pt.t - last.t;
    distance += d;
    if (dt >= 1 && d > 0) speedSeq.push({ t: pt.t, v: (d * 1000) / dt });
  }
  last = pt;
  track.push(pt);
  if (!frame)
    frame = requestAnimationFrame(() => {
      draw();
      frame = 0;
    });
}
field.onpointermove = (e) => {
  if (
    e.isTrusted &&
    taps?.length &&
    taps.length < 7 &&
    !submitting &&
    e.pointerType === "mouse" &&
    track.length < 30000
  )
    move(point(e));
};
target.onpointerdown = (e) => {
  if (!e.isTrusted || submitting || e.button !== 0 || down) return;
  if (e.pointerType !== "mouse") {
    warn("Use a mouse or trackpad for this task.");
    return;
  }
  e.preventDefault();
  warn();
  target.setPointerCapture(e.pointerId);
  const pt = point(e),
    r = target.getBoundingClientRect();
  down = {
    ...pt,
    offset: Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2),
  };
  move(pt);
};
target.onpointercancel = () => {
  down = null;
};
target.onpointerup = async (e) => {
  if (!down || !e.isTrusted || submitting || e.button !== 0) return;
  const tap = down;
  down = null;
  if (taps.length) direct += lengthOf(taps.at(-1), tap);
  tap.hold = e.timeStamp - tap.t;
  taps.push(tap);
  draw();
  const count = taps.length;
  const holds = taps.map((p) => p.hold),
    intervals = delta(taps.map((p) => p.t));
  const elapsed = e.timeStamp - taps[0].t;
  const speed = (distance * 1000) / elapsed,
    eff = direct / distance;
  const mouseVals = [count > 1 ? speed : NaN, eff * 100, average(holds), average(intervals)];
  values(mouseVals);
  statusText("Measuring movement", true);
  $("pointerhint").textContent =
    [
      "",
      "First star! Keep going",
      "Two stars in orbit",
      "Three stars collected",
      "Over halfway!",
      "Two more to go",
      "Last star!",
    ][count] || "Complete";
  $("targetsDone").textContent = count + " / 7";
  if (count < 7) {
    place();
    return;
  }
  target.hidden = true;
  const accel = speedSeq
    .slice(1)
    .map((p, i) => (1000 * Math.abs(p.v - speedSeq[i].v)) / Math.max(1, p.t - speedSeq[i].t));
  if (accel.length < 3 || !mouseVals.every(Number.isFinite)) {
    warn("Too little movement recorded. Restart and move between targets with your mouse.");
    statusText("Measurement incomplete");
    return;
  }
  const features = {
    ...keyboardStats,
    speed,
    acceleration: average(accel),
    efficiency: Math.min(1, eff),
    click_ms: average(holds),
    click_sd: sd(holds),
    between_ms: average(intervals),
    between_sd: sd(intervals),
    offset_px: average(taps.map((p) => p.offset)),
    mouse_ms: elapsed,
  };
  submitting = true;
  $("restart").disabled = true;
  statusText("Processing sample");
  $("pointerhint").textContent = "Constellation complete!";
  const item = { date: Date.now(), typing: typingValues, mouse: mouseVals };
  const current = serial;
  try {
    if (practice) {
      const data = await People.finish(Identifier.summarise(strokes, taps, features, track));
      if (current !== serial) return;
      if (data.kind === "practice") saveHistory(item);
      result(item, data);
      return;
    }
    const response = await post("/submit", { nonce, features });
    if (response.redirect) {
      location.assign(response.redirect);
      return;
    }
    result(item, response);
  } catch (e) {
    if (current !== serial) return;
    warn(e.message);
    $("restart").disabled = false;
    statusText("Submission failed");
  }
};
function summary(schema, vals) {
  return schema
    .map(
      ([name, unit], i) =>
        '<div class="line metricrow"><span>' +
        name +
        "</span><strong>" +
        fmt(vals[i]) +
        " " +
        unit +
        "</strong></div>",
    )
    .join("");
}
function resetRound() {
  serial++;
  down = null;
  finished = true;
  entry.disabled = true;
  letters = [];
  strokes = [];
  taps = [];
  track = [];
  last = null;
  speedSeq = [];
  held?.clear();
  paintTyping();
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  $("trail").width = 0;
}
function result(item, data) {
  resetRound();
  setStep(2);
  $("tasks").hidden = true;
  $("results").hidden = false;
  const failed = mode === "verify";
  const title = practice
    ? ""
    : failed
      ? data.uncertain
        ? "Uncertain · access paused"
        : "Verification declined"
      : "Sample saved";
  const explanation = practice
    ? ""
    : failed
      ? data.remaining
        ? (data.uncertain
            ? "The pattern was unfamiliar or the score was inconclusive. Try at your normal pace on the same device. "
            : "Access is restricted. ") +
          "Attempts remaining here: " +
          data.remaining
        : "Sign in again to retry or ask your administrator for help."
      : "Sample " + data.saved + " of 3 in this session. Total samples saved: " + data.total + ".";
  let action = practice
    ? "Test again"
    : failed
      ? data.remaining
        ? "Try again"
        : "Sign in"
      : data.saved === 3
        ? "Finish session"
        : "Next sample";
  $("results").innerHTML =
    '<div class="card"><div class="line"><h2 class="row">' +
    icon(failed ? "ShieldAlert" : "CircleCheck", 24) +
    title +
    '</h2><button class="btn" id="repeat">' +
    action +
    "</button></div><p>" +
    explanation +
    '</p><div class="split"><div><h3>Keystroke dynamics</h3>' +
    summary(keyboardMetrics, item.typing) +
    "</div><div><h3>Mouse dynamics</h3>" +
    summary(mouseMetrics, item.mouse) +
    "</div></div></div>";
  if (practice) {
    People.present(data);
    const won = document.createElement("div");
    won.className = "starsDone";
    won.textContent = "★ ★ ★ ★ ★ ★ ★   ·   Constellation complete";
    $("results").querySelector(".split").before(won);
    return;
  }
  $("repeat").onclick = () => {
    if (failed && !data.remaining) location.assign("/login");
    else if (mode === "enrol") location.assign("/enrol");
    else start();
  };
}
let localHistory = [];
function historyList() {
  try {
    return JSON.parse(sessionStorage.getItem("bg-lab-v1") || "[]");
  } catch {
    return localHistory;
  }
}
function saveHistory(item) {
  localHistory = [item, ...historyList()].slice(0, 20);
  try {
    sessionStorage.setItem("bg-lab-v1", JSON.stringify(localHistory));
  } catch {}
}
function showHistory(open) {
  $("lab").hidden = open;
  $("history").hidden = !open;
  $("historyNav").classList.toggle("active", open);
  $("testNav").classList.toggle("active", !open);
  if (!open) {
    if (!finished && !$("round").hidden && !$("typing").hidden) entry.focus();
    return;
  }
  const h = historyList();
  $("clear").disabled = !h.length;
  $("past").innerHTML = h.length
    ? h
        .map(
          (item) =>
            "<details><summary>" +
            new Date(Number(item.date)).toLocaleString() +
            " · " +
            fmt(item.typing[0]) +
            ' WPM</summary><div class="split"><div>' +
            summary(keyboardMetrics, item.typing) +
            "</div><div>" +
            summary(mouseMetrics, item.mouse) +
            "</div></div></details>",
        )
        .join("")
    : '<div class="empty">' +
      icon("History", 30) +
      "<h3>No completed tests yet</h3><p>Finish both tasks to compare your measurements here.</p></div>";
}
if (practice) {
  People.setup();
  $("historyNav").onclick = () => showHistory(true);
  $("testNav").onclick = () => showHistory(false);
  $("again").onclick = () => {
    resetRound();
    People.open();
    showHistory(false);
  };
  $("clear").onclick = () => {
    if (confirm("Clear all demo results in this tab?")) {
      localHistory = [];
      try {
        sessionStorage.removeItem("bg-lab-v1");
      } catch {}
      showHistory(true);
    }
  };
} else start();
