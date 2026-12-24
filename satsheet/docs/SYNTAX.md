# Satsheet formula & reference syntax (contract)

Every user-entered number is an **expression string** evaluated by `src/engine`.

## Literals with units
`0.31 kg` · `310 g` · `2.5 W` · `450 mW` · `9600 bit/s` · `9.6 kbit/s` · `1.2 Mbit/s` · `8 GB` · `30 %` · `1361 W/m^2` · `35.7 min` · `500 km` · `3 dB` · `0.6` (dimensionless)

- Whitespace between number and unit is optional (`2.5W` ok).
- Units are case-sensitive (`mW` milliwatt, `MW` megawatt). Prefixes below 1 are rejected for data units, so `10 mbps` is an error (write `Mbps`), not 0.01 bit/s. SI prefixes: p n u µ m c k M G T.
- Supported units (minimum): mass `kg g mg t lb oz`; length `m km cm mm`; time `s ms min h d yr`;
  power `W mW kW`; energy `J kJ Wh mWh kWh`; data `bit b B kbit Mbit Gbit kB MB GB TB` (B = 8 bit, decimal prefixes);
  data rate `bit/s bps kbps Mbps` and any data/time combination (`kbit/s`); area `m^2 cm^2`; volume `m^3 L U`
  (`U` = CubeSat unit, 1 U = 10 cm × 10 cm × 11.35 cm); angle `deg rad` (dimensionless); frequency `Hz kHz MHz GHz`;
  temperature `K`; current `A mA`; voltage `V`; charge `Ah mAh`; dimensionless `%` (=0.01) `ppm` `dB` (dB is a dimensionless *label*;
  use `undb()`/`db()` to convert).
- Compound units: `W/m^2`, `kg*m^2`, `bit/s`, `J/kg`.
- `^` binds to the unit even with spaces: `2 m ^ 2` and `2 m^2` both mean 2 m². To square a whole quantity use parentheses: `(2 m)^2` = 4 m².

## Operators and functions
`+ - * / ^` and parentheses. Adding incompatible dimensions is an **error** (e.g. `1 kg + 1 W`).

Functions: `min(a,b,…)`, `max(…)`, `sum(…)`, `abs(x)`, `sqrt(x)`, `round(x, digits?)`, `ceil(x)`, `floor(x)`,
`sin cos tan asin acos atan` (radians or deg-unit input), `exp ln log10`, `if(cond, a, b)` where cond uses `< <= > >= == !=`,
`db(x)` = 10·log10(x) for a dimensionless ratio, `undb(x)` = 10^(x/10), `to(x, "unit")` returns x (display hint only).

## References
References are dotted identifiers resolved against the project:

| Reference | Meaning |
|---|---|
| `max_mass` | Project parameter with slug `max_mass` |
| `battery_pack.mass` | Component total mass, CBE (current best estimate) incl. quantity & children |
| `battery_pack.mass.cbe` | same as above |
| `battery_pack.mass.mev` | Total with equipment margins (maximum expected value) |
| `battery_pack.mass.own` | Own value for ONE unit (before quantity, excluding children) |
| `battery_pack.mass.margin` | Effective margin as a dimensionless fraction (0.1 = 10 %) |
| `obc.power.nominal` | Mode-dependent property in mode `nominal` (CBE total) |
| `obc.power.nominal.mev` | … with margin |
| `spacecraft.mass.mev` | The root component's slug works like any other (root slug defaults to `spacecraft`) |
| `system.mass` / `system.mass.mev` / `system.mass.total` | Root CBE / root MEV / MEV incl. system margin |
| `system.power.<mode>` / `system.power.<mode>.mev` / `.total` | Root power in a mode (CBE / MEV / incl. system margin) |
| `orbit.period` `orbit.altitude` `orbit.inclination` `orbit.eclipse_fraction_max` `orbit.eclipse_fraction_mean` `orbit.eclipse_fraction_min` `orbit.eclipse_duration_max` `orbit.beta_max` `orbit.contact_per_day` `orbit.passes_per_day` `orbit.max_gap` | From OrbitSummary (with units: min→s, km→m, deg, fraction dimensionless) |
| `power.avg_load` `power.avg_generation` `power.margin` (fraction) `power.dod` (fraction) `power.energy_balance` (J per orbit) `power.sunlit_generation` `power.required_generation` `power.battery_capacity` | Scenario power budget |
| `power.<mode>.load` `power.<mode>.margin` `power.<mode>.dod` | Per-mode continuous analysis |
| `data.generated_per_day` (bit) `data.capacity_per_day` (bit) `data.margin` (fraction) `data.downlink_rate` | Data budget |
| `sim.min_soc` `sim.max_dod` `sim.end_soc` `sim.peak_storage_fraction` (fractions) `sim.recovers` (1/0) `sim.unmet_load` (J) `sim.time_below_dod_limit` `sim.longest_below_full` `sim.data_latency_median` `sim.data_latency_max` `sim.max_eclipse` (s) `sim.peak_storage` `sim.data_lost` `sim.delivered_per_day` (bit) | Mission simulation over the analysis window, reference case (battery full at the start, no failures). See `docs/SIMULATION.md`. An error, never a pass, when orbit results are missing, when nothing was downlinked (latency), or when no onboard storage is set (`data_lost`, `peak_storage_fraction`) |
| `link.<slug>.margin` (dB) `link.<slug>.ebn0` `link.<slug>.eirp` `link.<slug>.slant_range` (m) | Link results |
| `link.<slug>.pfd_margin` (dB) | Downlinks only: smallest margin between the power flux density at the ground and the limits that apply (ITU RR Table 21-4, plus 47 CFR 25.208 for US licensing). Needs the radio service and emission bandwidth from the Licensing & debris page; positive = under the limit |
| `orbit.disposal_time` (s) `orbit.time_in_orbit` (s) | End of mission, or deployment, to re-entry at the selected solar activity. `disposal_time` is an upper bound (drag-only lifetime) until the mission length and altitude control are entered |
| `orbit.casualty_risk` `orbit.collision_risk` (dimensionless) | Re-entry casualty expectation (DAS result if entered, else calculated from the surviving objects), and the DAS large-object collision probability |
| `payload.gsd` `payload.swath` (m) | Imaging payload, nadir, mean altitude. `payload.gsd_low` `payload.swath_low`: at the lowest operable altitude |
| `payload.gsd_along` `payload.gsd_across` `payload.swath_off_nadir` `payload.slant_range` (m) | At the off-nadir angle set on the page |
| `payload.fov` (deg) `payload.f_number` `payload.q` `payload.diffraction` (m) | Optics. `q` and `diffraction` are for the band with the longest wavelength |
| `payload.line_rate` `payload.line_rate_low` (Hz) `payload.max_integration_time` (s) `payload.smear` `payload.smear_low` (pixels) | Timing |
| `payload.raw_rate` `payload.rate` (bit/s) `payload.imaging_time_per_day` (s) `payload.area_per_day` (m^2) `payload.data_per_day` (bit) | Data; `rate` is after compression |
| `payload.snr` `payload.net` (W, read as W/sr) `payload.nesr` (W/m^3, per sr) | Worst band. Defined only when every band has its inputs |
| `cg.offset_x` `cg.offset_y` `cg.offset_z` (m) `cg.offset` (m, distance) `cg.mass_without_position` (fraction) | Centre of gravity from the geometric centre, stowed (launch) layout |
| `inertia.xx` `.yy` `.zz` `.xy` `.xz` `.yz` `.min` `.max` (kg·m²) | Inertia about the CG along spacecraft axes; products use the tensor sign (−∫xy dm); `min`/`max` are principal moments |
| `cg.deployed_offset_x` … `inertia.deployed_max` | The same with deployed positions; equal to stowed when nothing deploys |
| `adcs.torque_gravity_gradient` `adcs.torque_aero` `adcs.torque_solar` `adcs.torque_magnetic` `adcs.torque_total` (N·m) | Worst-case disturbance torques |
| `adcs.wheel_momentum_required` (N·m·s) `adcs.wheel_torque_required` (N·m) `adcs.slew_torque` `adcs.slew_momentum` `adcs.torquer_dipole_required` (A·m²) | Sizing per spacecraft axis, margin factor included |
| `adcs.wheel_momentum_margin` `adcs.wheel_torque_margin` `adcs.torquer_dipole_margin` (fraction) | Installed hardware against required; 0 = just enough |
| `adcs.desaturation_time` `adcs.detumble_time` (s) | Estimates, good to about a factor of two |
| `adcs.pointing_error` (rad) `adcs.pointing_margin` (fraction) `adcs.ground_error` (m) | Pointing budget at the chosen confidence |

Mass properties and pointing: a reference whose inputs are missing is an **error that names the missing input**, so a
requirement that uses it never passes. `cg.*` needs a position for every component with mass (`cg.mass_without_position`
always works), `inertia.*` also needs sizes. Masses are CBE unless the Mass & pointing page selects margined masses.
`cg`, `inertia` and `adcs` are **not** reserved: with a component called `adcs`, `adcs.mass` is still that component's mass,
and only the result names above mean the pointing results. Positions and sizes are formulas too and may use parameters.

A `payload.*` value whose inputs are missing is an **error** that names the missing input, so a requirement on it never passes.
`payload` is not reserved: if a component has the slug `payload`, then `payload.mass`, `payload.power.<mode>` and its other
properties still mean that component, and the names above mean the imager. A custom property on that component with one of the
names above takes precedence.

Licensing & debris references raise an error while an input is missing or no limit is encoded, so a requirement that uses them shows
"error" and never "pass". Example: `link.sband_downlink.pfd_margin >= 3 dB`, `orbit.disposal_time <= 5 yr`, `orbit.casualty_risk <= 0.0001`.

Reserved first segments: `system orbit power data link thermal lifetime deltav sim`. Component and parameter slugs share one namespace and may not use reserved words.

## Evaluation order
Parameters, component values and power/data config may reference each other freely as long as there is **no cycle**.
Cycles are reported as errors naming the cycle path (`a → b → a`). Requirement checks are evaluated last.
Orbit and link results are external inputs (computed before the engine runs).

## Requirement text
`{{expr}}` inside requirement text renders the live formatted value, e.g.
"The spacecraft mass shall not exceed {{max_mass}} (currently {{system.mass.total}})."
