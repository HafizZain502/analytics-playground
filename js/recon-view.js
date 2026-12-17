// HTML/SVG renderers for the reconciliation experiment. Pure string functions: the
// browser uses them for live updates and scripts/build-static.mjs uses them to write
// the no-JavaScript text into the HTML.
import { formatMinor, STATUS_TEXT } from "./recon-core.js";

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const MINUS = "−";
export const money = (m, c = "USD") => (m == null ? "unavailable" : formatMinor(m, c).replace(/^-/, MINUS));
const signed = (m, c = "USD") => (m == null ? "unavailable" : m > 0 ? `+${money(m, c)}` : money(m, c));

export const OK_STATUSES = new Set(["matched"]);
export const statusGlyph = (s) => (s === "matched" ? "✓" : s === "timing" ? "◷" : "✕");

export function statusCell(status, labels) {
  let text = STATUS_TEXT[status] || status;
  if (labels) text = text.replace("on the left", `in ${labels.left}`).replace("on the right", `in ${labels.right}`);
  const cls = status === "matched" ? "ok" : status === "timing" ? "" : "bad";
  return `<span class="status-word ${cls}"><span class="glyph" aria-hidden="true">${statusGlyph(status)}</span> ${esc(text)}</span>`;
}

export const scenarioLabels = (sc) => ({ left: sc.left_label, right: sc.right_label });

/** Two horizontal bars with the same total. When revealed, each bar splits by key. */
export function totalsChart(sc, result, revealed) {
  const W = 360, x0 = 0, barW = 352, barH = 30;
  const labels = scenarioLabels(sc);
  const s = result.currency_summary[0];
  const max = Math.max(s.left_total, s.right_total) || 1;
  const rows = [
    { side: "left", label: labels.left, total: s.left_total, y: 24 },
    { side: "right", label: labels.right, total: s.right_total, y: 104 },
  ];
  const parts = [];
  parts.push(`<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="bar-exception"/><line x1="0" y1="0" x2="0" y2="6" stroke-width="2.5" class="fill-surface" style="stroke:var(--surface)"/></pattern></defs>`);
  for (const r of rows) {
    parts.push(`<text x="${x0}" y="${r.y - 8}" font-size="14" font-weight="600">${esc(r.label)}: ${money(r.total)}</text>`);
    if (!revealed) {
      parts.push(`<rect x="${x0}" y="${r.y}" width="${(barW * r.total) / max}" height="${barH}" rx="2" class="bar-neutral"/>`);
      continue;
    }
    let x = x0;
    for (const k of result.keys) {
      const v = r.side === "left" ? k.left_in_period : k.right_in_period;
      if (!v) continue;
      const w = (barW * v) / max;
      const bad = k.status !== "matched";
      parts.push(`<rect x="${x}" y="${r.y}" width="${w - 2}" height="${barH}" rx="2" ${bad ? 'fill="url(#hatch)"' : 'class="bar-neutral"'}/>`);
      const label = `${k.key} ${money(v)} ${bad ? "✕ one side only" : "✓"}`;
      const fits = x + 4 + label.length * 7.4 <= W;
      const anchor = fits ? `x="${x + 4}"` : `x="${x + w - 4}" text-anchor="end"`;
      parts.push(`<text ${anchor} y="${r.y + barH + 16}" font-size="13" class="${bad ? "fill-ink" : "muted-text"}"${bad ? ' font-weight="600"' : ""}>${esc(label)}</text>`);
      x += w;
    }
  }
  const desc = revealed
    ? `Both bars total ${money(s.left_total)}. Split by key, ${result.keys.filter((k) => k.status === "matched").map((k) => k.key).join(", ")} is shared; ${result.keys.filter((k) => k.status !== "matched").map((k) => `${k.key} appears on one side only`).join("; ")}.`
    : `Two bars of equal length: ${labels.left} ${money(s.left_total)} and ${labels.right} ${money(s.right_total)}.`;
  return `<svg class="chart" viewBox="0 0 ${W} 170" role="img" aria-labelledby="totals-title totals-desc"><title id="totals-title">Totals by report</title><desc id="totals-desc">${esc(desc)}</desc>${parts.join("")}</svg>`;
}

/** Key-level table: the accessible equivalent of the bars. */
export function keyTable(sc, result, { caption, lateColumns = false } = {}) {
  const labels = scenarioLabels(sc);
  const head = lateColumns
    ? `<tr><th scope="col">Key</th><th scope="col" class="num">${esc(labels.left)} in period</th><th scope="col" class="num">${esc(labels.right)} in period</th><th scope="col" class="num">Late (${esc(labels.right)})</th><th scope="col" class="num">Gap</th><th scope="col">Status</th></tr>`
    : `<tr><th scope="col">Key</th><th scope="col" class="num">${esc(labels.left)}</th><th scope="col" class="num">${esc(labels.right)}</th><th scope="col">Status</th></tr>`;
  const body = result.keys.map((k) => {
    const cur = k.currencies.split(",")[0];
    const left = k.left_lines ? money(k.left_in_period, cur) : "no line";
    const right = k.right_lines ? money(k.right_in_period, cur) : "no line";
    const cls = k.status === "matched" ? "" : ' class="exception"';
    if (lateColumns) {
      return `<tr${cls}><th scope="row" class="key">${esc(k.key)}</th><td class="num">${left}</td><td class="num">${right}</td><td class="num">${money(k.right_late, cur)}</td><td class="num">${signed(k.gap, cur)}</td><td>${statusCell(k.status, labels)}</td></tr>`;
    }
    return `<tr${cls}><th scope="row" class="key">${esc(k.key)}</th><td class="num">${left}</td><td class="num">${right}</td><td>${statusCell(k.status, labels)}</td></tr>`;
  }).join("");
  const s = result.currency_summary[0];
  const foot = lateColumns ? "" : `<tfoot><tr><th scope="row">Total</th><td class="num">${money(s.left_total)}</td><td class="num">${money(s.right_total)}</td><td>Net gap ${money(s.net_gap)}</td></tr></tfoot>`;
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(caption)}"><table><caption>${esc(caption)}</caption><thead>${head}</thead><tbody>${body}</tbody>${foot}</table></div>`;
}

const WINDOW_TEXT = {
  in_period: ["●", "in period"],
  late: ["◷", "late: after the cutoff, inside the 7-day lookahead"],
  before_period: ["–", "before the period"],
  after_lookahead: ["–", "after the lookahead"],
  unplaced: ["✕", "not placed"],
};

function lineAudit(sc, result, key) {
  const labels = scenarioLabels(sc);
  const rows = result.lines.filter((l) => l.key === key).map((l) => {
    const raw = sc.inputs[l.side][l.seq - 1];
    const [g, w] = WINDOW_TEXT[l.window_class] || ["", l.window_class];
    return `<tr><td>${esc(labels[l.side])}</td><td class="mono">${esc(l.line_id)}</td><td class="num">${money(l.amount_minor, l.currency)}</td><td class="mono">${esc(raw.ts)}</td><td><span class="glyph" aria-hidden="true">${g}</span> ${esc(w)}${l.reason ? `; ${esc(l.reason.replaceAll("_", " "))}` : ""}</td></tr>`;
  }).join("");
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="Lines for key ${esc(key)}"><table><thead><tr><th scope="col">Source</th><th scope="col">Line ID</th><th scope="col" class="num">Amount</th><th scope="col">Timestamp as received</th><th scope="col">Window</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** Expandable details for every key that is not matched. */
export function unmatchedDetails(sc, result) {
  const labels = scenarioLabels(sc);
  const bad = result.keys.filter((k) => k.status !== "matched");
  if (!bad.length) return `<p>Every key matched.</p>`;
  return bad.map((k) => {
    let why;
    if (k.status === "missing_in_right") why = `${esc(k.key)} has ${money(k.left_in_period)} in ${esc(labels.left)} and no line in ${esc(labels.right)}.`;
    else if (k.status === "missing_in_left") why = `${esc(k.key)} has ${money(k.right_in_period)} in ${esc(labels.right)} and no line in ${esc(labels.left)}.`;
    else if (k.status === "timing") why = `${esc(k.key)} differs by ${money(k.gap)} inside the period, and the difference is fully explained by a line that books after the cutoff.`;
    else if (k.status === "amount_mismatch") why = `${esc(k.key)} differs by ${money(k.gap)}; ${money(k.unexplained)} of it is not explained by any late line.`;
    else why = `${esc(k.key)}: ${esc(STATUS_TEXT[k.status] || k.status)}. Amounts are withheld until the issue is resolved.`;
    if (k.hint) why += ` Hint (not applied): ${esc(k.hint)}.`;
    return `<details><summary><span class="key">${esc(k.key)}</span> ${statusCell(k.status, labels)}</summary><p>${why}</p>${lineAudit(sc, result, k.key)}</details>`;
  }).join("");
}

/** Net gap, timing and unexplained as three bars on one scale. */
export function gapChart(result) {
  const s = result.currency_summary[0];
  const rows = [
    { label: "Net gap", v: s.net_gap, cls: "bar-neutral" },
    { label: "Timing (books after the cutoff)", v: s.timing_explained, cls: "bar-accent" },
    { label: "Unexplained (no matching entry)", v: s.unexplained, cls: "bar-exception" },
  ];
  const max = Math.max(...rows.map((r) => Math.abs(r.v)), 1);
  const W = 360, bw = 230;
  const out = rows.map((r, i) => {
    const y = 22 + i * 52;
    const w = Math.max((bw * Math.abs(r.v)) / max, r.v ? 2 : 0);
    return `<text x="0" y="${y}" font-size="13">${esc(r.label)}</text><rect x="0" y="${y + 8}" width="${w}" height="20" rx="2" class="${r.cls}"/>`
      + `<text x="${w + 8}" y="${y + 23}" font-size="14" font-weight="600" class="mono">${money(r.v)}</text>`;
  }).join("");
  const desc = `Net gap ${money(s.net_gap)} equals timing ${money(s.timing_explained)} plus unexplained ${money(s.unexplained)}.`;
  return `<svg class="chart" viewBox="0 0 ${W} 166" role="img" aria-labelledby="gap-title gap-desc"><title id="gap-title">How the gap splits</title><desc id="gap-desc">${esc(desc)}</desc>${out}</svg>`;
}

export function gapStats(result) {
  const s = result.currency_summary[0];
  const stat = (k, v, bad) => `<li class="stat${bad ? " bad" : ""}"><span class="k">${k}</span><span class="v">${money(v)}</span></li>`;
  return stat("Net gap", s.net_gap, s.net_gap !== 0) + stat("Timing explained", s.timing_explained, false) + stat("Unexplained", s.unexplained, s.unexplained !== 0);
}

export function gapSentence(sc, result, cutoffLabel) {
  const s = result.currency_summary[0];
  const timingKeys = result.keys.filter((k) => k.status === "timing").map((k) => k.key);
  const badKeys = result.keys.filter((k) => k.status !== "matched" && k.status !== "timing").map((k) => k.key);
  let t = `At a ${cutoffLabel} cutoff the ${sc.left_label.split(" ")[0]} and the ${sc.right_label.split(" ")[0]} differ by ${money(s.net_gap)}. `;
  if (s.timing_explained) t += `${money(s.timing_explained)} is a known timing item (${timingKeys.join(", ")}): the ledger booked it after its cutoff, inside the lookahead. `;
  else t += "No timing item remains: every late posting now falls inside the period. ";
  if (s.unexplained) t += `${money(s.unexplained)} is unexplained (${badKeys.join(", ")}): no entry on the other side accounts for it, at any cutoff in the lookahead.`;
  return t;
}

/** Source-to-ledger trace for one key: lines on both sides in UTC order, with each side's cutoff. */
export function traceTable(sc, result, key) {
  const labels = scenarioLabels(sc);
  const items = [];
  for (const l of result.lines.filter((x) => x.key === key)) {
    const raw = sc.inputs[l.side][l.seq - 1];
    items.push({ t: l.ts_utc, order: 1, side: l.side, l, raw });
  }
  for (const side of ["left", "right"]) {
    items.push({ t: result.window_utc[side].cutoff_utc, order: 0, side, cutoff: true });
  }
  items.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.order - b.order));
  const offset = (side) => (side === "left" ? sc.window.left_offset_minutes : sc.window.right_offset_minutes);
  const offText = (side) => { const m = offset(side); return m === 0 ? "UTC" : `UTC${m > 0 ? "+" : MINUS}${String(Math.floor(Math.abs(m) / 60)).padStart(2, "0")}:${String(Math.abs(m) % 60).padStart(2, "0")}`; };
  const fmtT = (iso) => iso.replace("T", " ").replace(":00Z", "Z");
  const rows = items.map((it) => {
    const cell = (side) => {
      if (it.side !== side) return "<td></td>";
      if (it.cutoff) {
        const local = new Date(Date.parse(it.t) + offset(side) * 60000).toISOString().slice(11, 16);
        return `<td>Cutoff for ${esc(labels[side])}: ${local} local (${esc(offText(side))})</td>`;
      }
      const [g, w] = WINDOW_TEXT[it.l.window_class] || ["", it.l.window_class];
      return `<td><span class="num">${signed(it.l.amount_minor, it.l.currency)}</span> <span class="small muted mono">${esc(it.l.line_id)}</span><br><span class="small">as received ${esc(it.raw.ts)}</span><br><span class="glyph" aria-hidden="true">${g}</span> ${esc(w)}</td>`;
    };
    return `<tr${it.cutoff ? ' class="cutoff"' : ""}><td class="mono small">${esc(fmtT(it.t))}</td>${cell("left")}${cell("right")}</tr>`;
  }).join("");
  const k = result.keys.find((x) => x.key === key);
  const verdict = k ? `${statusCell(k.status, labels)}` : "Not in the period";
  return `<p>Key <strong class="key">${esc(key)}</strong>: ${verdict}</p><div class="table-wrap" tabindex="0" role="region" aria-label="Trace for key ${esc(key)}"><table><caption>Every line for ${esc(key)} in UTC order. Dashed rows are each side's cutoff, converted to UTC.</caption><thead><tr><th scope="col">UTC</th><th scope="col">${esc(labels.left)}</th><th scope="col">${esc(labels.right)}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** Month summary for the fictional merchant. */
export function sampleSummary(sc, result) {
  const order = ["matched", "timing", "missing_in_left", "missing_in_right", "amount_mismatch", "currency_mismatch", "unknown_amount", "ambiguous_duplicate"];
  const labels = scenarioLabels(sc);
  const total = Object.values(result.status_counts).reduce((a, b) => a + b, 0);
  const counts = order.filter((s) => result.status_counts[s]).map((s) =>
    `<tr${s === "matched" ? "" : ' class="exception"'}><td>${statusCell(s, labels)}</td><td class="num">${result.status_counts[s]}</td></tr>`).join("");
  const cur = result.currency_summary.map((c) =>
    `<tr><th scope="row">${esc(c.currency)}</th><td class="num">${money(c.left_total, c.currency)}</td><td class="num">${money(c.right_total, c.currency)}</td><td class="num">${money(c.net_gap, c.currency)}</td><td class="num">${money(c.timing_explained, c.currency)}</td><td class="num">${money(c.unexplained, c.currency)}</td><td class="num">${money(c.not_attributed, c.currency)}</td></tr>`).join("");
  return `<div class="grid-2"><div class="table-wrap" tabindex="0" role="region" aria-label="Keys by status"><table><caption>${total} keys by status (run status: ${esc(result.run_status)})</caption><thead><tr><th scope="col">Status</th><th scope="col" class="num">Keys</th></tr></thead><tbody>${counts}</tbody></table></div>`
    + `<div class="table-wrap" tabindex="0" role="region" aria-label="Totals by currency"><table><caption>Totals by currency. Currencies are never added together.</caption><thead><tr><th scope="col">Cur.</th><th scope="col" class="num">${esc(labels.left)}</th><th scope="col" class="num">${esc(labels.right)}</th><th scope="col" class="num">Net gap</th><th scope="col" class="num">Timing</th><th scope="col" class="num">Unexplained</th><th scope="col" class="num">Not attributed</th></tr></thead><tbody>${cur}</tbody></table></div></div>`;
}

/** The verdict after the reader answers (answer: "yes", "no" or null for the static text). */
export function verdict(sc, result, answer) {
  const s = result.currency_summary[0];
  const shared = result.keys.filter((k) => k.status === "matched").map((k) => k.key);
  const bad = result.keys.filter((k) => k.status !== "matched");
  const lead = answer === "yes"
    ? `<p><strong class="flag status-word bad"><span aria-hidden="true">✕</span> Hold on.</strong> The totals agree, but the reports do not.</p>`
    : answer === "no"
      ? `<p><strong class="flag status-word ok"><span aria-hidden="true">✓</span> Right call.</strong> The totals agree, but the reports do not.</p>`
      : `<p><strong>Not yet.</strong> The totals agree, but the reports do not.</p>`;
  const list = bad.map((k) => {
    const where = k.status === "missing_in_right" ? `only in ${esc(sc.left_label)}` : k.status === "missing_in_left" ? `only in ${esc(sc.right_label)}` : esc(k.status);
    const amt = k.status === "missing_in_right" ? k.left_in_period : k.right_in_period;
    return `<li><span class="key">${esc(k.key)}</span> (${money(amt)}) is ${where}</li>`;
  }).join("");
  return `<div class="callout ${answer === "yes" ? "bad" : "ok"}">${lead}<p>The net gap is ${money(s.net_gap)}, yet only ${shared.length} of ${result.keys.length} keys match (${esc(shared.join(", "))}). Two exceptions cancel out:</p><ul>${list}</ul><p>Equal totals are never a clean match on their own. Run status: <strong>${esc(result.run_status)}</strong>.</p></div>`;
}
