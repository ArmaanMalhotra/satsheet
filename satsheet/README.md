# Satsheet

[Open the workspace](https://armaanmalhotra.github.io/satsheet/) · [Try a design change](docs/DEMO.md) · [Validation report](docs/VALIDATION.md)

One model connects a satellite's components, orbit and operating modes. Edit the design, check the requirements and export the resulting review pack from the browser.

## What it does

| Area | Capability |
|---|---|
| **Product tree** | Spreadsheet-style grid with keyboard editing. Formulas with units (`310 g`, `2 * battery.mass`) and autocomplete. Live mass/power/data roll-ups with quantities. Maturity margins (ESA, AIAA-style, student-CubeSat policies) plus a system margin. Undo/redo. |
| **Operating modes** | Mode × component power and data matrices. Duty cycles tied to the orbit ("only in eclipse", "during ground contact", "% of orbit", "remainder"). |
| **Power** | Per-orbit energy balance (SMAD method). Battery depth of discharge with efficiencies. Required array output. Panel model with degradation. One-orbit load/generation/state-of-charge chart. |
| **Orbit** | SGP4 from elements, TLE, OMM or CelesTrak. Eclipse min/mean/max over the mission with beta angle. Three shadow models. Ground-station passes and contact time. A finder that compares commercial ground-station providers and picks the fewest sites that bring your data down. Imaging-target revisit. Altitude trade. |
| **Link budget** | Term-by-term RF link budget (AMSAT/IARU layout), with slant range from the orbit. Starting points for UHF, VHF, S-band and X-band. |
| **Data** | Daily data generated vs downlink capacity, plus storage. |
| **Mission simulation** | Battery charge and stored data through every eclipse and pass of the analysis window, with what-if cases: missed passes, lost array output, safe mode. See [docs/SIMULATION.md](docs/SIMULATION.md). |
| **Imaging payload** | Optical imager sizing: GSD, swath, line rate, smear, data rate and SNR, plus the workings NOAA asks US remote-sensing applicants for. |
| **Mass & pointing** | Centre of gravity and inertia from part positions, checked against deployer limits, with reaction wheel, magnetorquer and disturbance torque sizing. |
| **Constellation** | Revisit for Walker patterns at your imaging targets or by latitude, and the smallest number of satellites that meets a revisit need. |
| **Thermal** | Single-node hot/cold case. Per-component temperature-range compliance. Heater sizing. |
| **Propulsion & lifetime** | Δv budget with the rocket equation. Orbital lifetime (NRLMSIS 2.1 density tables) checked against the FCC 5-year rule. |
| **Licensing & debris** | Power flux density against ITU RR Table 21-4 and FCC 25.208, disposal time against FCC, ESA, UK and NASA rules, re-entry casualty risk, FCC checklists, probable filings, and a PDF/Excel annex with blanks marked. Engineering screening, not legal advice. |
| **Requirements** | Requirements with live values that turn green, amber or red automatically, plus a check builder. Verification matrix with method, evidence and measured values, which are re-checked when the limit changes. |
| **Baselines** | Freeze PDR/CDR baselines, diff any two, and export design-change reports. |
| **Impact & trades** | "Used by / depends on" tracking. Impact preview before a component swap. Trade-study sweeps with the feasible region marked. "Find the smallest X that meets every requirement." |
| **Catalogue & import** | 62 generic COTS-class parts to add or swap. Excel/CSV import wizard with column mapping, plus a template. |
| **Launch compliance** | Mass, centre of gravity, radio turn-on delay, timing and disposal against the CubeSat Design Specification, the SpaceX rideshare guide and the Exolaunch deployer manual, with clause numbers. Unknowns stay open instead of passing. |
| **Git and other tools** | A one-file command that checks the design in CI and summarises changes in a pull request. Exports to a flight simulator and to bench test procedures. See [docs/CLI.md](docs/CLI.md). |
| **Reports** | PDR/CDR-ready PDF pack: cover, contents, compliance matrix, verification close-out, launch compliance, every budget, mission simulation, charts, assumptions, verification appendix. Full XLSX workbook. |

Three demo projects: a 3U tech-demo CubeSat, a 6U Earth-observation startup satellite, and **ESTCube-1 rebuilt from its published design**. ESTCube-1 reproduces the published 1050 g mass and 920 mW average power exactly. Example output reports are in [`public/examples/`](public/examples/).

## Validation and reference cases

**198/198 golden validation cases pass** ([docs/VALIDATION.md](docs/VALIDATION.md)). The checks fall into six groups:

- **Textbooks and standards:** results checked against SMAD, Vallado, Curtis, NASA TFAWS, GSFC-STD-1000 and the New SMAD pointing examples.
- **The AMSAT/IARU NEUTRON-1 link budget:** reproduced within 0.1 dB.
- **An independent Python implementation** (python-sgp4 + Skyfield + JPL DE421): eclipse and pass times agree to about 0.05 s.
- **Imager datasheets** (Simera MultiScape100, WorldView-3) and an open-source payload tool.
- **Real flown missions:** BIRDS-4, MinXSS-1, InnoCube, QB50/SE01 and ESTCube-1.
- **Canary tests:** deliberately injected bugs, to prove the test suite catches them.

An independent review of the calculation engine found two bugs and several modelling issues, and they were fixed. Every result shows the model it used.

## Run it locally

```bash
cd satsheet
npm install
npm run dev               # http://localhost:5173
npm test                  # ~1,120 unit, golden and cross-check tests
npx playwright test       # end-to-end browser tests
npm run validation:report # regenerate docs/VALIDATION.md
npm run examples          # regenerate example PDF/XLSX reports
npm run build             # static site in dist/ (host anywhere, including air-gapped intranets)
```

## Docs

- [docs/DEMO.md](docs/DEMO.md): a 7-minute demo script
- [docs/SYNTAX.md](docs/SYNTAX.md): formula and reference syntax
- [docs/ENGINE.md](docs/ENGINE.md): budget algorithms
- [docs/ORBIT.md](docs/ORBIT.md): orbit models
- [docs/SIMULATION.md](docs/SIMULATION.md): mission simulation and how it was checked
- [docs/CLI.md](docs/CLI.md): command line, CI checks and exports to other tools
- [docs/VALIDATION.md](docs/VALIDATION.md): validation report

## Layout

| Path | What |
|---|---|
| `src/model/types.ts` | Data model |
| `src/engine/` | Units, formula parser, dependency graph, budgets, thermal, diff/impact, trades, import |
| `src/orbit/` | SGP4, Sun, eclipse, passes, targets, lifetime, Δv, CelesTrak |
| `src/link/` | RF link budget |
| `src/sim/` | Mission simulation |
| `src/payload/`, `src/adcs/` | Imaging payload; mass properties and pointing |
| `src/constellation/`, `src/network/` | Revisit and constellation sizing; ground-station finder |
| `src/compliance/`, `src/regulatory/` | Launch rules, verification matrix; licensing and debris |
| `src/cli/`, `src/interop/` | Command line; exports to Basilisk and Ingenium |
| `src/export/` | XLSX and PDF reports |
| `src/ui/` | React app |
| `src/samples/` | Demo projects and component catalogue |
| `validation/` | Golden reference cases and the Python cross-check generator |

## Disclaimer & licence

Satsheet supports engineering judgement; it doesn't replace it. Verify results independently before making flight decisions, and don't put export-controlled data into shared copies.

Licensed under Apache-2.0.
