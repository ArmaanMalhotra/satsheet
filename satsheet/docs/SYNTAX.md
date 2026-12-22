# Satsheet formula & reference syntax (contract)

Every user-entered number is an **expression string** evaluated by `src/engine`.

## Literals with units
`0.31 kg` · `310 g` · `2.5 W` · `450 mW` · `9600 bit/s` · `9.6 kbit/s` · `1.2 Mbit/s` · `8 GB` · `30 %` · `1361 W/m^2` · `35.7 min` · `500 km` · `3 dB` · `0.6` (dimensionless)

- Whitespace between number and unit is optional (`2.5W` ok).
- Units are case-sensitive (`mW` milliwatt, `MW` megawatt). SI prefixes: p n u µ m c k M G T.
- Supported units (minimum): mass `kg g mg t lb`; length `m km cm mm`; time `s ms min h d yr`;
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
| `link.<slug>.margin` (dB) `link.<slug>.ebn0` `link.<slug>.eirp` `link.<slug>.slant_range` (m) | Link results |

Reserved first segments: `system orbit power data link`. Component and parameter slugs share one namespace and may not use reserved words.

## Evaluation order
Parameters, component values and power/data config may reference each other freely as long as there is **no cycle**.
Cycles are reported as errors naming the cycle path (`a → b → a`). Requirement checks are evaluated last.
Orbit and link results are external inputs (computed before the engine runs).

## Requirement text
`{{expr}}` inside requirement text renders the live formatted value, e.g.
"The spacecraft mass shall not exceed {{max_mass}} (currently {{system.mass.total}})."
