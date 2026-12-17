// Parity: the JS port must reproduce every expected block in the reconciliation fixture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reconcile, parseAmount, parseTimestamp, normalizeKey, formatMinor } from "../js/recon-core.js";

const fx = JSON.parse(readFileSync(new URL("../data/reconciliation.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(new URL("../data/sources/reconciliation-workbench.manifest.json", import.meta.url), "utf8"));

for (const sc of fx.scenarios) {
  for (const v of sc.variants) {
    test(`${sc.id} @ ${v.cutoff}: full result equals the Python fixture`, () => {
      const got = reconcile(sc.inputs, sc.window, v.cutoff);
      assert.deepStrictEqual(got.window_utc, v.expected.window_utc);
      assert.equal(got.run_status, v.expected.run_status);
      assert.deepStrictEqual(got.status_counts, v.expected.status_counts);
      assert.deepStrictEqual(got.currency_summary, v.expected.currency_summary);
      assert.deepStrictEqual(got.keys, v.expected.keys);
      assert.deepStrictEqual(got.lines, v.expected.lines);
    });
  }
}

test("manifest headline expectations (every cutoff, status count and total) match the JS output", () => {
  const byId = Object.fromEntries(fx.scenarios.map((s) => [s.id, s]));
  let n = 0;
  for (const [id, cutoffs] of Object.entries(manifest.expected)) {
    for (const [cutoff, exp] of Object.entries(cutoffs)) {
      const got = reconcile(byId[id].inputs, byId[id].window, cutoff);
      assert.equal(got.run_status, exp.run_status, `${id} ${cutoff}`);
      assert.deepStrictEqual(got.status_counts, exp.status_counts, `${id} ${cutoff}`);
      assert.deepStrictEqual(got.currency_summary, exp.currency_summary, `${id} ${cutoff}`);
      n += 1;
    }
  }
  assert.equal(n, 7);
});

test("independent known answers from the brief", () => {
  const two = fx.scenarios.find((s) => s.id === "two_totals");
  const r = reconcile(two.inputs, two.window, "2026-12-01T00:00");
  assert.equal(r.currency_summary[0].net_gap, 0);
  assert.deepStrictEqual(r.keys.map((k) => [k.key, k.status]), [["O1", "matched"], ["O2", "missing_in_right"], ["O3", "missing_in_left"]]);
  const late = fx.scenarios.find((s) => s.id === "late_refund");
  const at0 = reconcile(late.inputs, late.window, "2026-12-01T00:00").currency_summary[0];
  assert.deepStrictEqual([at0.net_gap, at0.timing_explained, at0.unexplained], [-3500, -2000, -1500]);
  const at1 = reconcile(late.inputs, late.window, "2026-12-01T01:00").currency_summary[0];
  assert.deepStrictEqual([at1.net_gap, at1.timing_explained, at1.unexplained], [-1500, 0, -1500]);
});

test("parsing edge cases from docs/rules.md", () => {
  assert.deepStrictEqual(parseAmount("12.5", "USD"), [1250, null]);
  assert.deepStrictEqual(parseAmount("-0.01", "USD"), [-1, null]);
  assert.deepStrictEqual(parseAmount("1,200.00", "USD"), [null, "amount_unparseable"]);
  assert.deepStrictEqual(parseAmount("1e3", "USD"), [null, "amount_unparseable"]);
  assert.deepStrictEqual(parseAmount("1.005", "USD"), [null, "amount_precision_exceeds_currency"]);
  assert.deepStrictEqual(parseAmount("N/A", "USD"), [null, "amount_unknown"]);
  assert.deepStrictEqual(parseAmount("0", "USD"), [0, null]);
  assert.deepStrictEqual(parseAmount("5", "XYZ"), [null, "unknown_currency"]);
  assert.deepStrictEqual(parseAmount("1.234", "KWD"), [1234, null]);
  assert.deepStrictEqual(parseAmount("500", "JPY"), [500, null]);
  assert.equal(normalizeKey(" #0042 "), "0042");
  assert.equal(normalizeKey("o-7"), "O-7");
  assert.deepStrictEqual(parseTimestamp("2026-12-01T00:40:00+05:00"), ["2026-11-30T19:40:00Z", null]);
  assert.deepStrictEqual(parseTimestamp("2026-12-01T00:40:00"), [null, "timestamp_without_offset"]);
  assert.deepStrictEqual(parseTimestamp(""), [null, "timestamp_missing"]);
  assert.deepStrictEqual(parseTimestamp("yesterday"), [null, "timestamp_unparseable"]);
  assert.equal(formatMinor(-3500, "USD"), "-35.00");
  assert.equal(formatMinor(5, "USD"), "0.05");
});

test("16-digit references stay distinct", () => {
  const inputs = {
    left: [{ line_id: "9007199254740993", key: "9007199254740993", currency: "USD", amount: "1.00", ts: "2026-11-02T00:00:00Z" }],
    right: [{ line_id: "9007199254740992", key: "9007199254740992", currency: "USD", amount: "1.00", ts: "2026-11-02T00:00:00Z" }],
  };
  const w = { period_start: "2026-11-01T00:00", lookahead_days: 7, left_offset_minutes: 0, right_offset_minutes: 0 };
  const r = reconcile(inputs, w, "2026-12-01T00:00");
  assert.deepStrictEqual(r.keys.map((k) => k.status), ["missing_in_left", "missing_in_right"]);
});
