# Satsheet engine — how the numbers are computed

Code: `src/engine/`. Public API: `src/engine/index.ts`. Everything is pure TypeScript with no DOM, network,
clock or randomness (`durationMs` only measures how long the run took). Grammar contract: `docs/SYNTAX.md`.

## 1. Units (`units.ts`)
- Each quantity is an SI magnitude plus a dimension vector over **[kg, m, s, A, K, mol, cd, bit]**.
  Angles count as dimensionless (`rad` = 1, `deg` = π/180). Functions such as `sin` take radians or a `deg` value.
- `dB`, `dBi` and `dBic` are dimensionless **labels** with factor 1: "3 dB" is just the number 3.
  Convert ratios with `db()` / `undb()`.
- `%` = 0.01, `ppm` = 1e-6. `U` = one CubeSat unit = 10 × 10 × 11.35 cm (CubeSat Design Specification).
  `B` = 8 bit, and data prefixes are decimal (IEC 80000-13). `yr` = a Julian year (365.25 d).
- Compound units must be written **without spaces**: `W/m^2`, `kg*m^2`, `kbit/s`. With spaces, `10 kg / 2` is a division.
- A unit can only follow a number literal. A bare identifier is always a reference, so a parameter called `s` is not seconds.
- `formatQuantity(si, unit, displayUnit?, digits = 4)`:
  - With `displayUnit`, the value is converted to that unit.
  - Without it, the engine picks a unit by dimension: g/kg, mW/W, Wh, s/min/h/d, mm/m/km, bit…Tbit, bit/s…Gbit/s, Hz…GHz, cm²/m², cm³/U/m³.
  - Output keeps 4 significant digits, with no exponent for ordinary magnitudes and trailing zeros trimmed.

## 2. Expressions (`expr/`)
- A tokenizer and Pratt parser build an AST, which is then evaluated with dimension checking. Nothing ever goes through `eval`.
- Precedence, lowest first: comparisons (non-associative), `+ -`, `* /`, unary `-`, then `^` (right-associative, so `-2^2 = -4`).
- These are **errors**, not warnings:
  - adding, subtracting or comparing different dimensions
  - giving a dimensioned argument to `exp`, `ln`, `log10`, `db`, `undb`, `sin` and similar functions
  - an exponent that produces a fractional unit
  - division by zero
- Error messages include a 1-based column, e.g. `Unknown unit "kgg" (col 7)`.
- `==` and `!=` use a relative tolerance of 1e-9, so `0.1 + 0.2 == 0.3` is true.
- `if(c, a, b)` returns the chosen branch. The other branch may fail (for example a guarded division by zero), but if both branches evaluate, their units must match.
- Extra function beyond SYNTAX.md: `atan2(y, x)`.

## 3. Dependency graph (`evaluate.ts`)
The resolver is lazy and memoised. Each value is a node with a key:
- parameter
- component own value per property (and per mode)
- component total per property (and per mode)
- power/data config expression
- mode-time allocation
- power budget
- data budget

Nodes are computed on first use and cached. A stack of in-progress nodes detects cycles, which are reported as
`Circular reference: a → b → c → a`. Requirements are evaluated last.

Error policy (numbers must be trustworthy):
- **Origin errors** go into `Evaluation.errors` and are shown next to the item. These are syntax errors, unknown units or references, dimension mismatches, cycles, duplicate or reserved slugs, a broken tree, and bad config values.
- **Dependent values:** an expression that references a value with an error fails with `"x" has an error: <root cause>`.
- **Partial roll-ups:** a roll-up whose subtree contains an error still shows its partial sum. Any formula or requirement that references it becomes an error (`"spacecraft.mass" is incomplete: Battery: Unknown unit …`).
- **Requirements** never show pass or fail on top of an error.
- **Unitless numbers:** a plain `0` is accepted for any property. Any other unitless number for a property with a unit is an error (`Missing unit`).

## 4. Roll-ups and margins (`evaluate.ts`, `margins.ts`)
- `total(c, p[, mode]) = quantity × (own + Σ total(children))`. A missing own value counts as 0.
- Mode-dependent values: `byMode[mode]`, else `expr`, else 0.
- MEV: `own × (1 + m)` with `m = entry.marginPct ?? policy[maturity]`, applied only if `prop.applyMargin`. MEV totals sum the children's MEVs (linear, never RSS).
- Effective margin = MEV / CBE − 1.
- `aggregation: 'max'`: total = max(own, children). Quantity and margin on the max are ignored.
- For mode-dependent properties, `PropEval.totalCbe` and `totalMev` hold the **maximum over modes** (peak). The per-mode values are in `totalCbeByMode` and `totalMevByMode`.
- **System margin** (`systemMarginPct`) applies on top of the root MEV for `mass` and `power` only:
  - `system.mass.total = root MEV × (1 + s)`
  - power-budget loads `P_m = root power MEV(m) × (1 + s)`
  - for other properties, `.total = .mev`
- `MassBudget.percentOfTotal` is the row's share of the root CBE.

Margin policies (percent of CBE):

| Policy | estimate | new | modified | cots | measured | Source |
|---|---|---|---|---|---|---|
| `cubesat-simple` | 30 | 20 | 15 | 10 | 5 | CubeSat Resources template (30 % → 5 %); intermediate classes interpolated by Satsheet |
| `esa-sre-pa` | 20 | 20 | 10 | 5 | 5 | ESA SRE-PA/2011.097 Iss.1 Rev.3 (2012): 5 / 10 / 20 %, plus 20 % system margin. ESA has no class below 5 %. |
| `aiaa-s120a-like` | 35 | 30 | 20 | 5 | 0 | AIAA S-120A-2015 Table 1 (via NASA/TM-20220012395 Table 2.5), electronics 0–5 kg, upper bound of each range. **A simplification.** |
| `none` | 0 | 0 | 0 | 0 | 0 | — |

## 5. Mode-time allocation (`power.ts › allocateModes`)
Definitions:
- T = orbit period
- fe = eclipse fraction (`eclipseFractionMax`, or `…Mean` if `power.eclipseCase = 'mean'`)
- Te = fe·T, Ts = T − Te
- contact per orbit = contactMinPerDay / 1440 · T

How each mode kind gets time:

| Kind | Time per orbit |
|---|---|
| `eclipse` | value % (default 100) of Te, all in eclipse |
| `sunlit` | value % of Ts, all in sun |
| `contact` | value % of contact time, split between sun and eclipse in proportion to fe |
| `fraction` | value % of T, split in proportion to fe |
| `minutesPerOrbit` | value minutes, split in proportion to fe |
| `remainder` | whatever is left, separately in sun and eclipse (shared equally if several modes are `remainder`, with a warning) |
| `none` | 0 (the mode is still analysed as "continuous") |

Edge cases:
- If the requests on one side (eclipse or sun) exceed the time that exists, every request on that side is scaled down proportionally, with a warning.
- With no `remainder` mode, leftover time counts as **zero load**, with a loud warning.
- Percent values above 100 are clamped, with a warning.

## 6. Power budget (`power.ts › computePowerBudget`)
Method from SMAD (Wertz & Larson, 3rd ed., §11.4); see research 06 §A3.

**Array output.** Psa (end of life, while sunlit) is either:
- `direct`: the `sunlitGenerationW` expression, or
- `panels`: `S · A · η · packing · cosFactor · (1 − d)^years`. `missionYears` may be a plain number of years or a time (`2 yr`).

**Fraction inputs** (efficiencies, packing, cosine factor, DoD, degradation, usable contact fraction) must lie in [0, 1]. A value in (1, 100] is read as percent, **with a warning** asking the user to write `%`.

**Scenario** (per orbit):

| Quantity | Formula | Output field |
|---|---|---|
| Eclipse load energy | `Ee = Σ P_m · t_ecl,m` | `eclipseEnergyWh` |
| Sunlit load energy | `Es = Σ P_m · t_sun,m` | — |
| Load energy | `Ee + Es` | `energyConsumedWh` |
| Required array energy | `Es/Xd + Ee/Xe` | `requiredArrayEnergyWh` (additive field) |
| Available array energy | `Psa · Ts` | `energyGeneratedWh` |
| Energy balance | available − required | `energyBalanceWh` (positive = power-positive) |
| Margin | balance / required × 100 | `marginPct` |
| Required sunlit array output (SMAD) | `(Ee/Xe + Es/Xd) / Ts` | `requiredSunlitGenerationW` |
| Depth of discharge | `Ee / (C_battery · n)`, n = `batteryEfficiency` (default 0.9) | `dodPct` |
| Average load | `(Ee + Es) / T` | `avgLoadW` |
| Average generation | `Psa · Ts / T` | `avgGenerationW` |

- `dodPct` counts eclipse energy only. If some mode draws more than the array delivers in sunlight, the battery goes deeper; a warning then gives the lowest point of the SOC profile.
- Contact time is averaged over all orbits, so an orbit with a full pass in eclipse discharges more than `dodPct`. When the orbit has such a pass, a warning gives the DoD of that orbit.
- To size a battery, use `requiredBatteryCapacityWh(Pe, Te, DoD, n, N) = Pe·Te / (DoD·N·n)`. This helper is exported.

**Continuous analysis per mode:** the same formulas with 100 % of the orbit in that mode.
`marginW = (available − required) / T`, i.e. the orbit-average surplus on the array side.

**Profile:**
- Covers one orbit, starting at eclipse exit. The sunlit arc comes first, then eclipse.
- Within each arc, modes are laid out as blocks in project order. Unassigned time appears with `modeId: ''`.
- Points are emitted at least every 1 minute.

**SOC model** (battery energy measured as energy deliverable to the load):
- In sun, the array surplus is S = Psa − P/Xd. If S ≥ 0 the battery gains S·Xe; if S < 0 the battery delivers −S·Xd.
- In eclipse, the battery delivers P.
- SOC is clamped to [0, C].
- Three orbits are simulated from a full battery and the third is reported, so a power-positive scenario reads 100 % at eclipse entry and 100 − DoD at eclipse exit.

**No orbit results:** the engine uses a default 500 km circular orbit at β = 0° with a cylindrical shadow (T = 94.62 min, fe = 0.3776, zero contact) and adds a warning. Note that `orbit.*` references are errors until real orbit results exist.

## 7. Data budget
| Quantity | Formula |
|---|---|
| Generated per day | `Σ_modes (root data_rate CBE in mode) × orbitFraction_m × 86400 s` |
| Downlink rate | the selected link's `dataRateBps` (`data.downlinkLinkId`), else `data.downlinkRateExpr` |
| Capacity per day | `rate × contactMinPerDay·60 × usableContactFraction` |
| Margin | `(capacity − generated) / generated × 100` |
| Days of storage | `storage / generated` (how long the storage lasts with no downlink) |

- Data rates take no margin by default (`applyMargin: false`).
- The margin is `Infinity` if nothing is generated and capacity is greater than 0.

## 8. Requirements
- `left op right` are both evaluated. The two sides must have the same dimension. A bare `0` adopts the other side's dimension.
- A value shown in % compared with a bare number above 1 (`power.dod <= 30`), or an angle with a bare number above π, is an **error** that asks for `30 %` or `30 deg`. Read literally, such a check would pass at any depth of discharge.
- Pass/fail uses a relative tolerance of 1e-9.
- `marginPct`:
  - for `<=` and `<`: (right − left) / |right| · 100
  - for `>=` and `>`: (left − right) / |right| · 100
  - undefined when right = 0
- `warn` = passing, but within `warnBandPct` (default 5 %) of the limit.
- `message` shows both sides formatted, e.g. `3.662 kg <= 4 kg`.
- `renderedText` replaces each `{{expr}}` with its formatted value, or `⟨error⟩` if it fails. The display unit is chosen in this order:
  1. `to(x, "unit")`
  2. the unit the user typed in a literal or parameter (e.g. `30 %`, `2.6 U`)
  3. the referenced property's `displayUnit`
  4. the reference's natural unit (orbit period → min, angles → deg, fractions → %, link values → dB)

## 9. References added beyond SYNTAX.md (additive)
- `orbit.beta_min`, `orbit.no_eclipse_days`
- `system.<prop>[.<mode>].margin` (effective margin including system margin)
- `power.eclipse_energy`, `power.period`, `power.eclipse_time`, `power.sunlit_time`
- `power.<mode>.fraction`
- `data.storage` (bit), `data.storage_days` (time)
- `link.<slug>.cn0|fspl|g_over_t|data_rate`

**Reserved mode slugs** (they would shadow fields): `cbe mev own margin total load dod fraction`, plus the `power.*` scenario keys.

## 10. Validation
Golden cases live in `validation/golden/engine-*.json`. Each case records its id, area, title, full citation, inputs, expected value, unit, tolerance and notes. `runEngineGoldenCases()` recomputes them live through the real engine:
- **ESTCube-1 mass roll-up:** 1050 g (Lätt et al. 2014).
- **ESA-class margin roll-up with quantity:** 2.39 kg MEV, 2.868 kg with system margin.
- **SMAD power example:** P_sa = 13.57 W, eclipse energy 3.575 Wh, C_r = 13.2 Wh at 30 % DoD, n = 0.9.
- **Unit conversions:** 1 U, Wh → J, lb, GB → bit, mAh·V → Wh, compound irradiance.
- **Thermal (Phase 2):** a flat plate at 1 AU (α = ε) reaches 57.83 °C; a 1U cube at 500 km in the hot case reaches −6.25 °C (`engine-thermal.json`).

Tests run with `npx vitest run src/engine src/samples`. A performance test checks that about 500 components evaluate in under 20 ms (about 8 ms median on a laptop).

---

# Phase 2 additions

## 11. Absolute temperatures (`degC`)
- `degC` (also `°C`) is an **offset unit**: SI value = number + 273.15 K. It may only stand alone (`20 degC`). It is rejected inside compound units such as `W/degC`; write those in `K`.
- Each quantity carries an `abs` flag. The rules:
  - abs + abs is an **error**;
  - abs − abs gives a temperature *difference* in K;
  - abs ± K stays absolute;
  - negating an abs value is an error, except the literal `-20 degC`, which the parser folds.
- `formatQuantity(300,'K','degC')` → `26.85 °C`.
- Requirements comparing absolute temperatures report no `marginPct`, because % of kelvin is meaningless. They show **warn** when the headroom is under `warnBandPct` read as **K** (default 5 K).

## 12. Thermal budget (`thermal.ts`)
- **Model:** single-node, orbit-average. Formulas and the albedo simplification are in the header of `thermal.ts` (Gilmore, Vol. I; SMAD §11.5).
- **View factor:** the Earth view factor is F = (R/(R+h))². This is exact for a nadir-facing plate and approximate for a cube.
- **Hot case:** minimum eclipse fraction, hot fluxes, dissipation of the highest-load mode (or `hotModeId`).
- **Cold case:** maximum eclipse fraction, cold fluxes, dissipation of the lowest-load mode (or `coldModeId`), plus `heaterPowerW` when set.
- **Heater sizing:** `heaterRequiredW` comes from the cold case with no heater.
- **Margins:** the uncertainty margin is subtracted from each component's operating range. A component **fails** if its margin is below 0 and **warns** if it is below 5 °C.
- **References** (group `power`):
  - `thermal.hot_case`, `thermal.cold_case`, `thermal.hot_case_max`, `thermal.cold_case_min` are absolute K, displayed in °C;
  - `thermal.heater_required` is in W;
  - `thermal.margin_cold`, `thermal.margin_hot`, `thermal.uncertainty` are in K.
- **Limitation:** one node only. It cannot predict gradients between panels. Treat it as a phase-0/A sizing check.

## 13. Lifetime and Δv (`evaluate.ts`, using `src/orbit/lifetime.ts` and `deltav.ts`)
- **`evaluation.lifetime`** is computed when `project.lifetime` is set.
  - Mass is `massExpr`, or else `system.mass.total`. B = m/(Cd·A).
  - Altitude and eccentricity come from the OrbitSummary, or else the orbit elements.
  - The default limit is 5 yr (FCC 22-74).
  - References (group `orbit`): `orbit.lifetime` (= `lifetime.years`, s, displayed in yr), `lifetime.compliant` (1/0), `lifetime.limit`, `lifetime.ballistic_coefficient`.
- **`evaluation.deltaV`** is computed when `project.propulsion` is set.
  - Each manoeuvre's Δv gets its own margin.
  - Propellant follows Tsiolkovsky, with wet mass = `system.mass.total`.
  - The loaded propellant (`propellantMassExpr`) gives Δv available and the margin = (loaded − required)/required.
  - References (group `mass`): `deltav.total`, `deltav.total_with_margin` (m/s), `deltav.propellant_required` (kg, displayed in g), `deltav.propellant_margin` (fraction), `deltav.available`.
  - With no propellant loaded, `propellant_margin` and `available` give an explicit error.
- **Reserved first segments:** `system orbit power data link thermal lifetime deltav`.

## 14. Baselines and diff (`diff.ts`)
- `createBaseline(project, name, note?, orbitSummary?, {createdAt?, id?})` deep-copies the project. The engine has no clock, so `createdAt` defaults to `project.updatedAt`.
- `diffProjects(a, b)` gives readable `FieldChange` labels, e.g. `Battery · mass: 310 g → 350 g`.
- `compareEvaluations(before, after)` reports key-metric deltas (mass, power, data, thermal, Δv, lifetime, link margins), changed refs (relative tolerance 1e-9) and requirement status changes.

## 15. Dependencies (`deps.ts`)
- `dependentsOf(project, ref)` and `dependenciesOf(project, ref)` return a transitive list with depth and kind. Options: `{direct, hideOwn}`.
- `previewChange(project, ext, mutate)` evaluates a mutated copy and returns an `ImpactReport` plus the new project. It does **not** recompute the orbit; it reuses `ext`.

## 16. Trade studies and solver (`trade.ts`)
- `runTradeStudy(project, ext, study)` sweeps 2–500 points over one variable. The variable can be a parameter, a component value (for one mode or all modes) or a config path. It reports metric values, the requirement status per point, feasible min/max and `warnings`. 25 points on the 6U sample run well under 300 ms.
- `solveMinimum(..., range, constraint?, {direction})` finds the smallest (or largest) value at which the chosen requirements (or all checked ones) pass. It checks 24 values across the range, then bisects at the edge of the first feasible stretch, so opposing requirements (DoD against mass) are handled. A feasible stretch narrower than 1/23 of the range can be missed.

## 17. Catalogue and import
- `src/samples/catalog.ts` has 62 typical CubeSat parts: mass, per-state power, data rate, op ranges and source. `applyCatalogItem` maps the parts' off/standby/nominal/peak states onto the project's modes.
- `import.ts`: `importComponentsFromRows(rows, project)` reads spreadsheet rows (from SheetJS) with fuzzy headers, units in headers or cells, a hierarchy from a Parent/Path column or indentation, and per-mode power columns. It reports row-level errors. `exportImportTemplateRows` produces the template.
- **Decimal comma:** one clear decimal comma in a number column ("1,5", "1.310,25") sets how "1.310" and "1,310" are read in the sheet; columns that disagree decide for themselves. Without evidence "1,200" is 1200 and "1.310" is 1.31, and the import says so.

# Phase 3: review fixes and the real-mission sample

## 18. Real-mission validation sample: ESTCube-1
Source: Lätt et al., *Proc. Estonian Acad. Sci.* 63(2S), 200–209 (2014), doi:10.3176/proc.2014.2S.01. `src/samples/missions.test.ts` checks these figures against the paper.

**Reproduced exactly (to floating-point rounding):**
- Table 1 masses by subsystem and the **1050 g** total.
- Table 2 mission-average power: 220 + 550 + 150 = **920 mW**, which equals our orbit-average load.
- Every Table 2 peak line. The coincident peak is 12.29 W.
- Array 2.4 W and battery 15.5 Wh (§3.2).
- Payload peak 4.2 W < 6 W (§2).

**Differences and assumptions (not in the paper):**
- **Modes:** the paper gives two columns, peak and mission average. We model the average as the "baseline" mode. The scheduled modes are baseline plus the published peak lines: spin-up, imaging, E-sail, antenna deployment and "all at peak". This structure is our interpretation.
- **Structure split:** 287 g is split into the frame (78 g, published) and the rest (209 g, by difference).
- **ADCS power:** the paper publishes ADCS mass only for the whole subsystem, so the ADCS power lines carry no mass.
- **Orbit:** 660 km circular at 98° (§2). The paper's 5640 s period is an assumption made for its polar-pass calculation; a 660 km circular orbit has a period of about 5860 s. No LTAN is published, so the full β range is used.
- **Power settings:** max DoD 30 %, Xe/Xd 0.6/0.8 (SMAD values for peak-power tracking) and battery efficiency 0.9 are assumptions. The 2.4 W "minimum in direct sunlight, BOL" is used as the sunlit output, which is optimistic for a spinning cube.
- **Link:** the ground station (Tartu, 16 dBic crossed Yagi, 400 K) and a 0 dBi monopole are assumptions. Required Eb/N0 of 13.4 dB is for non-coherent 2-FSK at BER 1e-5.
- **Lifetime:** drag area 0.015 m² (mean projected area of a cube = surface/4), Cd 2.2, moderate solar activity. We estimate **21.3 yr** against the paper's **23 yr** (−8 %). The test tolerance is ±30 %.
- **Not modelled:** there is no data budget, because the paper publishes no data rates (the margin shows as unlimited). There is no thermal config, because the paper says no thermal control was needed.
- **Margins:** these are flight-model masses, so the margin policy is `none` and the system margin is 0.

## 19. Changes from the independent engine review
1. **Cold case is conservative.** Cold dissipation uses the **CBE** load of the cold mode (`coldModeId`, or else the lowest-CBE mode) × the dissipation fraction. Margins no longer warm the cold case.
2. **Hot case does not stack worst cases.** By default it uses the scenario's time-weighted **orbit-average load including margins**. `ThermalConfig.hotModeId` forces one mode's margined load as continuous dissipation.
3. **End-of-eclipse transient.** Heat capacity is m_CBE × 900 J/(kg·K). The model integrates m·c·dT/dt = Q_IR + Q_int + Q_heater − εσA·T⁴ (RK4, 1 s steps) over the longest eclipse (`eclipseFractionMax × period`), starting from the orbit-average cold temperature. Starting there is conservative.
   - The result is `coldEclipseC`. Component cold margins and `thermal.cold_case_min` now use it; the new ref is `thermal.cold_eclipse`.
   - `heater_required` is bisected so the end-of-eclipse temperature meets the highest op-min plus uncertainty.
   - It falls back to the orbit average when mass is unavailable.
4. **Solar-cell absorptivity is not modelled separately.** Users should enter an area-weighted *effective* α (cells: α − η ≈ 0.6). The samples do this.
5. **Battery efficiency.** DoD = Ee/(C·n), with n from `PowerConfig.batteryEfficiency` (default 0.9; SMAD eq. 11-6). It applies to the scenario, per-mode continuous results and the SOC profile (usable capacity C·n).
6. **Panel area.** `panels.areaM2` is the **panel** (substrate) area and the packing factor is the cell-covered fraction. The samples were rescaled: 3U 0.136 m² × 62 %, 6U 0.34 m² × 70 %.
7. **Degradation guard.** A degradation value above 0.2 is read as a bare percentage with a warning ("1" → 1 %/yr), and ≥ 100 is an error. Values above 10 %/yr warn.
8. **Absolute temperatures through functions:**
   - `min`/`max` keep the degC flag when all arguments carry it; mixing degC with K is an error.
   - `sum` follows the rules for `+`.
   - `abs`/`round`/`ceil`/`floor` keep the flag, and so do `k × T` and `T / k` with dimensionless k.
   - Products with other dimensions (σT⁴) are no longer absolute temperatures.
9. **Unit exponents bind through whitespace.** `2 m ^2` and `2 m ^ 2` both mean 2 m². Write `(2 m)^2` to square the quantity. **docs/SYNTAX.md (not engine-owned) should say this.**
10. **`compareEvaluations`.** For temperatures, `deltaPct` = 0; `delta` holds the change in K.
11. **Sample fixes:**
    - The 3U battery is now 2s2p with 4 × 18650 cells.
    - ε = 0.85 with effective α. The 3U has a 1.5 W thermostat heater in the cold case and an effective radiator of 0.09 m².
    - All 6U contact masks and link elevations are 10°.
    - All samples set `batteryEfficiency: '0.9'`.
    - Timing tests use relaxed limits when `process.env.CI` is set (perf 100 ms, trade study 1.5 s).

# Imaging payload

## 20. Imaging payload (`src/payload/`)
- **Model:** spherical, non-rotating Earth (R = 6378.137 km); circular orbit at the mean altitude; one detector with square pixels; UV to SWIR (below 3 µm).
- **Geometry**
  - GSD = p·H/f (NOAA CRSRA instructions, item j).
  - Off-nadir: sin i = (R+h)/R·sin θ, slant range ρ = (R+h)·cos θ − R·cos i, GSD along = ρ·p/f, GSD across = along/cos i.
  - Swath = ground arc between the field edges.
  - Diffraction = 1.22·λ·h/D. Q = λ·f#/p.
- **Timing:** ground speed = √(µ/(R+h))·R/(R+h). Line rate = speed/GSD. Longest integration = smear limit/line rate.
- **Data**
  - Raw rate = pixels × bits × samples per pixel × line rate (or rows × frame rate). Divide by the compression ratio for the output rate.
  - Imaging time comes from an operating mode, a time per orbit, or target accesses × strip length / ground speed.
  - Area per day = swath × ground speed × imaging time. It is gross: no overlap, cloud or night removal.
- **NOAA NET and NESR** (item l, p. 10) are coded exactly as printed.
  - NET = R²·h·c·n_tot / (λ·A_opt·τ_opt·T_int·η·0.4^((f#/pitch)·λ)·√N_co-add), which reduces to W (W/sr for a point target).
  - NESR = 4·f#²·h·c·n_tot / (π·λ·Δλ·τ_opt·τ_atm·A_det·η·T_int), W/(m²·sr·m). As printed it has no co-add term and no obscuration.
  - Both are consistent with first-principles photon counting (tested), but no published worked example was found, so they are **not independently validated**.
  - The form requires them for bands with GSD ≤ 5 m at the lowest operable altitude.
- **SNR** = √N·S/√(S + n²), from a radiance the user enters. Shot and read noise only.
- **Missing inputs:** each result has a value or a reason (`PayloadBudget.why`). The only default is samples per pixel = number of bands.
- **Not covered:** SAR, LIDAR, thermal imagers (NEDT), several detectors with different pitches, MTF, dark current, saturation.
