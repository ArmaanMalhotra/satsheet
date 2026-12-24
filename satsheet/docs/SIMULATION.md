# Mission simulation

Code: `src/sim/`. The per-orbit budgets average over one orbit. This steps battery energy and onboard storage through
every eclipse and ground pass that the orbit module finds in the analysis window (default 7 days).

## Inputs
Nothing is entered twice. Loads (with margins), array output, efficiencies, battery, data rates, downlink rate and
storage come from the evaluated power and data budgets (`inputs.ts`). Event times come from `OrbitResults`
(`timeline.ts`). Only stations with "use for data" count.

## Which mode runs when (`schedule.ts`)
Highest priority first:
1. the safe-mode what-if
2. `contact` modes, from the start of each pass
3. `fraction` / `minutesPerOrbit` modes with `duty.duringTargets`, during every target access
4. `eclipse` and `sunlit` modes, for their share of each arc
5. `fraction` and `minutesPerOrbit` modes, for the same share of every sunlit and every eclipse arc (as the budget does)
6. `remainder` modes; without one, leftover time has zero load, as in the budget

Project order decides within a level. A mode takes the earliest free time in its arc. Sunlit work therefore falls right
after eclipse exit, when the battery is lowest. Time that does not fit is reported.

## Battery
`batteryRateW()` in `engine/power.ts`, shared with the one-orbit profile. Energy is counted as what the loads can get
back out, so full = capacity × battery efficiency.
- eclipse: the battery supplies the load `P`
- sunlight: surplus `S = Psa − P/Xd`; charging at `S·Xe` if positive, discharging at `−S·Xd` if negative

The per-orbit budget charges all sunlit load at `Xd`. When the sunlit load exceeds the array, the simulation also counts
the battery round trip, so it is slightly stricter.

If the battery is empty, the missing energy is counted as unmet and the downlink stops. Capture is still counted.

## Data
First in, first out. The downlink runs at rate × usable contact fraction over the whole pass, so daily capacity equals the
data budget. When storage is full, new data is lost. Storage starts empty. Data age is weighted by volume. The worst age
includes data still on board at the end, but not data that was lost, so check `sim.data_lost` as well.

## Integration
All rates are constant between events, so the state is piecewise linear. The integrator jumps from event to event,
including battery full/empty and storage full/empty. There is no time step.

"Recovers" means the battery is full at some point in the last day, or its last-day peak is not below its first-day peak.

## What-ifs
Starting charge, array loss, every Nth pass missed (N, 2N, …), a station out of service (any pass that overlaps the
outage is lost) and time in one mode. The transmitter still runs on missed passes. What-ifs are not saved and do not
affect `sim.*` references.

`phases.ts` repeats the run for 12 starting positions along the orbit, because the release position is unknown.

## Checks
- hand-worked orbit, and balance of energy and data to 1e-9 on 300 random missions (`sim.test.ts`)
- same averages and depth of discharge as the per-orbit budget for a steady orbit
- independent 1-second stepper
- Basilisk, 7 days, demo projects (run separately; not part of the test suite):

| Deepest discharge | Per-orbit budget | Simulation | Basilisk |
|---|---|---|---|
| Demo 3U | 17.57 % | 17.90 % | 18.37 % |
| Demo 6U | 15.19 % | 22.47 % | 22.39 % |
| ESTCube-1 | 2.91 % | 1.65 % | 1.65 % |

ESTCube-1's budget uses the worst eclipse season of the year; the window does not.

3U: the Basilisk scenario adds the transmitter on top of the payload. Here a pass in eclipse replaces payload time.

## Not modelled
Attitude-dependent or partial (penumbra) array output, temperature, charge-current limits, battery ageing, load shedding,
data priorities, link rate changing during a pass, several stations receiving at once.
