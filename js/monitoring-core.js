// Monitoring rules, ported from data-quality-incident-lab/docs/rules.md sections 5 to 7.
//
// What runs here and what does not:
// - Computed in the browser: freshness, manifest, partition presence, source counts and
//   reconciliation checks (from per-region counts and control totals), the decision
//   (status and causes) and the incident lifecycle (IDs, opened/resolved alerts).
// - Precomputed in Python: event ordering and batching, the per-region row counts and
//   totals after each batch, and the two row-level checks (uniqueness, non_null), because
//   the fixture does not ship individual order rows.

export const CHECK_ORDER = ["freshness", "manifest", "partition_presence", "source_counts", "uniqueness", "non_null", "reconciliation"];

/** Reconciliation tolerance, integers only: |actual - expected| * 10000 <= max(abs * 10000, |expected| * bps). */
export function withinTolerance(actual, expected, config) {
  return Math.abs(actual - expected) * 10000 <= Math.max(config.tolerance_abs_cents * 10000, Math.abs(expected) * config.tolerance_bps);
}

/**
 * Evaluate checks for one business date at instant `now`.
 * regions: {region: {present, rows, total_cents, expected_rows|null, expected_total_cents|null}}
 * rowChecks: {uniqueness, non_null} as precomputed by Python.
 */
export function evaluateChecks({ config, now, deadlineUtc, firstMarkerUtc, regions, rowChecks }) {
  const req = config.required_regions;
  const checks = {};

  if (firstMarkerUtc) checks.freshness = { status: "pass", first_marker_utc: firstMarkerUtc, deadline_utc: deadlineUtc };
  else checks.freshness = { status: now < deadlineUtc ? "pending" : "fail", deadline_utc: deadlineUtc };

  const noManifest = req.filter((r) => regions[r].expected_rows == null);
  checks.manifest = noManifest.length ? { status: "fail", missing_regions: noManifest } : { status: "pass" };

  const missing = req.filter((r) => !regions[r].present);
  checks.partition_presence = missing.length ? { status: "fail", missing_regions: missing } : { status: "pass" };

  const present = req.filter((r) => regions[r].present);
  if (noManifest.length) {
    checks.source_counts = { status: "not_run", reason: "manifest_unavailable" };
  } else {
    const mismatches = present.filter((r) => regions[r].rows !== regions[r].expected_rows)
      .map((r) => ({ region: r, expected_rows: regions[r].expected_rows, actual_rows: regions[r].rows }));
    checks.source_counts = mismatches.length ? { status: "fail", mismatches } : { status: "pass" };
  }

  checks.uniqueness = rowChecks.uniqueness;
  checks.non_null = rowChecks.non_null;

  if (noManifest.length) {
    checks.reconciliation = { status: "not_run", reason: "manifest_unavailable" };
  } else {
    const out = present.filter((r) => !withinTolerance(regions[r].total_cents, regions[r].expected_total_cents, config))
      .map((r) => ({
        region: r, expected_cents: regions[r].expected_total_cents, actual_cents: regions[r].total_cents,
        diff_cents: regions[r].total_cents - regions[r].expected_total_cents,
      }));
    checks.reconciliation = out.length ? { status: "fail", out_of_tolerance: out } : { status: "pass" };
  }
  return checks;
}

/** Section 6. */
export function decide(checks) {
  if (checks.freshness.status === "pending") return { status: "pending", causes: [] };
  if (checks.freshness.status === "fail") return { status: "incident_open", causes: ["freshness_missed"] };
  const causes = [];
  if (checks.manifest.status === "fail") causes.push("manifest_unavailable");
  for (const r of checks.partition_presence.missing_regions || []) causes.push(`partition_missing:${r}`);
  for (const m of checks.source_counts.mismatches || []) causes.push(`row_count_mismatch:${m.region}`);
  if (checks.uniqueness.status === "fail") causes.push("duplicate_order_id");
  for (const f of [...(checks.non_null.null_fields || [])].sort()) causes.push(`null_business_field:${f}`);
  for (const o of checks.reconciliation.out_of_tolerance || []) causes.push(`reconciliation_out_of_tolerance:${o.region}`);
  return { status: causes.length ? "incident_open" : "healthy", causes };
}

const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Replay a fixture scenario step by step. Each step supplies the events delivered at
 * `received_at_utc` and the per-region aggregates after that batch.
 */
export function replay(scenario, config) {
  const ymd = scenario.business_date.replaceAll("-", "");
  const incidents = [];
  let created = 0;
  let alerts = 0;
  let firstMarker = null;
  const out = [];

  for (const step of scenario.steps) {
    const now = step.received_at_utc;
    if (!firstMarker && step.events.some((e) => e.type === "success_marker")) firstMarker = now;
    const checks = evaluateChecks({
      config, now, deadlineUtc: scenario.deadline_utc, firstMarkerUtc: firstMarker,
      regions: step.state.regions,
      rowChecks: { uniqueness: step.state.checks.uniqueness, non_null: step.state.checks.non_null },
    });
    const { status, causes } = decide(checks);
    let open = incidents.find((i) => i.status === "open") || null;
    const written = [];
    let action;

    if (status === "incident_open") {
      if (!open) {
        created += 1;
        open = {
          incident_id: `DQ-${config.dataset}-${ymd}-${String(created).padStart(2, "0")}`,
          status: "open", opened_at: now, resolved_at: null, causes: [...causes],
        };
        incidents.push(open);
        alerts += 1;
        written.push({
          incident_id: open.incident_id, kind: "opened", at: now,
          message: `[${step.local_label}] ${open.incident_id} opened for ${config.dataset} ${scenario.business_date}: ${causes.join(", ")}`,
        });
        action = "opened";
      } else if (sameList(open.causes, causes)) {
        action = "still_open";
      } else {
        open.causes = [...causes];
        action = "causes_changed";
      }
    } else if (status === "healthy" && open) {
      open.status = "resolved";
      open.resolved_at = now;
      alerts += 1;
      written.push({
        incident_id: open.incident_id, kind: "resolved", at: now,
        message: `[${step.local_label}] ${open.incident_id} resolved for ${config.dataset} ${scenario.business_date}: all checks passed`,
      });
      action = "resolved";
    } else {
      action = status; // "pending", or "healthy" with nothing open
    }
    const stillOpen = incidents.find((i) => i.status === "open") || null;
    out.push({
      step: step.step,
      received_at_utc: now,
      local_label: step.local_label,
      action,
      alert_sent: written.length > 0,
      alerts_written: written,
      status,
      causes,
      open_incident_id: stillOpen ? stillOpen.incident_id : null,
      incidents_opened: created,
      alerts_sent: alerts,
      incidents: incidents.map((i) => ({ ...i, causes: [...i.causes] })),
      checks,
    });
  }
  return out;
}

const REGION = (r) => r.charAt(0).toUpperCase() + r.slice(1);

/** Plain-English wording for a cause code. */
export function describeCause(code) {
  const [kind, arg] = code.split(":");
  switch (kind) {
    case "freshness_missed": return "No success marker by the 06:15 deadline (freshness missed)";
    case "manifest_unavailable": return "Source manifest unavailable, so counts cannot be checked";
    case "partition_missing": return `${REGION(arg)} partition missing`;
    case "row_count_mismatch": return `${REGION(arg)} row count does not match the manifest`;
    case "duplicate_order_id": return "Duplicate order IDs";
    case "null_business_field": return `Null values in ${arg}`;
    case "reconciliation_out_of_tolerance": return `${REGION(arg)} control total outside tolerance`;
    default: return code;
  }
}
