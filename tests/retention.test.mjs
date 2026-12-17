// Parity: every retention scenario and every slider parity case, to within 1e-9 (docs/rules.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compare, compareSlider, sliderCounts, fmtRate, fmtPts, fmtShare } from "../js/retention-core.js";

const fx = JSON.parse(readFileSync(new URL("../data/retention.json", import.meta.url), "utf8"));
const TOL = 1e-9;

function close(actual, expected, path) {
  if (expected === null || typeof expected !== "object") {
    if (typeof expected === "number") {
      assert.equal(typeof actual, "number", `${path}: expected a number, got ${actual}`);
      assert.ok(Math.abs(actual - expected) <= TOL, `${path}: ${actual} vs ${expected}`);
    } else {
      assert.strictEqual(actual, expected, path);
    }
    return;
  }
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${path}: expected an array`);
    assert.equal(actual.length, expected.length, `${path}: length`);
    expected.forEach((e, i) => close(actual[i], e, `${path}[${i}]`));
    return;
  }
  for (const [k, e] of Object.entries(expected)) close(actual?.[k], e, `${path}.${k}`);
}

for (const sc of fx.scenarios) {
  test(`scenario ${sc.id}: every expected field within 1e-9`, () => {
    const got = compare(sc.inputs.baseline, sc.inputs.comparison);
    close(got, sc.expected, sc.id);
    assert.deepStrictEqual(Object.keys(got).sort(), Object.keys(sc.expected).sort());
  });
}

fx.parity_cases.forEach((pc, i) => {
  const label = Object.values(pc.inputs).join("/");
  test(`parity case ${i + 1} (${label}): counts exact, outputs within 1e-9`, () => {
    const baseline = fx.scenarios.find((s) => s.id === "channel_mix").inputs.baseline;
    const { counts, result } = compareSlider(baseline, pc.inputs);
    assert.deepStrictEqual(counts, pc.comparison_counts);
    close(result, pc.expected, `case${i + 1}`);
  });
});

test("controls in the fixture match the slider model bounds", () => {
  const c = fx.controls;
  for (const k of ["paid_share_pct", "organic_rate_pct", "paid_rate_pct"]) {
    assert.deepStrictEqual([c[k].min, c[k].max, c[k].step], [0, 100, 1]);
  }
  assert.throws(() => sliderCounts({ paid_share_pct: 101, organic_rate_pct: 50, paid_rate_pct: 20 }), RangeError);
  assert.throws(() => sliderCounts({ paid_share_pct: 20.5, organic_rate_pct: 50, paid_rate_pct: 20 }), RangeError);
});

test("independent known answers: 440/1000 -> 260/1000, standardized back to 44%", () => {
  const sc = fx.scenarios.find((s) => s.id === "channel_mix");
  const r = compare(sc.inputs.baseline, sc.inputs.comparison);
  assert.ok(Math.abs(r.baseline_rate - 0.44) < 1e-12);
  assert.ok(Math.abs(r.comparison_rate - 0.26) < 1e-12);
  assert.ok(Math.abs(r.standardized_rate - 0.44) < 1e-12);
  assert.ok(Math.abs(r.mix_effect + r.rate_effect - r.absolute_change) < 1e-12);
});

test("display rules: null is 'unavailable', never zero", () => {
  assert.equal(fmtRate(null), "unavailable");
  assert.equal(fmtPts(null), "unavailable");
  assert.equal(fmtShare(null), "unavailable");
  assert.equal(fmtRate(0.44), "44.0%");
  assert.equal(fmtPts(-0.18), "−18.0 pts");
  assert.equal(fmtPts(-1e-17), "0.0 pts");
  assert.equal(fmtShare(1), "100%");
});
