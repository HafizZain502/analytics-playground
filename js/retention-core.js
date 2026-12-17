// Retention comparison rules, ported from retention-cohort-lab/docs/rules.md sections 4 to 6.
// Pure functions. Counts come from the Python/SQLite pipeline; the formulas run here.

export const Z95 = 1.959963984540054;
export const CHANNELS = ["organic", "paid"];
export const SMALL_SEGMENT_USERS = 50;
export const MIN_CHANGE_FOR_SHARE = 0.005;

export function wilson(k, n) {
  if (!n || k == null) return null;
  const p = k / n;
  const z2 = Z95 * Z95;
  const d = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / d;
  const half = (Z95 * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / d;
  return [centre - half, centre + half];
}

const seg = (side, c) => side.segments.find((s) => s.channel === c) || { channel: c, users: 0, returned: null };

/**
 * Compare baseline cohort A with comparison cohort B.
 * baseline/comparison: { segments: [{channel, users, returned}], mature?: boolean }.
 * A baseline without `mature` is treated as mature (the fixtures only use mature baselines).
 */
export function compare(baseline, comparison) {
  const A = Object.fromEntries(CHANNELS.map((c) => [c, seg(baseline, c)]));
  const B = Object.fromEntries(CHANNELS.map((c) => [c, seg(comparison, c)]));
  const nA = CHANNELS.reduce((t, c) => t + A[c].users, 0);
  const nB = CHANNELS.reduce((t, c) => t + B[c].users, 0);
  const w = Object.fromEntries(CHANNELS.map((c) => [c, nA ? A[c].users / nA : null]));
  const mixB = Object.fromEntries(CHANNELS.map((c) => [c, nB ? B[c].users / nB : null]));
  const baselineMature = baseline.mature !== false;
  const comparisonMature = comparison.mature !== false;

  const segments = [];
  for (const [label, side] of [["baseline", A], ["comparison", B]]) {
    for (const c of CHANNELS) {
      const s = side[c];
      const known = s.returned != null && s.users > 0;
      segments.push({
        cohort: label, channel: c, users: s.users, returned: s.returned ?? null,
        rate: known ? s.returned / s.users : null,
        ci95: known ? wilson(s.returned, s.users) : null,
        small_segment: s.users < SMALL_SEGMENT_USERS,
      });
    }
  }

  const out = {
    status: "available", reason: null,
    baseline_users: nA, comparison_users: nB,
    baseline_mix: w, comparison_mix: mixB,
    baseline_rate: null, comparison_rate: null,
    standardized_rate: null, standardized_ci95: null,
    absolute_change: null, absolute_change_ci95: null,
    mix_effect: null, rate_effect: null, rate_effect_ci95: null, mix_share: null,
    segments,
  };

  if (!baselineMature) return { ...out, status: "unavailable", reason: "baseline cohort is immature" };
  const kA = CHANNELS.reduce((t, c) => t + A[c].returned, 0);
  const rA = kA / nA;
  out.baseline_rate = rA;
  if (nB === 0) return { ...out, status: "unavailable", reason: "comparison cohort has no eligible users" };
  if (!comparisonMature) return { ...out, status: "unavailable", reason: "comparison cohort is immature" };

  const kB = CHANNELS.reduce((t, c) => t + B[c].returned, 0);
  const rB = kB / nB;
  const delta = rB - rA;
  out.comparison_rate = rB;
  out.absolute_change = delta;
  const seDelta = Math.sqrt(rA * (1 - rA) / nA + rB * (1 - rB) / nB);
  out.absolute_change_ci95 = [delta - Z95 * seDelta, delta + Z95 * seDelta];

  const missing = CHANNELS.filter((c) => w[c] > 0 && B[c].users === 0);
  if (missing.length) {
    return { ...out, status: "partial", reason: `baseline channel missing from comparison: ${missing.join(", ")}` };
  }

  let sB = 0;
  let se2 = 0;
  for (const c of CHANNELS) {
    if (!(w[c] > 0)) continue;
    const p = B[c].returned / B[c].users;
    sB += w[c] * p;
    se2 += (w[c] * w[c] * p * (1 - p)) / B[c].users;
  }
  const seS = Math.sqrt(se2);
  const mix = rB - sB;
  const rate = sB - rA;
  const seRate = Math.sqrt(se2 + rA * (1 - rA) / nA);
  out.standardized_rate = sB;
  out.standardized_ci95 = [sB - Z95 * seS, sB + Z95 * seS];
  out.mix_effect = mix;
  out.rate_effect = rate;
  out.rate_effect_ci95 = [rate - Z95 * seRate, rate + Z95 * seRate];
  out.mix_share = Math.abs(delta) >= MIN_CHANGE_FOR_SHARE ? mix / delta : null;
  return out;
}

/** Section 5: integer slider model. All intermediate values are exact integers. */
export function sliderCounts({ total_users = 1000, paid_share_pct, organic_rate_pct, paid_rate_pct }) {
  for (const [name, v] of Object.entries({ paid_share_pct, organic_rate_pct, paid_rate_pct })) {
    if (!Number.isInteger(v) || v < 0 || v > 100) throw new RangeError(`${name} must be an integer from 0 to 100`);
  }
  const paidUsers = Math.floor((total_users * paid_share_pct) / 100);
  const organicUsers = total_users - paidUsers;
  return {
    organic: { users: organicUsers, returned: Math.floor((organicUsers * organic_rate_pct + 50) / 100) },
    paid: { users: paidUsers, returned: Math.floor((paidUsers * paid_rate_pct + 50) / 100) },
  };
}

export function compareSlider(baseline, controls) {
  const counts = sliderCounts(controls);
  const comparison = { segments: CHANNELS.map((c) => ({ channel: c, ...counts[c] })), mature: true };
  return { counts, result: compare(baseline, comparison) };
}

// Display rules (section 6). null renders as "unavailable", never 0.
const MINUS = "−";
export const fmtRate = (x) => (x == null ? "unavailable" : `${(x * 100).toFixed(1)}%`);
export function fmtPts(x) {
  if (x == null) return "unavailable";
  const v = Math.round(x * 1000) / 10;
  if (v === 0) return "0.0 pts";
  return `${v > 0 ? "+" : MINUS}${Math.abs(v).toFixed(1)} pts`;
}
export const fmtShare = (x) => (x == null ? "unavailable" : `${Math.round(x * 100)}%`);
export const fmtCi = (ci, pts = false) => {
  if (!ci) return "unavailable";
  const f = pts ? fmtPts : fmtRate;
  return `${f(ci[0])} to ${f(ci[1])}`;
};
