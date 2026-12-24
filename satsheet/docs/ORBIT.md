# Orbit module (`src/orbit`)

Pure TypeScript, no DOM, no wall clock (`Date.now()` appears only in `celestrak.ts` as the cache default),
safe in a Web Worker. Public API: `src/orbit/index.ts`.

| Function | What it does |
|---|---|
| `computeOrbit(spec, stations, options?)` | SGP4 propagation, numerical eclipse events, J2 beta/eclipse envelope, ground track, passes. Throws a readable `Error` on an invalid spec. |
| `summarizeOrbit(results)` | The `OrbitSummary` numbers the engine uses. |
| `validateOrbitSpec(spec)` | List of plain-English problems (empty = OK). |
| `fetchCelestrakOmm(noradId, options?)` | CelesTrak GP OMM JSON, cached 2 h in localStorage when available. |
| `runOrbitGoldenCases()` | 89 live golden cases, all with citations: analytic formulas, the Python cross-check, Δv, lifetime and imaging targets. |
| Phase 2b | `estimateLifetime`, `lifetimeRange`, Δv helpers, `computeDeltaVBudget`, `options.targets` for imaging access, `sweepAltitude` (see below). |

`options` (optional, additive): `{ nowIso?, sunFn?, stepSec?, tolSec?, skipEnvelope?, skipGroundTrack?, targets? }`. `computedAt` is
`options.nowIso ?? analysis.startUtc`, because the module does not read the wall clock.

## Models and assumptions (printed in `OrbitResults.model`)

| Item | Choice | Why / effect |
|---|---|---|
| Propagator | SGP4 from satellite.js 7.2.0 (MIT), WGS-72, opsmode 'i' | The standard for TLE/OMM. Positions come out in TEME. |
| Design elements (`source: 'elements'`) | Treated as SGP4 **mean** elements. a = R + h, n = √(μ/a³) passed as the Kozai mean motion, B* = 0 | The time-averaged altitude after SGP4 initialisation is within about 2 km of the typed value (500 km gives 499.75 km). Drag is **not** modelled, and the tool warns about this. |
| SSO (`ssoLtanHours`) | i from the J2 condition dΩ/dt = 360°/tropical year. RAAN = RA of the *mean* Sun at epoch + (LTAN − 12 h)·15° | Uses mean solar time (the usual LTAN definition). The true Sun differs by the equation of time (up to about 4°). |
| TLE | Checksum, length and catalogue-number checks, then `twoline2satrec` | |
| OMM | `json2satrec`. Missing BSTAR/NDOT default to 0 (with a note). Numbers given as strings are accepted | 6-digit NORAD ids work (tested with 123456). |
| Element age | Warns when the epoch is more than 3 days from the analysis start ("budget-grade") and more than 10 days ("times unreliable") | TLE error grows by about 1–3 km/day (research 06 §A2). |
| Sun | USNO "approximate solar coordinates" (Astronomical Almanac), about 0.01°, in the **mean equator/equinox of date**, used as TEME | The of-date frame differs from TEME only by nutation in obliquity (≲10″). A J2000/GCRS Sun would add about 0.36° of precession, which shifts eclipse entry by 5–7 s. TT = UTC + 69.184 s. |
| Shadow | Spherical Earth R = 6378.137 km, R☉ = 695 700 km. Three models: cylindrical; conical umbra (c < b − a); conical penumbra, where any part of the Sun hidden counts as eclipse (c < a + b). Event `kind` is 'shadow', 'umbra' or 'penumbra' to match the model | Oblateness is ignored. An ellipsoidal Earth shortens eclipses by up to about 12 s in near-polar orbits. Atmospheric refraction is ignored. |
| Eclipse events | 30 s scan of a continuous shadow function, then bisection to 1 ms, plus golden-section refinement of local maxima so that grazing eclipses shorter than the step are not missed | Events cut by the window edges are kept with their partial duration, and a warning is added. |
| Envelope | One sample per day over `missionDays`. RAAN uses J2 secular drift from the epoch. β = asin(ĥ·ŝ) with the analytic Sun. f_e is the closed-form cylindrical formula at the time-averaged altitude (mean of \|r\| − R over the first orbit). `eclipseMin = f_e · periodMin` | Drag decay over the mission is not modelled. For eccentric orbits (e > 0.01) the closed form is replaced by integrating the cylindrical shadow around the J2-drifting ellipse (`eclipseFractionEccentric`), because the circular formula is up to 23 % short at e = 0.25 and gives 42 min instead of up to 135 min for a GTO. |
| `periodMin` | Keplerian period of the semi-major axis implied by the time-averaged radius, a = ⟨r⟩/(1 + e²/2) | With this period, the closed-form f_e·T matches numerical eclipses to ≤0.4 s in the research cases. It is within 0.1% of the SGP4 nodal period. |
| `raanRateDegPerDay` | J2 secular rate −(3/2) n J2 (R/p)² cos i, using the SGP4 Brouwer mean a and e | Within 1% of SGP4's own `nodedot` (tested). |
| Passes | TEME → ECF by GMST (IAU-82, `gstime`, UT1 = UTC), WGS-84 geodetic station, **geometric** elevation (no refraction). 30 s scan, bisection of AOS/LOS to 1 ms, golden-section search for TCA/max elevation | `sunlitFraction` is the overlap with the eclipse windows of the selected model. `stationDark` means the Sun is below −12° at the station at TCA. |
| Statistics | passes/day = count/durationDays. Contact = total pass time per day. Max gap = longest stretch of the window with no pass, including before the first and after the last pass (the true gap is at least that long). Aggregate values use the **union** of passes over stations with `useForData !== false`, so overlapping passes count once | |

## Validation and measured agreement

Run `npx vitest run src/orbit`. There are 148 tests and all pass. `npx tsc --noEmit -p .` is clean for `src/orbit`.

1. **Closed-form checks** (`analytic.test.ts`, `validation/golden/orbit-analytic.json`):
   - Research 06 §A1.1 eclipse table: f_e within 1e-4, period within 0.001 min, T_e within 0.002 min.
   - β*: 70.2°, 68.0°, 66.1°.
   - Rickman's ISS case: −4.98 °/day ±0.05 (we get −4.982).
   - Slant range: 909.6 km at 500 km/30°, and 1440 km at 400 km/10° (NEUTRON-1).
   - SSO inclination at 500, 550 and 700 km.
   - Analytic overhead-pass maxima.
   - fast-check property tests: f_e ∈ [0, 0.5), even in β, and monotone in |β|.
2. **Analytic vs numerical** (`compute.test.ts`): for the four research 06 §A1.3 orbits:
   - The closed form matches every numerical cylindrical eclipse over one day within 2 s. The measured gap is ≤0.4 s.
   - The first full eclipse is within 2 s of the research SGP4 + DE421 values (2046, 2120, 2144 and 2148 s).
   - β at epoch matches 28.2°, −15.0°, 3.8° and −13.6°.
3. **Envelope vs research 06 §A1.4**:
   - 500 km/51.6°: β −73.4…+74.9°; f_e 0/0.322/0.378; about 17 no-eclipse days (we get 18).
   - 450 km/45°: 0.089/0.347/0.384.
   - Dawn–dusk SSO: more than 200 no-eclipse days. 10:30 SSO: always eclipsed, mean 0.362.
4. **Independent Python reference** (`validation/reference_python/generate_orbit_fixtures.py`):
   - Tools: python-sgp4 2.27 (Vallado C++), Skyfield 1.55 with its own TEME→GCRS and Earth-orientation models, and the JPL DE421 *apparent* Sun. Event search was written separately.
   - Seven cases, all fed identical SGP4 inputs:
     - 500 km 51.6° with RAAN 0° and 90°
     - 400 km 51.6° RAAN 270°
     - 550 km SSO LTAN 10:30
     - 500 km 45° RAAN 200°
     - eccentric orbit, a = R + 1200 km, e = 0.05, 63.4°
     - the real ISS TLE from 2026-12-21
   - Coverage: 2 days of eclipses for all three shadow models, and 7 days of passes over Chicago (41.79 N, 87.60 W, 200 m, 10° mask). The fixtures record tool versions and UT1−UTC (0.088 s).

   **Measured agreement** (tolerances: 2 s, 2 s, exact, 0.1°):

   | Quantity | Worst case over all 7 cases | Typical |
   |---|---|---|
   | Eclipse entry/exit (any model) | 0.50 s (500 km 45°, a shallow, grazing geometry) | 0.03–0.07 s |
   | Eclipse duration | 0.99 s (same case) | ≤ 0.04 s |
   | Eclipse count | exact (27–32 per case) | |
   | Pass count (7 days) | exact (22–49 per case) | |
   | AOS/LOS | 0.088 s | ≤ 0.03 s (≈ UT1−UTC effect) |
   | Max elevation | 0.0034° | 0.002° |
   | Contact min/day | < 0.01% | |

   Skyfield's own `find_events` gives the same pass counts as the hand-written reference search.
5. **Canary** (`xcheck.test.ts`): a 1° error injected into the Sun's longitude through `options.sunFn` moves eclipse edges by far more than the 2 s tolerance, so the suite catches it. A 0.01° error, the formula's stated accuracy, stays within tolerance.
6. **Performance**: 7 days, 3 stations and a 365-day envelope take about 20 ms in Node. The test limit is 1.5 s. A 60-day window takes about 140 ms. `runOrbitGoldenCases()` takes about 220 ms. A sweep over 20 altitudes, with one station and lifetimes, takes about 120 ms.

To regenerate the fixtures:
`python3 -m venv validation/.venv && validation/.venv/bin/pip install sgp4 skyfield numpy && validation/.venv/bin/python validation/reference_python/generate_orbit_fixtures.py`.
DE421 (17 MB) is cached in `validation/.cache/`, which is git-ignored by its own `.gitignore`.

## Known limitations

- Spherical Earth and no atmosphere. Expect 5–15 s differences from STK when STK uses an ellipsoid or penumbra settings. Always compare with matched models.
- No refraction in elevation. A 0° mask therefore gives AOS a few seconds later than tools that apply refraction. With a mask of 5° or more the effect is small.
- No drag for design elements. TLE/OMM drag comes from B* as usual in SGP4.
- The envelope keeps the orbit size constant (no decay). For e ≤ 0.01 it is the circular closed form at the mean altitude.
- Not modelled: UT1−UTC (about 0.1 s), polar motion and Earth-orientation data.
- The CelesTrak fetch depends on CelesTrak sending `Access-Control-Allow-Origin: *`, which their policy does not promise. Users can always paste a TLE or OMM.

## Phase 2b: lifetime, Δv, imaging targets, altitude sweep

### Orbital lifetime (`lifetime.ts`, `atmosphere.ts`)

**Call:**
`estimateLifetime({ altitudeKm | perigeeKm+apogeeKm, eccentricity?, massKg, dragAreaM2, cd, solarActivity, limitYears? = 5 })`
returns a `LifetimeResult`. `lifetimeRange(...)` returns `{ low, moderate, high }` lifetimes in years.

**Equations.** Orbit-averaged Gauss equations with tangential drag (King-Hele 1987; Vallado 2013 §9.6), with B = m/(Cd·A):
- da/dt = −⟨ρv³⟩a²/(μB). For a circular orbit this is −ρ√(μa)/B.
- de/dt = −⟨ρv(e+cos ν)⟩/B.

**Numerics.**
- The orbit average uses a 64-point quadrature in eccentric anomaly.
- Integration is RK4 with a step of about 2 km of altitude change (0.5 km below 250 km).
- Reentry is declared when the mean altitude reaches 120 km. The calculation is capped at 200 years.

**Density.** NRLMSIS 2.1 total mass density (Emmert et al. 2022), averaged globally (cos-latitude weighted), over all local times and over 4 seasons. It is tabulated from 100 to 1500 km at three activity levels and interpolated log-linearly. The table is generated offline by `validation/reference_python/generate_atmosphere_table.py` using pymsis 0.13.0 (MIT) and written to `src/orbit/atmosphereTable.ts`.

| Level | F10.7 | Ap |
|---|---|---|
| low | 70 | 4 |
| moderate | 140 | 9 |
| high | 220 | 20 |

**Not modelled:**
- change in solar activity over the lifetime (activity is held constant)
- atmospheric co-rotation (≲10%)
- diurnal bulge and storms (global mean only)
- attitude and lift

**Honest uncertainty.** Real lifetimes typically land within about ×2 of a single estimate. Show low/moderate/high together. The FCC 2022 rule (FCC 22-74, Second Report and Order, applications from 29 Sep 2024) requires LEO spacecraft to be disposed of within **5 years** after the end of the mission. The older guideline was 25 years. `compliant` means `lifetimeYears ≤ limitYears`.

**Example: 3U, 4 kg, 0.03 m², Cd 2.2**

| Start altitude | Low activity | Moderate | High activity |
|---|---|---|---|
| 400 km | 2.4 yr | 0.61 yr | 0.27 yr |
| 500 km | 21.6 yr | 3.6 yr | 1.2 yr |
| 600 km | 137 yr | 17 yr | 4.7 yr |

**Validation** (`lifetime.test.ts`, golden file `orbit-lifetime*.json`):

1. **Integrator vs closed form.** For a single exponential atmosphere layer, the integrator matches the closed-form quadrature to better than 0.5%.
2. **Independent Python check** (same physics, different code). The script uses a fine 2 km pymsis grid and trapezoid quadrature. It agrees within **0.2%** for 6 cases (tolerance 5%). This tests the integrator and the interpolation, not the atmosphere model.
3. **Model spread vs Vallado (2013) Table 8-4** (CIRA-72 exponential). Lifetimes at 400, 500 and 600 km agree within 8–20% (tolerance ×1.5).
4. **Published secondary figures** (HawkLogic, 6U with B ≈ 121 kg/m², "mean activity"). The pass band was fixed before comparing: [low/2, high×2]. All four altitudes pass. However, our moderate values (3.0 / 7.1 / 15.9 / 34 yr at 450 / 500 / 550 / 600 km) are about **2× longer** than that source's ranges, and the 550 km case sits right at the edge of the band. That source evidently assumes denser "mean" conditions. This is exactly why the UI should show all three activity levels.

### Δv (`deltav.ts`)

**Helpers:** `hohmannDv(r1Km, r2Km)`, `hohmannDvAlt(fromAlt, toAlt)`, `deorbitDv(fromAltKm, targetPerigeeKm)`, `planeChangeDv(vMs, deg)`, `dragMakeupDvPerYear(altKm, B, activity)`, `propellantMass(dv, isp, m0)`, `availableDv(isp, m0, mp)`.

- `dragMakeupDvPerYear` is the drag acceleration ½ρv²/B multiplied by one year.
- `propellantMass` is the rocket equation with g0 = 9.80665 m/s².

**Budget.** `computeDeltaVBudget({ maneuvers: ResolvedManeuver[], ispS, wetMassKg, propellantKg?, altitudeKm, ballisticCoeffKgM2?, solarActivity? })` returns a `DeltaVBudget`.
- Maneuvers are applied in order. Hohmann burns change the current altitude.
- Propellant is computed sequentially with the rocket equation, using the Δv including margin.
- The engine resolves `dvExpr` into `dvMs` before calling.

**Validation:**
- Vallado Example 6-1 LEO→GEO: 2457.0 + 1478.2 = 3935.2 m/s and 5.256 h. Matched within 0.1 m/s.
- Curtis LEO 300 km→GEO: about 3.9 km/s.
- Deorbit from 700 km to a 300 km perigee: 110 m/s.
- Plane change of 1° at 7.61 km/s: 132.9 m/s.
- Rocket-equation identities.

### Imaging-target access (`targets.ts`)

**Call:** `computeOrbit(spec, stations, { targets: ImagingTarget[] })` fills `OrbitResults.targets`.

**Access condition.** A target is accessible when all three hold:
- off-nadir angle ≤ `maxOffNadirDeg`, where nadir is geocentric (−r)
- the satellite is above the target's horizon
- the Sun's elevation at the target is greater than `minSunElevationDeg`, if that is set

**Search.** The window finder used for passes runs on min(maxOff − η, elevation, sunElevation − minSun), refined to 1 ms.

**Revisit** is the gap from the end of one access to the start of the next. The maximum also counts the time before the first and after the last access in the window. With fewer than 2 accesses the mean is the longest uncovered part of the window.

**Validation** (`validation/reference_python/generate_target_fixtures.py`, using Skyfield GCRS geometry and the DE421 Sun):
- 4 targets on 2 orbits over 14 days: daylight-constrained, unconstrained and SSO.
- Access counts match exactly (2, 14, 2 and 3).
- Worst start/end difference is **0.083 s** (tolerance 2 s).

### Altitude sweep (`sweep.ts`)

**Call:** `sweepAltitude(spec, stations, altitudesKm, { durationDays? = 3, missionDays? ≤ 365, lifetime? })` returns one `SweepRow[]` row per altitude, with these fields:
- period
- eclipse max/mean and duration
- β range
- contact/day, passes/day, max gap
- lifetime and compliance, when a lifetime config is given
- an error string for an invalid altitude, instead of throwing

**Simplifications, all stated in each row's `model` string:**
- the pass window is 3 days
- the envelope is at most 365 days
- no ground track and no targets
- an SSO spec gets its inclination re-derived at each altitude
- TLE/OMM specs are converted to their SGP4 mean elements

**Speed:** 20 altitudes with one station and lifetimes take about 120 ms in Node. The test limit is 1 s.

### Constellations (`src/constellation`)

Walker patterns i: T/P/F (J. G. Walker, "Satellite constellations", JBIS 37, 559, 1984). Every satellite is the project orbit shifted in node and mean anomaly, flown with SGP4 in 30 s steps, and its access windows come from the same finder as single-satellite targets (edges to 0.5 s). Windows of all satellites are merged per ground point.

| Check | Result |
|---|---|
| One satellite against `computeTargetAccess` | same accesses and gaps |
| Globalstar 48/8/1, 1414 km, 52°, 10° elevation (published: coverage between 70° N and S) | at least one satellite in view all the time up to 60° latitude (rows are 15° apart) |
| Long-run coverage by latitude against the closed-form integral over the orbit | within 5 % |
| 6/3/1 against a separate circular-orbit propagator (J2 node drift, 10 s steps) | coverage within 3 %, longest gap within 0.05 h |
| Skipping samples far from the point | identical windows for 60 random orbits and points |

Limits: the longest gap is the longest **in the window**, so a longer window can only raise it. Sizing tries evenly spaced patterns on the project's altitude and inclination with phasing 1 only. With daylight required, the longest night is the shortest gap any number of satellites can reach, and the app says so. Satellites are assumed to hold their places in the pattern.

### Ground-station finder (`src/network`)

Contact of the project orbit with 96 commercial sites (brahe library, MIT; positions to about 0.01 to 0.1°), over the same analysis window as the orbit results. Contact per site agrees with the orbit analysis to within 0.05 min/day, and overlapping passes count once, as in the data budget. Sets of one and two sites are searched completely; larger sets grow from the best pair, so a smaller set can exist. Prices, availability, horizon masks and frequency licences at a site are not modelled.

## Phase 3: real-mission validation

`runMissionGoldenCases()` checks the tool against published numbers from flown small satellites. The cases live in `validation/golden/mission-*.json` and the tests in `missions.test.ts`. Every case carries its citation, our inputs, the published value, our value, and a tolerance that was fixed before computing and is justified in its notes.

| Mission / source | Quantity | Published | Satsheet | Tolerance |
|---|---|---|---|---|
| BIRDS-4 TSURU, on-orbit, 416.86 km, β = 0° | eclipse | 36 min | 36.04 min | ±1 min |
| BIRDS-4 TSURU, on-orbit | sunlit | 56.33 min | 56.87 min | ±1 min |
| BIRDS simulation, β = 30° / 73° | eclipse | 35 / 0 min | 34.34 / 0 min | ±1 / 0 min |
| MinXSS-1 test profile, 400 km, β = 0° / 76° | eclipse | 38 / 0 min | 36.11 / 0 min | ±2 / 0 min (weak reference: conservatively rounded test profile) |
| InnoCube, 550 km SSO (STK) | eclipse | 2120 s | 2137 s (β = 0°, upper bound) | ±30 s |
| InnoCube, Braunschweig 5° mask (STK): ISS orbit / 550 km 53° / 550 km SSO | contact | 38 / 53 / 45 min/day | 39.4 / 52.4 / 43.5 min/day | ±15% |
| Same, mean pass length | pass | 7.3 / 9.1 / 8.0 min | 7.26 / 8.95 / 7.52 min | ±10% |
| MinXSS-1, 411 km (2016-05-16) → decay (2017-05-05) | lifetime | 0.97 yr | 0.50 yr at moderate activity (band 0.21–2.05 yr) | ×2 |
| QBEE50-LTU-OC (SE01), about 405 km (2017-05-17) → decay (2019-02-26) | lifetime | 1.78 yr | 1.39 yr at low activity (band 0.15–1.39 yr) | ×2 |

**Honest findings from the decay cases**
- **QBEE50** lived about 28% *longer* than even our low-activity estimate, so it falls outside the low–high band. Likely causes are the unknown real deployment altitude and drag area, and how deep the 2018–19 solar minimum was.
- **MinXSS-1's** "moderate" estimate is about 2× short, right at the edge of the factor-2 criterion. Its observed lifetime still sits inside our band.

**Link budgets:** no new published CubeSat budget with every term listed was found. The NEUTRON-1 AMSAT/IARU budget is covered by the link module's golden cases.

**Real element sets in the Skyfield cross-check:**
- ISS
- CUTE-1 (CO-55), as a TLE
- QB50P1, as an OMM
- KNACKSAT-2, as an OMM; it is decaying fast at about 270 km, which exercises SGP4 drag

These were fetched once from CelesTrak on 2026-12-21/22 and frozen. All of them agree within the same tolerances as the synthetic cases.

**Report:** `npm run validation:report` regenerates `docs/VALIDATION.md` from every golden case (engine, orbit, link, missions) plus the full test results. The collector is `src/orbit/validation-collect.test.ts`; it is skipped unless `SATSHEET_VALIDATION_OUT` is set.
