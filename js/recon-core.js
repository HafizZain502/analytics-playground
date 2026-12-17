// Reconciliation rules, ported from reconciliation-workbench/docs/rules.md.
// Pure functions: no DOM, no network, no floats for money. Keys and IDs stay strings.

export const CURRENCY_EXPONENT = { USD: 2, EUR: 2, GBP: 2, PKR: 2, JPY: 0, KWD: 3 };
const UNKNOWN_TOKENS = new Set(["", "na", "n/a", "null", "none", "unknown", "?"]);
const AMOUNT_RE = /^([+-]?)(\d+)(?:\.(\d+))?$/;
// ISO 8601 date-time. Group 8 is the offset; without it the timestamp is rejected.
const TS_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|z|[+-]\d{2}:?\d{2})?$/;

const trim = (s) => (s == null ? "" : String(s).trim());

export function normalizeKey(raw) {
  let key = trim(raw);
  if (key.startsWith("#")) key = key.slice(1).trim();
  return key.toUpperCase();
}

/** Decimal text -> integer minor units as a Number (safe while |value| < 2^53). */
export function parseAmount(raw, currency) {
  const exponent = CURRENCY_EXPONENT[currency];
  if (exponent === undefined) return [null, "unknown_currency"];
  const text = trim(raw);
  if (UNKNOWN_TOKENS.has(text.toLowerCase())) return [null, "amount_unknown"];
  const m = AMOUNT_RE.exec(text);
  if (!m) return [null, "amount_unparseable"];
  const [, sign, whole, frac = ""] = m;
  if (frac.length > exponent) return [null, "amount_precision_exceeds_currency"];
  const minorBig = BigInt(whole) * 10n ** BigInt(exponent) + (exponent ? BigInt(frac.padEnd(exponent, "0")) : 0n);
  const minor = Number(minorBig);
  if (!Number.isSafeInteger(minor)) return [null, "amount_unparseable"];
  return [sign === "-" ? -minor || 0 : minor, null];
}

export function formatMinor(minor, currency = "USD") {
  if (minor == null) return "";
  const exponent = CURRENCY_EXPONENT[currency] ?? 2;
  const sign = minor < 0 ? "-" : "";
  const value = Math.abs(minor);
  if (exponent === 0) return `${sign}${value}`;
  const p = 10 ** exponent;
  return `${sign}${Math.floor(value / p)}.${String(value % p).padStart(exponent, "0")}`;
}

const toCanonical = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** ISO 8601 with offset -> canonical UTC 'YYYY-MM-DDTHH:MM:SSZ'. */
export function parseTimestamp(raw) {
  const text = trim(raw);
  if (!text) return [null, "timestamp_missing"];
  const m = TS_RE.exec(text);
  if (!m) return [null, "timestamp_unparseable"];
  const [, y, mo, d, h, mi, s = "00", , off] = m;
  if (!off) return [null, "timestamp_without_offset"];
  const Y = +y, M = +mo, D = +d, H = +h, MI = +mi, S = +s;
  const base = Date.UTC(Y, M - 1, D, H, MI, S);
  const check = new Date(base);
  if (check.getUTCFullYear() !== Y || check.getUTCMonth() !== M - 1 || check.getUTCDate() !== D || H > 23 || MI > 59 || S > 59) {
    return [null, "timestamp_unparseable"];
  }
  let offsetMin = 0;
  if (off !== "Z" && off !== "z") {
    const digits = off.replace(":", "");
    const oh = +digits.slice(1, 3), om = +digits.slice(3, 5);
    if (oh > 23 || om > 59) return [null, "timestamp_unparseable"];
    offsetMin = (digits[0] === "-" ? -1 : 1) * (oh * 60 + om);
  }
  return [toCanonical(base - offsetMin * 60000), null];
}

/** Local wall time 'YYYY-MM-DDTHH:MM' at a fixed offset (minutes) -> canonical UTC. */
export function localToUtc(localWall, offsetMinutes, addDays = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localWall);
  if (!m) throw new Error(`bad local wall time: ${localWall}`);
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3] + addDays, +m[4], +m[5]);
  return toCanonical(ms - offsetMinutes * 60000);
}

export function windowBounds(window, cutoff) {
  const side = (offset) => ({
    start_utc: localToUtc(window.period_start, offset),
    cutoff_utc: localToUtc(cutoff, offset),
    lookahead_end_utc: localToUtc(cutoff, offset, window.lookahead_days),
  });
  return { left: side(window.left_offset_minutes), right: side(window.right_offset_minutes) };
}

function stageLine(raw, seq, side) {
  const lineId = trim(raw.line_id);
  const key = normalizeKey(raw.key);
  const currency = trim(raw.currency).toUpperCase();
  const amountRaw = raw.amount == null ? "" : String(raw.amount);
  const [tsUtc, tsIssue] = parseTimestamp(raw.ts);
  const [amountMinor, amountIssue] = parseAmount(amountRaw, currency);
  let fatal = raw.issue || null;
  if (!fatal && !lineId) fatal = "line_id_missing";
  if (!fatal && !key) fatal = "key_missing";
  if (!fatal && tsIssue) fatal = tsIssue;
  const amountPart = amountMinor !== null ? String(amountMinor) : `?${amountIssue}:${amountRaw.trim()}`;
  return {
    side, seq, source_row: raw.source_row ?? null, line_id: lineId, key, currency,
    amount_minor: amountMinor, ts_utc: tsUtc, fatal, amount_issue: amountIssue,
    signature: `${key}|${currency}|${amountPart}|${tsUtc}`,
  };
}

function windowClass(line, b) {
  if (line.fatal) return "unplaced";
  if (line.ts_utc < b.start_utc) return "before_period";
  if (line.ts_utc < b.cutoff_utc) return "in_period";
  if (line.ts_utc < b.lookahead_end_utc) return "late";
  return "after_lookahead";
}

function dupClasses(lines) {
  const groups = new Map();
  for (const l of lines) {
    if (l.fatal) { l.dup_class = "not_checked"; continue; }
    if (!groups.has(l.line_id)) groups.set(l.line_id, []);
    groups.get(l.line_id).push(l);
  }
  for (const group of groups.values()) {
    const sigs = new Set(group.map((l) => l.signature));
    if (sigs.size > 1) group.forEach((l) => { l.dup_class = "duplicate_conflict"; });
    else group.forEach((l, i) => { l.dup_class = i === 0 ? "unique" : "duplicate_exact"; });
  }
}

function lineReason(l) {
  if (l.fatal) return l.fatal;
  if (l.dup_class === "duplicate_conflict") return "duplicate_id_conflict";
  if (l.dup_class === "duplicate_exact") return "duplicate_id_exact_copy";
  if (l.window_class === "before_period") return "before_period";
  if (l.window_class === "after_lookahead") return "after_lookahead";
  if (l.amount_issue) return l.amount_issue;
  return null;
}

const sum = (xs) => xs.reduce((a, b) => a + (b ?? 0), 0);
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function keyRow(key, lines) {
  const counted = lines.filter((l) => l.key === key
    && (l.window_class === "in_period" || l.window_class === "late")
    && (l.dup_class === "unique" || l.dup_class === "duplicate_conflict"));
  const side = (s) => counted.filter((l) => l.side === s);
  const amt = (s, win) => sum(side(s).filter((l) => l.dup_class === "unique" && l.window_class === win).map((l) => l.amount_minor));
  const leftLines = side("left").length, rightLines = side("right").length;
  const leftIn = amt("left", "in_period"), rightIn = amt("right", "in_period");
  const leftLate = amt("left", "late"), rightLate = amt("right", "late");
  const hasConflict = counted.some((l) => l.dup_class === "duplicate_conflict");
  const hasUnknown = counted.some((l) => l.dup_class === "unique" && l.amount_minor === null);
  const currencies = [...new Set(counted.map((l) => l.currency))].sort(byStr);

  let status;
  if (hasConflict) status = "ambiguous_duplicate";
  else if (hasUnknown) status = "unknown_amount";
  else if (currencies.length > 1) status = "currency_mismatch";
  else if (leftLines === 0) status = "missing_in_left";
  else if (rightLines === 0) status = "missing_in_right";
  else if (leftIn === rightIn) status = "matched";
  else if (leftIn + leftLate === rightIn + rightLate) status = "timing";
  else status = "amount_mismatch";

  const row = {
    key, currencies: currencies.join(","), status, left_lines: leftLines, right_lines: rightLines,
    left_in_period: leftIn, right_in_period: rightIn, left_late: leftLate, right_late: rightLate,
    gap: null, timing_explained: null, unexplained: null, hint: null,
  };
  if (["ambiguous_duplicate", "unknown_amount", "currency_mismatch"].includes(status)) {
    Object.assign(row, { left_in_period: null, right_in_period: null, left_late: null, right_late: null });
  } else if (status === "matched") {
    Object.assign(row, { gap: 0, timing_explained: 0, unexplained: 0 });
  } else {
    const gap = leftIn - rightIn;
    if (status === "timing") Object.assign(row, { gap, timing_explained: gap, unexplained: 0 });
    else if (status === "amount_mismatch") {
      const unexplained = leftIn + leftLate - (rightIn + rightLate);
      Object.assign(row, { gap, timing_explained: gap - unexplained, unexplained });
    } else Object.assign(row, { gap, timing_explained: 0, unexplained: gap });
  }
  return row;
}

/**
 * Run one check: inputs {left: [...], right: [...]}, window {period_start, lookahead_days,
 * left_offset_minutes, right_offset_minutes}, cutoff 'YYYY-MM-DDTHH:MM' (local wall time).
 * Returns the same shape as a fixture variant's `expected` block.
 */
export function reconcile(inputs, window, cutoff) {
  const bounds = windowBounds(window, cutoff);
  const lines = [];
  for (const side of ["left", "right"]) {
    const staged = inputs[side].map((raw, i) => stageLine(raw, i + 1, side));
    staged.forEach((l) => { l.window_class = windowClass(l, bounds[side]); });
    dupClasses(staged);
    lines.push(...staged);
  }
  for (const l of lines) {
    l.usable = l.dup_class === "unique" && (l.window_class === "in_period" || l.window_class === "late") && l.amount_minor !== null ? 1 : 0;
    l.reason = lineReason(l);
  }

  const universe = [...new Set(lines.filter((l) => l.window_class === "in_period"
    && (l.dup_class === "unique" || l.dup_class === "duplicate_conflict")).map((l) => l.key))].sort(byStr);
  const keys = universe.map((k) => keyRow(k, lines));

  // Hints: reported, never applied.
  const strip = (k) => k.replace(/^0+/, "");
  for (const row of keys) {
    if (row.status !== "missing_in_left" && row.status !== "missing_in_right") continue;
    const opposite = row.status === "missing_in_left" ? "missing_in_right" : "missing_in_left";
    const others = keys.filter((o) => o.status === opposite && o.key !== row.key && strip(o.key) === strip(row.key)).map((o) => o.key);
    if (others.length) row.hint = `possible match if leading zeros were ignored: ${others.join(",")}`;
  }

  const statusCounts = {};
  for (const row of keys) statusCounts[row.status] = (statusCounts[row.status] || 0) + 1;

  const usableIn = lines.filter((l) => l.usable && l.window_class === "in_period");
  const currencies = [...new Set(usableIn.map((l) => l.currency))].sort(byStr);
  const currencySummary = currencies.map((c) => {
    const leftTotal = sum(usableIn.filter((l) => l.side === "left" && l.currency === c).map((l) => l.amount_minor));
    const rightTotal = sum(usableIn.filter((l) => l.side === "right" && l.currency === c).map((l) => l.amount_minor));
    const own = keys.filter((k) => k.currencies === c && k.gap !== null);
    const timing = sum(own.map((k) => k.timing_explained));
    const unexplained = sum(own.map((k) => k.unexplained));
    const net = leftTotal - rightTotal;
    return { currency: c, left_total: leftTotal, right_total: rightTotal, net_gap: net, timing_explained: timing, unexplained, not_attributed: net - timing - unexplained };
  });

  const leftUsable = usableIn.some((l) => l.side === "left");
  const rightUsable = usableIn.some((l) => l.side === "right");
  const benign = new Set([null, "before_period", "after_lookahead", "event_type_not_reconciled"]);
  let runStatus;
  if (!leftUsable || !rightUsable) runStatus = "incomplete_source";
  else if (keys.some((k) => k.status !== "matched" && k.status !== "timing") || lines.some((l) => !benign.has(l.reason))) runStatus = "exceptions";
  else if (keys.some((k) => k.status === "timing")) runStatus = "timing_only";
  else runStatus = "clean";

  return {
    window_utc: bounds,
    run_status: runStatus,
    status_counts: statusCounts,
    currency_summary: currencySummary,
    keys,
    lines: lines.map((l) => ({
      side: l.side, seq: l.seq, source_row: l.source_row, line_id: l.line_id, key: l.key,
      currency: l.currency, amount_minor: l.amount_minor, ts_utc: l.ts_utc,
      dup_class: l.dup_class, window_class: l.window_class, usable: l.usable, reason: l.reason,
    })),
  };
}

export const STATUS_TEXT = {
  matched: "Matched",
  timing: "Timing (books after the cutoff)",
  missing_in_left: "Missing on the left",
  missing_in_right: "Missing on the right",
  amount_mismatch: "Amount mismatch",
  currency_mismatch: "Currency mismatch",
  unknown_amount: "Unknown amount",
  ambiguous_duplicate: "Ambiguous duplicate ID",
};
