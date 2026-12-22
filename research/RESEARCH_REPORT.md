# Research report: an open-source, browser-based alternative to Valispace for small space teams

*Research date: 21 December 2026. Prepared with AI research agents. Every claim below is cited, either to a primary source or to one of the detailed sub-reports in this folder, which carry the full source lists (about 400 numbered sources in total). Claims we could not confirm are marked **(unverified)**. Nothing here is legal advice.*

**Working name in this document: "the tool".** We cannot call it Valispace, and the name is your decision (§9, §13).

## How this folder is organised

| File | Covers |
|---|---|
| **RESEARCH_REPORT.md** (this file) | Synthesis: TL;DR, one section per question, v1 scope, timeline, your decisions |
| [01_valispace_product_and_internals.md](01_valispace_product_and_internals.md) | Q1 and Q2: Valispace product, history, pricing, users, reviews, tech stack, API, proposed data model |
| [03_current_tools_landscape.md](03_current_tools_landscape.md) | Q3: spreadsheets, MATLAB/STK/GMAT, PoliTo, GREATCUBE+, OCDT/COMET, VirSat, Capella, SysON, commercial rivals |
| [04_existing_open_source_attempts.md](04_existing_open_source_attempts.md) | Q4: about 50 candidate projects, licences, fork-or-build |
| [05_building_blocks_and_licences.md](05_building_blocks_and_licences.md) | Q5: about 80 libraries with exact licences, copyleft red flags, shortlist |
| [06_maths_validation_and_data_sources.md](06_maths_validation_and_data_sources.md) | Q6 (maths), Q8 (data): formulas, golden test cases, margin standards, PULSE-A facts, CelesTrak/Space-Track, validation plan |
| [06_repro_scripts/](06_repro_scripts/) | Python scripts that produced the eclipse and pass numbers in 06 (research checks, not app code) |
| [07_stack_architecture_hosting.md](07_stack_architecture_hosting.md) | Q6 (stack), Q8 (accounts, costs): architecture, hosting prices, vibecoding guardrails |
| [09_legal_naming_licence_export_control.md](09_legal_naming_licence_export_control.md) | Q9: trademark, name candidates, licence, ITAR/EAR, sanctions, Space-Track terms, UChicago IP |

---

## TL;DR

1. **The gap is real and widening.** Altium bought Valispace in December 2023 for about US$20M, and Renesas bought Altium in August 2024 [01 §1.7]. Valispace now lives inside Altium as the "Requirements Portal", an electronics/PCB requirements tool. Its budgets, modes and scripting documentation sit under "Legacy". It costs about **$995–999 per user per year** and has **no free or student tier on the public pages** [01 §1.5]. STK's free tier is also gone, and STK Cloud was shut down on 31 Dec 2025 [03 §2].
2. **Nobody has built what you describe.** No free, open-source, browser-based tool combines all five pieces: a product tree with live roll-ups and margins; operating modes with power per mode; orbit-derived eclipse and pass numbers that feed the budgets; a link budget; and requirements that turn green or red on their own [03 §12; 04 §1]. The open tools that exist are desktop software (Capella, DLR Virtual Satellite), AGPL-licensed servers (ESA's COMET, ISAE's Nanospace), or diagramming tools (SysON). The 2025–26 wave of AI-built CubeSat calculators are all single-user toys with 0–1 stars, and the most ambitious one has been deleted [04 §4.8].
3. **Build new. Don't fork.** Nothing is both suitable and permissively licensed [04 §6]. Borrow *ideas*: Valispace's public concepts, ESA's ECSS-E-TM-10-25 data model, Care Weather's Oneil language, and the AMSAT link-budget layout.
4. **The maths is well understood. Trust comes from validation, not cleverness.** The textbook eclipse formula matched a full numerical simulation **to within about 1 second per orbit** when given the same inputs [06 §A1.3]. Wrong eclipse numbers come from wrong *inputs* (beta angle drift, average instead of worst case) or library bugs. The main JavaScript orbit library, satellite.js, had a Sun-position bug of up to 1.1° until July 2026 (which we confirmed in its release notes). The defence is a published validation suite: golden test cases from textbooks and published CubeSats, plus an independent Python cross-check in CI.
5. **Recommended stack:** strict TypeScript, React + Vite, a pure-TypeScript calculation engine, satellite.js for orbits, and math.js for formulas with units. **Version 1 has no server and no logins.** Projects save in the browser and as a JSON file the team keeps in Git. That makes v1 roughly free to host and leaves no database to secure, which is the most common way vibecoded apps get hacked. It also answers export control, because the data never leaves the team. Hosted multi-user editing (Supabase) comes in v1.5 [07].
6. **Cost:** about **$1/month** for v1 (a domain), and about **$25–75/month** once a hosted multi-user version serves real teams. Your Claude subscription ($20–100/month) will be the biggest cost [07 §2.4].
7. **Legal:**
   - **Licence:** Apache-2.0 with a DCO sign-off (a one-line statement on each code contribution) and no CLA (a contract handing contributors' rights to you).
   - **Name:** never "Vali-" or "-space". "An open-source alternative to Valispace" is fine in description text.
   - **Export control:** code published openly is **not subject to the EAR** (15 CFR 734.3(b)(3), 734.7). Textbook engineering maths isn't ITAR technical data (22 CFR 120.33(b)). The real risk is users uploading controlled designs, which the local-only design handles.
   - **University IP:** get the Polsky Center's written position on UChicago's IP policy *before* the first public release, and build on personal accounts and hardware [09].
8. **Timeline:** a credible v1 (tree, modes, orbit, link, requirements, export, validation report) in about **5–6 months part-time**, at roughly 10–15 hours a week, with a usable demo for PULSE-A at about **2 months**. The biggest bottleneck isn't coding. It is **having a domain expert check the maths**, because AI-written tests tend to confirm AI-written bugs.
9. **Timing for PULSE-A:** PULSE-A's design is largely set: CDR was planned for Fall 2026 and launch for March 2027 or later [06 §C]. So use PULSE-A as **the validation dataset and the operations-planning user**: passes, eclipse windows, data and power in orbit. **PULSE-Q**, their next mission, has just entered Phase A and is the ideal *design-phase* user [06 §C].

---

## Q1. Valispace: what it is, who uses it, what happened

*(Full detail: [01 §Q1](01_valispace_product_and_internals.md))*

**What it does.** Valispace replaced a spacecraft team's "master spreadsheet" and its separate requirements document with one web database [01 §1.2]:

- **Product tree.** Components, later renamed "Blocks", form a tree: spacecraft → subsystems → units.
- **"Valis".** A Vali is a named value with a mandatory unit, an optional formula, ± margins in %, min/max limits and its own change history [01 §1.3].
- **Roll-ups.** A parent's total is `soc()` ("sum of children"), so changing the battery's mass changes the spacecraft total instantly.
- **Modes.** Mode-dependent values (power in safe, nominal, payload or downlink mode) are matrices over a list of modes, and parent modes map to child modes. Valispace has **no built-in mode durations, orbit-average energy or eclipse handling**. Teams had to model those themselves [01 §1.3]. This is our clearest chance to do better.
- **Requirements.** Requirements embed live Valis in their text. Automatic "Rules" (boolean comparisons) flip them to verified or not-verified as the design changes.
- **Analyses and scripting.** Analyses are live documents with budget tables. A scripting module runs Python or Octave in isolated containers.
- **Units.** Units come from the Python library Pint. Valispace does **not** convert dBW to watts, a known weakness for link budgets [01 §1.3].

**Pricing history** [01 §1.5]:

| Period | Price |
|---|---|
| Before Feb 2024 | €100 / €150 / €300 per user per month. Education flat fee **€1,000/yr** |
| Altium 365 (2024–25) | **$999 per user per year, minimum 3 users** |
| Since Oct 2025 | Bundled in **Altium Develop at $995/yr** |

There was **never a permanent free tier**, and Altium's free student programme doesn't list the Requirements Portal.

**Users.** Airbus, ESA, DLR, OHB, Momentus, ispace, GomSpace and others. Student teams include KTH MIST, Sherbrooke's QMSat, Manitoba's Iris and Sapienza's BOREALIS. We found **no evidence** for the Isar Aerospace or ICEYE claims that circulate [01 §1.6].

**Altium and Renesas** (from Altium's own filing) [01 §1.7]:

| Date | Event |
|---|---|
| 21 Dec 2023 | Altium acquires 100% of Valispace for **US$19.979M**: US$15.564M cash plus US$4.415M paid later on milestones |
| 27 Feb 2024 | Acquisition announced |
| 1 Aug 2024 | Renesas completes its ~A$9.1B purchase of Altium |
| Feb 2025 | Old Valispace deployments retired. Integrations (Excel, MATLAB, SolidWorks, Word) paused |
| Oct 2025 | Relaunched as "Requirements Portal" inside Altium Develop/Agile |
| Dec 2025 | Independent reviewer reports baselines and API missing |
| 6 Aug 2026 | API restored |
| 26 Nov 2026 | "Time Machine" (specification history) restored |
| 16 Nov 2026 | New projects enable only Requirements by default |

**What users say** (public review volume is tiny, which itself says something) [01 §1.8]:

- **Praised:** a live calculation engine where one change propagates everywhere, a single source of truth instead of spreadsheets, and good support.
- **Complaints:**
  - an old-fashioned, unintuitive UI that is hard to use without the documentation;
  - immature features and bugs;
  - **needs a constant internet connection**;
  - cost for student teams;
  - churn after the acquisition.

  KTH's student team said its main challenge was **team turnover every half-year**. That makes onboarding speed a key feature for us.

---

## Q2. How Valispace was built, and the data model we need

*(Full detail: [01 §Q2](01_valispace_product_and_internals.md))*

**Valispace's stack** (from job ads, their MIT-licensed Python client, and their open-source licence list) [01 §2.1]:

| Layer | Technology |
|---|---|
| Backend | Python/Django REST |
| Database | PostgreSQL |
| Units | Pint |
| Frontend | Angular |
| Login | OAuth2 |
| User scripts | Docker containers |
| Document export | Word templates |
| Deployment | One cloud deployment per customer; on-premises for Enterprise |

The public REST API exposes `valis/`, `components/`, `matrices/` and `requirements/`. Writable Vali fields include `formula`, `unit`, `margin_plus`, `margin_minus`, `minimum`, `maximum` and `parent` [01 §2.2].

**Our data model.** Copy the *concepts*, not the names or code [01 §2.4; 09 §1.3]. The entities:

1. **Project.** Settings: unit system, margin policy, mission phase.
2. **Component tree.** Parent, quantity (×N copies), owner, "include in budget" flag.
3. **Property types.** For example mass [kg] or power [W], each with its allowed dimension and how it aggregates (sum, max, RSS).
4. **Parameter.** The equivalent of a Vali:
   - an expression with units (a number or a formula);
   - a margin, either ±% or a maturity class;
   - limits and a mode-dependent flag;
   - a computed value with worst-case bounds.
5. **Mode.** Each mode has a **duty definition**: minutes per orbit, a fraction, "only in eclipse", "only during ground passes", or "remainder". *This is the improvement over Valispace.*
6. **Mode value.** A per-mode expression for a parameter.
7. **Orbit / scenario.** Elements, TLE or OMM; ground stations; analysis span. Results become **read-only parameters** such as `orbit.eclipse_fraction_max`, which budgets reference like any other value.
8. **Requirement.** ID, text with live references, rationale, status, parents/children, allocated components, verification methods.
9. **Check.** For example `$Spacecraft.dry_mass.worst_case <= 4 kg`, evaluated across all modes or specific ones. Status is pass, fail, warn (within X% of the limit) or error. It lives in the **same dependency graph** as everything else, so green/red always matches the numbers on screen.
10. **Change history and baselines.** An append-only log, plus named snapshots such as "PDR".

**How the engine works.** Every number is a node in a graph, and formulas create the edges between them. When an input changes, the engine recomputes only what sits downstream, in dependency order, which takes milliseconds for thousands of parameters.

- **Circular references** are refused with a clear message.
- **Units** are checked strictly: adding kg to W is an error. dB quantities get explicit handling.
- **Worst-case margins** propagate as intervals. Valispace's documented example (c = a − b gives worst cases 6.6 / 2.7) becomes one of our first test cases [01 §1.3].

---

## Q3. What small teams use today

*(Full detail: [03](03_current_tools_landscape.md))*

| Tool | What's good | What's bad for a small team |
|---|---|---|
| **Spreadsheets** (Excel/Sheets; Jan King's AMSAT/IARU link workbook; U. Hawaii "Artemis" power workbook; CubeSat Resources mass template) | Free, no install, everyone knows them, every formula visible, live co-editing in Sheets. Even ESA's design centre computes in Excel [03 §1, §5] | Copies drift. Units implicit. Margins stacked or hidden. **Orbit numbers pasted in from STK go stale.** Requirements in a separate document, never turn red. Audits find errors in most operational spreadsheets [03 §1.3] |
| **MATLAB / STK / GMAT / Python scripts** | Accurate orbit analysis | MATLAB costs money. **STK has no free tier any more** (free base version ended after v12.2; STK Cloud closed 31 Dec 2025). GMAT is free but a heavy desktop tool. Python needs a coder. Outputs get retyped into spreadsheets [03 §2] |
| **Politecnico di Torino** | Careful theses: "3SD" Excel tool (2023), a MATLAB budget tool with margins, a SysML model. Published SPEISAT mass table is good test data | Theses, not products. Nothing distributed [03 §3] |
| **GREATCUBE+** (FH Wiener Neustadt + TU Dresden) | MATLAB-based early-phase CubeSat sizing | No public download or licence [03 §4] |
| **ESA OCDT → CDP4-COMET** | Agency-grade concurrent design on the ECSS-E-TM-10-25 data model. ESA Academy uses it with student teams | **OCDT is dead** (website gone). COMET is active but **AGPL/LGPL**, needs a server plus Windows/Excel, and training [03 §5] |
| **DLR Virtual Satellite** | Real product-tree and parameter model | EPL-2.0 Eclipse **desktop** app. Last release Nov 2024 [03 §6] |
| **Capella** (Thales/Eclipse) | Solid architecture modelling (Arcadia method) | Desktop, steep learning curve. **Not a budget tool** [03 §7] |
| **SysON** (SysML v2) | Web-based, active | Diagramming, not budgets [03 §8] |
| **Commercial** | Space Mission Designer (free tier, browser) covers orbit, eclipse, passes, power and link | Closed source. **No product tree, mass roll-up or requirements** in its marketing. Flow Engineering is $150–300 per editor per month. Cameo, Sedaro and Istari are enterprise-priced [03 §9] |

**Gap we fill:** one live model instead of five disconnected files. Orbit-aware budgets that update themselves, automatic green/red requirements, zero install, permissive open source, fast onboarding, and published validation [03 §12].

---

## Q4. Who else has tried, and can we fork it?

*(Full detail: [04](04_existing_open_source_attempts.md))*

**No open-source Valispace equivalent exists.** We searched about 70 GitHub queries, Hacker News and the wider web [04 §2].

| Candidate | Licence | Status | Fork? |
|---|---|---|---|
| CDP4-COMET (Starion/RHEA) | **AGPL-3.0** apps / LGPL SDKs | Active, C#/Blazor | No: licence and shape. Borrow data-model ideas |
| DLR Virtual Satellite 4 | **EPL-2.0** | Desktop; last release Nov 2024 | No |
| CEDESK (Skoltech) | Apache-2.0 | Dormant since 2022; Java desktop | No |
| Nanospace (ISAE-SUPAERO) | **AGPL-3.0** | Code host offline | No. Contact the authors |
| SysON | **EPL-2.0** | Active; diagramming | No; maybe a future export target |
| Oneil (Care Weather) | MPL-2.0 | Active; Rust CLI | No. Borrow the idea of units plus min/max propagation |
| `spacelink` (Cascade) / `pylink` | MIT / BSD-3 | Link-budget maths | Use as test vectors |
| AI-built CubeSat calculators (2025–26) | Mostly MIT | 0–1 stars, single author; best one deleted | No. Use as cross-check cases |

**Recommendation:** build new under Apache-2.0 [04 §6]. The vanished "System Budget Studio" is a warning: vibecoded tools appear fast and disappear fast, and none has earned an engineering team's trust. Our edge has to be **validated maths and staying power**.

**Possible allies:**
- ISAE-SUPAERO (the Nanospace authors);
- Care Weather (Oneil);
- UTAT Space Systems in Toronto (a student team that built its own systems-engineering library);
- Cascade (`spacelink`);
- the Build-a-CubeSat / CubeSat Resources community [04 §6].

**Not checked:** Reddit was blocked for our tools. Spend 15 minutes searching r/cubesat and r/aerospace yourself.

---

## Q5. Building blocks to use, with licences

*(Full detail: [05](05_building_blocks_and_licences.md). Licences were read from each project's LICENSE file on 21 Dec 2026.)*

| Need | Use | Licence | Notes |
|---|---|---|---|
| Orbit propagation (SGP4, OMM), Sun position, shadow | **satellite.js ≥ 7.2.0** | MIT | Version 7.1.0 fixed a Sun-position error of up to 1.1°. **Pin the version and test it independently** |
| Formulas with units | **math.js** | Apache-2.0 | The one mature browser library that does both. Run it hardened in a Web Worker |
| Dependency graph / cycle detection | @dagrejs/graphlib or our own | MIT | |
| Ground-station passes | **Our own ~100–200 lines** on top of satellite.js | (ours) | No permissive JavaScript library offers one. Validate against Skyfield |
| Link budget | **Our own equations** | (ours) | Cross-check with `spacelink`, `pylink` and ITU-Rpy. ESA "OpenSatCom" is a **study, not software** |
| Requirements | **Our own object** | (ours) | No library links requirements to live values. StrictDoc (Apache-2.0) and `reqif` are only for later import/export |
| Product-tree grid | TanStack Table | MIT | AG Grid's tree features are paid |
| Charts | ECharts / uPlot | Apache-2.0 / MIT | |
| PDF | pdfmake (Typst later) | MIT (Apache-2.0) | |
| XLSX | SheetJS CE 0.20.x **from its own CDN**, or write-excel-file | Apache-2.0 / MIT | The npm `xlsx@0.18.5` has known security flaws |
| Backend (v1.5) | Supabase | Apache-2.0 | Free tier pauses after 1 week of inactivity |
| Live co-editing (later) | Yjs + Hocuspocus | MIT | |
| Validation oracles (CI only, never shipped) | Skyfield, python-sgp4, Orekit 14, Vallado SGP4 test set, ITU-Rpy, GMAT | MIT / Apache-2.0 | |

**Red flags (keep out of the shipped app):**

| Library | Problem |
|---|---|
| **HyperFormula** | **Proprietary since 4.0.0 (2 Dec 2026)**, which we confirmed from its LICENSE file. GPL-3.0 before that |
| **ootk / KeepTrack** | AGPL-3.0. These are the most complete JavaScript orbit toolkits |
| **Liveblocks** | AGPL server |
| **expr-eval** | Critical security flaw CVE-2025-13204, unmaintained |
| **pycraf** | GPL-3.0, plus non-commercial ITU data |
| **rmtoo** | GPL-3.0 |
| **Doorstop, Pyodide, OpenReq** | Weak copyleft (LGPL / MPL / EPL). Acceptable with care |
| **poliastro / hapsira** | Archived / dormant. Not GPL, just not maintained |

The hapsira and Orekit pieces you mentioned are better used offline as cross-checks than inside the app.

---

## Q6. How we'd build it, and how we prove the maths

*(Full detail: [07](07_stack_architecture_hosting.md) for the stack; [06](06_maths_validation_and_data_sources.md) for the maths)*

### Recommended stack [07 §1]

- **Language:** TypeScript (strict) everywhere. Types catch many AI slips, though not wrong physics; tests do that.
- **App:** **React + Vite**, a static single-page app, with shadcn/ui for the UI and TanStack Table for the tree. Not Next.js: it brings server concepts the AI often gets wrong.
- **Engine:** a **pure-TypeScript calculation engine** split into small packages: `units`, `engine`, `orbit`, `linkbudget`, `requirements`, `export`. It has no UI code, no clock, no randomness and no network, and the same code runs in the browser and in tests.
- **Orbit work** runs in a Web Worker so the screen never freezes.
- **Storage:**
  - **v1:** IndexedDB autosave plus a versioned `project.json` file teams can keep in Git.
  - **v1.5:** Supabase for hosted multi-user.
  - **Self-hosting:** serve the static app on an intranet. A Docker server edition comes later.
  - PocketBase was the simplest self-host server, but its GitHub repository was **archived on 26 Oct 2026** (we confirmed this), so it is plan B only.
- **Hosting:** Cloudflare, where static hosting is free and unlimited. Not Vercel Hobby, whose terms ban commercial use, and not Netlify Free, whose deploy credits run out fast [07 §2.1].
- **Repo:** one repository holding several packages (pnpm monorepo), tested with Vitest, fast-check (property tests) and Playwright (end-to-end), with CI on GitHub Actions (free for public repos).

```
 Browser (nothing to install)
  [ Screen: tree · modes · orbit · link · requirements ]
            │ ▲
            ▼ │
  [ Calculator engine (pure TypeScript, deterministic) ] ──► [ Requirement checks: green/red ]
       │            │                │                          [ Export: PDF / XLSX ]
    [units]   [orbit worker]   [link budget]
       │
  [ Browser autosave ] ◄──► project.json (saved to disk / team's Git)
                         ╎ v1.5 optional
                [ Supabase: login + database + realtime ]
 CI on every change: typecheck → tests → golden datasets → Python cross-check → deploy
```

### The maths and how we validate it [06]

**Key formulas.** All are SMAD-standard, with pitfalls documented in 06 §A:
- eclipse fraction from the beta angle, with a "no eclipse" threshold;
- J2 orbital-plane drift, which makes the beta angle change over the mission;
- slant range to a ground station;
- solar array and battery sizing;
- the link-budget chain: EIRP, path loss, G/T, C/N0, Eb/N0, margin.

**What our own checks found** [06 §A1, computed with the scripts in `06_repro_scripts/`]:
- The **analytic eclipse formula matches numerical SGP4 propagation to ≤1 s per orbit** when given the same beta angle and altitude.
- **Shadow model choice moves eclipse duration by ±10–20 s (~1%).** Penumbra adds about 5 s per side, and Earth's flattening removes up to about 12 s on polar orbits. The tool must **say which model it used**, and comparisons must match models. Otherwise a correct tool looks wrong next to STK.
- **No JPL ephemeris files are needed.** A simple Sun formula changed results by ≤1 s. **Mixing coordinate frames** (TEME vs GCRS) shifts eclipse start times by 5–7 s, which is a classic bug to test for.
- **Report min / mean / max eclipse over the mission**, not one number. An ISS-like orbit has about 17 days a year with no eclipse at all. A dawn–dusk sun-synchronous orbit has an eclipse "season" of about 3 months.

**Golden test cases ready to use** [06 §B]:

| Test case | Expected result |
|---|---|
| Eclipse table, e.g. 500 km, β = 0 | f_e = 0.37788, T_e = 35.754 min |
| ISS orbit-plane drift rate (Rickman, NASA TFAWS) | −4.98°/day |
| AMSAT/IARU NEUTRON-1 complete link budget (re-checked by hand) | 9.3 dB margin, ±0.1 dB |
| ESTCube-1 mass budget | Sums exactly to 1050 g |
| Valispace's documented margin example | 6.6 / 2.7 |
| A worked power example | Array 13.57 W, battery 13.2 Wh |
| Vallado's SGP4 verification set | mm-level agreement |

**Margin standards** [06 §A5]:
- The AIAA S-120A mass growth allowance table.
- NASA Goddard's GSFC-STD-1000 Rev I (Aug 2025): for example mass >10% at PDR and >5% at CDR, power >15% in Phase B, link ≥3 dB.
- ESA's 5/10/20% equipment margins plus a 20% system margin.
- NASA Ames: 30/20/15/5%.

These standards **divide by different things** (basic mass vs allocation vs available power), so the tool ships named policies and shows the formula.

**Validation plan** [06 §E; 07 §4]:

1. **Unit and property tests on every change.** Golden tables, plus invariants such as "total = sum of children for any tree" and "doubling distance adds 6.02 dB".
2. **Golden datasets.** Each fixture records its source citation, model assumptions and tolerance.
3. **Nightly cross-check against Python** (Skyfield, Orekit) for about 20 reference orbits, with these targets:
   - eclipse times within 1–2 s on the same shadow model;
   - pass start and end times within 1 s;
   - exact pass counts over 7 days;
   - link margins within 0.1 dB;
   - mass roll-ups exact.
4. **"Canary" tests** inject known bugs (the 1.1° Sun error, a degrees/radians swap, a frame mix-up) to prove the suite catches them.
5. **PULSE-A sign-off.** A PULSE-A engineer reproduces the team's own spreadsheet in the tool and signs off on every difference.
6. **A public `VALIDATION.md`**, generated on each release.

**In the app:**
- Every computed number has a "how was this computed" chip showing the model, library version and data age.
- TLE age badges.
- An "STK-compatible settings" preset.
- Exports embed the engine version and settings, so a review can reproduce any number.

**AI-specific guardrails** [07 §4]:
- **The AI may never change expected test values without your approval.** This goes in CLAUDE.md.
- Tests are written first, against cited references.
- The engine can't import UI or network code.
- **A named human reviewer must approve changes to the maths packages.**
- Dependabot, CodeQL and secret scanning are switched on.
- A CI check blocks GPL/AGPL dependencies.

---

## Q7. Features: version 1 vs later, and the bottlenecks

### Feature split

| Feature | v1 | v1.5 | Later |
|---|---|---|---|
| Product tree with quantities, copy/paste, drag-and-drop | ✅ | | |
| Parameters with units, formulas, live roll-ups (sum/max/RSS of children) | ✅ | | |
| Maturity margins with named policies (simple CubeSat 20/10/5% + system margin; AIAA; GSFC; ESA) and worst-case propagation | ✅ | | |
| Operating modes with duty definitions (minutes, %, in-eclipse, during passes, remainder); power per mode; orbit-average power; energy per orbit; battery depth of discharge | ✅ | | Battery state-of-charge simulation over a day |
| Data budget (generated vs downlinked per day) | ✅ (simple) | | |
| Orbit from Keplerian elements, TLE or **OMM** (required: new satellites have no TLE since 2026-07-11) | ✅ | | |
| Eclipse fraction min/mean/max over the mission; beta-angle chart; model shown | ✅ | | Oblate-Earth / STK-matching options |
| Ground-station passes, contact minutes per day, elevation mask; eclipse × visibility windows (PULSE-A's optical case) | ✅ | | 3D ground-track view |
| CelesTrak fetch by catalogue number, with caching | ✅ | | Space-Track (each deployer's own account) |
| RF link budget calculator, term by term (AMSAT layout); outputs are parameters | ✅ | | Optical link budget (PULSE-A payload); ITU rain/gas models |
| Requirements with live references, automatic checks (pass/warn/fail), parent/child links | ✅ | | Verification records and evidence, approvals |
| Export: XLSX (all budgets + requirements) and PDF design-review pack with version stamp | ✅ | | Word templates, ReqIF |
| Import from spreadsheet (CSV/XLSX product tree) | ✅ (basic) | Better mapping | Valispace export importer |
| Save/open project file; browser autosave; works offline | ✅ | | |
| Change history and named baselines (e.g. "PDR") with diff | Basic (file-based) | ✅ | |
| Validation report page and number provenance chips | ✅ | | |
| Templates (3U CubeSat starter, example from published data) | ✅ | | Component catalogue |
| Login, shared hosted projects, roles, realtime updates | | ✅ | |
| Simultaneous co-editing (Google-Docs style), comments | | | ✅ |
| Self-host Docker server edition | | | ✅ |
| Python/REST API, scripting | | | ✅ |
| Thermal, pointing and delta-v budgets; trade studies | | | ✅ |

### Bottlenecks, ranked

1. **Independent checking of the maths.** You can't personally verify an eclipse formula, and an AI checking its own work tends to confirm its own mistakes [07 §4.1]. *Fix:* recruit **one domain reviewer**, ideally a PULSE-A systems or power engineer, who approves every change to the maths packages, plus golden datasets and the Python cross-check.
2. **The formula, units and worst-case engine.** This is the hardest code in the project: units (including dB), circular-reference detection, interval worst-case propagation and mode handling. Everything depends on it, so it must be built first, small and heavily tested.
3. **Adoption and switching cost.** Teams live in spreadsheets, and members turn over every semester. If importing their spreadsheet and learning the tool takes more than an afternoon, they won't switch. *Fix:* spreadsheet import, a 3U template, and a 10-minute tutorial built with PULSE-A.
4. **Your own review capacity.** Without a technical co-maintainer, code quality drifts: duplicated formulas, tangled code [07 §4.1]. *Fix:* a programmer friend for about 2 hours a month at checkpoints, small changes, and strict CI.
5. **Orbit edge cases.** Pre-launch orbits defined by elements rather than a TLE; the OMM format; coordinate frames; old TLEs; shadow-model conventions. These are solvable with the validation plan, but easy to get subtly wrong.
6. **University IP clearance.** A Polsky answer could take weeks and could block public release. Start now.
7. **Multi-user security (v1.5).** Database permission mistakes are the top security failure in vibecoded apps. This is deferred deliberately, and it needs automated "can team B read team A's data?" tests and a human review.
8. **Polish of exports.** PDF layout always takes longer than expected. Not hard, just slow.

---

## Q8. Access, accounts, data sources and costs

*(Full detail: [07 §2–3](07_stack_architecture_hosting.md); [06 §D](06_maths_validation_and_data_sources.md))*

| Item | Needed | Cost | Notes |
|---|---|---|---|
| **Claude subscription** (Claude Code) | Day 1 | **Pro $20/mo; Max $100/mo** | The biggest line item. Use a **personal** subscription, not a university one (§9) |
| **GitHub** account, then a free organisation for the project | Day 1 | Free | Public repo means free CI. Turn on 2FA, Dependabot, secret scanning, branch protection |
| **Password manager** (e.g. Bitwarden) | Day 1 | Free | Never paste keys into chats or code |
| **Domain** (Cloudflare Registrar, sold at cost) | Before launch | ~$9–15/yr | Buy once the name is decided |
| **Cloudflare** (hosting, DNS, small CelesTrak cache) | First demo | Free | |
| **CelesTrak** | v1 | Free, **no account** | Allows direct browser access today (tested). Download each satellite at most once per 2-hour update. Use OMM JSON/CSV [06 §D] |
| **Space-Track.org** | Optional, later | Free | Personal account; **credentials can't be shared**; rate-limited. Basic TLE/OMM can be redistributed with citation. Not needed for v1 |
| **SatNOGS DB** (transmitter/station data) | Optional | Free | Data is CC BY-SA. No browser access, so bundle a snapshot |
| **Supabase** | v1.5 | Free, then **Pro $25/mo** | Free projects pause after a week of inactivity, which would hit over summer break |
| **Resend** (login emails) | v1.5 | Free to 3,000/mo | Supabase's built-in email sends only 2 per hour |
| **Sentry** (error tracking), **Umami** (privacy-friendly analytics) | Beta | Free / free for open source | |
| **Textbooks** | Helpful | ~$100 | *Space Mission Engineering: The New SMAD* for transcribing worked examples (facts only, not text). The AIAA S-120A standard is paywalled; NASA's TM reproduces its table |

**Monthly totals** [07 §2.4]:

| Stage | Cost |
|---|---|
| v1 | **About $1 + Claude** |
| 5-team hosted beta | **About $27 + Claude** |
| 50 teams | **About $30–75 + Claude** |

**Data facts that affect design:**
- 5-digit satellite catalogue numbers **ran out on 2026-07-11**, so new objects have no TLE (confirmed on CelesTrak's site). The app must read OMM.
- PULSE-A has no TLE before launch, so element entry is essential.

---

## Q9. Legal: name, licence, export control

*(Full detail: [09](09_legal_naming_licence_export_control.md). Not legal advice.)*

**Naming** [09 §1]:
- No US trademark filing for "Valispace" turned up, but treat it as protected anyway: unregistered and EU rights almost certainly exist.
- **Never** use "Valispace", "Vali", a "-space" name or their logo, colours, screenshots, docs or API naming.
- "An open-source alternative to Valispace" in descriptive text is fine, with a non-affiliation footer.
- Valispace's terms ban reverse engineering and treat its algorithms as trade secrets. That binds **anyone who has had an account**, so CONTRIBUTING.md needs a clean-room rule: build only from public information.
- **Names that passed quick checks:**
  - Clean on USPTO, GitHub, npm, .com/.org/.dev: **Tallysat**, **NominalSat**, **Systally**, Sattally.
  - Clean except the .com: Satsheet, Keelbook, Marginbook.

  These are knockout screens, not legal clearance.

**Licence** [09 §2]: **Apache-2.0** for code, **CC-BY-4.0** for docs, a **DCO** (sign-off line on each contribution) and **no CLA**.

- **Why Apache:** maximum adoption, an explicit patent grant, compatibility with every recommended library, and the same choice as NASA GMAT, Orekit, OpenMBEE, StrictDoc and F´.
- **AGPL** would stop closed hosted copies, but many startups and defence contractors ban it.
- **Why a DCO instead of a CLA:** OpenC3 COSMOS used its CLA to move from GPL → AGPL → a non-open-source licence in 2026 (we confirmed this in its LICENSE file). A DCO makes that impossible, which reassures contributors.
- What really stops a closed competitor is your **trademark**, the main hosted instance and community, and your development speed.

**Export control** [09 §3]:

- **The code:** openly published software is **not subject to the EAR** (15 CFR 734.3(b)(3), 734.7).
  - Standard HTTPS needs no encryption notification since the March 2021 rule.
  - Textbook engineering maths isn't ITAR technical data (22 CFR 120.33(b)).
  - **Develop in a public repo from day one**, and commit a dated note stating the tool is general-purpose.
  - **New today:** BIS published its **Combined Space Reform** interim final rule on **21 Dec 2026**, effective **1 June 2027**, which we confirmed in the Federal Register. It revises the spacecraft export categories (9x515). Pass prediction and eclipse fraction are classic published astrodynamics. **Avoid conjunction screening, manoeuvre planning or space-situational-awareness features** without a review.
- **User data is the real risk.** A startup with defence work could upload ITAR, CUI or 9E515 data. GitHub itself says it isn't built for ITAR data. The plan:
  - **(a)** the hosted version's terms forbid controlled data, with a banner;
  - **(b)** **local-only mode** (v1's default), where data never reaches us;
  - **(c)** self-hosting for regulated teams;
  - **(d)** a US hosting region and blocked sign-ups from comprehensively sanctioned regions.
- **University IP:** UChicago's Statute 18 claims "device-like software" made with "substantial aid" of University resources. Enrolment alone doesn't trigger it.
  - The Chicago Maroon (12 Oct 2026) reportedly quoted a law professor saying **University-provided Claude access could count as substantial aid**. We couldn't load the article to re-check it **(unverified)**, but the safe course is the same either way.
  - Use **personal** accounts and hardware, treat PULSE-A as a *user* rather than the owner, and **email Polsky (polskylicensing@uchicago.edu) for written confirmation before the first public release**.
  - Ask UChicago's Export Control Office (exportcontrol@uchicago.edu) before PULSE-A's real numbers go into a public example.

---

## 10. Recommended version 1 scope

**One sentence:** a zero-install web app in which a CubeSat team builds its product tree, sets margins and operating modes, enters an orbit and ground station, and gets live mass, power/energy, data and RF link budgets plus green/red requirements. It exports a design-review pack and publishes how every number was validated. Data stays on the team's machine.

**In v1:**
1. Product tree with parameters, units, formulas, roll-ups and maturity margins (named policies, worst-case propagation).
2. Operating modes with duty definitions, power per mode, orbit-average power, energy per orbit, battery depth of discharge, and a simple data budget.
3. Orbit from elements, TLE or OMM (or CelesTrak by catalogue number). Eclipse fraction min/mean/max over the mission with the model shown; beta-angle chart; ground-station passes and contact minutes per day; eclipse × visibility windows.
4. RF link budget calculator (AMSAT-style terms) whose results are parameters.
5. Requirements with live references and automatic checks.
6. XLSX and PDF export with version stamps. Basic CSV/XLSX import of a product tree.
7. Local-first storage (autosave plus a project file for Git) that works offline.
8. Validation report page; provenance chips; a 3U template; a 10-minute tutorial.

**Out of v1, on purpose:** logins and hosted sharing (v1.5); live co-editing; optical link budget; thermal and pointing budgets; scripting and API; ReqIF; Space-Track; 3D views.

**Definition of done for v1:** PULSE-A reproduces its own mass, power and UHF link spreadsheets in the tool, with every difference explained and signed off by a PULSE-A engineer. All golden tests and the Python cross-check pass in CI, and `VALIDATION.md` is published.

---

## 11. Realistic timeline (part-time vibecoding, ~10–15 h/week, starting January 2027)

| Phase | Weeks | Calendar (approx.) | Outcome |
|---|---|---|---|
| **0. Set-up and decisions** | 1–2 | Jan 2027 | Name, licence, accounts. Email Polsky and the Export Control Office. Ask PULSE-A for spreadsheets and a reviewer. Repo scaffold, CLAUDE.md, CI, first golden fixtures |
| **1. Engine core** | 3–8 | Jan–Feb | Units, formulas, dependency graph, roll-ups, margins, worst case; product-tree UI; save/open file. **First demo to PULSE-A at about week 8** (mass budget live) |
| **2. Modes and power** | 9–11 | Mar | Modes with duty definitions, power/energy balance, data budget |
| **3. Orbit** | 12–16 | Mar–Apr | Elements/TLE/OMM, eclipse min/mean/max, passes, eclipse × visibility, CelesTrak caching, Python cross-check in CI |
| **4. Requirements and link** | 17–19 | May | Requirement checks, RF link budget |
| **5. Export, import, polish** | 20–22 | May–Jun | XLSX/PDF, spreadsheet import, template, tutorial, provenance chips |
| **6. PULSE-A pilot and v1 release** | 23–26 | Jun 2027 | Reproduce PULSE-A's spreadsheets, fix differences, publish `VALIDATION.md`, tag v1.0 |
| **v1.5 hosted multi-user** | +8–12 | Autumn 2027 | Supabase login, shared projects, roles, access-control tests, security review |

**Caveats:**
- Expect roughly **1.5× slippage** for a first-time builder. The engine (phase 1) and orbit validation (phase 3) are where time goes.
- If you can only manage about 5 hours a week, double everything.
- With Claude Max and 20+ hours a week, v1 could land around April 2027.
- **University calendar risk:** PULSE-A members are busiest around launch prep (2027). Ask early for their spreadsheets and a reviewer.

---

## 12. What I recommend

1. **Go ahead. Build new, don't fork.** The market gap is real and Valispace's owner is moving away from space teams.
2. **Make trust the product.** Publish the validation suite, show the model behind every number, and never let the AI change a golden value on its own.
3. **v1 = local-first with no server.** It's the fastest, cheapest and safest choice, and it settles export control. Add hosted multi-user only after PULSE-A has used v1.
4. **Stack:** TypeScript + React/Vite + our own engine on math.js and satellite.js, a Python cross-check in CI, and Cloudflare hosting.
5. **Licence and contributions:** Apache-2.0 + DCO; a trademark policy; a clean-room rule.
6. **People before code:** secure (a) a PULSE-A engineer as maths reviewer and pilot user, (b) a programmer friend for checkpoint reviews, and (c) Polsky's written position. Do all three in January.
7. **Position PULSE-A correctly.** Use it as the validation dataset and the operations-phase user, and pitch **PULSE-Q (Phase A)** as the first team to design in the tool from the start.

---

## 13. Decisions only you can make

1. **Name.** Pick from Tallysat / NominalSat / Systally / Satsheet / Keelbook, or your own. Then re-check it by hand and buy the domain and GitHub org the same day.
2. **Licence philosophy.** Apache-2.0 (adoption-first, recommended) or AGPL-3.0 (stops closed hosted copies, costs adoption). And DCO (recommended) or a CLA (keeps your option to relicense later).
3. **Community project or future company?** This folder sits under "DoDStartup". If this might become a company (open-core, paid hosting, defence customers), decide now. It affects the licence, the CLA, who owns the trademark (you, an LLC, or a fiscal sponsor such as Open Source Collective), and the hosting terms.
4. **v1 without logins (recommended), or hosted multi-user from day one?** The second adds about 2–3 months and real security risk.
5. **Who checks the maths?** Name a person, ideally from PULSE-A, and ask them.
6. **PULSE-A's involvement.** Will they share their budget spreadsheets, and may a redacted version be published as an open validation dataset (after the Export Control Office says yes)?
7. **University IP route.** Confirm you'll use personal accounts and hardware only, and send the Polsky email. Also check whether you signed the September 2026 patent agreement that UChicago pushed to undergraduates by mistake.
8. **Budget and time.** Claude Pro ($20) or Max ($100), and the hours per week you can realistically commit. Together they set the timeline in §11.
9. **Default margin policy.** "Simple CubeSat" (20/10/5% + 20% system) or a NASA/ESA standard. Ask PULSE-A what their reviewers expect.
10. **Audience scope.** Actively court European teams (ESA Academy, PoliTo)? That brings GDPR obligations once there are hosted accounts.
11. **Link budget in v1?** Recommended yes for RF. The optical link (PULSE-A's payload) waits until later unless PULSE-A says it's essential.

---

## Key primary sources (full lists in each sub-report)

- Altium Half-Year Report, 31 Dec 2023 (Valispace acquisition note): https://cdn.files.altium.com/sites/default/files/2024-02/ALU%204D%20and%20HY_24.pdf
- Renesas completes Altium acquisition (1 Aug 2024): https://www.renesas.com/en/about/newsroom/renesas-completes-acquisition-altium
- Altium Requirements Portal release notes: https://www.altium.com/documentation/altium-365/requirements-portal/new
- Valispace docs, Margins / Modes / Units: https://docs.valispace.com/vhd/margins · https://docs.valispace.com/vhd/mode-management-in-valispace · https://docs.valispace.com/vhd/units-and-automatic-unit-conversions
- Valispace pricing (old and current): https://www.valispace.com/pricing-old-2/ · https://www.valispace.com/pricing/
- Valispace Python API (MIT): https://github.com/valispace/ValispacePythonAPI
- satellite.js changelog: https://github.com/shashwatak/satellite-js/blob/master/CHANGELOG.md
- HyperFormula licence: https://github.com/handsontable/hyperformula
- CelesTrak GP data formats (catalogue numbers exhausted 2026-07-11) and usage policy: https://celestrak.org/NORAD/documentation/gp-data-formats.php · https://celestrak.org/usage-policy.php
- Space-Track documentation: https://www.space-track.org/documentation
- Rickman, "Introduction to On-Orbit Thermal Environments", NASA TFAWS 2014: https://tfaws.nasa.gov/wp-content/uploads/On-Orbit_Thermal_Environments_TFAWS_2014.pdf
- AMSAT/IARU Link Model (NEUTRON-1): https://community.libre.space/uploads/short-url/zC5qvNdR3BAPOp7jXcLL5Hww06.pdf
- NASA GSFC-STD-1000 Rev I: https://standards.nasa.gov/system/files/tmp/GSFC-STD-1000RevI_Approved_0.pdf
- ESA margin philosophy SRE-PA/2011.097: https://sci.esa.int/documents/34375/36249/1567260131067-Margin_philosophy_for_science_assessment_studies_1.3.pdf
- Vallado et al., "Revisiting Spacetrack Report #3": https://celestrak.org/publications/AIAA/2006-6753/
- PULSE-A papers: https://arxiv.org/abs/2506.20014 · https://arxiv.org/abs/2507.05684
- 15 CFR 734.7 (published): https://www.ecfr.gov/current/title-15/subtitle-B/chapter-VII/subchapter-C/part-734/section-734.7
- 22 CFR 120.33 (technical data): https://www.law.cornell.edu/cfr/text/22/120.33
- BIS Combined Space Reform IFR (21 Dec 2026): https://www.federalregister.gov/documents/2026/12/21/2026-25903/export-administration-regulations-combined-space-reform-csr
- OpenC3 COSMOS licence: https://github.com/OpenC3/cosmos/blob/main/LICENSE.md
- UChicago Statute 18: https://provost.uchicago.edu/handbook/clause/patent-policy-statute-18
- UChicago Export Control guidance: https://ura.uchicago.edu/policy-library/export-control-guidance-procedures

### What we verified directly vs relied on agents for

We re-checked against primary sources:
- the HyperFormula 4.0.0 licence change;
- the satellite.js 7.1/7.2 fixes;
- PocketBase's archived repository;
- the OpenC3 licence change;
- CelesTrak's catalogue-number exhaustion;
- the BIS Combined Space Reform rule (title, 21 Dec 2026 publication, 1 Jun 2027 effective date).

The sub-reports' agents checked licences through the GitHub API and ran the eclipse and pass computations. The Chicago Maroon article could not be fetched (bot protection) and remains unverified. Review-site quotes (G2, Capterra) came via search snippets. Reddit could not be searched.
