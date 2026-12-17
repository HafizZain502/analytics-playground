// Shared browser helpers. Only same-origin, relative files are requested.

/** Load a fixture relative to this module, so the page works under any subpath. */
export async function loadJSON(name) {
  const url = new URL(`../data/${name}`, import.meta.url);
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Reveal controls that only work with JavaScript, and mark static fallbacks. */
export function enableScripted() {
  document.documentElement.classList.add("js");
  $$(".needs-js").forEach((el) => { el.hidden = false; });
  $$(".no-js-only").forEach((el) => { el.hidden = true; });
}

export function showLoadError(err) {
  const box = $("#load-error");
  if (box) {
    box.hidden = false;
    box.querySelector("[data-msg]").textContent = String(err && err.message ? err.message : err);
  }
  // Keep the static text visible; hide controls that cannot work without data.
  $$(".needs-js").forEach((el) => { el.hidden = true; });
  $$(".no-js-only").forEach((el) => { el.hidden = false; });
}

/** Fill the footer with the source revisions from data/manifest.json. */
export async function fillRevisions() {
  const el = $("#revisions");
  if (!el) return;
  try {
    const m = await loadJSON("manifest.json");
    el.innerHTML = m.sources.map((s) =>
      `<a href="${esc(s.url)}/tree/${esc(s.revision)}">${esc(s.repository)}</a> at <span class="mono">${esc(s.revision.slice(0, 12))}</span>`).join("; ");
  } catch { /* the static link to data/manifest.json stays */ }
}

export const GLYPH = { ok: "✓", bad: "✕", wait: "…", info: "•", late: "◷", skip: "–" };

/** Read and write a small piece of state in the URL hash, e.g. #scenario=pause_retry. */
export function readHash() {
  const out = {};
  const h = location.hash.replace(/^#/, "");
  for (const part of h.split("&")) {
    const [k, v] = part.split("=");
    if (k) out[decodeURIComponent(k)] = decodeURIComponent(v || "");
  }
  return out;
}
export function writeHash(obj) {
  const s = Object.entries(obj).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  history.replaceState(null, "", s ? `#${s}` : location.pathname + location.search);
}

export const prefersReducedMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
