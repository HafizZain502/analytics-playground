import { loadJSON, enableScripted, showLoadError, fillRevisions, $, $$, esc } from "./common.js";
import { reconcile } from "./recon-core.js";
import * as V from "./recon-view.js";

const PARITY_CUTOFFS = new Set(["2026-12-01T00:00", "2026-12-01T00:30", "2026-12-01T00:45", "2026-12-01T01:00"]);
const cutoffFromMinutes = (m) => `2026-12-01T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

async function main() {
  let fx;
  try {
    fx = await loadJSON("reconciliation.json");
  } catch (err) {
    showLoadError(err);
    return;
  }
  enableScripted();
  const byId = Object.fromEntries(fx.scenarios.map((s) => [s.id, s]));
  const two = byId.two_totals;
  const late = byId.late_refund;
  const sample = byId.sample_processor_vs_ledger;
  const twoResult = reconcile(two.inputs, two.window, two.variants[0].cutoff);

  // Part 1: the decision.
  const state = { answer: null, cutoffMin: 0, traceKey: "O4", sampleCutoff: "2026-12-01T00:00" };
  function renderDecision() {
    $("#totals-figure svg").outerHTML = V.totalsChart(two, twoResult, state.answer !== null);
    $("#verdict").innerHTML = state.answer ? V.verdict(two, twoResult, state.answer) : "";
    $$("#answer-form input").forEach((i) => { i.checked = i.value === state.answer; });
  }
  $("#answer-form").addEventListener("change", (e) => {
    state.answer = e.target.value;
    renderDecision();
  });
  $("#keys-two").innerHTML = V.keyTable(two, twoResult, { caption: "Each key in both reports (USD)" });
  $("#unmatched-two").innerHTML = V.unmatchedDetails(two, twoResult);

  // Part 2: the late refund.
  const keysLate = [...new Set(late.inputs.left.concat(late.inputs.right).map((l) => l.key))];
  $("#trace-choices").innerHTML = keysLate.map((k) =>
    `<div class="choice"><input type="radio" name="trace-key" id="tk-${esc(k)}" value="${esc(k)}"><label for="tk-${esc(k)}">${esc(k)}</label></div>`).join("");

  function renderLate() {
    const cutoff = cutoffFromMinutes(state.cutoffMin);
    const label = cutoff.slice(11);
    const r = reconcile(late.inputs, late.window, cutoff);
    $("#cutoff").value = String(state.cutoffMin);
    $("#cutoff").setAttribute("aria-valuetext", `${label} local`);
    $("#cutoff-out").textContent = label;
    $("#cutoff-parity").innerHTML = PARITY_CUTOFFS.has(cutoff)
      ? '<span class="glyph" aria-hidden="true">✓</span> This cutoff is also in the Python fixture; the parity tests check this exact result.'
      : '<span class="glyph" aria-hidden="true">•</span> Computed in your browser with the same rules. This cutoff is not one of the four exported by the Python repo.';
    $("#gap-stats").innerHTML = V.gapStats(r);
    $("#gap-sentence").textContent = V.gapSentence(late, r, label);
    $("#gap-figure svg").outerHTML = V.gapChart(r);
    $("#keys-late").innerHTML = V.keyTable(late, r, { caption: `Keys at a ${label} cutoff (USD)`, lateColumns: true });
    $("#trace").innerHTML = V.traceTable(late, r, state.traceKey);
    $$("#trace-form input").forEach((i) => { i.checked = i.value === state.traceKey; });
  }
  $("#cutoff").addEventListener("input", (e) => {
    const v = Number(e.target.value);
    state.cutoffMin = Number.isInteger(v) && v >= 0 && v <= 120 && v % 15 === 0 ? v : 0;
    renderLate();
  });
  $("#trace-form").addEventListener("change", (e) => {
    state.traceKey = e.target.value;
    renderLate();
  });

  // Part 3: sample month.
  function renderSample() {
    const r = reconcile(sample.inputs, sample.window, state.sampleCutoff);
    $("#sample-summary").innerHTML = V.sampleSummary(sample, r);
    $("#sample-exceptions").innerHTML = V.unmatchedDetails(sample, r);
    $$("#sample-form input").forEach((i) => { i.checked = i.value === state.sampleCutoff; });
  }
  $("#sample-form").addEventListener("change", (e) => {
    state.sampleCutoff = e.target.value;
    renderSample();
  });

  $("#reset").addEventListener("click", () => {
    Object.assign(state, { answer: null, cutoffMin: 0, traceKey: "O4", sampleCutoff: "2026-12-01T00:00" });
    renderDecision();
    renderLate();
    renderSample();
  });

  renderDecision();
  renderLate();
  renderSample();
  fillRevisions();
}

main();
