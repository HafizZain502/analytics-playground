import { loadJSON, enableScripted, showLoadError, fillRevisions, readHash, writeHash, prefersReducedMotion, $, $$, esc } from "./common.js";
import { replay } from "./monitoring-core.js";
import * as V from "./monitoring-view.js";

const OTHER = [
  ["pause_retry", "Paused, then retried"],
  ["low_row_count", "East loads 1 row of 100"],
  ["manifest_unavailable", "Manifest unavailable"],
  ["zero_activity_day", "Zero-sales day"],
  ["out_of_order_batch", "Out-of-order lines"],
  ["late_event_timezone", "Late order near midnight"],
  ["dst_spring_forward", "Spring forward (DST)"],
  ["dst_fall_back", "Fall back (DST)"],
];

async function main() {
  let fx;
  try {
    fx = await loadJSON("monitoring.json");
  } catch (err) {
    showLoadError(err);
    return;
  }
  enableScripted();
  const byId = Object.fromEntries(fx.scenarios.map((s) => [s.id, s]));
  const regionMap = fx.controls.remove_region;
  const regionChoices = [...Object.entries(regionMap).map(([r, id]) => [id, r.charAt(0).toUpperCase() + r.slice(1)]), ["on_time_clean", "None (normal morning)"]];
  const choice = ([id, label]) => byId[id]
    ? `<div class="choice"><input type="radio" name="scenario" id="ms-${esc(id)}" value="${esc(id)}"><label for="ms-${esc(id)}">${esc(label)}</label></div>` : "";
  $("#region-choices").innerHTML = regionChoices.map(choice).join("");
  $("#other-choices").innerHTML = OTHER.map(choice).join("");

  const cache = new Map();
  const stepsFor = (id) => {
    if (!cache.has(id)) cache.set(id, replay(byId[id], fx.config));
    return cache.get(id);
  };

  const h = readHash();
  const state = { id: byId[h.scenario] ? h.scenario : fx.controls.headline, idx: 0, verified: false };
  state.idx = V.startIndex(stepsFor(state.id));
  let timer = null;

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    $("#play").textContent = "Play";
    $("#play").setAttribute("aria-pressed", "false");
  }

  function render() {
    const sc = byId[state.id];
    const steps = stepsFor(state.id);
    const s = steps[state.idx];
    $("#mon-question").textContent = sc.question;
    $$("#scenario-form input").forEach((i) => { i.checked = i.value === state.id; });
    const range = $("#step");
    range.max = String(steps.length);
    range.value = String(state.idx + 1);
    range.setAttribute("aria-valuetext", `Step ${state.idx + 1} of ${steps.length}, ${s.local_label}: ${V.STATUS[s.status].word}`);
    $("#prev").disabled = state.idx === 0;
    $("#next").disabled = state.idx === steps.length - 1;
    $("#mon-figure svg").outerHTML = V.timeline(sc, steps, state.idx);
    $("#mon-status").innerHTML = V.statusPanel(sc, steps, state.idx);
    $("#mon-regions").innerHTML = V.regions(sc.steps[state.idx].state.regions, s);
    $("#mon-checks").innerHTML = V.checksList(s.checks);
    $("#mon-log").innerHTML = V.eventLog(sc, steps, state.idx);
    $("#mon-verify").innerHTML = state.verified ? V.verification(sc, steps) : "";
    writeHash(state.id === fx.controls.headline ? {} : { scenario: state.id });
  }

  const go = (i) => {
    const n = stepsFor(state.id).length;
    state.idx = Math.min(Math.max(i, 0), n - 1);
    if (state.idx < n - 1) state.verified = false;
    render();
  };

  $("#scenario-form").addEventListener("change", (e) => {
    stop();
    state.id = e.target.value;
    state.verified = false;
    state.idx = V.startIndex(stepsFor(state.id));
    render();
  });
  $("#step").addEventListener("input", (e) => { stop(); go(Number(e.target.value) - 1); });
  $("#prev").addEventListener("click", () => { stop(); go(state.idx - 1); });
  $("#next").addEventListener("click", () => { stop(); go(state.idx + 1); });
  $("#play").addEventListener("click", () => {
    if (timer) { stop(); return; }
    const n = stepsFor(state.id).length;
    if (state.idx >= n - 1) go(0);
    $("#play").textContent = "Pause";
    $("#play").setAttribute("aria-pressed", "true");
    timer = setInterval(() => {
      if (state.idx >= stepsFor(state.id).length - 1) { stop(); return; }
      go(state.idx + 1);
    }, prefersReducedMotion() ? 2500 : 1500);
  });
  $("#verify").addEventListener("click", () => {
    stop();
    state.verified = true;
    state.idx = stepsFor(state.id).length - 1;
    render();
  });
  $("#reset").addEventListener("click", () => {
    stop();
    state.id = fx.controls.headline;
    state.verified = false;
    state.idx = V.startIndex(stepsFor(state.id));
    render();
  });

  render();
  fillRevisions();
}

main();
