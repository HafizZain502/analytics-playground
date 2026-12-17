// HTML/SVG renderers for the monitoring experiment (pure string functions).
import { describeCause, CHECK_ORDER } from "./monitoring-core.js";

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const money = (c) => (c == null ? "n/a" : `${(c < 0 ? "−" : "")}${Math.floor(Math.abs(c) / 100).toLocaleString("en-US")}.${String(Math.abs(c) % 100).padStart(2, "0")}`);
const zone = (label) => label.slice(6);
const minutes = (iso) => Date.parse(iso) / 60000;

export const STATUS = {
  pending: { glyph: "○", word: "Pending", cls: "" },
  incident_open: { glyph: "■", word: "Incident open", cls: "bad" },
  healthy: { glyph: "●", word: "Healthy", cls: "ok" },
};

/** Open on the last quiet step before the first decision, so the question is still unresolved. */
export function startIndex(steps) {
  const first = steps.findIndex((s) => s.status !== "pending");
  return first > 0 ? first - 1 : 0;
}

export function describeStep(sc, step) {
  const z = zone(step.local_label);
  const causes = step.causes.map(describeCause).join("; ");
  switch (step.action) {
    case "pending": return `Pending: no success marker yet. Deadline 06:15 ${z}.`;
    case "opened": return `Opened ${step.open_incident_id}: ${causes}. One alert written to the local outbox.`;
    case "still_open": return `${step.open_incident_id} still open with the same cause. No new alert.`;
    case "causes_changed": return `${step.open_incident_id} still open; the cause is now: ${causes}. No new alert.`;
    case "resolved": {
      const id = step.alerts_written[0] ? step.alerts_written[0].incident_id : "";
      return `${id} resolved: all four partitions present, row counts and control totals match. Recovery alert written.`;
    }
    case "healthy": return "Healthy: every check passes. Nothing to alert.";
    default: return step.action;
  }
}

/** A compact timeline of the simulated morning. */
export function timeline(sc, steps, idx) {
  const W = 360, x0 = 14, x1 = 346, y = 44;
  const t0 = minutes(steps[0].received_at_utc);
  const tEnd = Math.max(minutes(steps[steps.length - 1].received_at_utc), minutes(sc.deadline_utc));
  const span = Math.max(tEnd - t0, 1);
  const X = (iso) => x0 + ((minutes(iso) - t0) / span) * (x1 - x0);
  const parts = [`<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" class="axis" stroke-width="1.5"/>`];
  // Incident spans
  const last = steps[idx];
  for (const inc of last.incidents) {
    const a = X(inc.opened_at);
    const b = inc.resolved_at ? X(inc.resolved_at) : X(last.received_at_utc);
    parts.push(`<rect x="${a}" y="${y - 7}" width="${Math.max(b - a, 2)}" height="14" class="bar-exception" opacity="0.35"/>`);
  }
  const dx = X(sc.deadline_utc);
  parts.push(`<line x1="${dx}" y1="14" x2="${dx}" y2="${y + 14}" class="stroke-ink" stroke-dasharray="3 3" stroke-width="1"/>`);
  parts.push(`<text x="${dx}" y="10" font-size="11" text-anchor="${dx > W - 80 ? "end" : "middle"}" class="muted-text">deadline 06:15</text>`);
  steps.forEach((s, i) => {
    const x = X(s.received_at_utc);
    const future = i > idx;
    const st = s.status;
    let mark;
    if (future) mark = `<circle cx="${x}" cy="${y}" r="3" class="fill-surface stroke-ink" stroke-width="1" opacity="0.5"/>`;
    else if (st === "incident_open") mark = `<rect x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" class="bar-exception"/>`;
    else if (st === "healthy") mark = `<circle cx="${x}" cy="${y}" r="4.5" class="bar-accent"/>`;
    else mark = `<circle cx="${x}" cy="${y}" r="4" class="fill-surface stroke-ink" stroke-width="1.5"/>`;
    parts.push(mark);
  });
  const cx = X(steps[idx].received_at_utc);
  parts.push(`<circle cx="${cx}" cy="${y}" r="9" fill="none" class="stroke-ink" stroke-width="2"/>`);
  parts.push(`<text x="${Math.min(Math.max(cx, 30), W - 30)}" y="${y + 30}" font-size="13" font-weight="600" text-anchor="middle">${esc(steps[idx].local_label)}</text>`);
  parts.push(`<text x="${x0}" y="${y + 30}" font-size="11" class="muted-text">${cx - x0 > 70 ? esc(steps[0].local_label.slice(0, 5)) : ""}</text>`);
  parts.push(`<text x="${x1}" y="${y + 30}" font-size="11" text-anchor="end" class="muted-text">${x1 - cx > 70 ? esc(steps[steps.length - 1].local_label.slice(0, 5)) : ""}</text>`);
  const st = STATUS[steps[idx].status];
  const desc = `Step ${idx + 1} of ${steps.length}, ${steps[idx].local_label}: ${st.word}. Deadline 06:15. Incidents opened so far: ${steps[idx].incidents_opened}.`;
  return `<svg class="chart" viewBox="0 0 ${W} 84" role="img" aria-labelledby="tl-title tl-desc"><title id="tl-title">Simulated morning</title><desc id="tl-desc">${esc(desc)}</desc>${parts.join("")}</svg>`;
}

export function statusPanel(sc, steps, idx) {
  const s = steps[idx];
  const st = STATUS[s.status];
  const causeText = s.causes.length
    ? `<ul>${s.causes.map((c) => `<li><strong>${esc(describeCause(c))}</strong> <span class="small muted mono">${esc(c)}</span></li>`).join("")}</ul>`
    : s.status === "pending"
      ? `<p class="small">No cause yet: the success marker has not arrived and the deadline (06:15 ${esc(zone(s.local_label))}) has not passed, so partial data is expected and not judged.</p>`
      : `<p class="small">No cause: every check passes.</p>`;
  return `<p class="mono small muted">Step ${idx + 1} of ${steps.length} · ${esc(s.local_label)} · ${esc(s.received_at_utc)}</p>`
    + `<p class="status-line"><strong class="status-word ${st.cls}"><span class="glyph" aria-hidden="true">${st.glyph}</span> ${st.word}</strong>${s.open_incident_id ? ` <span class="mono small">${esc(s.open_incident_id)}</span>` : ""}</p>`
    + `<ul class="stats"><li class="stat${s.incidents_opened ? " bad" : ""}"><span class="k">Incidents opened</span><span class="v">${s.incidents_opened}</span></li><li class="stat"><span class="k">Alerts in outbox</span><span class="v">${s.alerts_sent}</span></li></ul>`
    + `<h3 class="small">Cause</h3>${causeText}`;
}

export function regions(regionState, step) {
  const checks = step.checks;
  const mism = new Set((checks.source_counts.mismatches || []).map((m) => m.region));
  const out = new Set((checks.reconciliation.out_of_tolerance || []).map((m) => m.region));
  return Object.entries(regionState).map(([r, v]) => {
    let flag, problem = false;
    if (!v.present) { flag = "✕ missing"; problem = true; }
    else if (mism.has(r) || out.has(r)) { flag = "✕ mismatch"; problem = true; }
    else if (v.expected_rows == null) { flag = "? no manifest"; problem = true; }
    else flag = "✓ loaded";
    const exp = v.expected_rows == null ? "?" : v.expected_rows;
    return `<li class="region${problem ? " problem" : ""}"><span class="name"><span>${esc(r)}</span><span class="small${problem ? " bad-text" : ""}">${flag}</span></span>`
      + `<span class="line">${v.rows} / ${exp} rows</span><span class="line">${money(v.total_cents)} / ${v.expected_total_cents == null ? "?" : money(v.expected_total_cents)} USD</span></li>`;
  }).join("");
}

const CHECK_NAMES = {
  freshness: "Freshness (success marker by 06:15)",
  manifest: "Source manifest present",
  partition_presence: "All four partitions present",
  source_counts: "Row counts match the manifest",
  uniqueness: "Order IDs unique",
  non_null: "Business fields not null",
  reconciliation: "Control totals within tolerance",
};
const CHECK_STATUS = {
  pass: ["✓", "pass", "ok"],
  fail: ["✕", "fail", "bad"],
  pending: ["○", "pending", ""],
  not_run: ["–", "not run", ""],
};

export function checksList(checks) {
  return CHECK_ORDER.map((name) => {
    const c = checks[name];
    const [g, w, cls] = CHECK_STATUS[c.status] || ["", c.status, ""];
    let extra = "";
    if (c.missing_regions) extra = ` (${c.missing_regions.join(", ")})`;
    if (c.mismatches) extra = ` (${c.mismatches.map((m) => `${m.region} ${m.actual_rows}/${m.expected_rows}`).join(", ")})`;
    if (c.out_of_tolerance) extra = ` (${c.out_of_tolerance.map((m) => `${m.region} off by ${money(m.diff_cents)}`).join(", ")})`;
    if (c.reason) extra = ` (${c.reason.replaceAll("_", " ")})`;
    const pre = name === "uniqueness" || name === "non_null" ? ' <span class="small muted">[precomputed]</span>' : "";
    return `<li><span class="status-word ${cls}"><span class="glyph" aria-hidden="true">${g}</span> ${w}</span><span>${CHECK_NAMES[name]}${esc(extra)}${pre}</span></li>`;
  }).join("");
}

export function eventLog(sc, steps, idx, { all = false } = {}) {
  const upto = all ? sc.steps.length - 1 : idx;
  const items = [];
  for (let i = 0; i <= upto; i += 1) {
    const raw = sc.steps[i];
    const s = steps[i];
    const cls = [i === idx && !all ? "current" : "", s.alerts_written.length ? "alert" : ""].filter(Boolean).join(" ");
    const what = raw.events.map((e) => esc(e.text)).join("<br>");
    const alert = s.alerts_written.map((a) => `<br><span class="bad-text small"><span aria-hidden="true">✉</span> ${a.kind === "opened" ? "Alert" : "Recovery alert"}: ${esc(a.message)}</span>`).join("");
    items.push(`<li${cls ? ` class="${cls}"` : ""}${i === idx && !all ? ' aria-current="step"' : ""}><time datetime="${esc(raw.received_at_utc)}">${esc(raw.local_label)}</time><div><p class="what">${what}</p><p class="outcome">${esc(describeStep(sc, s))}${alert}</p></div></li>`);
  }
  return `<ol class="log">${items.join("")}</ol>`;
}

/** Final-state verification ("verify recovery"). */
export function verification(sc, steps) {
  const last = steps[steps.length - 1];
  const c = last.checks;
  const items = [
    [c.partition_presence.status === "pass", "All four partitions present"],
    [c.manifest.status === "pass" && c.source_counts.status === "pass", "Row counts match the source manifest"],
    [c.manifest.status === "pass" && c.reconciliation.status === "pass", "Control totals within tolerance"],
    [last.status === "healthy", `Final status is healthy (${last.local_label})`],
    [last.incidents.every((i) => i.status === "resolved"), last.incidents.length ? `Every incident resolved (${last.incidents.map((i) => i.incident_id).join(", ")})` : "No incident was needed"],
    [last.alerts_sent === 2 * last.incidents_opened, `${last.alerts_sent} alert${last.alerts_sent === 1 ? "" : "s"} for ${last.incidents_opened} incident${last.incidents_opened === 1 ? "" : "s"}: one when opened, one when resolved, no duplicates`],
  ];
  const ok = items.every(([pass]) => pass);
  return `<div class="callout ${ok ? "ok" : "bad"}"><p><strong class="status-word ${ok ? "ok" : "bad"}"><span aria-hidden="true">${ok ? "✓" : "✕"}</span> ${ok ? "Recovery verified" : "Recovery not verified"}</strong> at the end of the replay.</p><ul class="checks">${items.map(([pass, t]) => `<li><span class="status-word ${pass ? "ok" : "bad"}"><span class="glyph" aria-hidden="true">${pass ? "✓" : "✕"}</span> ${pass ? "yes" : "no"}</span><span>${esc(t)}</span></li>`).join("")}</ul></div>`;
}

export function scenarioDigest(fx) {
  return `<ul>${fx.scenarios.map((s) => {
    const last = s.steps[s.steps.length - 1].state;
    const firstCause = s.steps.map((x) => x.state.causes).find((cs) => cs.length);
    return `<li><strong>${esc(s.title)}.</strong> ${esc(s.question)} ${last.incidents_opened ? `${last.incidents_opened} incident (${esc(firstCause.map(describeCause).join("; "))}), ${last.alerts_sent} alerts, ends ${esc(last.status)}.` : `No incident; ends ${esc(last.status)}.`}</li>`;
  }).join("")}</ul>`;
}

export const scenarioLabel = (id) => cap(id.replaceAll("_", " "));
