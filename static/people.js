"use strict";
const People = (() => {
  const storageKey = "bg-profiles-v1";
  const { minimum, maxPeople, maxSamples } = Identifier;
  const field = $("testerName");
  const consent = $("localConsent");
  const modes = document.querySelectorAll("[data-kind]");
  const clean = (s) => s.normalize("NFC").trim().replace(/\s+/gu, " ");
  const nameKey = (s) => clean(s).toLowerCase();
  const acceptable = (s) =>
    typeof s === "string" &&
    s.length <= 40 &&
    /[\p{L}\p{N}]/u.test(s) &&
    !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s);
  const ready = (p) => p.samples.length >= minimum;
  const find = (name) => profiles.find((p) => nameKey(p.name) === nameKey(name));
  let profiles = [],
    selected,
    running,
    snapshot,
    storageError = "";
  function read() {
    if (snapshot !== undefined && changed()) discardModel();
    profiles = [];
    storageError = "";
    try {
      snapshot = localStorage.getItem(storageKey);
      const data = JSON.parse(snapshot ?? "[]");
      if (
        !Array.isArray(data) ||
        data.length > maxPeople ||
        !data.every(
          (p) =>
            acceptable(p.name) &&
            Array.isArray(p.samples) &&
            p.samples.length > 0 &&
            p.samples.length <= maxSamples &&
            p.samples.every(Identifier.valid),
        ) ||
        new Set(data.map((p) => nameKey(p.name))).size !== data.length
      )
        throw Error();
      profiles = data;
    } catch {
      storageError =
        "Saved profiles are unavailable. Allow browser storage or clear damaged profiles. Practice is still available.";
    }
  }
  function changed() {
    try {
      return snapshot !== localStorage.getItem(storageKey);
    } catch {
      return true;
    }
  }
  function write(next) {
    if (changed())
      throw Error("Profiles changed in another tab. Choose Change tester and start again.");
    try {
      const raw = next.length ? JSON.stringify(next) : null;
      if (raw) localStorage.setItem(storageKey, raw);
      else localStorage.removeItem(storageKey);
      discardModel();
      profiles = next;
      snapshot = raw;
    } catch {
      throw Error("Couldn’t save changes. Check browser storage permissions and free space.");
    }
  }
  function message(text) {
    $("setupWarning").hidden = !text;
    $("setupWarning").textContent = text;
  }
  function updateForm() {
    const enrolling = selected === "enrol",
      matching = selected === "identify";
    const person = enrolling && find(field.value);
    const count = person ? person.samples.length : 0;
    $("sameName").hidden = !person;
    $("sameName").textContent = person
      ? "Continuing " +
        person.name +
        " · " +
        count +
        " saved. Use a unique nickname for a different person."
      : "";
    let issue = selected === "practice" ? "" : storageError;
    if (!issue && matching && profiles.filter(ready).length < 2)
      issue = "Enrol at least two people with three samples each to start identification.";
    if (!issue && enrolling && !person && profiles.length >= maxPeople)
      issue = "Profile limit reached. Choose an existing name or delete a profile.";
    if (!issue && count >= maxSamples)
      issue = "This profile has the maximum of " + maxSamples + " samples.";
    $("begin").disabled = !!issue;
    $("beginLabel").textContent = enrolling
      ? "Start sample " + (count + 1)
      : matching
        ? "Start identification"
        : "Start practice";
    message(issue);
  }
  function select(kind, name = "") {
    selected = kind;
    modes.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kind === kind)));
    const enrol = kind === "enrol",
      identify = kind === "identify";
    field.value = name;
    field.setCustomValidity("");
    field.required = enrol;
    field.disabled = kind === "practice";
    $("nameGroup").hidden = kind === "practice";
    $("nameLabel").textContent = enrol ? "Tester’s name" : "Tester’s name (optional)";
    field.placeholder = enrol ? "Enter a name or nickname" : "Leave blank for a blind test";
    consent.checked = false;
    consent.required = kind !== "practice";
    $("consentGroup").hidden = kind === "practice";
    $("consentText").textContent = enrol
      ? "I agree to save my name and behavioural measurements in this browser for identification."
      : "I agree to compare my measurements with saved profiles. Only summary counts stay on this page.";
    $("modeTitle").textContent = enrol
      ? "Who’s taking the test?"
      : identify
        ? "Identify the tester"
        : "Try a practice round";
    $("modeInfo").textContent = enrol
      ? "Type a story and collect seven stars. Start with three rounds, then aim for six per person."
      : identify
        ? "Leave the name blank for a blind test, or enter an enrolled nickname to measure recognition. Your answer is checked only after prediction."
        : "Try the typing and mouse tasks without identification. Only this tab keeps your anonymous practice results.";
    $("goIdentify").hidden = identify || profiles.filter(ready).length < 2;
    updateForm();
  }
  function button(label, callback, css = "btn secondary tiny") {
    const b = document.createElement("button");
    b.type = "button";
    b.className = css;
    b.textContent = label;
    b.onclick = callback;
    return b;
  }
  function remove(person) {
    if (
      !confirm(
        person
          ? "Delete all saved samples for " + person.name + "?"
          : "Delete all names and samples saved in this browser?",
      )
    )
      return;
    try {
      if (person) write(profiles.filter((p) => p !== person));
      else localStorage.removeItem(storageKey);
      open("enrol");
    } catch (e) {
      message(e.message);
    }
  }
  function renderList() {
    const container = $("profiles");
    container.replaceChildren();
    const n = profiles.filter(ready).length;
    $("readyCount").textContent =
      n >= 2 ? n + " ready · Identification unlocked" : n + " of 2 required profiles ready";
    $("clearPeople").hidden = !profiles.length && !storageError;
    $("emptyProfiles").hidden = !!profiles.length || !!storageError;
    for (const p of profiles) {
      const row = document.createElement("div");
      row.className = "profile";
      row.innerHTML =
        '<span class="avatar" aria-hidden="true"></span><div><strong class="long"></strong><small></small></div>';
      row.querySelector(".avatar").textContent = [...p.name][0].toUpperCase();
      row.querySelector("strong").textContent = p.name;
      const caption = row.querySelector("small");
      const extended = p.samples.filter((v) => v.length === 18).length;
      caption.textContent = ready(p)
        ? p.samples.length +
          " samples · Ready" +
          (extended < minimum ? " · " + (minimum - extended) + " new needed for 18 features" : "")
        : p.samples.length + " / " + minimum + " samples";
      if (ready(p)) caption.className = "good";
      if (p.samples.length < maxSamples) {
        const more = button(ready(p) ? "Add sample" : "Continue", () => {
          select("enrol", p.name);
          consent.focus();
        });
        more.setAttribute("aria-label", more.textContent + " for " + p.name);
        row.append(more);
      }
      const del = button("", () => remove(p), "square");
      del.innerHTML = icon("Trash2", 16);
      del.setAttribute("aria-label", "Delete " + p.name);
      row.append(del);
      container.append(row);
    }
  }
  function open(kind, name) {
    running = null;
    $("setup").insertBefore($("recognition"), document.querySelector(".modelGuide"));
    $("round").hidden = true;
    $("setup").hidden = false;
    $("results").replaceChildren();
    $("roundLabel").textContent = "";
    read();
    renderList();
    renderModel();
    select(kind || (profiles.filter(ready).length >= 2 ? "identify" : "enrol"), name);
  }
  function begin() {
    if (running.kind !== "practice" && changed()) {
      open();
      message("Profiles changed. Review them and start a new test.");
      return;
    }
    $("setup").insertBefore($("recognition"), document.querySelector(".modelGuide"));
    $("setup").hidden = true;
    $("round").hidden = false;
    $("roundLabel").textContent =
      running.kind === "enrol"
        ? running.name + " · Sample " + ((find(running.name)?.samples.length || 0) + 1)
        : running.kind === "identify"
          ? "Identification · Round " + (running.queries.length + 1)
          : "Anonymous practice";
    start();
    window.scrollTo(0, 0);
  }
  function setup() {
    $("resetCounts").onclick = () => {
      counts = fresh();
      renderModel();
    };
    $("checkModel").onclick = async () => {
      const version = generation;
      try {
        await prepare();
        if (generation === version) $("foldDetails").open = true;
      } catch (e) {
        if (generation === version) {
          $("trainingIssue").textContent = e.message;
          $("trainingIssue").hidden = false;
        }
      }
    };
    modes.forEach((b) => (b.onclick = () => select(b.dataset.kind)));
    $("clearPeople").onclick = () => remove();
    $("goIdentify").onclick = () => {
      select("identify");
      field.focus();
    };
    $("backToSetup").onclick = () => {
      resetRound();
      open();
    };
    field.oninput = () => {
      field.setCustomValidity("");
      updateForm();
    };
    $("tester").onsubmit = (e) => {
      e.preventDefault();
      const name = clean(field.value);
      if ((selected === "enrol" || name) && !acceptable(name)) {
        field.setCustomValidity("Use a name or nickname with at least one letter or number.");
        field.reportValidity();
        return;
      }
      if ($("begin").disabled || (selected !== "practice" && !consent.checked)) return;
      running = {
        kind: selected,
        queries: [],
        id: Symbol(),
        name: selected === "enrol" ? find(name)?.name || name : name,
      };
      field.value = "";
      consent.checked = false;
      begin();
    };
    window.addEventListener("storage", (e) => {
      if ((e.key === storageKey || e.key === null) && !storageError && changed()) {
        resetRound();
        open();
        message("Profiles changed in another tab. Please start a new test.");
      }
    });
    open();
  }
  // A worker is kept only while the page and its enrolled samples are unchanged.
  let worker,
    cancel,
    training,
    report,
    generation = 0;
  const fresh = Identifier.scorecard;
  let counts = fresh();
  function discardModel() {
    generation++;
    cancel?.();
    worker?.terminate();
    worker = training = report = null;
    counts = fresh();
    $("trainingIssue").hidden = true;
    $("foldDetails").open = false;
  }
  function request(payload) {
    return new Promise((resolve, reject) => {
      if (!worker) worker = new Worker("/static/recognise.js");
      const active = worker;
      const cleanup = () => {
        clearTimeout(timer);
        active.onmessage = active.onerror = null;
        cancel = null;
      };
      function fail() {
        cleanup();
        active.terminate();
        if (active === worker) worker = null;
        reject(
          Error(
            "The model could not run. Check that your browser allows local workers and try again.",
          ),
        );
      }
      const timer = setTimeout(fail, 60000);
      cancel = fail;
      active.onerror = fail;
      active.onmessage = ({ data }) => {
        if (data.reason === "error") {
          fail();
          return;
        }
        cleanup();
        resolve(data);
      };
      active.postMessage(payload);
    });
  }
  function comparisonTable(id, rows) {
    const table = document.createElement("table");
    const head = table.createTHead().insertRow();
    for (const title of ["Model", "Correct / total", "Wrong", "Uncertain", "Recognition"]) {
      const th = document.createElement("th");
      th.textContent = title;
      head.append(th);
    }
    const body = table.createTBody();
    for (const [label, t] of rows) {
      const total = t.correct + t.wrong + t.uncertain;
      const tr = body.insertRow();
      const rate = total ? ((100 * t.correct) / total).toFixed(1) + "%" : "—";
      for (const value of [label, t.correct + " / " + total, t.wrong, t.uncertain, rate])
        tr.insertCell().textContent = value;
    }
    $(id).replaceChildren(table);
  }
  function renderModel() {
    const participants = profiles.filter(ready);
    $("recognition").hidden = participants.length < 2;
    if (participants.length < 2) return;
    const missing = participants.filter(
      (p) => p.samples.filter((s) => s.length === 18).length < minimum,
    ).length;
    $("newSamples").textContent = missing
      ? "Using the original ten measurements. Each profile needs three new rounds for the full model. Profiles still needing updates: " +
        missing +
        "."
      : "All profiles have enough samples for the 18-feature model. Aim for six or more rounds per person across different sessions.";
    $("newSamples").hidden = !!report && !!running;
    $("checkModel").hidden = !!report;
    $("checkModel").disabled = !!training;
    $("checkModel").textContent = training ? "Training…" : "Train & compare";
    $("modelStats").hidden = !report;
    $("trainingState").textContent = training
      ? "Checking both approaches on held-out enrolment rounds…"
      : "Test the Hybrid Transformer-CNN on your profiles. Training also runs automatically when you identify someone.";
    if (!report) return;
    const selected = report.useEnsemble ? "Three-network ensemble" : "Original network";
    $("trainingState").textContent =
      "Hybrid Transformer-CNN · " +
      selected +
      " · Trained on " +
      report.samples +
      " samples from " +
      report.people +
      " people";
    const t = counts.selected;
    const n = t.correct + t.wrong + t.uncertain;
    $("testTable").hidden = !n;
    $("resetCounts").hidden = !n;
    $("testHint").textContent = n
      ? "Each labelled test counts once. Recognition includes uncertain tests in the total. The last row updates after combined rounds. Reloading or editing profiles resets these counts."
      : "Enter a ready tester’s exact nickname before a new test to measure recognition. Blind tests stay out of these counts.";
    if (n)
      comparisonTable("testTable", [
        ["Original · first round", counts.previous],
        ["Selected · first round", counts.selected],
        ["Selected · with follow-ups", counts.combined],
      ]);
    comparisonTable("checkTable", [
      ["Original", report.base],
      ["Ensemble", report.ensemble],
    ]);
  }
  function prepare() {
    if (changed()) return Promise.reject(Error("Profiles changed. Please start a new test."));
    if (report && worker) return Promise.resolve(report);
    if (training) return training;
    const version = generation;
    $("trainingIssue").hidden = true;
    training = request({ groups: profiles.map((p) => p.samples) })
      .then((data) => {
        if (generation !== version || changed())
          throw Error("Profiles changed. Please start again.");
        report = data.report;
        return report;
      })
      .finally(() => {
        if (generation === version) {
          training = null;
          renderModel();
        }
      });
    renderModel();
    return training;
  }
  async function finish(sample) {
    const { kind, name } = running;
    if (kind === "practice") return { kind };
    if (changed()) throw Error("Profiles changed. Choose Change tester and start again.");
    if (!Identifier.valid(sample))
      throw Error("Incomplete timing data. Restart and use a physical keyboard and mouse.");
    if (kind === "enrol") {
      const existing = find(name);
      const samples = [...(existing?.samples || []), sample];
      const next = { name, samples };
      if (samples.length > maxSamples || (!existing && profiles.length >= maxPeople))
        throw Error("Limit reached. Choose Change tester to manage saved profiles.");
      write(existing ? profiles.map((p) => (p === existing ? next : p)) : [...profiles, next]);
      return { kind, name, count: samples.length };
    }
    const attempt = running,
      version = generation;
    statusText(report ? "Comparing profiles…" : "Training the Hybrid Transformer-CNN…", true);
    await prepare();
    if (attempt !== running || version !== generation || changed()) throw Error("Test cancelled.");
    const queries = [...attempt.queries, sample];
    const { previous, selected: decision } = await request({ queries });
    if (attempt !== running || version !== generation || changed()) throw Error("Test cancelled.");
    attempt.queries = queries;
    // No answer or profile name is passed to the worker. Only a first round
    // labelled with an enrolled, ready nickname counts as an evaluation.
    const actual = profiles.findIndex((p) => ready(p) && nameKey(p.name) === nameKey(name));
    counts.record(attempt.id, queries.length, actual, previous, decision);
    const predicted = profiles[decision.index]?.name;
    return {
      kind,
      predicted,
      name,
      reason: decision.reason,
      rounds: queries.length,
      labelled: actual >= 0,
    };
  }
  function present(data) {
    const area = $("results"),
      heading = area.querySelector("h2"),
      details = area.querySelector("p");
    const primary = $("repeat");
    const extras = document.createElement("div");
    extras.className = "resultActions";
    details.className = "long";
    details.after(extras);
    const nextPerson = () => open("enrol");
    const test = () => open("identify");
    const canIdentify = profiles.filter(ready).length >= 2;
    if (data.kind === "enrol") {
      heading.append(document.createTextNode("Sample saved for " + data.name));
      const left = minimum - data.count;
      details.textContent =
        left > 0
          ? data.count +
            " of " +
            minimum +
            " saved. Complete " +
            left +
            " more " +
            (left === 1 ? "sample" : "samples") +
            " with the same person."
          : data.count +
            " samples saved. This profile is ready. " +
            (data.count < 6 ? "Aim for six rounds to capture natural variation. " : "") +
            (canIdentify
              ? "Try a fresh identification test."
              : "Enrol a second person to unlock identification.");
      primary.textContent =
        left > 0 ? "Next sample" : canIdentify ? "Identify a tester" : "Enrol another person";
      primary.onclick = left > 0 ? begin : canIdentify ? test : nextPerson;
      if (left <= 0 && data.count < maxSamples) extras.append(button("Add another sample", begin));
      if (left > 0 || canIdentify) extras.append(button("Enrol another person", nextPerson));
    } else if (data.kind === "identify") {
      const note = {
        distant:
          "Your rhythm or mouse movement fell outside the usual range of every saved profile. You may be new or using a different device.",
        overlap:
          "Two profiles look too similar in this round. Picking one could give you the wrong name.",
        weak: "The leading model score was below the classroom threshold. No single profile stood out.",
        conflict:
          "The model’s top choice was outside that person’s usual range. A confident guess could be misleading.",
        inconsistent:
          "The rounds do not consistently support the same person. Check that one tester took all rounds.",
        insufficient: "At least two ready profiles are required.",
      };
      heading.replaceChildren();
      heading.className = "prediction long";
      heading.textContent = data.predicted ? "Likely match · " + data.predicted : "Uncertain";
      let text = data.predicted
        ? "The Hybrid Transformer-CNN compared your typing and mouse behaviour with the enrolled profiles. This guess can be wrong."
        : (note[data.reason] || "No reliable match.") +
          " Try again at your natural pace on the same device, or add more samples.";
      if (data.name) {
        text += " Entered name: " + data.name + ".";
        if (data.predicted)
          text +=
            nameKey(data.name) === nameKey(data.predicted)
              ? " The names match."
              : " The names differ.";
      }
      if (data.name && !data.labelled)
        text +=
          " This nickname has no ready profile, so the trial is excluded from the recognition rate.";
      if (data.rounds > 1) text += " Based on " + data.rounds + " rounds from the same test.";
      details.textContent = text;
      if (!data.predicted && data.rounds < 3) {
        primary.textContent = "Combine another round";
        primary.onclick = begin;
        extras.append(button("New tester", test));
        details.textContent += " Keep the same tester to combine rounds.";
      } else {
        primary.textContent = "Identify again";
        primary.onclick = test;
      }
      $("results").append($("recognition"));
      renderModel();
      extras.append(button("Manage profiles", nextPerson));
    } else {
      heading.append(document.createTextNode("Practice complete"));
      details.textContent = "These are your measurements. No identification was performed.";
      primary.textContent = "Practice again";
      primary.onclick = begin;
      extras.append(button("Enrol a tester", nextPerson));
    }
    window.scrollTo(0, 0);
  }
  return { setup, open, finish, present };
})();
