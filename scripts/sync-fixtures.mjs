#!/usr/bin/env node
// Copy the playground fixtures from the three source repositories into data/.
//
// The source repositories are the single source of truth. This script copies
// their exported fixture and manifest unchanged, checks each fixture against the
// SHA-256 its own manifest records, and writes data/manifest.json with the git
// revision (HEAD) of every source repository.
//
// Usage (from the analytics-playground root):
//   node scripts/sync-fixtures.mjs                 # sources are sibling folders (../<repo>)
//   node scripts/sync-fixtures.mjs --sources DIR   # sources are DIR/<repo>
//   node scripts/sync-fixtures.mjs --check         # verify the copies, write nothing
//
// Regenerate the fixtures in each source repo first (its refresh_command), commit
// there, then run this script so the recorded revision matches the copied file.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = "HafizZain502";

export const SOURCES = [
  {
    repository: "reconciliation-workbench",
    fixture: "data/playground/reconciliation.json",
    manifest: "data/playground/manifest.json",
    rules: "docs/rules.md",
    target: "data/reconciliation.json",
    shaOf: (m) => m.fixture_sha256,
  },
  {
    repository: "retention-cohort-lab",
    fixture: "data/playground/retention.json",
    manifest: "data/playground/manifest.json",
    rules: "docs/rules.md",
    target: "data/retention.json",
    shaOf: (m) => m.fixture_sha256,
  },
  {
    repository: "data-quality-incident-lab",
    fixture: "data/playground/monitoring.json",
    manifest: "data/playground/manifest.json",
    rules: "docs/rules.md",
    target: "data/monitoring.json",
    shaOf: (m) => m.fixture && m.fixture.sha256,
  },
];

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function parseArgs(argv) {
  const out = { check: false, sources: resolve(ROOT, "..") };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--check") out.check = true;
    else if (argv[i] === "--sources") out.sources = resolve(argv[++i]);
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const entries = [];
  let problems = 0;

  for (const src of SOURCES) {
    const repoDir = join(args.sources, src.repository);
    if (!existsSync(repoDir)) throw new Error(`source repository not found: ${repoDir}`);
    const fixtureBuf = readFileSync(join(repoDir, src.fixture));
    const manifestBuf = readFileSync(join(repoDir, src.manifest));
    const manifest = JSON.parse(manifestBuf.toString("utf8"));
    const fixtureSha = sha256(fixtureBuf);
    if (src.shaOf(manifest) !== fixtureSha) {
      throw new Error(`${src.repository}: fixture SHA-256 ${fixtureSha} does not match its manifest (${src.shaOf(manifest)}). Re-export in the source repo first.`);
    }
    const revision = git(repoDir, "rev-parse", "HEAD");
    const dirty = git(repoDir, "status", "--porcelain", "--", src.fixture, src.manifest) !== "";
    if (dirty) throw new Error(`${src.repository}: ${src.fixture} or its manifest has uncommitted changes. Commit them so the revision is meaningful.`);

    const manifestTarget = `data/sources/${src.repository}.manifest.json`;
    entries.push({
      repository: src.repository,
      url: `https://github.com/${OWNER}/${src.repository}`,
      revision,
      fixture_source: src.fixture,
      fixture: src.target,
      fixture_sha256: fixtureSha,
      source_manifest: src.manifest,
      manifest_copy: manifestTarget,
      manifest_sha256: sha256(manifestBuf),
      rules: src.rules,
      refresh_command: manifest.refresh_command,
    });

    if (args.check) {
      for (const [target, buf] of [[src.target, fixtureBuf], [manifestTarget, manifestBuf]]) {
        const here = join(ROOT, target);
        if (!existsSync(here) || sha256(readFileSync(here)) !== sha256(buf)) {
          console.error(`stale: ${target} differs from ${src.repository}`);
          problems += 1;
        }
      }
    } else {
      mkdirSync(join(ROOT, "data/sources"), { recursive: true });
      writeFileSync(join(ROOT, src.target), fixtureBuf);
      writeFileSync(join(ROOT, manifestTarget), manifestBuf);
      console.log(`copied ${src.repository}@${revision.slice(0, 12)} -> ${src.target}, ${manifestTarget}`);
    }
  }

  const manifest = {
    schema_version: 1,
    note: "Fixtures copied unchanged from the source repositories by scripts/sync-fixtures.mjs. Do not edit the copies; re-export in the source repo and run the script again.",
    sync_command: "node scripts/sync-fixtures.mjs",
    sources: entries,
  };
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  const target = join(ROOT, "data/manifest.json");
  if (args.check) {
    if (!existsSync(target) || readFileSync(target, "utf8") !== text) {
      console.error("stale: data/manifest.json (source revision or hashes changed)");
      problems += 1;
    }
    if (problems) process.exit(1);
    console.log("fixtures are in sync with the source repositories");
  } else {
    writeFileSync(target, text);
    console.log("wrote data/manifest.json");
  }
}

main();
