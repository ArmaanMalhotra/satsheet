# Satsheet — Armaan's Satsheet Project

**Spacecraft budgets that update themselves.** A free, open-source, browser-only tool for small space teams and startups:

- **Product tree** with live mass, power and data roll-ups, quantities and maturity-based margins (ESA / AIAA-style / student-CubeSat policies) plus a system margin.
- **Operating modes** (safe, nominal, payload, downlink…) with duty definitions tied to the orbit: "only in eclipse", "during ground contact", "% of orbit", "remainder".
- **Orbit-aware power and data**: eclipse fraction min/mean/max over the mission, beta angle, ground-station passes and contact time from orbital elements, a TLE, OMM, or CelesTrak — feeding the power/energy balance, battery depth of discharge and data budget automatically.
- **RF link budgets** laid out term by term (AMSAT/IARU style).
- **Requirements** that turn green, amber or red automatically ("total mass shall not exceed 4 kg").
- **Exports**: XLSX workbook and a PDF design-review pack.
- **Validation page**: every key formula checked against published references (SMAD-style worked examples, AMSAT NEUTRON-1 link budget, ESTCube-1 mass budget, NASA TFAWS RAAN rate) and an independent Python/Skyfield cross-check.

Your data never leaves your browser: projects autosave locally and save/open as a JSON file you can keep in Git.

## Run it

```bash
cd satsheet
npm install
npm run dev        # http://localhost:5173
npm test           # unit + golden validation tests
npm run build      # static site in dist/ — host anywhere (Cloudflare, GitHub Pages, intranet)
```

## Layout

| Path | What |
|---|---|
| `src/model/types.ts` | Data model (project, results) |
| `src/engine/` | Units, formula parser, dependency graph, roll-ups, margins, power/data budgets, requirement checks |
| `src/orbit/` | SGP4 (satellite.js), Sun, eclipse, beta envelope, ground-station passes, CelesTrak |
| `src/link/` | RF link budget |
| `src/export/` | XLSX and PDF |
| `src/ui/` | React app |
| `src/samples/` | Demo projects (3U tech demo, 6U Earth observation) |
| `validation/` | Golden reference cases and the Python cross-check generator |
| `docs/` | Formula syntax, engine and orbit model notes |

## Formulas

Type numbers with units (`310 g`, `2.5 W`, `9.6 kbit/s`) or formulas that reference other values (`2 * battery.mass`, `system.mass.mev`, `orbit.eclipse_duration_max`). See [docs/SYNTAX.md](docs/SYNTAX.md).

## Disclaimer

Satsheet supports engineering judgement; it does not replace it. Check results independently before flight decisions. Do not store export-controlled (ITAR/EAR) or classified data in any shared/hosted copy.

## Licence

Apache-2.0.
