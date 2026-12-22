# Satsheet — 7-minute demo script (for space startups)

Live app: https://armaanmalhotra.github.io/satsheet/ — nothing to install, nothing leaves the browser.

**Opening line:** "Every small-sat team runs its design out of a stack of linked spreadsheets, or pays about $1k per seat per year for Valispace. Satsheet does the core of that for free: one live model where mass, power, data, link, thermal and orbit budgets update together and the requirements check themselves."

| # | Do this | Say this |
|---|---|---|
| 1 | **Overview** (opens on the 3U demo) | "This is a whole spacecraft: 25 components, 15 requirements, an orbit, two radio links. Every number on this page is live." |
| 2 | **Product tree** → click the battery's mass cell → type `2 kg` → Enter | "Watch the total, the margin bar and SYS-001. It just went red, and the status bar says it recomputed in a few milliseconds. ⌘Z puts it back." |
| 3 | Same screen: type a formula, e.g. `2 * obc.mass`; then type `1 kg + 1 W` | "Cells take formulas with units and autocomplete. Add kilograms to watts and it refuses. That's the class of spreadsheet error that bites teams at CDR." |
| 4 | **Modes & power** | "Modes are tied to the orbit: the payload runs only in eclipse, downlink only during ground passes. You get energy balance per orbit, battery depth of discharge and the required array size (SMAD method)." |
| 5 | **Orbit** → change altitude 500 → 400 km | "SGP4 propagation: eclipse, beta angle over the year, passes over our station. The power budget on the previous page just updated by itself. You can also paste a TLE or fetch one from CelesTrak." |
| 6 | **Catalogue** → swap the UHF radio | "Before you commit a component swap, it shows the impact: mass, power, which requirements change." |
| 7 | **Baselines** → Freeze "PDR" → change something → Compare | "Freeze a baseline at each review and get a design-change report of what moved since PDR and what it broke." |
| 8 | **Trade studies** → battery capacity 10–60 Wh → Optimise | "It sweeps the design and finds the smallest battery that meets every requirement." |
| 9 | **Validation** | "This is why you can trust it. Each formula is checked against published references: NASA TFAWS, the AMSAT/IARU link model, ESTCube-1's published budget, Vallado. The orbit engine agrees with an independent Python/Skyfield implementation to fractions of a second." |
| 10 | **Export** → PDF | "A versioned, CDR-ready review pack: requirements compliance matrix, every budget, orbit and passes, link budgets, assumptions, verification appendix. Plus a full Excel workbook." |

**Close:** "It's open source (Apache-2.0), free, and runs offline. Your data stays on your machine. Bring your current spreadsheet: the Import page reads Excel."

## Likely questions

- **"How accurate is the orbit?"** SGP4 plus a spherical Earth and an analytic Sun. It agrees with Skyfield to under 0.1 s typically (0.5 s worst case) on eclipse and pass times. Against STK, expect 5–15 s differences unless STK uses the same shadow model, because of Earth oblateness, atmosphere and refraction. The Orbit page states the model it used.
- **"Thermal?"** Single-node, orbit-average hot and cold cases with heater sizing, which is right for early-phase sizing. It doesn't replace Thermal Desktop.
- **"Collaboration?"** Today: save the project file to Git or a shared drive. Hosted multi-user editing is next on the roadmap.
- **"ITAR?"** Nothing is uploaded anywhere. The app is static files, so a team can also self-host it on an internal network.
