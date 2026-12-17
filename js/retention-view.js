// HTML/SVG renderers for the retention experiment (pure string functions).
import { fmtRate, fmtPts, fmtShare, fmtCi, CHANNELS } from "./retention-core.js";

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Observed baseline, observed comparison and standardized comparison as three bars (0 to 100%). */
export function rateChart(sc, r, { comparisonLabel } = {}) {
  const W = 360, x0 = 0, bw = 290;
  const bLabel = comparisonLabel || "Cohort B";
  const rows = [
    { label: "Cohort A, observed", v: r.baseline_rate, cls: "bar-neutral" },
    { label: `${bLabel}, observed`, v: r.comparison_rate, cls: "bar-neutral" },
    { label: `${bLabel} at A's channel mix`, v: r.standardized_rate, cls: "bar-accent", ci: r.standardized_ci95 },
  ];
  const parts = [];
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const x = x0 + bw * t;
    parts.push(`<line x1="${x}" y1="10" x2="${x}" y2="184" class="grid-line" stroke-width="1"/>`);
    parts.push(`<text x="${x}" y="200" font-size="12" text-anchor="${t === 0 ? "start" : t === 1 ? "end" : "middle"}" class="muted-text">${t * 100}%</text>`);
  }
  rows.forEach((row, i) => {
    const y = 22 + i * 56;
    parts.push(`<text x="${x0}" y="${y}" font-size="13">${esc(row.label)}</text>`);
    if (row.v == null) {
      parts.push(`<rect x="${x0 + 0.5}" y="${y + 8}" width="${bw - 1}" height="22" rx="2" fill="none" class="stroke-ink" stroke-dasharray="4 4" stroke-width="1"/>`);
      parts.push(`<text x="${x0 + 10}" y="${y + 24}" font-size="13" font-weight="600">unavailable</text>`);
      return;
    }
    const w = Math.max(bw * row.v, 1);
    parts.push(`<rect x="${x0}" y="${y + 8}" width="${w}" height="22" rx="2" class="${row.cls}"/>`);
    if (row.ci) {
      const a = x0 + bw * Math.max(0, row.ci[0]), b = x0 + bw * Math.min(1, row.ci[1]);
      parts.push(`<line x1="${a}" y1="${y + 19}" x2="${b}" y2="${y + 19}" class="stroke-ink" stroke-width="2"/><line x1="${a}" y1="${y + 12}" x2="${a}" y2="${y + 26}" class="stroke-ink" stroke-width="2"/><line x1="${b}" y1="${y + 12}" x2="${b}" y2="${y + 26}" class="stroke-ink" stroke-width="2"/>`);
    }
    const tx = Math.max(w, row.ci ? x0 + bw * Math.min(1, row.ci[1]) : w) + 6;
    const inside = tx > W - 52;
    parts.push(`<text x="${inside ? x0 + 6 : tx}" y="${y + 24}" font-size="14" font-weight="600" class="mono${inside ? "" : ""}" ${inside ? 'style="fill:var(--surface)"' : ""}>${fmtRate(row.v)}</text>`);
  });
  const desc = `Cohort A observed ${fmtRate(r.baseline_rate)}; ${bLabel} observed ${fmtRate(r.comparison_rate)}; ${bLabel} standardized to A's mix ${fmtRate(r.standardized_rate)}${r.standardized_ci95 ? ` (95% interval ${fmtCi(r.standardized_ci95)})` : ""}.`;
  return `<svg class="chart" viewBox="0 0 ${W} 206" role="img" aria-labelledby="rate-title rate-desc"><title id="rate-title">Observed and standardized return rates</title><desc id="rate-desc">${esc(desc)}</desc>${parts.join("")}</svg>`;
}

export function sideBySide(sc, r) {
  const stat = (k, v, extra = "", bad = false) => `<li class="stat${bad ? " bad" : ""}"><span class="k">${k}</span><span class="v">${v}</span>${extra ? `<span class="small muted">${extra}</span>` : ""}</li>`;
  const ciPts = r.rate_effect_ci95 ? `95% interval ${fmtCi(r.rate_effect_ci95, true)}` : "";
  const sCi = r.standardized_ci95 ? `95% interval ${fmtCi(r.standardized_ci95)}` : "";
  const dCi = r.absolute_change_ci95 ? `95% interval ${fmtCi(r.absolute_change_ci95, true)}` : "";
  return `<ul class="stats side-by-side">${stat("Cohort B observed", fmtRate(r.comparison_rate), `${r.comparison_users.toLocaleString("en-US")} users, own mix`)}`
    + `${stat("Cohort B standardized", fmtRate(r.standardized_rate), sCi || "at cohort A's mix")}</ul>`
    + `<ul class="stats">${stat("Cohort A observed", fmtRate(r.baseline_rate), `${r.baseline_users.toLocaleString("en-US")} users, the baseline`)}</ul>`
    + `<ul class="stats">${stat("Absolute change", fmtPts(r.absolute_change), dCi, r.absolute_change != null && r.absolute_change <= -0.005)}`
    + `${stat("From channel mix", fmtPts(r.mix_effect))}`
    + `${stat("From within-channel rates", fmtPts(r.rate_effect), ciPts, r.rate_effect_ci95 != null && r.rate_effect_ci95[1] < 0)}`
    + `${stat("Share of change from mix", fmtShare(r.mix_share), r.mix_share == null && r.status === "available" ? "change under 0.5 pts" : "")}</ul>`;
}

/** Plain-language reading of the numbers. */
export function explanation(sc, r, { fromFixture = false, custom = false } = {}) {
  const out = [];
  if (r.status === "unavailable") {
    out.push(`<p><strong class="status-word bad"><span aria-hidden="true">✕</span> Comparison unavailable:</strong> ${esc(r.reason)}.</p>`);
    const sofar = sc.inputs.comparison.returned_so_far;
    if (sofar) {
      const n = sofar.reduce((a, s) => a + s.returned_so_far, 0);
      out.push(`<p>${n} returns so far (${sofar.map((s) => `${s.returned_so_far} ${s.channel}`).join(", ")}) among ${r.comparison_users} users. That is a count, not a rate: most of these users have not had 35 days since their first action, and some signups can still activate. It is not shown as a low rate and it is never treated as zero.</p>`);
    }
  } else if (r.status === "partial") {
    out.push(`<p><strong class="status-word bad"><span aria-hidden="true">✕</span> Standardized rate unavailable:</strong> ${esc(r.reason)}. A missing channel is never treated as a zero rate, so there is no counterfactual to compute. The observed rate and the absolute change are still shown.</p>`);
  } else {
    const ci = r.rate_effect_ci95;
    out.push(`<p>Observed return moved from ${fmtRate(r.baseline_rate)} to ${fmtRate(r.comparison_rate)} (${fmtPts(r.absolute_change)}). At cohort A's channel mix, cohort B would return at ${fmtRate(r.standardized_rate)}. Channel mix accounts for ${fmtPts(r.mix_effect)} and within-channel rates for ${fmtPts(r.rate_effect)} (95% interval ${fmtCi(ci, true)}).</p>`);
    if (ci[0] <= 0 && ci[1] >= 0) {
      out.push(`<p><strong class="status-word ok"><span aria-hidden="true">✓</span> No clear within-channel change.</strong> ${Math.abs(r.absolute_change) >= 0.005 ? "The headline move is mostly a change in who signed up, not in how each channel behaves." : "The headline rate barely moved."}</p>`);
    } else if (ci[1] < 0) {
      out.push(`<p><strong class="status-word bad"><span aria-hidden="true">✕</span> Within-channel return fell.</strong> Standardization does not remove this part. Timing can point at a cause, but only a controlled test or a staged rollback can show that it caused the decline.</p>`);
    } else {
      out.push(`<p><strong class="status-word ok"><span aria-hidden="true">↑</span> Within-channel return rose.</strong> The improvement holds at the original mix.</p>`);
    }
  }
  const small = r.segments.filter((s) => s.small_segment && s.users > 0);
  if (small.length) out.push(`<p class="small">Small segment${small.length > 1 ? "s" : ""} (under 50 users): ${small.map((s) => `${s.cohort} ${s.channel} (${s.users})`).join(", ")}. Wide intervals; not used on their own to explain the change.</p>`);
  if (fromFixture && !custom && sc.explanation) out.push(`<p class="small muted">From the source repo: ${esc(sc.explanation)}</p>`);
  return out.join("");
}

export function countsTable(sc, r) {
  const seg = (cohort, c) => r.segments.find((s) => s.cohort === cohort && s.channel === c);
  const cell = (s) => `<td class="num">${s.users.toLocaleString("en-US")}</td><td class="num">${s.returned == null ? "unavailable" : s.returned.toLocaleString("en-US")}</td><td class="num">${fmtRate(s.rate)}${s.ci95 ? `<br><span class="small muted">${fmtCi(s.ci95)}</span>` : ""}${s.small_segment ? '<br><span class="small bad-text">small segment</span>' : ""}</td>`;
  const rows = CHANNELS.map((c) => `<tr><th scope="row">${cap(c)}</th>${cell(seg("baseline", c))}${cell(seg("comparison", c))}</tr>`).join("");
  const tot = (cohort) => {
    const n = cohort === "baseline" ? r.baseline_users : r.comparison_users;
    const ss = CHANNELS.map((c) => seg(cohort, c));
    const k = ss.some((s) => s.returned == null) ? null : ss.reduce((a, s) => a + s.returned, 0);
    const rate = cohort === "baseline" ? r.baseline_rate : r.comparison_rate;
    return `<td class="num">${n.toLocaleString("en-US")}</td><td class="num">${k == null ? "unavailable" : k.toLocaleString("en-US")}</td><td class="num">${fmtRate(rate)}</td>`;
  };
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="Counts by channel"><table><caption>Users, returners and return rate by channel. A: ${esc(sc.baseline_label)}. B: ${esc(sc.comparison_label)}. Intervals are 95% Wilson.</caption>`
    + `<thead><tr><th scope="col" rowspan="2">Channel</th><th scope="colgroup" colspan="3">Cohort A</th><th scope="colgroup" colspan="3">Cohort B</th></tr><tr><th scope="col" class="num">Users</th><th scope="col" class="num">Returned</th><th scope="col" class="num">Rate</th><th scope="col" class="num">Users</th><th scope="col" class="num">Returned</th><th scope="col" class="num">Rate</th></tr></thead>`
    + `<tbody>${rows}</tbody><tfoot><tr><th scope="row">All</th>${tot("baseline")}${tot("comparison")}</tr></tfoot></table></div>`;
}

export function smallSegmentsTable(sc) {
  if (!sc.small_segments) return "";
  const rows = sc.small_segments.map((s) => `<tr${s.small_segment ? ' class="exception"' : ""}><td>${cap(s.channel)}</td><td class="mono">${esc(s.app_version)}</td><td class="num">${s.users}</td><td class="num">${s.returned}</td><td class="num">${fmtRate(s.return_rate)}<br><span class="small muted">${fmtCi(s.ci95)}</span></td><td>${s.small_segment ? '<span class="bad-text"><span aria-hidden="true">⚠</span> under 50 users</span>' : ""}</td></tr>`).join("");
  return `<h3>By app version (${esc(sc.small_segments[0].cohort_month)})</h3><div class="table-wrap" tabindex="0" role="region" aria-label="Segments by app version"><table><caption>Users still on app 2.3 are too few to compare on their own. Intervals are 95% Wilson.</caption><thead><tr><th scope="col">Channel</th><th scope="col">Version</th><th scope="col" class="num">Users</th><th scope="col" class="num">Returned</th><th scope="col" class="num">Rate</th><th scope="col">Flag</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function heatmapTable(fx) {
  const cohorts = [...new Set(fx.heatmap.map((c) => c.cohort))];
  const rows = cohorts.map((co) => {
    const cells = [1, 2, 3, 4].map((w) => {
      const c = fx.heatmap.find((x) => x.cohort === co && x.return_week === w);
      return c && c.available ? `<td class="num">${fmtRate(c.active_rate)}</td>` : `<td class="num muted">open</td>`;
    }).join("");
    const users = fx.heatmap.find((x) => x.cohort === co).users;
    return `<tr><th scope="row" class="mono">${esc(co)}</th><td class="num">${users.toLocaleString("en-US")}</td>${cells}</tr>`;
  }).join("");
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="Weekly return by cohort"><table><caption>Share of eligible users with a core action in return week 1 to 4, data cut off ${esc(fx.definitions.data_cutoff_utc)}. "Open" means the week has not ended for every member yet; it is not zero.</caption><thead><tr><th scope="col">Cohort</th><th scope="col" class="num">Users</th><th scope="col" class="num">Week 1</th><th scope="col" class="num">Week 2</th><th scope="col" class="num">Week 3</th><th scope="col" class="num">Week 4</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** Short static summary of all three scenarios (shown without JavaScript too). */
export function scenarioDigest(fx) {
  return `<ul>${fx.scenarios.map((s) => {
    const e = s.expected;
    const nums = e.status === "available"
      ? `A ${fmtRate(e.baseline_rate)}, B observed ${fmtRate(e.comparison_rate)}, B at A's mix ${fmtRate(e.standardized_rate)}; mix share ${fmtShare(e.mix_share)}.`
      : `A ${fmtRate(e.baseline_rate)}, B ${fmtRate(e.comparison_rate)} (${esc(e.reason)}).`;
    return `<li><strong>${esc(s.title)}.</strong> ${esc(s.question)} ${nums}</li>`;
  }).join("")}</ul>`;
}
