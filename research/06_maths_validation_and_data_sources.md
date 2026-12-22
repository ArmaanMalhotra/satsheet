# 06: The maths, reference cases, PULSE-A, data sources and validation plan

*Research date: 2026-12-21. Live sources were checked where they could be reached. Claims marked **[unverified]** were not confirmed against a primary source. Numbers marked **[computed here]** come from scripts written for this report (Python 3.14, `sgp4` 2.x, Skyfield, JPL DE421). The scripts are in `research/06_repro_scripts/` and anyone can re-run them.*

---

## Key takeaways (read this first)

1. **The textbook eclipse formula is accurate when given the right inputs.** For a circular orbit, the closed-form cylindrical-shadow formula matched a full numerical SGP4 + JPL-ephemeris simulation **to within about 1 s per orbit**, provided the same beta angle and mean altitude were used [computed here]. Errors in the textbook number come from the *inputs*, not the formula: the wrong β, a β that drifts over the mission, or the wrong altitude.
2. **Modelling choices move eclipse duration by about ±10–20 s in a 35-min eclipse (~1%).** Penumbra adds about 5 s on each side at 500 km. Earth's oblateness shortens eclipses by up to about 12 s in polar orbits [computed here; consistent with [8]]. The tool has to **say which model it used**, and validation tolerances must be **model-matched**. Comparing "our umbra" against "STK's penumbra" makes a correct tool look wrong.
3. **A low-precision analytic Sun model is enough.** No JPL DE files are needed. The USNO/Almanac formula (about 1′ accuracy [13]) changed eclipse durations by ≤1 s compared with DE421 [computed here]. Frame consistency matters more than Sun accuracy. Pairing a TEME satellite with a J2000/GCRS Sun shifts eclipse *entry times* by about 5–7 s, though durations barely change.
4. **Library bugs are real and recent.** Until v7.1.0 (Jul 2026), satellite.js's `sunPos` was **up to 1.1° wrong**, which is roughly 15–20 s of eclipse timing. Its `invjday` returned times **1 s early** until v7.2.0 (Nov 2026) [10]. Pin versions and test independently. Never trust a single library.
5. **Margin definitions disagree between standards.** GSFC/AIAA divide mass margin by *basic* mass [23]. Ames and JPL-style margins divide by *allocation* [27]. GSFC power margin divides by *available* power [23]. ESA uses equipment maturity margins (5/10/20%) plus a 20% system margin [26]. The tool must store the policy explicitly and show the formula.
6. **Data access is free.** CelesTrak needs no account and currently sends `Access-Control-Allow-Origin: *`, so a browser can fetch from it directly [tested 2026-12-21]. It enforces "one download per 2-hour update" with HTTP 403s [44][45]. Five-digit catalog numbers **ran out on 2026-07-11**, so newly catalogued objects have **no TLE** and the app must ingest **OMM (JSON/CSV/XML)** [45]. Space-Track needs a personal account, so credentials can't sit in a browser. Its "basic SSA data" can be redistributed with citation [46].
7. **PULSE-A is a good real-world case, but its public budget numbers are thin.** It is a 3U, ~3.8 kg CubeSat with an optical CPolSK downlink (1–10 Mbps, 1550 nm), a UHF 435 MHz TT&C link, and a ground station on the UChicago campus. Its orbit is ISS-like or 45–50°, 400–550 km. CDR is planned for Fall 2026, launch for March 2027 or later (NLT 2028) [36][37][40]. The payload operates **in eclipse, above 30° elevation**. That makes "eclipse × visibility" windows a signature calculation: about **1.1 windows per day, ~3.3 min/day** for a 500 km/51.6° orbit over Chicago in winter [computed here; hypothetical orbit, no weather]. Their full internal budgets would be the real validation dataset, and we have to ask the team for them.

---

## A. The maths, method by method

### A1. Eclipse fraction and duration

#### A1.1 Standard analytic method (circular orbit, cylindrical shadow)

Definitions: R = Earth equatorial radius (6378.137 km), h = altitude, a = R + h, β = solar beta angle (the angle between the Sun vector and the orbit plane).

- **Beta angle** [1]:
  `β = asin( cos Γ · sin Ω · sin i − sin Γ · cos ε · cos Ω · sin i + sin Γ · sin ε · cos i )`
  Here Γ is the Sun's ecliptic longitude, ε the obliquity (~23.44°), Ω the RAAN and i the inclination. The equivalent vector form is `β = asin( ĥ · ŝ )`, where ĥ is the orbit normal and ŝ the Sun unit vector. The vector form is easier to implement and harder to get wrong.
- **Beta-star (no-eclipse threshold)**: `β* = asin( R / (R + h) )`. If |β| ≥ β*, the orbit has no eclipse [2]. At 400 km β* is 70.2°; at 500 km 68.0°; at 600 km 66.1° [computed here].
- **Eclipse fraction** (SMAD / New SMAD; Rickman [1]; HawkLogic [2]):
  `f_e = (1/180°) · acos( sqrt(h² + 2Rh) / ((R + h) · cos β) )` if |β| < β*, otherwise 0.
  Use 1/π with radians or 1/180° with degrees. Sources differ only in this unit convention [2].
  At β = 0 this reduces to `f_e = asin(R/a)/π`, which is the form the PoliTo budget tool uses [30]. That form is **worst-case only**.
- **Eclipse duration**: `T_e = f_e · T`, with `T = 2π sqrt(a³/μ)`, μ = 398600.4418 km³/s².
- **J2 nodal regression** (drives the β variation) [1]:
  `dΩ/dt = −(3/2) · n · J2 · (R/a)² · cos i / (1 − e²)²`, with J2 = 1.08263×10⁻³.
  Rickman's golden value: ISS, 408 km, 51.6° → **−4.98°/day** [1]. Our values: −4.88°/day at 450 km and −4.75°/day at 500 km [computed here].
- **Beta cycle period** ≈ 360° / |dΩ/dt − 0.9856°/day|. That is about **61–64 days** for 450–550 km at 51.6° [computed here], matching the familiar ~60-day ISS β cycle shown in [1].

**Golden table [computed here, formula above, R = 6378.137 km, μ = 398600.4418].** These can become unit tests with a tolerance of 1e-6 relative.

| h (km) | β (°) | Period (min) | f_e | T_e (min) |
|---|---|---|---|---|
| 400 | 0 | 92.560 | 0.39010 | 36.108 |
| 400 | 60 | 92.560 | 0.26333 | 24.374 |
| 500 | 0 | 94.616 | 0.37788 | 35.754 |
| 500 | 30 | 94.616 | 0.35773 | 33.847 |
| 500 | 45 | 94.616 | 0.32244 | 30.508 |
| 500 | 60 | 94.616 | 0.23072 | 21.830 |
| 550 | 0 | 95.650 | 0.37231 | 35.611 |
| 600 | 0 | 96.687 | 0.36704 | 35.488 |
| 600 | 60 | 96.687 | 0.19873 | 19.215 |

#### A1.2 Shadow models

| Model | What it computes | Used by |
|---|---|---|
| Cylindrical | Satellite is in shadow if it is behind Earth and within R of the Sun–Earth axis | SMAD analytic formula; quick tools |
| Conical, umbra only | Sun disk fully blocked | Thermal and power worst-case |
| Conical, penumbra | Sun disk partly blocked; a "shadow fraction" can be computed | STK [5][6], GMAT EclipseLocator [7][53], satellite.js `shadowFraction` (v7+) [10] |
| Sun-centre occultation | Line to the Sun's centre intersects Earth (≈ middle of penumbra) | Skyfield `is_sunlit` behaves like this [computed here: identical to our sun-centre test] |
| Oblate Earth (ellipsoid) | Same tests against the WGS-84 ellipsoid | STK uses the central-body ellipsoid by default [5]; Srivastava et al. 2014 [8] |

How the professional tools work:
- **STK** samples the angle between the Sun disk and the obstruction surface across the ephemeris, then finds the penumbra and umbra boundaries. Its default sampling targets about **5 ms** accuracy. For Earth it uses the **central-body ellipsoid**, or terrain if selected. The Eclipse Summary reports penumbra start/stop bracketing umbra [5][6].
- **GMAT** EclipseLocator uses a SPICE-based event-location algorithm with SPICE body shapes. It reports umbra, penumbra and antumbra events, plus "total" events that merge adjacent penumbra and umbra [7][53].
- **No exact third-party comparison of STK vs GMAT eclipse numbers was found.** One small GitHub project reports agreement with GMAT R2025a to within about 0.4–1.6% depending on a fudge factor [52] **[secondary source]**.

#### A1.3 Numerical cross-check performed for this report [computed here]

Setup: synthetic circular orbits created with `sgp4init` (WGS-72, B* = 0), epoch 2026-12-21. We propagated 1 day at 1 s steps. The Sun came from JPL DE421 via Skyfield in GCRS. Every model was applied to the same trajectory. "Analytic" uses the formula above with the β at the start and the simulated mean altitude.

| Orbit (h, i, RAAN) | β₀ | Analytic cylindrical | Numerical cylindrical | Umbra (conical) | Umbra + penumbra | Low-precision Sun + TEME (cyl.) | TEME + GCRS Sun (frame mismatch) |
|---|---|---|---|---|---|---|---|
| 500 km, 51.6°, 0° | 28.2° | 2046.1 s | 2046 s | 2036 s | 2056 s | 2046 s | 2046 s, **entry 7 s early** |
| 500 km, 51.6°, 90° | −15.0° | 2119.5 s | 2120 s | 2112 s | 2130 s | 2120 s | 2119 s, entry 3 s early |
| 500 km, 97.4°, 270° | 3.8° | 2143.3 s | 2144 s | 2135 s | 2152 s | 2143 s | 2144 s |
| 400 km, 51.6°, 270° | −13.6° | 2148.2 s | 2148 s | 2139 s | 2156 s | 2148 s | 2149 s |
| 500 km, 51.6°, 180° | −75.0° | 0 | no eclipse | — | — | — | — |

Oblate Earth (exact ellipsoid→sphere linear transform for the cylindrical test) compared with spherical, as a one-day mean [computed here]:
- 500 km, 97.4° (near-polar), β ≈ 4°: **−12.4 s**
- 500 km, 51.6°, β ≈ −15°: −8.3 s
- 500 km, 51.6°, β ≈ 28°: −0.7 s

This agrees with the literature's "several seconds" [8] and an unverified "~12 s for near-polar" claim.

**What this means for the tool**
- The closed-form formula agrees with numerical propagation to **≤1 s** when the inputs match. It is safe for "quick budget" mode, provided β comes from a real ephemeris and the user is told it is a cylindrical, spherical-Earth value.
- Model spread (umbra vs penumbra vs oblate) is about **±10–20 s**, or 0.5–1% of the eclipse. That is negligible for power sizing but visible to anyone comparing against STK. The tool should let users pick "STK-like" settings (conical, ellipsoid, penumbra counted as eclipse) and print the settings next to the result.
- A low-precision Sun is sufficient. 1′ of Sun error is about 0.26 s of timing at LEO orbital rate.

#### A1.4 Seasonal / mission-long variation [computed here, analytic Sun + J2, one year from 2026-12-21]

| Orbit | β range | Eclipse fraction min / mean / max | Max eclipse | Days with no eclipse |
|---|---|---|---|---|
| 500 km, 51.6° (ISS-like) | −73.4° … +74.9° | 0.000 / 0.322 / 0.378 | 35.8 min | ~17 |
| 550 km, 51.6° | −74.3° … +74.7° | 0.000 / 0.313 / 0.372 | 35.6 min | ~20 |
| 450 km, 45° | −68.2° … +67.4° | 0.089 / 0.347 / 0.384 | 35.9 min | 0 |
| 550 km SSO, LTAN 10:30 | ~17–24° | 0.360 / 0.362 / 0.366 | 35.0 min | 0 |
| 550 km SSO, dawn–dusk (LTAN 06:00) | 59°–90° | 0.000 / 0.047 / 0.226 | 21.7 min | ~270 |

**Pitfalls the tool must handle**
1. **Average vs worst case.** Size power for the *maximum* eclipse (β ≈ 0). Check thermal against the *full-sun* periods (|β| > β*). Report min, mean and max over the mission, not a single number.
2. **J2 precession**: β changes by several degrees per day for non-SSO orbits. A "β = 0" assumption is valid only as a worst-case bound.
3. **ISS-like orbits have multi-day no-eclipse periods**, because i + ε ≈ 75° > β*. These are good for power but bad for thermal and for missions that *need* eclipse, such as PULSE-A's night-time optical passes.
4. **Dawn–dusk SSOs have an eclipse season** of about 3 months around one solstice. Using a single "SSO β" is wrong.
5. **SGP4 mean vs osculating elements.** A user who types "500 km circular" gets a mean altitude of 499.7–501.5 km after `sgp4init` [computed here]. That is negligible for eclipse, but the tool should state which kind of elements it uses.
6. **Eccentric orbits.** The closed form doesn't apply. Use numerical propagation.
7. **Atmosphere.** Real power loss starts slightly before geometric shadow because of atmospheric absorption and refraction. Neither tool includes it by default [unverified magnitude]. A future option could add an "effective Earth radius + X km" setting.

### A2. Ground-station passes and contact time

**Standard method**: propagate with SGP4 from a TLE or OMM. Convert TEME → ITRF/ECEF using GMST and, optionally, polar motion. Compute topocentric azimuth/elevation and range. Root-find AOS, LOS and maximum elevation crossings against an elevation mask. Skyfield's `find_events` does this; Gpredict (GPL-2) and satellite.js provide the pieces [9][10][54].

Key closed-form relations (SMAD-style; verify notation against the book):
- Slant range at elevation ε: `d = R · [ sqrt( ((R+h)/R)² − cos²ε ) − sin ε ]`.
  Check: h = 500 km, ε = 30° gives **909.6 km**, matching the "900 km at 30°" on the PULSE-A ground-station poster [43]. h = 400 km, ε = 10° gives **1440 km**, matching the AMSAT/IARU NEUTRON-1 budget [18].
- Nadir angle: `sin η = R cos ε / (R + h)`. Earth central angle: `λ = 90° − ε − η`.
- Maximum (overhead) pass duration ≈ `T · λ / 180°`. This ignores Earth rotation, so it is a lower bound for prograde orbits.

**Pass statistics over UChicago (41.79° N, 87.60° W), 7 days from 2026-12-21 [computed here, synthetic circular orbits, geometric elevation, no refraction]**

| Orbit | Mask 0° | Mask 10° | Mask 30° (optical) |
|---|---|---|---|
| 450 km, 51.6° | 7.0/day, mean 10.0 min, **~70 min/day** | 5.9/day, 5.9 min, ~35 min/day | 2.3/day, 2.7 min, ~6 min/day |
| 500 km, 51.6° | 7.3/day, 10.2 min, ~74 min/day | 6.1/day, 6.6 min, ~40 min/day | 2.3/day, 2.9 min, ~7 min/day |
| 550 km, 51.6° | 7.3/day, 11.1 min, ~81 min/day | 6.0/day, 7.2 min, ~43 min/day | 3.1/day, 2.9 min, ~9 min/day |
| 500 km, 45° | 6.1/day, 11.2 min, ~69 min/day | 5.1/day, 7.0 min, ~36 min/day | 4.0/day, 3.2 min, ~13 min/day |
| 500 km, 97.4° SSO | 5.4/day, 8.8 min, ~48 min/day | 3.4/day, 5.9 min, ~20 min/day | 1.6/day, 2.6 min, ~4 min/day |

Analytic overhead-pass maxima at 500 km are 11.6 min (0°), 7.4 min (10°) and 3.5 min (30°). Numerical maxima were 12.1, 7.7 and 3.5 min. The small excess is Earth rotation, so the analytic formula works as a sanity bound.

**Eclipse × visibility (PULSE-A-style optical windows)** [computed here]. Conditions: elevation > 30°, satellite in Earth shadow, ground-station Sun altitude < −12°. Period: 63 days (one β cycle) from 2026-12-21.
- 500 km, 51.6°: **70 windows (1.11/day), 209 min total (3.3 min/day)**. Of all passes above 30°, 62% are lost because the satellite is sunlit.
- 450 km, 45°: 130 windows (2.06/day), 5.5 min/day.

These are illustrative only: arbitrary RAAN, winter (long nights), no weather or cloud statistics.

**TLE accuracy and age**
- A rule of thumb for LEO: about 1 km at epoch, growing **1–3 km/day** [15][16]. Fitting high-precision orbits to TLE histories can do about 10× better [17].
- At 7.6 km/s, a 1–3 km along-track error is **0.15–0.4 s of AOS/LOS timing per day of TLE age**, plus cross-track error that changes maximum elevation. That is fine for contact-time *budgets* but matters for optical pointing. PULSE-A's ground station needs 1.4 mrad [39].
- Drag (solar activity) is the main driver. B* is frozen at epoch [16].
- **Proposed tool rule**: show TLE/OMM age and warn above 3 days (LEO). Mark predictions above 7–10 days as "budget-grade only". These thresholds are our proposal, based on the rules of thumb above [unverified as a standard].
- **Before launch** (PULSE-A's case), there is no TLE. Users enter elements, so the tool needs either (a) `sgp4init` from user elements, noting they are treated as SGP4 *mean* elements, or (b) a transparent Kepler + J2-secular propagator. For pass and eclipse *statistics* the two are equivalent. Option (b) is easier to explain.
- **Just after deployment**, the first TLEs for a CubeSat cluster are often ambiguous: objects get mis-identified for days to weeks. The tool should let users switch catalogue IDs easily [unverified as a general statistic; widely reported operational experience].

**Pass-prediction pitfalls**
- **Frames.** SGP4 outputs TEME. Treating it as J2000/GCRS shifts event times by seconds (our eclipse entry shifted 3–7 s).
- UT1−UTC (< 0.9 s) and polar motion (~10 m) are negligible for budgets, so EOP is not needed for v1.
- **Refraction.** Skyfield's default elevation is geometric. Refraction lifts objects near the horizon by about 0.5°, so 0°-mask AOS comes some seconds earlier [unverified magnitude]. Masks of 5° or more make this small.
- **Root-finding.** Coarse time steps can miss short, low passes. Use bracketing plus refinement (Skyfield does this).
- **satellite.js `dopplerFactor`** expects a "rotated-only" ECF velocity in 7.x. Passing the true ECF velocity introduces range-rate errors up to about 0.46 km/s [10].

**Validation references for passes**: Skyfield with python-sgp4, which passes Vallado's test suite to about 0.1 mm against the reference [11][12]. Gpredict for a GUI comparison. GMAT ContactLocator (Apache-2.0 [55]). Heavens-Above or N2YO for spot checks. STK only if a team has a licence.

### A3. Power and energy balance per orbit

**Standard method** (SMAD Ch. 11 / New SMAD power chapter; reproduced in secondary sources [30] and HawkLogic). Equation numbering differs between editions. **The formulas below are standard, but check the efficiency constants against the book before release [unverified edition-specific constants].**

1. Mode loads: `P_mode = Σ_components P_component,mode`. Orbit-average power: `OAP = Σ_modes P_mode · duty_mode`. PoliTo's tool takes exactly this mode-based approach [30].
2. Eclipse and daylight loads: P_e and P_d over T_e and T_d = T − T_e, taken from A1 using the **worst-case** eclipse.
3. **Required array output (end of life)**:
   `P_sa = ( P_e·T_e / X_e + P_d·T_d / X_d ) / T_d`
   with path efficiencies X_e ≈ 0.65 and X_d ≈ 0.85 (direct energy transfer), or X_e ≈ 0.60 and X_d ≈ 0.80 (peak-power tracking). These are the SMAD values quoted by HawkLogic.
4. **Array capability**: `P_BOL = P_cell_area · η · I_d · cos θ`, then `P_EOL = P_BOL · (1 − d)^years`.
   - Body-mounted CubeSat panels: use the **orbit-average projected area** for the attitude mode (sun-pointing, nadir, tumbling). This is the main CubeSat-specific step that SMAD's large-satellite examples skip.
   - PULSE-A notes that static 3U panels give < 10 W against about 12 W needed, which is why it uses deployables and pointing [36].
5. **Battery**: `C_r = P_e · T_e / (DoD · N · n)`, where N is the number of batteries and n the battery-to-load efficiency (~0.9).
   - The DoD limit is a cycle-life decision: about 5,500 cycles/year at 500 km.
   - CubeSat Li-ion practice is typically about 20–30% DoD for multi-year LEO missions [unverified; check against SMAD's DoD vs. cycle-life figure and the cell datasheet]. The NASA SST state-of-the-art report treats DoD as a key aging driver but gives no single target [51].
6. **Energy balance per orbit** (simulation view): integrate generation × efficiency − load over one orbit, with a battery state-of-charge model. Check that SoC_end ≥ SoC_start and SoC_min ≥ 1 − DoD_max. This is what users expect from a mode-by-mode tool.

**Worked example (hypothetical, for a test case)**. Setup: 500 km, β = 0 → T = 94.62 min, T_e = 35.75 min, T_d = 58.86 min; P_e = P_d = 6 W; PPT (X_e = 0.60, X_d = 0.80). Results:
- P_sa = (6·35.754/0.60 + 6·58.862/0.80) / 58.862 = **13.57 W**
- Eclipse energy = 6 W × 0.5959 h = 3.575 Wh
- Battery at DoD 30%, n = 0.9 → C_r = **13.2 Wh**

These can serve as an arithmetic golden test. The FireSat numbers from SMAD itself should be transcribed from the book: the facts can be used as test data, but the text cannot be copied.

**Power pitfalls**
- Using average eclipse instead of maximum.
- Forgetting the battery charge path efficiency (X_e).
- Putting margin on the array but not on loads, or on both twice.
- cos θ losses and temperature coefficients for body-mounted cells.
- Mixing BOL and EOL.
- Treating "peak" loads as average.
- For PULSE-A specifically, the high-power payload (EDFA, FSM, beacon) runs **in eclipse**, so the battery, not the array, carries the payload energy.

### A4. Link budget

**Standard method**: a chain of dB terms (ECSS-E-ST-50-05C is the ESA reference for budget cases [26]).
- `EIRP = P_tx(dBW) − L_line,tx + G_tx`
- `FSPL = 20·log10(4πd/λ) = 32.45 + 20·log10 f(MHz) + 20·log10 d(km)`
- `G/T = G_rx − L_line,rx − 10·log10(T_sys)`
- `C/N0 = EIRP − FSPL − L_atm − L_iono − L_rain − L_pol − L_point,tx − L_point,rx + G/T + 228.6` (Boltzmann constant k = −228.6 dBW/K/Hz)
- `Eb/N0 = C/N0 − 10·log10(R_b)`
- `Margin = Eb/N0 − (Eb/N0)_required − L_implementation`
- Pointing loss (SMAD approximation): `L_θ ≈ 12 · (e/θ_3dB)²` dB.
- Polarization loss between antennas with axial ratios r₁, r₂ and angle θ (as implemented by AMSAT/IARU) [18]:
  `PLF = 0.5 · (1 + ((1−r₁²)(1−r₂²)·cos 2θ + 4·r₁·r₂) / ((1+r₁²)(1+r₂²)))`
  Linear-to-circular mismatch is the familiar 3 dB, which PULSE-A carries explicitly [36].
- **Atmospheric, rain and scintillation losses**: ITU-R P.618 (Earth–space propagation), P.676 (gases), P.837/P.838 (rain), P.531 (ionosphere). The recommendations are free to download [20]. **ITU-Rpy** (MIT) implements them [21]. At VHF/UHF, use the AMSAT model's elevation lookup, taken from Ippolito: gases 1.1 dB at 10°, 0.4 dB at 30°, 0.3 dB at 45°; ionosphere about 0.4–0.8 dB at 435–438 MHz [18]. Rain matters only above about 5–10 GHz.

**Golden case: AMSAT/IARU Annotated Link Model v2.5.5, NEUTRON-1 (Hawaii Space Flight Lab, 2019-02-22) [18]**. This is Jan King's model [19], the same family of spreadsheet used in the UH CubeSat course labs [22].

| Downlink 435.30 MHz, 9600 bps GMSK, slant range 1440 km (10° mask) | Value |
|---|---|
| Tx power | 0.4 W = −3.7 dBW |
| Tx line loss / antenna gain | 0.7 dB / 2.2 dBi |
| **Spacecraft EIRP** | **−2.2 dBW** |
| Spacecraft pointing loss / polarization loss | 0.3 dB / 3.8 dB |
| **Path loss** | **148.4 dB** |
| Atmospheric / ionospheric / rain | 1.1 / 0.8 / 0.0 dB |
| Isotropic signal at ground | −156.6 dBW |
| Ground pointing loss / gain / line loss | 2.8 dB / 18.2 dBi / 2.8 dB |
| T_sys / **G/T** | 376 K / **−10.4 dB/K** |
| **C/N0** | **58.8 dBHz** |
| Data rate | 39.8 dBHz |
| **Eb/N0 / required (BER 1e-5) / margin** | **18.9 / 9.6 / 9.3 dB** |
| SNR method (B = 15 kHz) margin | 7.4 dB |
| Uplink 145.84 MHz, 100 W, 1200 bps AFSK: Eb/N0 / margin | 51.3 / 29.3 dB |

We checked this independently [computed here]:
- 32.45 + 20·log(435.3) + 20·log(1440) = **148.40 dB** ✓
- 18.2 − 2.8 − 10·log(376) = **−10.35 dB/K** ✓
- −156.6 − 2.8 − 10.4 + 228.6 = **58.8 dBHz** ✓

This becomes a test with ±0.1 dB tolerance for rounding. **Pitfalls it exposes**:
- Data rate vs symbol rate.
- The Eb/N0 method and the SNR-in-bandwidth method give different margins (9.3 vs 7.4 dB). The tool must say which one it uses.
- Ground pointing loss is applied after G/T.
- Implementation loss.
- Margin is computed at the *mask* elevation, the worst slant range.

**Margin thresholds for links**: GSFC-STD-1000 Rev I calls for **≥3 dB** for NSN direct-to-Earth nominal modes, relaxable to 1 dB in later phases if hardware underperforms. Non-NSN stations should use the same guideline [23]. The UH course uses a ≥5 dB requirement [22]. ESA requires nominal, adverse, favourable, mean−3σ and worst-RSS cases per ECSS-E-ST-50-05C [26].

**Optical links** (PULSE-A) need a different budget: transmit power, divergence-limited geometric loss, atmospheric transmission and turbulence, pointing jitter, and receiver sensitivity. That is a v2 feature. For v1 the tool should let teams enter an optical link as a "custom dB chain" so the requirement can still turn green or red.

### A5. Mass and power margin policies (actual numbers)

**ANSI/AIAA S-120A-2015 Mass Growth Allowance (MGA) by design maturity.** Values come from the standard's Table 1, as reproduced verbatim in NASA/TM-20220012395 Table 2.5 [24]. The standard itself is paywalled [25].

| Code | Maturity | Elec. 0–5 kg | Elec. 5–15 kg | Elec. >15 kg | Primary struct. | Secondary struct. | Mechanisms | Propulsion/fluid | Batteries | Wire harness | Solar array | ECLSS/crew | Thermal | Instrumentation |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| E1 | Estimated | 20–35 | 15–25 | 10–20 | 18–25 | 20–35 | 18–25 | 15–25 | 20–25 | 50–100 | 20–35 | 20–30 | 30–50 | 25–75 |
| E2 | Layout | 15–30 | 10–20 | 5–15 | 10–20 | 10–25 | 10–20 | 10–20 | 10–20 | 15–45 | 10–20 | 10–20 | 15–30 | 20–30 |
| C3 | Preliminary design | 5–20 | 3–15 | 3–12 | 4–15 | 8–15 | 5–15 | 5–15 | 5–15 | 10–25 | 5–15 | 5–15 | 8–15 | 10–25 |
| C4 | Released design | 5–10 | 2–10 | 2–10 | 2–6 | 3–8 | 3–4 | 2–7 | 3–7 | 3–10 | 3–5 | 3–8 | 3–8 | 3–5 |
| A5 | Existing hardware (catalog, other program) | 1–5 | 1–3 | 1–3 | 1–3 | 1–5 | 1–3 | 1–3 | 1–3 | 1–5 | 1–3 | 1–4 | 1–3 | 1–3 |
| A6 | Actual (measured flight HW) | 0 (use measurement uncertainty) | | | | | | | | | | | | |
| S7 | Customer-furnished / spec value | 0 (NTE value) | | | | | | | | | | | | |

The column assignment was read from flattened PDF text, so **check it against the TM's rendered table before shipping it as a default** [unverified column mapping].

Definitions [23][24]:
- Predicted = Basic + MGA.
- Mass margin = Allowable − Predicted.
- **Mass margin % = (Allowable − Predicted) / Basic.**
- MGA is applied bottom-up per line item, never top-down.

NASA Glenn's COMPASS team grades MGA + margin above 30% as green, 19–30% yellow, below 19% red at authorization to proceed [24].

**GSFC-STD-1000 Rev I (approved 2025-08-19), Table 1.06-1 [23]**

| Resource | Pre-A | A | B | C | D | E |
|---|---|---|---|---|---|---|
| Mass (milestone-based) | >15% before SRR | >15% at SRR | >10% at PDR | >5% at CDR, >2% at SIR | 0 | |
| Power (vs EOL capacity) | >25% | >20% | >15% | >10% | >5% | |
| RF link (NSN DTE / SN) | >3/>0 dB | >3/>0 dB | >3/>0 dB | >1/>0 dB | >1/>0 dB | |

Power margin % = (available − estimated) / available. At launch, 5% is required for critical, cruise and safing modes [23]. Note that Rev I mass margins sit **on top of** bottom-up MGA. That is a change from older revisions, which used a 30/25/20/15% total-margin table.

**ESA margin philosophy for science assessment studies (SRE-PA/2011.097, Issue 1 Rev 3, 2012-06-15) [26]**
- Equipment maturity mass margins: **≥5%** for off-the-shelf (ECSS category A/B), **≥10%** for off-the-shelf with minor modifications (C), **≥20%** for new or major redesign (D). Categories are defined in ECSS-E-ST-10-02C [29].
- **System mass margin: 20% of nominal dry mass**, kept visible and separate.
- Harness: at least 5% of dry mass.
- Power: the same 5/10/20% at equipment level plus **≥20% system power margin**, with arrays and batteries sized at EOL.
- Memory margin ≥50%; processor peak ≤50%.

**NASA Ames ARC-STD-8070.1 (2018-12-18) [27]** (margin % = (Allocation − CBE) / Allocation)
- Mass: **30% at SRR, 20% at PDR, 15% at CDR, 5% at SIR**
- Power: **30% / 20% / 15% / 10%**

**JPL Design Principles (D-17868)**: says its mass and power margins rest on historical growth data and should be held at the highest system level [28]. The specific percentages were **not verified** in this pass.

**Implications for the tool**
- Ship **named margin policies** (AIAA S-120A MGA table, GSFC Rev I, ESA SRE-PA, Ames, "simple CubeSat": E/C/A at 20/10/5% plus a system margin). Each policy has an explicit denominator.
- Let a team choose its policy and override per line item.
- Sum margins **linearly** (the AIAA practice). The PoliTo MATLAB tool combines component margins by **RSS** (`Δm_tot = sqrt(Σ Δm_i²)`) [30]. RSS gives a smaller, non-standard total. If we offer it at all, label it "statistical (RSS), not AIAA".

---

## B. Published budgets usable as validation datasets

| # | Source | What numbers it has | How to use it |
|---|---|---|---|
| 1 | **AMSAT/IARU Link Model v2.5.5, NEUTRON-1** (HSFL 2019) [18] | Complete uplink and downlink budgets: every dB term, G/T, Eb/N0, both margin methods, polarization-loss formula, Ippolito atmospheric table | Link-budget golden test (±0.1 dB) |
| 2 | **ESTCube-1** (Lätt et al., Proc. Estonian Acad. Sci. 2014) [31] | 1U mass budget: structure 287, EPS 291, CDHS 49, COM 75, payload 206, camera 30, ADCS 112 → **1050 g** (adds up exactly). Power budget: peak and mission-average mW per subsystem. ≥2.4 W BOL array; 15.5 Wh battery; UHF 437.505 MHz, 9600 baud | Mass roll-up and power-mode tests |
| 3 | **SE01 2U** (Nieto-Peroy & Emami, *Applied Sciences* 2019, CC BY) [32] | Mass budget totalling 1900 g against a 2000 g QB50 cap; power budget (about 2.6 W worst-case average generation; 7.4 V, 2600 mAh LiPo); UHF 435.8 MHz link budget table | Requirement test ("≤2000 g" green); link cross-check |
| 4 | **Rickman, TFAWS 2014** [1] | ISS 408 km / 51.6°: RAAN rate −4.98°/day; β and eclipse-fraction curves over a year | β/J2 golden test |
| 5 | **PoliTo thesis** (Hoxha 2023, "MATLAB tool for automated calculation of CubeSat budgets with margins", SPiN-1) [30] | Full equation set for mass, power (mode-based), link and data budgets with margins; altitude sweep 400–600 km | Like-for-like comparison against a peer tool; shows the RSS-vs-linear margin difference |
| 6 | **MinXSS (as quoted in SJSU Hernandez 2015)** [33] | 450×600 km, 50°: period 95.1 min, eclipse 34.9 min, OAP 12.5 W (3U) | Sanity check (secondary quote, so cross-check against MinXSS papers) |
| 7 | **OreSat CSLI application 2016 (public)** [34] | System power budget appendix; LGR (UHF) and S-band (DxWiFi) link budgets | Additional link and power cases (old, from 2016) |
| 8 | **ODU SeaLion 3U thesis** [35] | EPS design, mission power budget, UHF link budget | Additional 3U case (PDF not retrieved in this pass) |
| 9 | **Vallado et al. AIAA 2006-6753** [12] | SGP4 verification TLEs and expected state vectors | Propagator conformance (mm-level) |
| 10 | **UH "A Guide to CubeSat Mission and Bus Design" (OER)** [22] | Artemis CubeSat kit power, mass, link and data budget labs | Relevant because PULSE-A's EPS is adapted from Artemis/PyCubed [36] |
| 11 | **PULSE-A public papers** [36][37][43] | See section C | Real-world case once the team shares its spreadsheets |

Gap: we found **no single open paper** that publishes a complete, mutually consistent set (mass + modes + eclipse + link + data) for one CubeSat. We should build our own canonical "reference CubeSat" fixture by combining items 1, 2 and 4, plus PULSE-A, and publish it as an open dataset. That would be a useful contribution in its own right.

---

## C. PULSE-A (University of Chicago)

| Item | Public information | Source |
|---|---|---|
| Name | **P**olarization-mod**U**lated **L**aser **S**atellite **E**xperiment | [36][37] |
| Organisation | UChicago Space Program, CubeSat Division. Undergraduate-led, about 53 students in 2024; the largest student engineering project on campus. Faculty: Prof. Tian Zhong (PME); mentor Michael Lembeck (StarSense Innovations) | [41][42][37] |
| Mission | Space-to-ground optical downlink at **1–10 Mbps** using circular polarization shift keying (CPolSK). Precursor to **PULSE-Q** (QKD), which passed MCR in Winter 2026 and is now in Phase A | [37][42] |
| Size and mass | **3U** (340×119×119 mm envelope), **~3.8 kg** with payload vs a 4.8 kg maximum; payload terminal < 1.5U | [36] |
| Launch | NASA CSLI Batch 15 (selected March 2024). Press in 2024 said "late summer 2026". The SmallSat 2025 paper says **March 2027**, "no later than 2028". CDR was moved from Fall 2025 (poster) to **Fall 2026** (SmallSat 2026 abstract), so launch in 2027 or later looks likely [inference] | [41][37][43][40] |
| Orbit | "Similar path to the ISS". Planning figures vary: 45–50°, 450–550 km [37]; thermal model at 51.64°, 450 km, RAAN 247° [36]; 400–500 km, ~90 min [40]. Final orbit depends on the CSLI ride | [36][37][40][43] |
| Payload | 1550 nm transmit laser; two orthogonally polarized seeds modulated at 1–10 MHz; EDFA amplified to **250 mW** (230 mW also quoted); quarter-wave plate; 638 nm downlink beacon; 1064 nm ground beacon; quad photodiode + fine steering mirror; coupled pointing error < 1 mrad | [37][38] |
| Ops concept | Optical passes **in eclipse**, above **30° elevation**; ADCS < 1° (3σ) during shaded passes | [36][37] |
| Bus | CubeSpace ADCS (3 reaction wheels, 3 magnetorquers, star tracker, sun sensors); 2× BeagleBone Black (OBC + payload controller with FPGA); dual CAN plus Ethernet; MSP430 watchdog; Spacemanic Celeste GNSS | [36] |
| Power | **3 × 3U panels**, each with 6 ISISPACE GaAs triple-junction cells, **6.9 W max per panel** (~20.7 W total); **~12 W required generation**; static 3U config < 10 W. Battery: **6 × Samsung 35E 18650, 2s3p, 7.2 V**. From the cell datasheet's 3.5 Ah nominal that is about **75.6 Wh nominal** [derived, unverified against the team]. LTM8062 charger; LT8610 regulators (2 × 5 V, one dedicated to the EDFA; 1 × 3.3 V) | [36] |
| RF | **UHF 435 MHz** nitinol half-wave dipole; Spacemanic **Murgas** UHF/VHF transceiver; AX.25 carrying CSP. Ground station RHCP vs spacecraft linear, so a **3 dB polarization loss** is budgeted. RF ground station covers the amateur band 435–438 MHz | [36][37] |
| Ground segment | RF ground station **on the UChicago campus**. Optical ground station uses a **Celestron CPC1100 (11″ SCT)**, needs **1.4 mrad** pointing, and is being proven by TLE-based ISS tracking. Optical ground station coordinates not published | [37][39][43] |
| Cost | About $250k development, about $550k including launch; $170k raised as of mid-2025 | [37] |
| Papers | arXiv 2506.20014 (bus / ConOps, SmallSat 2025); arXiv 2507.05684 (mission overview, SSC25-RAVII-03); SmallSat 2025 posters on the optical terminal (SSC25-P1-04) and ground station (SSC25-P1-39); SmallSat 2026 thermal-control poster; CCRF 2025 ground-station poster | [36]–[40][43] |

**Not public**: the full mass budget, mode-by-mode power budget, battery DoD, UHF link budget numbers (radio power, data rate), optical link budget, data budget, and the final orbit.

**What PULSE-A can validate**
1. **Geometry consistency.** The poster's "500 km → ~900 km at 30°" matches our slant-range formula (909.6 km) [43]. This is a trivial but credible "matches the team's own numbers" check.
2. **Eclipse.** 400–550 km, 45–51.6° gives a maximum eclipse of about 35.6–36.1 min, with ~17–20 no-eclipse days per year at 51.6° [computed here]. That matters for an *eclipse-only* payload.
3. **Optical windows (eclipse × >30° × dark ground station)**: about 1–2 per day, ~3–6 min/day before weather [computed here]. At 10 Mbps a 3-min window is about 1.8 Gbit. This is the kind of mission-specific number a spreadsheet does badly, and a good demo.
4. **UHF contact**: about 6 passes/day above 10°, ~35–43 min/day [computed here]. A link budget can use the AMSAT template with a 3 dB polarization loss.
5. **Power**: 12 W required vs 20.7 W of panel capability. Battery DoD for an eclipse payload: even 20 W for a full 36-min eclipse is about 12 Wh, roughly 16% of the derived 75.6 Wh before efficiencies. Generation looks like the binding constraint, as the team itself says [36].
6. **Requirement demo**: "Total mass shall not exceed 4.8 kg" (green at 3.8 kg); "Optical pass elevation ≥ 30°"; "UHF link margin ≥ 3 dB at 10°".

**Ask the team for**: their budget spreadsheets (mass, power by mode, link, data), their orbit assumptions, the Murgas data rate and transmit power, the EDFA's electrical draw, and any STK/GMAT outputs. Those become the "real-world golden dataset". With permission, publish a redacted version.

---

## D. Data sources

| Source | Access | Formats | Limits and terms | Browser/CORS | Cost |
|---|---|---|---|---|---|
| **CelesTrak GP** | No account | `gp.php?CATNR=…&FORMAT=` TLE/3LE/2LE, OMM XML/KVN, **JSON**, **CSV** (CSV is the default since 2026-05-09) [45] | Data updates every 2 h. Download **once per update**, enforced with HTTP 403 since 2026-03-26 for large groups. Stop on any non-200; wait 15 min on 500/503; repeat offenders get firewalled. Organisations behind one IP should run a caching proxy. gzip/brotli requested. Policy updated 2026-11-16 [44] | **`Access-Control-Allow-Origin: *`** returned for GP JSON and EOP on 2026-12-21 [tested here]. Not promised in the policy, so plan a fallback | Free |
| **CelesTrak SpaceData** | No account | EOP (daily), space weather (3-hourly), SATCAT [44][50] | Same policy | ACAO `*` (EOP tested) | Free |
| **Space-Track.org** | **Personal account required**, one per person or entity, valid email [46][47] | GP/OMM in JSON/XML/CSV/KVN; TLE format can't go above 99,999 [46] | < 30 requests/min and < 300/h; GP at most **once per hour**, at a random minute; no splitting across accounts. **Blanket approval to redistribute "basic SSA data" (TLE/OMM, SATCAT, decay) with citation**; other data needs approval [46]. The user agreement forbids transferring other data without approval [47] | Credentials can't go in a public browser app, so use a server-side job for any team that wants it | Free |
| **TLE → OMM transition** | — | 5-digit catalogue numbers **ran out on 2026-07-11**; new objects (≥100000) have **no TLE** at CelesTrak [45]. Space-Track's Alpha-5 extends legacy TLEs to 339,999 [46]. satellite.js 7.2 has `json2satrec` (OMM) and `alpha5ToNumber` [10] | — | — | — |
| **SatNOGS DB** | Open API; some endpoints (telemetry) reportedly need a token [unverified] [49] | Satellites, transmitters (frequencies, modes), and TLE endpoints | Data are **CC BY-SA 4.0** [48]: attribution and share-alike apply to derived *data* (code licence unaffected if kept separate) | **No ACAO header** returned [tested here], so bundle a snapshot or proxy it | Free |
| **Sun ephemeris** | — | USNO approximate formula (about 1′ within two centuries of 2000) [13]; Astronomy Engine (MIT, JS, ±1′ vs NOVAS) [14]; JPL DE421/DE440 for validation only | — | Pure computation | Free |
| **EOP (UT1−UTC, polar motion)** | CelesTrak / IERS | Text and CSV | Daily | ACAO `*` | Free. **Not needed for v1**: < 0.9 s of UT1−UTC is about 0.4 km at the equator, below TLE error |
| **ITU-R recommendations** | Free download [20] | PDF plus digital maps | ITU terms; use ITU-Rpy (MIT) for code [21] | Serve via our backend or precompute | Free |

**Terms that matter for an open-source browser app**
- Prefer **CelesTrak OMM JSON/CSV** as the primary feed. Never request TLE format for new satellites.
- Cache per catalogue number for at least 2 h, both client-side and in a tiny shared cache. Honour 403/404/5xx exactly as the policy says. Send gzip/brotli `Accept-Encoding`.
- Individual users' browsers fetching one or two CubeSats every few hours is well within policy. A popular hosted instance should front CelesTrak with a cache, as the policy asks [44].
- Space-Track should be an optional server-side integration. If we redistribute TLE/OMM, **cite Space-Track/USSPACECOM** as the blanket approval requires [46].
- SatNOGS transmitter data: show attribution and keep it as a separately licensed data file (CC BY-SA).
- None of these sources costs money. JPL ephemerides are public domain (US Government) and needed only in the test harness.

---

## E. Proposed validation plan

### E1. Test pyramid

1. **Unit tests (thousands, run on every commit, in milliseconds)**
   - Closed-form functions (β*, f_e, T, RAAN rate, slant range, FSPL, dB sums, MGA lookup) against the golden tables in A1/A2/A4/A5. Tolerance 1e-9 relative, or ±0.1 dB where the source rounds.
   - **Property tests**:
     - f_e ∈ [0, 0.5); f_e decreases with |β|; f_e = 0 ⇔ |β| ≥ β*
     - Mass roll-up equals the sum of leaves for any tree; is invariant to re-parenting; uses decimal arithmetic with no float drift in displayed totals
     - Energy per orbit is conserved (generation − load − ΔSoC = losses)
     - Link: doubling distance adds 6.02 dB
   - Units: dimensional-analysis tests (kg vs g, W vs mW, dB vs linear).
2. **Golden-dataset tests (dozens, every commit, seconds)**
   - Vallado SGP4 verification set: ≤1 m position, ≤1 mm/s velocity [12]. python-sgp4 and satellite.js both report mm-level agreement [11][10].
   - NEUTRON-1 link budget (±0.1 dB) [18]; ESTCube-1 mass roll-up (exact) [31]; Rickman RAAN rate (±0.02°/day) [1]; SMAD/hypothetical power example (±0.01 W).
   - Each fixture is a JSON/YAML file containing inputs, expected outputs, tolerance, **source citation**, and **model assumptions**.
3. **Cross-tool regression (nightly CI)**. A Python harness (Skyfield + python-sgp4 + DE421, optionally GMAT scripts) generates reference fixtures for about 20 orbits: LEO 350–700 km; i = 0°, 45°, 51.6°, 97–98° SSO at several LTANs; near-zero and near-β* β; one eccentric case. The browser engine (headless) must match:
   - **Eclipse entry/exit**: ≤1 s at the same shadow model (cylindrical, conical umbra, penumbra, spherical or oblate); our experiment shows ≤1 s is achievable.
   - **Eclipse duration**: ≤2 s per event; eclipse fraction ±0.001 over one day.
   - **Pass AOS/LOS**: ≤1 s; max elevation ±0.05°; **pass count over 7 days: exact**; daily contact time ±0.5%.
   - **β angle**: ±0.05°.
   - **Analytic vs numerical cylindrical eclipse** (same β and altitude): ≤2 s, run as a self-consistency check.
4. **External spot checks (per release, partly manual)**:
   - Gpredict and Heavens-Above pass times for the ISS and a CubeSat: expect ±2–5 s because GMST and frame implementations differ.
   - If any partner has STK, an STK eclipse report with matched settings: target ±2 s.
   - PULSE-A team spreadsheets: should reproduce their numbers exactly where the formulas agree, and explain each difference where they don't.
5. **Mutation and canary tests**: inject known bugs, such as the satellite.js 1.1° Sun error [10], a degree/radian swap, or a TEME/GCRS mix-up. Confirm the suite catches each one. This proves the tests actually test something.

### E2. Model-matched tolerance summary

| Quantity | Target vs reference (same model) | Expected spread across models | Physical uncertainty |
|---|---|---|---|
| Eclipse duration (LEO) | ≤2 s | ±10–20 s (penumbra, oblateness) | TLE error is about 0.1–0.4 s/day of age in timing |
| Eclipse fraction | ±0.001 | ±0.005 | — |
| Pass AOS/LOS | ≤1 s | ±2–5 s (frames, refraction) | Grows with TLE age |
| Max elevation | ±0.05° | — | — |
| Link margin | ±0.1 dB | Method dependent (Eb/N0 vs SNR: ~2 dB in NEUTRON-1) | Several dB (antenna patterns, pointing) |
| Mass roll-up | exact | Policy dependent (linear vs RSS) | — |

### E3. Showing provenance and confidence in the UI

- **Every computed number carries a "how was this computed" chip.** Example: "Eclipse 35.6 min: SGP4 (satellite.js 7.2.0) + conical umbra, spherical Earth, Sun via Astronomy Engine; OMM epoch 2026-12-20 14:03Z (1.2 d old)." One click shows the formula and inputs.
- **Input freshness badges**: TLE/OMM age green < 3 d, amber 3–7 d, red > 7 d (LEO). Data source with attribution (CelesTrak / Space-Track / SatNOGS).
- **Model spread band**: show "35.6 min (35.4–35.9 depending on shadow model)" so a mismatch with STK doesn't read as an error. Offer an "STK-compatible settings" preset.
- **Mission envelope, not a point**: eclipse fraction min/mean/max over the mission, with the β-history chart. Power sizing uses the worst case automatically, and the label says so.
- **Validation badge**: a "Verified against: Vallado SGP4 set · Skyfield cross-check · AMSAT NEUTRON-1 · …" page generated from CI on every release. Each figure links to its fixture. Publish the test report as part of the docs.
- **Margin policy visible** on every budget: "AIAA S-120A MGA + GSFC Rev I milestone margin (denominator: basic mass)".
- **Export reproducibility**: PDF and XLSX exports embed engine version, library versions, data timestamps and model settings, so a design review can reproduce the number months later.

### E4. Process

- Double-precision only. Keep a single time-scale module (UTC/TT/UT1) and a single frame-conversion module, both with tests.
- Pin numerical library versions. Upgrades must pass the full golden suite, which catches regressions like the satellite.js fixes listed in [10].
- Keep an independent second implementation (the Python harness) for the core orbit maths. "Two implementations agree" is the strongest practical evidence for a volunteer project.
- Release notes must list any change of more than 0.1 s or 0.01 dB in a golden output.

---

## Sources

[1] S. L. Rickman, "Introduction to On-Orbit Thermal Environments," NASA TFAWS 2014. https://tfaws.nasa.gov/wp-content/uploads/On-Orbit_Thermal_Environments_TFAWS_2014.pdf
[2] HawkLogic, Eclipse & Beta Angle Calculator (secondary). https://hawklogicsystems.com/tools/eclipse-beta-timeline
[3] W. J. Larson & J. R. Wertz, *Space Mission Analysis and Design*, 3rd ed. (1999); J. R. Wertz, D. F. Everett, J. J. Puschell, *Space Mission Engineering: The New SMAD* (Microcosm, 2011). Paywalled books, not consulted directly; formulas confirmed via [1][2][30].
[4] NASA TP-3547, "Method for the Calculation of Spacecraft Umbra and Penumbra Shadow Terminator Points" (1995). https://ntrs.nasa.gov/citations/19950023025
[5] AGI STK Help, Satellites – Lighting (eclipse bodies, sampling, ellipsoid). https://help.agi.com/stk/Content/stk/vehSat_eclipseBodiesTab.htm
[6] AGI STK Help, Eclipse Summary data provider. https://help.agi.com/stk/Subsystems/dataProviders/Content/html/dataProviders/Eclipse_Summary.htm
[7] GMAT documentation, EclipseLocator and the "Finding Eclipses and Station Contacts" tutorial. https://documentation.help/GMAT/EclipseLocator.html ; https://documentation.help/gmat/Tut_EventLocation.html
[8] V. K. Srivastava et al., "Spherical and oblate Earth conical shadow models for LEO satellites…," *Aerospace Science and Technology* (2014). https://www.sciencedirect.com/science/article/abs/pii/S1270963814000212
[9] Skyfield documentation, Earth Satellites. https://rhodesmill.org/skyfield/earth-satellites.html
[10] satellite.js CHANGELOG (v7.0.0–7.2.0, 2026), MIT. https://github.com/shashwatak/satellite-js/blob/master/CHANGELOG.md
[11] python-sgp4 (B. Rhodes), MIT. https://pypi.org/project/sgp4/
[12] D. Vallado et al., "Revisiting Spacetrack Report #3," AIAA 2006-6753 (with verification data). https://celestrak.org/publications/AIAA/2006-6753/
[13] US Naval Observatory, "Computing Approximate Solar Coordinates." https://aa.usno.navy.mil/faq/sun_approx
[14] Astronomy Engine (D. Cross), MIT. https://github.com/cosinekitty/astronomy
[15] D. Estévez, "A brief study of TLE variation" (2017). https://destevez.net/2017/11/a-brief-study-of-tle-variation/
[16] "Improved Orbital Propagator Integrated with SGP4 and Machine Learning," SmallSat Conf. https://digitalcommons.usu.edu/cgi/viewcontent.cgi?article=5067&context=smallsat
[17] C. Levit & W. Marshall, "Improved orbit predictions using two-line elements," arXiv:1002.2277. https://arxiv.org/pdf/1002.2277
[18] J. A. King et al., AMSAT/IARU Annotated Link Model System v2.5.5 (NEUTRON-1, HSFL, 2019). https://community.libre.space/uploads/short-url/zC5qvNdR3BAPOp7jXcLL5Hww06.pdf
[19] IARU/AMSAT-UK, "The Jan King Link Budget Spread Sheets." https://iaru.amsat-uk.org/spreadsheet.htm
[20] ITU-R Recommendation P.618 (and P.676, P.837, P.838, P.531). https://www.itu.int/rec/R-REC-P.618/en
[21] ITU-Rpy, MIT. https://github.com/inigodelportillo/ITU-Rpy
[22] *A Guide to CubeSat Mission and Bus Design* (Univ. of Hawaiʻi OER), Communications software lab. https://pressbooks-dev.oer.hawaii.edu/epet302/chapter/software-lab-for-communications/
[23] NASA GSFC-STD-1000 Rev I, "Rules for the Design, Development, Verification, and Operation of Flight Systems," approved 2025-08-19, Rule 1.06 / Table 1.06-1. https://standards.nasa.gov/system/files/tmp/GSFC-STD-1000RevI_Approved_0.pdf
[24] S. Oleson & E. Turnbull, NASA/TM-20220012395 (COMPASS), Table 2.5 reproducing AIAA S-120A-2015 MGA guidelines. https://ntrs.nasa.gov/citations/20220012395
[25] ANSI/AIAA S-120A-2015, Mass Properties Control for Space Systems (preview). https://webstore.ansi.org/preview-pages/AIAA/preview_ANSI+AIAA+S-120A-2015.pdf
[26] ESA SRE-PA & D-TEC, "Margin philosophy for science assessment studies," SRE-PA/2011.097, Issue 1 Rev 3 (2012). https://sci.esa.int/documents/34375/36249/1567260131067-Margin_philosophy_for_science_assessment_studies_1.3.pdf
[27] NASA Ames ARC-STD-8070.1, "Space Flight System Design and Environmental Test" (2018). https://www.nasa.gov/wp-content/uploads/2017/03/std8070.1.pdf
[28] JPL D-17868, "Design, Verification/Validation and Operations Principles for Flight Systems" (via Everyspec). https://everyspec.com/NASA/NASA-JPL/JPL-D-17868_6362/
[29] ECSS-E-ST-10-02C Rev.1, Verification (product categories A–D). https://ecss.nl/wp-content/uploads/2018/02/ECSS-E-ST-10-02C-Rev.1(1February2018).pdf
[30] E. Hoxha, "Development of a MATLAB tool for Automated Calculation of CubeSat Budgets with Margins," Politecnico di Torino MSc thesis (2023). https://webthesis.biblio.polito.it/27925/1/tesi.pdf
[31] S. Lätt et al., "ESTCube-1 nanosatellite for electric solar wind sail in-orbit technology demonstration," Proc. Estonian Acad. Sci. 63(2S), 2014. https://kirj.ee/public/proceedings_pdf/2014/issue_2S/Proc-2014-2S-200-209.pdf
[32] C. Nieto-Peroy & M. R. Emami, "CubeSat Mission: From Design to Operation," *Applied Sciences* 9(15):3110 (2019). https://www.mdpi.com/2076-3417/9/15/3110
[33] D. Hernandez, "Cubesat Power System Design for High Precision, Solar Observation," SJSU (2015). https://www.sjsu.edu/ae/docs/project-thesis/Daniel.Hernandez%20S15.pdf
[34] OreSat, NASA CSLI application (2016, public). http://oresat.github.io/mission/oresat-2016-csli-application-r6-PUBLIC.pdf
[35] "Design and Analysis of Electrical Power and Communication Systems for 3U SeaLion CubeSat Mission," ODU thesis. https://digitalcommons.odu.edu/cgi/viewcontent.cgi?article=1238&context=ece_etds
[36] PULSE-A team, "Development of an Open-Source Spacecraft Bus for the PULSE-A CubeSat" / Concept of Operations, arXiv:2506.20014. https://arxiv.org/abs/2506.20014
[37] L. Hanssler et al., "PULSE-A Mission Overview: Optical Communications for Undergraduate Students," arXiv:2507.05684 (SSC25-RAVII-03). https://arxiv.org/abs/2507.05684
[38] S. Mansilla et al., "Development of a Compact Optical Communications Terminal for the PULSE-A CubeSat," SmallSat 2025 (SSC25-P1-04). https://digitalcommons.usu.edu/smallsat/2025/all2025/56/
[39] J. I. Prieto Asbun et al., "Development of a Polarization-Based Optical Communications Ground Station for the PULSE-A CubeSat," SmallSat 2025 (SSC25-P1-39). https://digitalcommons.usu.edu/smallsat/2025/all2025/57/
[40] Z. Ebel et al., "PULSE-A Thermal Control," SmallSat 2026. https://digitalcommons.usu.edu/smallsat/2026/all2026/143/
[41] UChicago PME, "NASA to launch UChicago undergraduates' satellite" (2024-05-13). https://pme.uchicago.edu/news/nasa-launch-uchicago-undergraduates-satellite
[42] UChicago Space Program, CubeSat Division. https://www.uchicagospaceprogram.org/cubesat
[43] J. I. Prieto Asbun et al., "PULSE-A: Polarization-Based Optical Communications Ground Station Design," CCRF Research Symposium poster (2025). https://static1.squarespace.com/static/67b54406217b3e3092682674/t/69c9f3d254617268daa5e66e/1774842837584/Optical+Ground+Station+Poster+-+CCRF+Research+Symposium+2025.pdf
[44] CelesTrak, Usage Policy (updated 2026-11-16). https://celestrak.org/usage-policy.php
[45] CelesTrak, "A New Way to Obtain GP Data" (formats, 5-digit exhaustion 2026-07-11). https://celestrak.org/NORAD/documentation/gp-data-formats.php
[46] Space-Track.org, Documentation (API throttling, redistribution of basic SSA data, Alpha-5). https://www.space-track.org/documentation
[47] Space-Track.org, account creation / user agreement. https://www.space-track.org/auth/createAccount
[48] SatNOGS DB, About (CC BY-SA 4.0). https://db.satnogs.org/about/
[49] SatNOGS DB API documentation. https://docs.satnogs.org/projects/satnogs-db/en/stable/api.html
[50] CelesTrak SpaceData (EOP, space weather). https://celestrak.org/SpaceData/
[51] NASA, Small Spacecraft Technology State of the Art – Power. https://www.nasa.gov/smallsat-institute/sst-soa/power-subsystems/
[52] "leo_eclipse" (GitHub; GMAT R2025a comparison; secondary). https://github.com/Giugiolo0/leo_eclipse
[53] "A General Event Location Algorithm…," AAS 11-527 (GMAT event location). https://ntrs.nasa.gov/api/citations/20110015236/downloads/20110015236.pdf
[54] Gpredict, GPL-2.0. https://github.com/csete/gpredict
[55] Orekit (Apache-2.0) https://github.com/CS-SI/Orekit ; NASA GMAT (Apache-2.0) https://github.com/nasa/GMAT
[56] hapsira (MIT; last push 2024-05) https://github.com/pleiszenburg/hapsira

Licences in [10][11][14][21][54][55][56] were read from the GitHub API / npm registry on 2026-12-21: satellite.js MIT (npm 7.2.0); Skyfield MIT; python-sgp4 MIT; Orekit Apache-2.0; GMAT Apache-2.0; ITU-Rpy MIT; Astronomy Engine MIT; hapsira MIT; Gpredict **GPL-2.0** (fine to use as an external comparison tool, but don't copy its code).
