// Site-level checks: fixture copies match the manifest, static text is current,
// every local path is relative and resolves, and nothing loads from another origin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { blocks, render } from "../scripts/build-static.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p));
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const PAGES = ["index.html", "reconciliation/index.html", "retention/index.html", "monitoring/index.html"];

test("fixture copies match data/manifest.json and each source manifest", () => {
  const m = JSON.parse(read("data/manifest.json"));
  assert.equal(m.sources.length, 3);
  for (const s of m.sources) {
    assert.match(s.revision, /^[0-9a-f]{40}$/, `${s.repository} revision`);
    assert.equal(sha(read(s.fixture)), s.fixture_sha256, s.fixture);
    assert.equal(sha(read(s.manifest_copy)), s.manifest_sha256, s.manifest_copy);
    const src = JSON.parse(read(s.manifest_copy));
    const recorded = src.fixture_sha256 || (src.fixture && src.fixture.sha256);
    assert.equal(recorded, s.fixture_sha256, `${s.repository}: source manifest records the same fixture hash`);
  }
});

test("static no-JavaScript text equals the first interactive state", () => {
  const data = blocks();
  for (const page of PAGES) {
    const html = read(page).toString("utf8");
    assert.equal(render(html, data), html, `${page} is stale: run node scripts/build-static.mjs`);
    assert.ok(!/<!-- static:([a-z0-9-]+) --><!-- \/static:\1 -->/.test(html), `${page} has an empty static block`);
  }
});

function localRefs(html) {
  const refs = [];
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) refs.push(m[1]);
  return refs;
}

test("every local href/src is relative and resolves to a file in the repo", () => {
  for (const page of PAGES) {
    const html = read(page).toString("utf8");
    for (const ref of localRefs(html)) {
      if (/^https:\/\//.test(ref)) continue;
      assert.ok(!/^(\/|http:|\/\/)/.test(ref), `${page}: ${ref} must be relative`);
      if (ref.startsWith("#")) continue;
      const path = ref.split("#")[0];
      let target = resolve(dirname(join(ROOT, page)), path);
      assert.ok(target.startsWith(ROOT), `${page}: ${ref} leaves the repo`);
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, "index.html");
      assert.ok(existsSync(target), `${page}: ${ref} -> ${relative(ROOT, target)} is missing`);
    }
  }
});

test("no third-party scripts, styles, fonts or trackers; outbound links only to known hosts", () => {
  const allowed = new Set(["github.com", "zainwaheed.com"]);
  for (const page of PAGES) {
    const html = read(page).toString("utf8");
    assert.ok(!/<script[^>]+src="https?:/i.test(html), `${page}: external script`);
    assert.ok(!/<link[^>]+href="https?:/i.test(html), `${page}: external stylesheet or font`);
    assert.ok(!/<iframe/i.test(html), `${page}: iframe`);
    for (const ref of localRefs(html).filter((r) => r.startsWith("https://"))) {
      assert.ok(allowed.has(new URL(ref).hostname), `${page}: unexpected host in ${ref}`);
    }
  }
  const js = readdirSync(join(ROOT, "js")).map((f) => read(`js/${f}`).toString("utf8")).join("\n");
  assert.ok(!/https?:\/\/(?!github\.com)/.test(js.replace(/https:\/\/github\.com[^\s"'`]*/g, "")), "JS references an external URL");
  assert.ok(!/@import|url\(\s*["']?https?:/.test(read("css/site.css").toString("utf8")), "CSS loads a remote resource");
});

test("source links point at files that exist in the local source repos (when present)", () => {
  const m = JSON.parse(read("data/manifest.json"));
  const parent = resolve(ROOT, "..");
  const repos = new Set(m.sources.map((s) => s.repository));
  let checked = 0;
  for (const page of PAGES) {
    const html = read(page).toString("utf8");
    for (const ref of localRefs(html)) {
      const mm = /^https:\/\/github\.com\/HafizZain502\/([^/]+)\/blob\/main\/(.+)$/.exec(ref);
      if (!mm || !repos.has(mm[1])) continue;
      const local = join(parent, mm[1], mm[2]);
      if (!existsSync(join(parent, mm[1]))) continue; // CI has only this repo
      assert.ok(existsSync(local), `${page}: ${ref} has no file ${mm[2]} in ${mm[1]}`);
      checked += 1;
    }
  }
  if (existsSync(join(parent, "reconciliation-workbench"))) assert.ok(checked > 10);
});
