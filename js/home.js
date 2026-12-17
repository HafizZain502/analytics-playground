import { loadJSON, enableScripted, showLoadError, fillRevisions, $, $$ } from "./common.js";
import { reconcile } from "./recon-core.js";
import { totalsChart, verdict } from "./recon-view.js";

async function main() {
  let fx;
  try {
    fx = await loadJSON("reconciliation.json");
  } catch (err) {
    showLoadError(err);
    return;
  }
  enableScripted();
  const two = fx.scenarios.find((s) => s.id === "two_totals");
  const result = reconcile(two.inputs, two.window, two.variants[0].cutoff);
  let answer = null;
  const render = () => {
    $("#totals-figure svg").outerHTML = totalsChart(two, result, answer !== null);
    $("#verdict").innerHTML = answer ? verdict(two, result, answer) : "";
    $$("#answer-form input").forEach((i) => { i.checked = i.value === answer; });
  };
  $("#answer-form").addEventListener("change", (e) => { answer = e.target.value; render(); });
  $("#reset").addEventListener("click", () => { answer = null; render(); });
  render();
  fillRevisions();
}

main();
