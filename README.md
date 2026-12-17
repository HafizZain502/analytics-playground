# Analytics playground

**Live:** [https://hafizzain502.github.io/analytics-playground/](https://hafizzain502.github.io/analytics-playground/)

Three decisions, three datasets. A static site where you can test three analytics projects in under a minute: sign off a reconciliation (or not), separate channel mix from a real retention decline, and step through a morning of data loads until an incident is verified as recovered.

Every dataset is synthetic and fictional. The browser does not query a database: it runs small JavaScript ports of each source repository's written rules on fixed example inputs, and parity tests check the ports against the outputs exported by the Python code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/preview-dark.png">
  <img alt="Home page of the playground: two bars labelled report A 100.00 and report B 100.00, each split into key O1 60.00 (shared) and a hatched 40.00 segment that appears on one side only (O2 in report A, O3 in report B). The reader has answered 'Not yet' to 'Would you sign off?', and the verdict explains that a net gap of 0.00 hides two exceptions." src="assets/preview-light.png" width="720">
</picture>

## The three experiments

| Page | The decision | What you can do | Computed where |
|---|---|---|---|
| [`reconciliation/`](reconciliation/index.html) | Both reports total 100.00. Would you sign off? | Answer, expand unmatched keys, move the cutoff for a refund booked after midnight in UTC+05:00, trace one key from processor to ledger, read a table version of every chart | All in the browser, from [reconciliation-workbench](https://github.com/HafizZain502/reconciliation-workbench) rules |
| [`retention/`](retention/index.html) | Return fell from 44% to 26%. Did the product get worse? | Set channel share and each channel's return rate with sliders (mouse, touch or keyboard), compare observed and standardized return side by side, switch between channel mix, product decline and immature data | Counts precomputed from [retention-cohort-lab](https://github.com/HafizZain502/retention-cohort-lab) (SQLite); rates, intervals and effects in the browser |
| [`monitoring/`](monitoring/index.html) | The job reported success at 06:15, but did west load? | Step or play through the simulated morning, remove a region, try a paused-then-retried job and eight other mornings, verify recovery against an event log with the incident count and an explicit cause | Per-step region counts and the two row-level checks precomputed from [data-quality-incident-lab](https://github.com/HafizZain502/data-quality-incident-lab); checks, causes and incidents in the browser |

Each page has View source (a link to the exact SQL file in the source repo), Reset and Download example (the fixture JSON). Each page also labels which numbers are computed in your browser and which are precomputed from the Python repo.

Without JavaScript, every page still shows the decision, the answer and the key tables. That text is written into the HTML by [`scripts/build-static.mjs`](scripts/build-static.mjs) from the same functions the browser runs.

## How the numbers are checked

| Source repo | Port | Parity test | What it asserts |
|---|---|---|---|
| reconciliation-workbench | [`js/recon-core.js`](js/recon-core.js) | [`tests/recon.test.mjs`](tests/recon.test.mjs) | Every cutoff in the fixture (7 variants across 3 scenarios): run status, status counts, currency totals, every key row and every line audit, plus the manifest's headline results |
| retention-cohort-lab | [`js/retention-core.js`](js/retention-core.js) | [`tests/retention.test.mjs`](tests/retention.test.mjs) | All 3 scenarios and all 9 slider parity cases, to within 1e-9; slider counts exactly |
| data-quality-incident-lab | [`js/monitoring-core.js`](js/monitoring-core.js) | [`tests/monitoring.test.mjs`](tests/monitoring.test.mjs) | Every step of all 13 mornings (101 steps): status, causes, open incident, incident and alert counts, alert messages and every check result, plus the hand-written checkpoints and the manifest's end states |

[`tests/site.test.mjs`](tests/site.test.mjs) also checks that the fixture copies match their recorded SHA-256, that the no-JS text is current, that every local link is relative and resolves, and that no page loads anything from another origin.

```sh
node --test "tests/*.test.mjs"
```

Node 22 or later, no dependencies. CI runs the same command ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) with read-only permissions.

## Run it locally

The site uses relative paths only, so it works under any subpath, including `/analytics-playground/` on GitHub Pages. Setup command, run from the folder that contains this repository:

```sh
python3 -m http.server 8000
# then open /analytics-playground/ on port 8000 in your browser
```

Opening the HTML files directly from disk shows the static text, but browsers block the module scripts and data on `file://`, so use a local server for the interactive parts.

## Refreshing the fixtures

The fixtures have one source of truth: the `data/playground/` folder of each source repository. This repo keeps unchanged copies in [`data/`](data/), plus each source's own manifest in [`data/sources/`](data/sources/).

1. In the source repo, re-export the fixture with its refresh command (`python scripts/export_playground.py`, `python -m retention_lab.generate && python -m retention_lab.results`, or `python -m dqlab export-playground`) and commit it there.
2. With the three source repos checked out next to this one, run:

   ```sh
   node scripts/sync-fixtures.mjs            # or: --sources /path/to/parent
   node scripts/build-static.mjs
   node --test "tests/*.test.mjs"
   ```

`sync-fixtures.mjs` refuses to copy a fixture whose SHA-256 differs from its source manifest or that has uncommitted changes. It records each source repo's `git rev-parse HEAD` in [`data/manifest.json`](data/manifest.json). `node scripts/sync-fixtures.mjs --check` reports stale copies without writing anything.

## Layout

```
index.html                 the switcher; opens on the reconciliation decision
reconciliation/ retention/ monitoring/   one normal HTML entry page each
css/site.css               shared palette, light and dark via prefers-color-scheme
js/*-core.js               pure rule ports (no DOM), used by the tests
js/*-view.js               HTML/SVG renderers shared by the browser and the static build
js/*-page.js, js/home.js   page wiring
data/                      fixture copies, source manifests and data/manifest.json
scripts/                   sync-fixtures.mjs, build-static.mjs
tests/                     node --test parity and site tests
```

## Accessibility and privacy

- Keyboard: every control is a native radio button, range input, button or link. Sliders move with the arrow keys, Home and End; focus is always visible.
- Charts are inline SVG with a title and description, and every chart has a table or text equivalent next to it. Status is never shown by colour alone: each state also has a word and a symbol.
- Light and dark follow the system setting. Reduced motion turns off the short chart transitions; nothing animates on its own.
- No fonts, scripts or styles from other sites, no analytics, no cookies, no storage, no forms that send data. The only requests are for this site's own files.

## Limits

- The monitoring page does not replay raw order rows. The fixture carries per-step region counts and totals, so uniqueness and non-null results are shown as precomputed.
- The reconciliation port covers the matching rules in the source repo's `docs/rules.md`. CSV header mapping and processor event typing happen in the Python workflow before the fixture is written.
- Retention standardization separates mix from within-channel change. It does not say why a channel changed, and it is not a causal estimate.
