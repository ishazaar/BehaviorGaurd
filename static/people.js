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
      : "I agree to compare my measurements with the saved profiles. This test won’t be saved.";
    $("modeTitle").textContent = enrol
      ? "Who’s taking the test?"
      : identify
        ? "Identify the tester"
        : "Try a practice round";
    $("modeInfo").textContent = enrol
      ? "Type a space story and collect seven stars. Complete three rounds to make your profile ready."
      : identify
        ? "Take a new round. The Hybrid Transformer-CNN predicts a name from your behaviour. We check your optional answer afterwards."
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
      caption.textContent = ready(p)
        ? p.samples.length + " samples · Ready"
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
    $("round").hidden = true;
    $("setup").hidden = false;
    $("results").replaceChildren();
    $("roundLabel").textContent = "";
    read();
    renderList();
    select(kind || (profiles.filter(ready).length >= 2 ? "identify" : "enrol"), name);
  }
  function begin() {
    if (running.kind !== "practice" && changed()) {
      open();
      message("Profiles changed. Review them and start a new test.");
      return;
    }
    $("setup").hidden = true;
    $("round").hidden = false;
    $("roundLabel").textContent =
      running.kind === "enrol"
        ? running.name + " · Sample " + ((find(running.name)?.samples.length || 0) + 1)
        : running.kind === "identify"
          ? "Identification · Fresh test"
          : "Anonymous practice";
    start();
    window.scrollTo(0, 0);
  }
  function setup() {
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
      running = { kind: selected, name: selected === "enrol" ? find(name)?.name || name : name };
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
  function infer(groups, query) {
    return new Promise((resolve, reject) => {
      const worker = new Worker("/static/recognise.js");
      const stop = () => {
        clearTimeout(timer);
        worker.terminate();
      };
      const fail = () => {
        stop();
        reject(Error("Training could not finish. Retry in a browser that allows local workers."));
      };
      const timer = setTimeout(fail, 30000);
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        if (data.reason === "error") {
          fail();
          return;
        }
        stop();
        resolve(data);
      };
      worker.postMessage({ groups, query });
    });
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
    // A test is always held out. Only anonymous numeric vectors go into predict().
    statusText("Training the Hybrid Transformer-CNN…", true);
    const decision = await infer(
      profiles.map((p) => p.samples),
      sample,
    );
    if (changed()) throw Error("Profiles changed. Please start a new test.");
    const predicted = profiles[decision.index]?.name;
    return { kind, predicted, name, reason: decision.reason };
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
      details.textContent = text;
      primary.textContent = "Identify again";
      primary.onclick = test;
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
