# Satsheet development guide

Satsheet is a browser-only (no backend) tool for small space teams — product tree with
live mass/power/data roll-ups and maturity margins, operating modes and per-orbit power/energy balance,
orbit-aware eclipse & ground-station passes, RF link budgets, live green/red requirements, XLSX/PDF export.
Research lives in ../research/ (read RESEARCH_REPORT.md and 06_maths_validation_and_data_sources.md for maths).

## Commands (run from satsheet/; load node first: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"`)
- `npx vitest run src/<area>` — tests for one area
- `npx tsc --noEmit -p .` — typecheck
- `npx vite --port 5173` — dev server; `npx vite build` — production build

## Architecture
- `src/model/types.ts` — SHARED CONTRACT. Frozen; additive optional fields only, and report them.
- `docs/SYNTAX.md` — formula/reference grammar contract.
- `src/engine/` — units, expression parser, dependency graph, roll-ups, margins, power/data budgets, requirement checks. Pure TS.
- `src/orbit/` — SGP4 (satellite.js), Sun, eclipse, beta envelope, passes, CelesTrak fetch. Pure TS.
- `src/link/` — RF link budget. Pure TS.
- `src/sim/` — time-domain battery and storage simulation over the analysis window (`docs/SIMULATION.md`). Pure TS.
- `src/export/` — XLSX and PDF from ReportContext.
- `src/ui/`, `src/main.tsx` — React app; never does maths itself, only calls the modules above.
- `src/samples/` — demo projects.
- `validation/golden/` — golden reference cases (JSON) with citations.

## Non-negotiable rules
1. Engine/orbit/link code may not import React, DOM APIs, `Date.now()` or `Math.random()` (time is an explicit input), or do network I/O (except `src/orbit/celestrak.ts`).
2. Every formula has a test with a cited reference value (book/paper/standard + page/table) BEFORE it is trusted.
3. Never change an expected value in a golden test to make it pass. If a golden test fails, fix the code or report it.
4. No `eval`/`new Function` on user input. Formulas are parsed into an AST.
5. All quantities carry units; adding incompatible dimensions is an error, not a warning.
6. No GPL/AGPL/proprietary dependencies. Don't run `npm install` without the lead's approval (shared lockfile).
7. Comparisons use explicit tolerances, never float equality. Round only for display.
