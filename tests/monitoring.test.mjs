// Parity: every step of every monitoring scenario, plus the hand-written checkpoints and
// the expected end state in the source manifest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replay, decide, withinTolerance } from "../js/monitoring-core.js";

const fx = JSON.parse(readFileSync(new URL("../data/monitoring.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(new URL("../data/sources/data-quality-incident-lab.manifest.json", import.meta.url), "utf8"));
const localHHMM = (label) => label.slice(0, 5);

for (const sc of fx.scenarios) {
  test(`${sc.id}: every step state equals the Python fixture`, () => {
    const got = replay(sc, fx.config);
    assert.equal(got.length, sc.steps.length);
    sc.steps.forEach((exp, i) => {
      const g = got[i];
      const where = `${sc.id} step ${exp.step}`;
      assert.equal(g.action, exp.action, `${where} action`);
      assert.equal(g.alert_sent, exp.alert_sent, `${where} alert_sent`);
      assert.deepStrictEqual(g.alerts_written, exp.alerts_written, `${where} alerts_written`);
      assert.equal(g.status, exp.state.status, `${where} status`);
      assert.deepStrictEqual(g.causes, exp.state.causes, `${where} causes`);
      assert.equal(g.open_incident_id, exp.state.open_incident_id, `${where} open_incident_id`);
      assert.equal(g.incidents_opened, exp.state.incidents_opened, `${where} incidents_opened`);
      assert.equal(g.alerts_sent, exp.state.alerts_sent, `${where} alerts_sent`);
      assert.deepStrictEqual(g.incidents, exp.state.incidents, `${where} incidents`);
      assert.deepStrictEqual(g.checks, exp.state.checks, `${where} checks`);
    });
  });

  test(`${sc.id}: hand-written checkpoints hold`, () => {
    const got = replay(sc, fx.config);
    for (const cp of sc.checkpoints) {
      const atOrBefore = got.filter((g) => localHHMM(g.local_label) <= cp.at_local);
      assert.ok(atOrBefore.length, `${sc.id} checkpoint ${cp.at_local} has a step`);
      const g = atOrBefore[atOrBefore.length - 1];
      assert.equal(g.status, cp.status, `${sc.id} ${cp.at_local} status`);
      assert.equal(g.open_incident_id, cp.open_incident_id, `${sc.id} ${cp.at_local} incident`);
      assert.equal(g.incidents_opened, cp.incidents_opened, `${sc.id} ${cp.at_local} incidents_opened`);
      assert.equal(g.alerts_sent, cp.alerts_sent, `${sc.id} ${cp.at_local} alerts_sent`);
      if (cp.causes) assert.deepStrictEqual(g.causes, cp.causes, `${sc.id} ${cp.at_local} causes`);
    }
  });
}

test("end state per scenario matches the source manifest", () => {
  const ids = Object.keys(manifest.expected_results);
  assert.equal(ids.length, fx.scenarios.length);
  for (const sc of fx.scenarios) {
    const exp = manifest.expected_results[sc.id];
    const got = replay(sc, fx.config);
    const last = got[got.length - 1];
    assert.equal(got.length, exp.steps, sc.id);
    assert.equal(last.status, exp.final_status, sc.id);
    assert.equal(last.incidents_opened, exp.incidents_opened, sc.id);
    assert.equal(last.alerts_sent, exp.alerts_sent, sc.id);
    assert.deepStrictEqual(last.incidents.map((i) => i.incident_id), exp.incident_ids, sc.id);
  }
});

test("independent known answers from the brief (west missing)", () => {
  const sc = fx.scenarios.find((s) => s.id === "missing_region_west");
  const got = replay(sc, fx.config);
  const at = (hhmm) => got.filter((g) => localHHMM(g.local_label) <= hhmm).at(-1);
  assert.equal(at("06:14").status, "pending");
  assert.deepStrictEqual([at("06:15").status, at("06:15").causes, at("06:15").alerts_sent], ["incident_open", ["partition_missing:west"], 1]);
  assert.deepStrictEqual([at("06:20").action, at("06:20").alerts_sent], ["still_open", 1]);
  assert.deepStrictEqual([at("06:25").status, at("06:25").alerts_sent, at("06:25").open_incident_id], ["healthy", 2, null]);
});

test("tolerance and decision rules", () => {
  const cfg = fx.config;
  assert.ok(withinTolerance(889288 + 100, 889288, cfg));          // 1.00 absolute floor
  assert.ok(withinTolerance(889288 + 4446, 889288, cfg));         // 0.5% of 8,892.88 is 44.46
  assert.ok(!withinTolerance(889288 + 4447, 889288, cfg));
  assert.ok(withinTolerance(0, 0, cfg));                          // zero-activity day
  const pass = { status: "pass" };
  const base = { freshness: pass, manifest: pass, partition_presence: pass, source_counts: pass, uniqueness: pass, non_null: pass, reconciliation: pass };
  assert.deepStrictEqual(decide(base), { status: "healthy", causes: [] });
  assert.deepStrictEqual(decide({ ...base, uniqueness: { status: "fail" }, non_null: { status: "fail", null_fields: ["order_ts_utc", "amount_cents"] } }).causes,
    ["duplicate_order_id", "null_business_field:amount_cents", "null_business_field:order_ts_utc"]);
  assert.deepStrictEqual(decide({ ...base, freshness: { status: "fail" }, partition_presence: { status: "fail", missing_regions: ["west"] } }).causes, ["freshness_missed"]);
});
