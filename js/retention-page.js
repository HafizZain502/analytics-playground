import { loadJSON, enableScripted, showLoadError, fillRevisions, readHash, writeHash, $, $$ } from "./common.js";
import { compare, compareSlider, sliderCounts } from "./retention-core.js";
import * as V from "./retention-view.js";

const KEYS = ["paid_share_pct", "organic_rate_pct", "paid_rate_pct"];
// Slider presets that reproduce each scenario's comparison cohort exactly (checked below).
const PRESETS = {
  channel_mix: { paid_share_pct: 80, organic_rate_pct: 50, paid_rate_pct: 20 },
  product_decline: { paid_share_pct: 20, organic_rate_pct: 40, paid_rate_pct: 15 },
};

const sameCounts = (counts, segments) => segments.every((s) => counts[s.channel].users === s.users && counts[s.channel].returned === s.returned);

async function main() {
  let fx;
  try {
    fx = await loadJSON("retention.json");
  } catch (err) {
    showLoadError(err);
    return;
  }
  enableScripted();
  const byId = Object.fromEntries(fx.scenarios.map((s) => [s.id, s]));
  // Only use a preset if it really reproduces the scenario's counts.
  for (const [id, p] of Object.entries(PRESETS)) {
    if (!byId[id] || !sameCounts(sliderCounts({ total_users: fx.controls.total_users, ...p }), byId[id].inputs.comparison.segments)) delete PRESETS[id];
  }

  const h = readHash();
  const state = { scenario: byId[h.scenario] ? h.scenario : "channel_mix", controls: null };
  state.controls = { ...(PRESETS[state.scenario] || PRESETS.channel_mix) };
  for (const k of KEYS) {
    const v = Number(h[k]);
    if (h[k] !== undefined && Number.isInteger(v) && v >= 0 && v <= 100 && state.scenario !== "immature_data") state.controls[k] = v;
  }

  function render() {
    const sc = byId[state.scenario];
    const slidable = Boolean(PRESETS[state.scenario]);
    let result;
    let custom = false;
    let counts = null;
    if (slidable) {
      ({ result, counts } = compareSlider(sc.inputs.baseline, { total_users: fx.controls.total_users, ...state.controls }));
      custom = !sameCounts(counts, sc.inputs.comparison.segments);
    } else {
      result = compare(sc.inputs.baseline, sc.inputs.comparison);
    }

    $("#ret-question").textContent = sc.question;
    $$("#scenario-form input").forEach((i) => { i.checked = i.value === state.scenario; });
    for (const k of KEYS) {
      const input = $(`#${k}`);
      input.disabled = !slidable;
      input.value = String(state.controls[k]);
      $(`#out-${k}`).textContent = slidable ? `${state.controls[k]}%` : "fixed";
    }
    if (slidable) {
      $("#hint-paid_share_pct").textContent = `${counts.paid.users.toLocaleString("en-US")} paid and ${counts.organic.users.toLocaleString("en-US")} organic users`;
      $("#hint-organic_rate_pct").textContent = `${counts.organic.returned.toLocaleString("en-US")} of ${counts.organic.users.toLocaleString("en-US")} organic users return`;
      $("#hint-paid_rate_pct").textContent = `${counts.paid.returned.toLocaleString("en-US")} of ${counts.paid.users.toLocaleString("en-US")} paid users return`;
      $("#paid_share_pct").setAttribute("aria-valuetext", `${state.controls.paid_share_pct}% paid: ${counts.paid.users} of 1,000 users`);
      $("#organic_rate_pct").setAttribute("aria-valuetext", `${state.controls.organic_rate_pct}%: ${counts.organic.returned} of ${counts.organic.users} organic users return`);
      $("#paid_rate_pct").setAttribute("aria-valuetext", `${state.controls.paid_rate_pct}%: ${counts.paid.returned} of ${counts.paid.users} paid users return`);
      $("#slider-note").textContent = `Cohort A stays fixed (${sc.baseline_label}: 800 organic users returning at 50%, 200 paid at 20%). The sliders set cohort B: 1,000 users, with mix and within-channel rates set separately.`;
      $("#preset-state").innerHTML = custom
        ? '<span class="glyph" aria-hidden="true">•</span> Your settings. Computed in your browser with the same formulas.'
        : `<span class="glyph" aria-hidden="true">✓</span> These settings reproduce the "${sc.title}" scenario exactly (${sc.comparison_label}).`;
    } else {
      for (const k of KEYS) $(`#hint-${k}`).textContent = "";
      $("#slider-note").textContent = `The sliders are off for this scenario: cohort B (${sc.comparison_label}) is not mature, so there is no return rate to adjust. Baseline: ${sc.baseline_label}.`;
      $("#preset-state").textContent = "";
    }

    const shown = custom ? { ...sc, comparison_label: "your settings (1,000 users)" } : sc;
    $("#ret-figure svg").outerHTML = V.rateChart(shown, result);
    $("#ret-side").innerHTML = V.sideBySide(shown, result);
    $("#ret-explain").innerHTML = V.explanation(shown, result, { fromFixture: true, custom });
    $("#ret-counts").innerHTML = V.countsTable(shown, result);
    $("#ret-extra").innerHTML = state.scenario === "product_decline" && !custom ? V.smallSegmentsTable(sc) : "";
    writeHash(state.scenario === "channel_mix" && !custom ? {} : { scenario: state.scenario, ...(custom ? state.controls : {}) });
  }

  $("#scenario-form").addEventListener("change", (e) => {
    state.scenario = e.target.value;
    if (PRESETS[state.scenario]) state.controls = { ...PRESETS[state.scenario] };
    render();
  });
  for (const k of KEYS) {
    $(`#${k}`).addEventListener("input", (e) => {
      const v = Number(e.target.value);
      if (Number.isInteger(v) && v >= 0 && v <= 100) state.controls[k] = v;
      render();
    });
  }
  $("#reset").addEventListener("click", () => {
    state.scenario = "channel_mix";
    state.controls = { ...PRESETS.channel_mix };
    render();
  });

  render();
  fillRevisions();
}

main();
