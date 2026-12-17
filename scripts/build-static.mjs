#!/usr/bin/env node
// Write the no-JavaScript text and tables into the HTML pages.
//
// Each page has marker pairs such as <!-- static:recon-totals --> ... <!-- /static:recon-totals -->.
// This script fills them using the same core and view modules the browser runs, so the
// static text always equals the first interactive state.
//
//   node scripts/build-static.mjs           # rewrite the HTML files
//   node scripts/build-static.mjs --check   # exit 1 if any page is stale (used by the tests)

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { reconcile } from "../js/recon-core.js";
import * as RV from "../js/recon-view.js";
import { compare } from "../js/retention-core.js";
import * as TV from "../js/retention-view.js";
import { replay } from "../js/monitoring-core.js";
import * as MV from "../js/monitoring-view.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const load = (name) => JSON.parse(readFileSync(join(ROOT, "data", name), "utf8"));

export function blocks() {
  const recon = load("reconciliation.json");
  const ret = load("retention.json");
  const mon = load("monitoring.json");
  const R = Object.fromEntries(recon.scenarios.map((s) => [s.id, s]));
  const two = R.two_totals, late = R.late_refund, sample = R.sample_processor_vs_ledger;
  const twoR = reconcile(two.inputs, two.window, "2026-12-01T00:00");
  const lateR = reconcile(late.inputs, late.window, "2026-12-01T00:00");
  const sampleR = reconcile(sample.inputs, sample.window, "2026-12-01T00:00");

  const T = Object.fromEntries(ret.scenarios.map((s) => [s.id, s]));
  const mix = T.channel_mix;
  const mixR = compare(mix.inputs.baseline, mix.inputs.comparison);

  const M = Object.fromEntries(mon.scenarios.map((s) => [s.id, s]));
  const headline = M[mon.controls.headline];
  const steps = replay(headline, mon.config);
  const start = MV.startIndex(steps);

  return {
    // Home
    "home-totals": RV.totalsChart(two, twoR, false),
    "home-verdict": RV.verdict(two, twoR, null),
    // Reconciliation
    "recon-totals": RV.totalsChart(two, twoR, false),
    "recon-verdict": RV.verdict(two, twoR, null),
    "recon-keys-two": RV.keyTable(two, twoR, { caption: "Each key in both reports (USD)" }),
    "recon-unmatched-two": RV.unmatchedDetails(two, twoR),
    "recon-gap-stats": RV.gapStats(lateR),
    "recon-gap-sentence": RV.gapSentence(late, lateR, "00:00"),
    "recon-gap-chart": RV.gapChart(lateR),
    "recon-keys-late": RV.keyTable(late, lateR, { caption: "Keys at a 00:00 cutoff (USD)", lateColumns: true }),
    "recon-trace": RV.traceTable(late, lateR, "O4"),
    "recon-sample": RV.sampleSummary(sample, sampleR),
    "recon-sample-exceptions": RV.unmatchedDetails(sample, sampleR),
    // Retention
    "ret-question": TV.esc(mix.question),
    "ret-chart": TV.rateChart(mix, mixR),
    "ret-side": TV.sideBySide(mix, mixR),
    "ret-explain": TV.explanation(mix, mixR, { fromFixture: true }),
    "ret-counts": TV.countsTable(mix, mixR),
    "ret-scenarios": TV.scenarioDigest(ret),
    "ret-heatmap": TV.heatmapTable(ret),
    // Monitoring
    "mon-question": MV.esc(headline.question),
    "mon-timeline": MV.timeline(headline, steps, start),
    "mon-status": MV.statusPanel(headline, steps, start),
    "mon-regions": MV.regions(headline.steps[start].state.regions, steps[start]),
    "mon-checks": MV.checksList(steps[start].checks),
    "mon-log": MV.eventLog(headline, steps, headline.steps.length - 1, { all: true }),
    "mon-digest": MV.scenarioDigest(mon),
  };
}

const PAGES = ["index.html", "reconciliation/index.html", "retention/index.html", "monitoring/index.html"];

export function render(html, data) {
  return html.replace(/(<!-- static:([a-z0-9-]+) -->)([\s\S]*?)(<!-- \/static:\2 -->)/g, (m, open, name, _old, close) => {
    if (!(name in data)) throw new Error(`no static block named ${name}`);
    return `${open}${data[name]}${close}`;
  });
}

function main() {
  const check = process.argv.includes("--check");
  const data = blocks();
  let stale = 0;
  for (const page of PAGES) {
    const file = join(ROOT, page);
    const before = readFileSync(file, "utf8");
    const after = render(before, data);
    if (before === after) continue;
    if (check) { console.error(`stale static text: ${page}`); stale += 1; }
    else { writeFileSync(file, after); console.log(`wrote ${page}`); }
  }
  if (check && stale) process.exit(1);
  if (check) console.log("static text is current");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
