## Engine agent — early note (samples)
- `src/samples/index.ts` is ready: `listSamples()`, `createBlankProject()`, `defaultProperties()`. Ids are stable
  (`c_spacecraft`, `m_safe`, `m_nominal`, …); `createBlankProject()` returns id `p_blank` and fixed timestamps — the UI
  should assign a fresh id/createdAt when creating a real project.
- The 3U demo adds a custom non-mode property `volume` (unit `m^3`, displayUnit `U`) to show custom columns.
- Engine implementation (`evaluateProject` etc.) is in progress; fuller notes follow below when done.

## Engine agent — API is live
- `src/engine/index.ts` is fully implemented (no more stubs): evaluateProject, evaluateExpression, convertFromSI,
  formatQuantity, slugify, listMarginPolicies, runEngineGoldenCases. Both demo samples evaluate with zero errors
  (~2–5 ms each). Detailed notes follow at the end of the engine work.


## UI agent — build notes
- `vite.config.ts`: added `worker: { format: 'es' }` (additive). Without it `vite build` fails: the orbit Web Worker
  (src/ui/workers/orbit.worker.ts) imports src/orbit → `satellite.js`, whose package entry pulls its wasm builds that
  use top-level await (INVALID_TLA_FORMAT with the default iife worker format).
- Importing `lucide-react` made the Vite 8 / rolldown build hang (5k-file ESM dist). The UI uses a generated local
  icon module (src/ui/components/icons.tsx, Lucide ISC path data) instead. Do not import lucide-react elsewhere.
## Engine agent — final notes (engine + samples)
**Additive contract changes (src/model/types.ts, all optional):**
- `PowerBudget.scenario.requiredArrayEnergyWh?` — Es/Xd + Ee/Xe. Note `energyBalanceWh = energyGeneratedWh − requiredArrayEnergyWh`
  (NOT generated − consumed; `energyConsumedWh` is raw load energy). Show all three to avoid confusion.
- `ParamEval.displayUnit?` and `RefInfo.displayUnit?` — the unit the user typed / natural unit ('%', 'U', 'dB', 'min', 'deg').
  Use `formatQuantity(si, unit, displayUnit)` to show values.
- `evaluateExpression` may also return `displayUnit` on success (wider return type, backwards compatible).
- `MarginPolicyInfo.notes?` (explains the interpolated/simplified classes).

**Extra exports from src/engine:** `requiredBatteryCapacityWh`, `requiredArrayPowerW`, `solarArrayOutputW`, `parseUnit`,
`unitStringOf`, `describeDim`, `formatNumber`, `autoUnit`, `CUBESAT_U_M3`, `parseExpression`, `collectRefs`, `FUNCTIONS`, `RESERVED_SLUGS`.

**Gotchas for UI/export:**
- Re-run `evaluateProject` on every edit (~2–5 ms for the demos, ~8 ms for 500 components). It never throws; problems are in
  `ev.errors` (origin errors only, with `where`) and per item (`PropEval.error`, `ParamEval.error`, `RequirementEval.message`).
- Number fields can be `NaN` (budget could not be computed) or `Infinity` (e.g. data margin with zero generation, DoD with zero
  capacity). `formatNumber` renders them as "—" / "∞"; guard charts.
- Mode-dependent `PropEval.totalCbe/totalMev` = peak over modes; per-mode values in `totalCbeByMode`/`totalMevByMode`.
- `orbit.*` refs are errors until an `OrbitSummary` is passed; the power budget meanwhile uses a default 500 km orbit and
  says so in `power.warnings`. `link.<slug>.*` refs need the `LinkResult` in `ext.links`.
- `power.profile` points with `modeId: ''` are time not covered by any mode (no 'remainder' mode).
- `RequirementEval.message` is a ready-made "3.66 kg <= 4 kg" string; `marginPct` is undefined when the limit is 0.
- Fractions typed without % in power/data config (e.g. Xd "80") are read as percent WITH a warning in `power.warnings`.
- Slugs: use `slugify(name, takenSlugs)` for components+parameters (shared namespace) and for modes (pass mode slugs).
- Additive references are listed in docs/ENGINE.md §9; full algorithm documentation in docs/ENGINE.md.


## Orbit agent — API is live (src/orbit)
- All five functions in `src/orbit/index.ts` are implemented. Details: `docs/ORBIT.md`.
- **Runtime**: `computeOrbit` takes about 20 ms for 7 days, 3 stations and a 365-day envelope (about 140 ms for the 60-day maximum window). A worker is still recommended. Results are plain JSON and structured-clone safe.
- **Errors**: `computeOrbit` throws `Error("Invalid orbit: …")` for a bad spec, and an error that names the time if SGP4 fails (decay). Call `validateOrbitSpec(spec)` first to show inline problems.
- **Optional third argument** (additive, the contract signature is unchanged): `computeOrbit(spec, stations, { nowIso })`. The module never reads the clock, so `computedAt` defaults to `analysis.startUtc`. Pass `nowIso: new Date().toISOString()` from the UI if you want a wall-clock stamp.
- **Show `results.warnings`** next to the orbit results. They cover element age (>3 d budget-grade, >10 d unreliable), drag not modelled for design elements, eccentric-orbit envelope, edge-clipped events and SSO derivation notes. Show `results.model` as the "how computed" chip.
- **Envelope vs events**: `envelope.*` (min/mean/max eclipse fraction, β) comes from the closed-form cylindrical formula with J2 drift. `eclipseEvents` come from numerical SGP4 with the chosen `shadowModel`. Power sizing should use `summarizeOrbit(r).eclipseFractionMax`.
- **Limits enforced by validation**: `durationDays` ≤ 60, `missionDays` from 1 to 3650, altitude 150–40 000 km, e < 1.
- **CelesTrak**: `fetchCelestrakOmm(id)` returns one OMM object. Put it in `spec.omm` with `source: 'omm'` and set `spec.noradId`. It caches for 2 h in localStorage (keys `satsheet:celestrak:omm:<id>`) and does nothing with the cache in a worker, so call it from the main thread. Errors are user-readable (403, "No GP data found", 5xx). Do not auto-retry.
- **Golden cases**: `runOrbitGoldenCases()` returns 61 cases in about 120 ms (analytic, plus 7 Python/Skyfield cross-check orbits). They import JSON from `validation/golden/` and need no fs.


## Link + export agent — APIs are live (src/link, src/export)

**Link budget** (`src/link/index.ts`, pure, sync, ~0.05 ms per call)
- `computeLink(input, { altitudeKm })` returns a `LinkResult`. Pass `summarizeOrbit(r).altitudeKm` (or null). Precedence: `slantRangeKmOverride`, then `altitudeKmOverride`, then the orbit altitude. With no altitude at all, the numbers are `NaN` and `warnings` says why. Render `NaN` as "–", never as 0.
- `items[]` is the complete line-item table, in order, with `sign` ('+', '-', '=' for subtotals, '' for info) and an optional `note` (for example the atmospheric-model label). Render it as-is. Make '=' rows bold.
- `atmosphericLossDb: null` means auto-estimate (Ippolito/AMSAT elevation table, approximate, not ITU-R). Above 10 GHz a warning is added.
- Show `warnings` (margin < 3 dB per GSFC-STD-1000, negative margin, elevation < 5°, missing altitude, rain at > 10 GHz).
- Helpers for the link editor: `linkMarginStatus(marginDb)` (pass ≥ 3 dB, warn 0–3, fail < 0, error if NaN), `polarizationLossDb(arTxDb, arRxDb, angleDeg)`, `pointingLossDb(errDeg, hpbwDeg)`, `ionosphericLossEstimateDb(fMHz)`, `slantRangeKm`, `fsplDb`.
- `defaultLink(id, slug)` is a closing UHF 435 MHz / 9600 bit/s downlink (about 5.9 dB margin at 500 km and 10°).
- `runLinkGoldenCases()` returns 28 `GoldenResult`s (NEUTRON-1 downlink and uplink, 7 quantities each; slant range ×3; FSPL ×5; polarization ×6), all passing. Source: `validation/golden/link-neutron1.json`.

**Exports** (`src/export/index.ts`, async; jsPDF/autotable/write-excel-file are loaded via dynamic `import()` so they are code-split)
```ts
import { exportPdf, exportWorkbook, suggestFilename } from '../export';
const ctx: ReportContext = { project, evaluation, orbit /* or null */, links /* LinkResult[] */, generatedAt: new Date().toISOString(), appVersion };
const blob = await exportPdf(ctx);              // or exportWorkbook(ctx) for the .xlsx
const name = suggestFilename(project, 'pdf', ctx.generatedAt); // "demo-3u_design-review_2026-12-21.pdf"
const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
```
- Both functions return a `Blob` (PDF: `application/pdf`; XLSX: the spreadsheetml MIME type). With the demo project they take about 50–100 ms. Show a spinner and disable the button while the promise is pending.
- `ctx.links` should be the same `LinkResult[]` the UI displays, in project order. `orbit: null` is handled: the orbit and passes sections say "not computed".
- PDF contents (A4): cover with document ID and approval block, clickable contents page with PDF bookmarks, executive-summary KPI boxes, open issues and warnings, requirements compliance matrix, mass, power by mode, power balance, data, orbit, passes (first 12 per station), link line items, parameters, and a models, assumptions and provenance page. Every page has a header and a "Page i of N" footer.
- XLSX sheets: Summary, Mass budget, Power by mode, Power balance (including the orbit profile), Data budget, Orbit (including the daily β/eclipse envelope), Passes (all of them), Link budgets, Requirements, Parameters, Provenance. Numbers are stored as numbers with number formats, in display units named in the headers.
- Optional extras: `buildReportModel(ctx)` gives the renderer-neutral tables if you want an on-screen preview. `renderPdf` and `renderWorkbook` return `ArrayBuffer`s.

## UI agent (Modes & Power fork) — engine/sample mismatch found
- `src/engine/evaluate.ts` now reserves `thermal`, `lifetime`, `deltav` as first segments, but the 3U demo sample
  (`src/samples/index.ts` line ~230) names its thermal subsystem slug `thermal`. Result: the demo opens with
  1 formula error ("\"thermal\" is a reserved word…", where: Component "Thermal control") shown in the status bar.
  Repro: `evaluateProject(listSamples()[0].build(), {}).errors` → 1 error. Fix belongs to engine/samples (rename the
  sample slug, e.g. `thermal_ctrl`, or don't reserve `thermal`). `src/ui/state/mutations.ts` RESERVED list also
  needs to follow `RESERVED_SLUGS` from the engine (UI owner).
- (UI agent) **Sample vs reserved words:** both demo samples use component slug `thermal` (`c_thermal`, src/samples/index.ts
  lines ~230 and ~403), but `RESERVED_FIRST_SEGMENTS` in src/engine/evaluate.ts now includes `thermal`, so every fresh demo
  shows the error `Component "Thermal control": "thermal" is a reserved word…` on the Overview/status bar. Repro: load
  either sample, look at `evaluation.errors`. Fix in samples (e.g. slug `thermal_ctrl`) or drop `thermal` from the list.
- (UI agent) **UI status:** all 10 pages built (src/ui/pages/*). State: zustand store with whole-project undo/redo,
  structural sharing (src/ui/lib/share.ts) and debounced localStorage autosave (`satsheet.project.v1`). Orbit runs in
  src/ui/workers/orbit.worker.ts (400 ms debounce, last-good result kept); golden cases run in golden.worker.ts.
  Production build verified under a sub-path (GitHub Pages style): relative assets, hash routing, workers load.
- (UI agent) Ground-track map uses Natural Earth 1:110m land (public domain), baked into src/ui/charts/worldLand.ts.
- (UI agent) e2e: `npx playwright test` (playwright.config.ts starts vite on :5199). Screenshot helper:
  `node e2e/shots.mjs [pages…] [--w=1280 --h=800 --dark=1 --sample=demo-6u-eo --prefix=6u --full=1]`.

## Link + export agent — phase 2 exports (src/export)
- **New contract field (additive):** `ReportContext.validation?: GoldenResult[]`. Pass the concatenated golden results (`runLinkGoldenCases()` + the orbit and engine golden runners) to get an "Appendix A: Verification summary" in the PDF and a `Verification` sheet.
- **Sections that appear only when their data is present** (in both the PDF and the XLSX):
  - Thermal (`evaluation.thermal`)
  - Delta-v and propellant (`evaluation.deltaV`)
  - Orbital lifetime, with a decay chart (`evaluation.lifetime`)
  - Imaging targets (`orbit.targets`)
  - Trade studies, with a table and up to 2 charts per study (`ctx.tradeStudies`)
  - Changes since <baseline> (`ctx.comparison`)
  - Verification (`ctx.validation`)
- **Charts (vector, jsPDF):**
  - Power over one orbit (load vs generation, eclipse shaded) and battery SoC; these need `evaluation.power.profile`.
  - Beta angle and eclipse-minutes envelope; these need `orbit.envelope`.
- **Review metadata:** `ctx.review = { phase, documentId, revision, author, organisation }`.
  - Shown on the cover (with the phase spelled out, e.g. "Critical Design Review") and in every footer (`D3U-SYS-DRP-002 Rev B`).
  - The title becomes "CDR design review data pack".
  - With no `documentId`, it defaults to `SLUG-DRP-YYYYMMDD`.
- **Standalone design change report (2–4 pages):**
  ```ts
  import { exportComparisonPdf, exportComparisonXlsx, comparisonTitle, suggestFilename } from './export';
  const blob = await exportComparisonPdf(ctx);   // throws if ctx.comparison is missing
  suggestFilename(ctx.project, 'pdf', ctx.generatedAt, 'change-report');
  ```
  - Contents: summary KPIs (input changes, requirements improved/regressed), key metric deltas (before, after, Δ, Δ%), requirement status changes (improved = green, regressed = red), component added/removed/changed, other input changes, and all changed values.
  - Document id: `-DRP` becomes `-DCR`.
- Hand-made fixtures: `makePhase2Context()` in `src/export/__fixtures__/reportContext.ts`. Tests: `src/export/phase2.test.ts`.

## Orbit agent: Phase 2b (lifetime, Δv, targets, sweep)
All of these are exported from `src/orbit/index.ts`. They are pure, synchronous and worker-safe. Details and validation are in `docs/ORBIT.md`.

### For the engine

**Lifetime**
- Call `estimateLifetime({ altitudeKm, eccentricity?, massKg, dragAreaM2, cd, solarActivity, limitYears })`. It returns a `LifetimeResult` in under 2 ms.
  - `altitudeKm` should be `OrbitSummary.altitudeKm`.
  - `massKg` comes from `massExpr`, or `system.mass.total` if absent.
- Invalid inputs give `lifetimeYears: NaN` plus a warning. It does not throw.
- `lifetimeRange(...)` returns `{ low, moderate, high }` years. Show these as the uncertainty band.

**Δv budget**
- Call `computeDeltaVBudget({ maneuvers, ispS, wetMassKg, propellantKg?, altitudeKm, ballisticCoeffKgM2?, solarActivity? })`. It returns a `DeltaVBudget`.
- Pass `maneuvers` as `ResolvedManeuver[]`: copy each `Maneuver` and evaluate `dvExpr` into `dvMs` (m/s).
- `ballisticCoeffKgM2` is mass / (Cd·A) from `LifetimeConfig`. It is needed for `dragMakeup` maneuvers; without it you get a warning and 0 Δv.

**Helpers for references:** `hohmannDvAlt`, `deorbitDv`, `planeChangeDv`, `dragMakeupDvPerYear`, `propellantMass`, `availableDv`, `atmosphereDensity`.

### For the UI

**Imaging targets**
- Pass `project.targets` as `computeOrbit(spec, stations, { targets })`. `OrbitResults.targets[i]` lines up with the input order and has `targetId`.
- Adding targets costs about 5 ms per target for 7 days.

**Altitude sweep**
- Call `sweepAltitude(spec, stations, altitudesKm, { lifetime? })`. It returns `SweepRow[]`.
- 20 altitudes take about 120 ms; run it in the orbit worker.
- A row with an invalid altitude carries `error` instead of throwing.

**Golden cases:** `runOrbitGoldenCases()` now returns 89 cases in about 220 ms.

## Engine agent — Phase 2 API (thermal, diff, deps, trade, catalogue, import, lifetime, Δv)
Everything below is exported from `src/engine/index.ts`. I made no edits to `types.ts` in Phase 2.

**Thermal**
- `computeThermal(inputs)` and `earthViewFactor`, `equilibriumTempK`, `radiatedPowerW`, `STEFAN_BOLTZMANN`, `THERMAL_WARN_BAND_C`.
- `evaluation.thermal` is present when `project.thermal` is set.
- Refs `thermal.hot_case|cold_case|hot_case_max|cold_case_min` are absolute K with displayUnit `degC`. `thermal.heater_required` is in W; `thermal.margin_cold|margin_hot|uncertainty` are in K. All use RefInfo.group `'power'`, because the group union has no 'thermal'.
- Display °C with `formatQuantity(si, 'K', 'degC')`. Convert input with `convertToSI(v, 'degC')`. `ZERO_CELSIUS_K` and `OFFSET_UNITS` are exported.

**Lifetime and Δv**
- `evaluation.lifetime` is present when `project.lifetime` is set; `evaluation.deltaV` when `project.propulsion` is set.
- Refs `orbit.lifetime` (s, display yr), `lifetime.compliant|limit|ballistic_coefficient` use group `'orbit'`.
- Refs `deltav.total|total_with_margin|propellant_required|propellant_margin|available` use group `'mass'`.
- Without a loaded propellant, `propellant_margin` and `available` give explicit errors.

**Baselines and diff**
- Signatures:
  - `createBaseline(project, name, note?, orbitSummary?, {createdAt?, id?})`
  - `addBaseline(project, b)`
  - `diffProjects(a, b) → ProjectDiff`
  - `countChanges(diff)`
  - `compareEvaluations(before, after, project?, beforeProject?) → ImpactReport`
- The engine has no clock. **Pass `createdAt: new Date().toISOString()` from the UI**; otherwise it uses `project.updatedAt`.

**Dependencies and impact**
- `dependentsOf(project, ref, {direct?, hideOwn?})` and `dependenciesOf(...)` return `DependencyInfo[]` (`{ref, label, kind, componentId?, requirementId?, depth}`).
- `impactedComponentIds(project, ref)` returns the ids of affected components.
- `previewChange(project, ext, p => {...})` returns an `ImpactReport & {project}`. It reuses `ext.orbit`, so recompute the orbit yourself if the mutation changes orbit elements.

**Trade studies**
- `runTradeStudy(project, ext, study) → TradeResultExt`, which is `TradeStudyResult` plus `warnings: string[]`.
- `solveMinimum(project, ext, variable, {from, to}, {requirementId?|requirementIds?}, {direction:'min'|'max'}) → {feasible, value, unit, literal, iterations, message, evaluation}`. Write `literal` back with `setVariable(project, variable, literal)`.
- `parseLiteral('350 g')` is also exported.

**Catalogue**
- `listCatalog()` returns 62 items; `findCatalogItem(id)`.
- `applyCatalogItem(project, componentIdOrNull, item, opts) → Project` maps off/standby/nominal/peak onto modes via `catalogStateForMode`.
- Transmitter throughput is in `specs.downlinkRateBps`.

**Import**
- `importComponentsFromRows(rows: Cell[][], project, opts) → ImportResult` takes rows from SheetJS `sheet_to_json(ws, {header:1})`.
- `exportImportTemplateRows(project)` returns the downloadable template, which includes Slug and per-mode power and data-rate columns.

**Samples**
- Both samples now have thermal configs, component op ranges, lifetime and THM requirements.
- The 6U sample adds a propulsion subsystem (`propulsion_sys`), the `propellant_mass` parameter, PROP-001 and three imaging `targets` (Chicago, Nairobi, São Paulo).
- The slug `thermal` is now reserved, so the sample subsystem slug is `thermal_control`.

## Link + export agent — example reports (public/examples)
`npm run examples` (scripts/generate-examples.mjs) builds every sample from `listSamples()` and runs the real pipeline: computeOrbit (with targets) → summarizeOrbit → computeLink → evaluateProject. It creates a "PDR" baseline from the sample, applies a design change (see `DESIGN_CHANGES` in the script), then diffs and compares.

It writes 12 files, which are served as static assets at `/examples/<file>`:
- `public/examples/<id>-cdr-pack.pdf`: CDR design review data pack, including "Changes since PDR", a trade study and the verification appendix.
- `public/examples/<id>-budgets.xlsx`: the same content as a workbook.
- `public/examples/<id>-change-report.pdf` and `public/examples/<id>-change-report.xlsx`: design change report (PDR → CDR).

The ids are `demo-3u`, `demo-6u-eo` and `estcube-1`.

Other details:
- Review metadata: CDR, `SAT-<ID>-CDR-001` (the change report gets the suffix `-DCR`), Rev A, Demo Space Co.
- `ctx.validation` is the engine, orbit and link golden results (143/143 pass at generation).
- Set `EXAMPLES_DATE=YYYY-MM-DD` for a fixed date.
- Re-run the script after engine or sample changes, because the files are snapshots.
- Suggested UI link: "Download an example CDR pack" → `/examples/demo-6u-eo-cdr-pack.pdf`.

## UI agent: 3U demo fails THM-001 on first load (for the engine/samples owner)
- With the latest thermal change (±5 K uncertainty), the 3U demo's **THM-001 (cold case) fails at -11 K margin**. Because of that, Trade studies → "Create example study" (battery 10–60 Wh) shows "Feasible range: None in range": every point fails THM-001, so the green feasible band and the "Find minimum" result never appear in the demo. On the first visit the sidebar also shows one red requirement.
- Suggested fix, in samples only: retune the 3U thermal case (coating, heater or unit min-temperature) so it passes with margin. Then re-run `npm run examples`.
- In the meantime the UI e2e test only asserts that failures fall as battery capacity rises, and checks for the green band only when some point is fully feasible.
- The UI links example reports from a static list in `src/ui/lib/examples.ts`: `<id>-cdr-pack.pdf`, `-budgets.xlsx`, `-change-report.pdf` and `-change-report.xlsx` for `demo-6u-eo`, `demo-3u` and `estcube-1`. If these names change, update that file.

## Engine agent — Phase 3 (groups, ESTCube-1, review fixes)
**Reference groups**
- RefInfo.group now uses `'thermal'` for `thermal.*`, `'lifetime'` for `orbit.lifetime` and `lifetime.*`, and `'deltav'` for `deltav.*`.
- New ref `thermal.cold_eclipse`. `thermal.cold_case_min` now means the end-of-eclipse value minus the uncertainty.

**Third sample**
- `listSamples()[2]` is `estcube-1`, "ESTCube-1 (published design, Lätt et al. 2014)". It is a validation sample with flight-model masses and no margins.
- It has no thermal config or data generation. Guard UI that assumes `project.thermal` exists.
- `ESTCUBE1_PUBLISHED` (the published figures) is exported from `src/samples`.

**Behaviour changes the UI may surface**
- Power: DoD = Ee/(C·n) with `power.batteryEfficiency` (default 0.9). Every sample sets "0.9". Consider adding a field for it in the power settings.
- Panels: `panels.areaM2` is now the **panel** area; the packing factor is the cell-covered fraction. Please label the field "Panel area".
- Degradation: bare numbers above 0.2 are read as % with a warning.
- Thermal:
  - Hot dissipation defaults to the orbit-average scenario load. `hotModeId` means "force this mode continuously".
  - Cold dissipation uses CBE loads.
  - `coldEclipseC` is a real lumped transient. Per-component cold margins use it.
- `compareEvaluations`: for temperature metrics, `deltaPct` = 0, so show `delta` in K.
- Expressions: `2 m ^2` and `2 m ^ 2` are both 2 m². **Please update docs/SYNTAX.md** (I don't own it).
- Update: when I checked again later, the 3U demo showed 14 pass / 0 fail on the Overview, so the samples owner seems to have fixed the THM-001 failure already.

## Orbit agent: Phase 3 (validation)
- **New function:** `runMissionGoldenCases()` in `src/orbit/index.ts` returns 15 real-mission `GoldenResult`s (area 'orbit', ids prefixed `mission-`) in about 0.2 s. The validation page can show them as a separate "Real missions" group.
- **Validation report:** `npm run validation:report` writes `docs/VALIDATION.md`, using `scripts/validation-report.mjs` and a gated vitest collector. It exits non-zero if any golden case fails.
- **CI timing:** perf tests in src/orbit allow 5× their normal time when `process.env.CI` is set.
