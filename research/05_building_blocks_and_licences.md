# 05 — Open-source building blocks and their licences

*Research date: 2026-12-21. Licences were checked against each repo's LICENSE file through the GitHub API (`gh api repos/OWNER/REPO/license`). Versions and dates come from the npm registry and PyPI JSON APIs, and from GitHub releases, all queried on the research date [79]. Claims I could not check directly are marked **(unverified)**.*

---

## 1. Summary

- **A permissive (MIT/Apache) browser stack is available for every feature in v1.** The core pieces are **satellite.js** (SGP4, Sun position and penumbra-aware shadow fraction, MIT) [11][12][13], **math.js** (formula parser with physical units, Apache-2.0) [39], **TanStack Table** (tree/table UI, MIT) [62], **ECharts** or **uPlot** (charts) [65][66], **pdfmake** (PDF, MIT) [57] or **Typst/typst.ts** (Apache-2.0) [60], **SheetJS CE from the SheetJS CDN** (XLSX, Apache-2.0) [53], **Yjs + Hocuspocus** (real-time collaboration, MIT) [67][69] and **Supabase** (Apache-2.0 server, MIT client) [72]. Nothing in this stack forces our own licence.
- **Surprise 1: HyperFormula is no longer open source.** It moved from GPLv3 to a **proprietary** licence in version 4.0.0, released 2026-12-02. Versions 3.x stay GPL-3.0-only [49][50]. **AVOID.**
- **Surprise 2: ootk and KeepTrack, the most complete JS orbital toolkits, are AGPL-3.0-or-later** [26][27]. **AVOID** unless we deliberately choose AGPL for the whole project.
- **Surprise 3: ESA "OpenSatCom" is not software.** It is an ESA study of open-source models for the satcom industry, run by Libre Space Foundation and Inno3 [34]. A separate, unrelated MIT-licensed Python package called `opensatcom` (one author, 7 stars) does compute link budgets [35].
- **No permissive JS library ships a ready-made ground-station pass predictor.** ootk has one, but it is AGPL. We will need roughly 100–200 lines of our own code on top of satellite.js: step the orbit, find where elevation crosses the mask, refine each crossing. We then validate that code against Skyfield's `find_events` [20].
- **Eclipse maths:** satellite.js 7.x `shadowFraction` uses a conical model with penumbra, a spherical Earth (6378.135 km) and a finite Sun disc [13]. Two real bugs were fixed recently: in v7.1.0, `sunPos` was off by up to 1.1°; in v7.2.0, `shadowFraction` could return NaN [12]. **Pin ≥7.2.0 and test it against Orekit or Skyfield.** This is exactly the "wrong eclipse fraction" risk the brief warns about.
- **Validation oracles (run offline in CI, not shipped):** Orekit 14.0 (Apache-2.0) via `orekit-jpype` [16][18], Skyfield (MIT) [19], python-sgp4 (MIT) [21], the Vallado SGP4 test vectors (no licence, any use) [22], ITU-Rpy (MIT) [37] and GMAT (Apache-2.0) [24].
- **Copyleft to keep out of the shipped app:** HyperFormula 3.x (GPL-3.0) and 4.x (proprietary); ootk and KeepTrack (AGPL-3.0); Liveblocks server (AGPL-3.0); rmtoo (GPL-3.0); pycraf (GPL-3.0, plus non-commercial ITU data). **Weak copyleft, acceptable with care:** Doorstop (LGPL-3.0), Pyodide (MPL-2.0), OpenReq (EPL-2.0).

---

## 2. Master table

Legend. **Copyleft:** None = permissive; **Weak** = LGPL/MPL/EPL; **Strong** = GPL; **Network** = AGPL; **Prop.** = proprietary. **Browser:** Yes = runs client-side in JS/WASM; Py = Python that might run in the browser via Pyodide; No = server or desktop only.

| Name | Purpose | Lang | Licence (SPDX, from LICENSE file) | Copyleft | Browser | Latest release (date) | Health signal | Rec. |
|---|---|---|---|---|---|---|---|---|
| **Requirements** |
| StrictDoc [1][3] | Requirements and docs tool; ReqIF, XLSX, HTML, PDF | Python | Apache-2.0 (GitHub API reports "NOASSERTION"; the text is Apache-2.0) | None | No (Python server) | 0.33.1 (2026-12-11) | Very active, 503★ | MAYBE (reference / interop target) |
| reqif (strictdoc-project) [4] | ReqIF parse and unparse | Python | Apache-2.0 | None | Py | 0.1.1 (2026-11-15) | Active | MAYBE (server-side import/export or port reference) |
| reqif-ts [9] | ReqIF parse/generate, a port of the Python reqif | TS | Apache-2.0 (package.json; no LICENSE file) | None | Yes | 0.1.0, not on npm | Stale (last push 2025-03), 2★ | MAYBE (fork/port reference) |
| reqif-preview [10] | ReqIF/ReqIFz parse and preview | TS | MIT | None | Yes | 0.3.0 (2026-10-17) | New, 0★ | MAYBE |
| Doorstop [5] | Git/YAML requirements management | Python | **LGPL-3.0** | **Weak** | No | 3.2 (2026-07-10) | Active, 718★ | AVOID as a dependency (borrow ideas only) |
| sphinx-needs [6] | Requirements objects inside Sphinx docs | Python | MIT | None | No | 9.4.0 (2026-12-07) | Active | AVOID for the app; idea source |
| rmtoo [7] | Text-based requirements tool | Python | **GPL-3.0-or-later** | **Strong** | No | 26.0.2 (2025-07-16) | Low activity | AVOID |
| OpenReq (EU H2020) [8] | Requirements-engineering research services | Java/various | **EPL-2.0** | **Weak** | No | Most repos untouched since 2019–2024 | Dormant | AVOID |
| **Orbits / astrodynamics** |
| **satellite.js** [11][12] | SGP4/SDP4, TLE/OMM, ECI/ECF/geodetic, look angles, Doppler, `sunPos`, `shadowFraction`, WASM bulk propagation | TS (+C++→WASM) | MIT | None | **Yes** | 7.2.0 (2026-11-11) | Active, 1.1k★ | **USE** |
| tle.js [29] | TLE convenience layer on satellite.js: lat/lng, ground tracks, visible satellites | JS | MIT | None | Yes | 6.0.0 (2026-10-19) | Active | MAYBE (ground-track helper; no passes or eclipse) |
| orb.js [30] | Older JS astronomy and SGP4 | JS | MIT | None | Yes | npm 0.0.14 (2016-08-16) | Stale npm release; repo pushed 2026-12 | AVOID |
| Astronomy Engine [31] | High-accuracy Sun/Moon/planet positions | JS/C/Py | MIT | None | Yes | npm 2.1.19 (2023-12-14) | Mature and stable, 1.2k★ | MAYBE (higher-precision Sun vector) |
| ootk [26] | Full orbital toolkit: SGP4, passes, IOD, Lambert, covariance | TS | **AGPL-3.0-or-later** | **Network** | Yes | 8.4.0 (2026-12-21) | Very active | **AVOID** |
| KeepTrack.space [27] | 3D satellite tracking web app | TS | **AGPL-3.0** | **Network** | Yes | active | Very active, 1.7k★ | **AVOID** (code); fine to cite as UX inspiration |
| CesiumJS [28] | 3D globe and ground-track visualisation | JS | Apache-2.0 | None | Yes | 1.148.1 (2026-12-02) | Very active, 16k★ | MAYBE (v2; heavy) |
| Orekit [16][17] | Reference-grade flight dynamics: eclipse detectors, ground-station visibility | Java | Apache-2.0 | None | No (no JS/WASM port found) | 14.0 (2026-12-09) | Very active | **USE as validation oracle** |
| orekit-jpype [18] | Python wrapper for Orekit | Python/Java | Apache-2.0 | None | No | 13.1.9.1 (2026-12-04) | Active | USE (CI oracle) |
| Skyfield [19][20] | Satellite positions, `is_sunlit`, `find_events` passes | Python | MIT | None | Py (pure wheel) | 1.55 (2026-08-07) | Active, 1.8k★ | **USE as validation oracle** |
| python-sgp4 [21] | Vallado SGP4 in Python/C++ | Python | MIT | None | Py (pure wheel) | 2.27 (2026-07-03) | Active | USE (oracle) |
| Vallado SGP4 reference code [22] | Original C++/Fortran/MATLAB SGP4 plus test vectors | C++ etc. | "No license… any purpose" (CelesTrak FAQ) | None | n/a | n/a | Canonical | USE (test vectors) |
| hapsira [14] | Fork of poliastro (Keplerian maths, maneuvers) | Python | MIT | None | Py (needs numba, so likely no) | 0.18.0 (2023-12-24) | **Dormant**: last commit 2024-01; issues unanswered | AVOID |
| poliastro [15] | Astrodynamics in Python | Python | MIT | None | — | 0.17.0 (2022-07-10) | **Archived** 2023 | AVOID |
| astropy [23] | Time scales, frames, units | Python | BSD-3-Clause | None | Py (in Pyodide distribution) | 8.0.3 (2026-11-17) | Very active | USE (oracle helper) |
| GMAT [24] | NASA mission analysis | C++ | Apache-2.0 (per GitHub mirror; official NASA licence text not re-read) | None | No | R2025a (Apr 2025); an R2026a is referenced **(date unverified)** | NASA-maintained | MAYBE (manual cross-check) |
| Basilisk [25] | Spacecraft simulation framework | C/C++/Python | ISC | None | No | 2.12.2 (2026-11-01) | Active | AVOID for app; optional oracle |
| tudatpy [78] | TU Delft astrodynamics | C++/Python | BSD-3-Clause | None | No | active | Active | Optional oracle |
| spacetrack (python) [32] | Space-Track.org API client | Python | MIT | None | No (server) | 2.1.0 (2026-08-23) | Active | MAYBE (server-side TLE fetch) |
| Pyodide [33] | CPython compiled to WASM | Python/C | **MPL-2.0** | **Weak** (file-level) | Yes | 314.0.8 (2026-11-13) | Very active | MAYBE (fallback only) |
| **Link budgets** |
| ESA OpenSatCom [34] | ESA study of open-source models in satcom | — | n/a (not a software package) | — | — | — | Study | n/a |
| opensatcom (J. Hodge) [35] | EIRP, G/T, C/N0, Eb/N0, margin, DVB-S2 | Python | MIT | None | Py | 0.8.0 (2026-12-06) | Young, single author, 7★ | MAYBE (formula cross-check) |
| pylink-satcom [36] | DAG-based link budget solver plus report | Python | BSD-3-Clause | None | Py | 0.9 (2020-09-20) | Author has wound down; repo pushed 2024-06 | MAYBE (design reference) |
| ITU-Rpy [37] | ITU-R P.453/530/618/676/835/836/837/838/839/840/1144/1510/1511/1623/1853 | Python | MIT (code). **Bundled ITU data files: licence not stated** | None (code) | Py | 0.4.0 (2023-02-04); repo pushed 2026-07 | Slow release cadence | **USE as oracle**; port small subsets |
| pycraf [38] | Spectrum management, P.452/P.676 | Python/Cython | **GPL-3.0**, plus **ITU data restricted to non-commercial use** | **Strong** | No | 2.1.0 (2025-02-01) | Moderate | **AVOID** |
| **Units and formulas** |
| **math.js** [39][40] | Expression parser, units, matrices, BigNumber | JS | Apache-2.0 | None | **Yes** | 15.3.0 (2026-11-23) | Very active, 15k★ | **USE** |
| js-quantities [41] | Physical quantities and units | JS | MIT | None | Yes | 1.9.0 (2026-12-03) | Active | MAYBE |
| convert-units [42] | Simple unit conversion | TS | MIT | None | Yes | npm 2.3.4 (2018-01-12); repo active | npm release is stale | AVOID |
| @buge/ts-units [43] | Type-safe units | TS | Apache-2.0 | None | Yes | 1.2.3 (2023-12-19) | Low | AVOID |
| UnitMath [44] | Units library by a math.js units contributor | TS | Apache-2.0 | None | Yes | 1.1.1 (2024-10-05) | Low | MAYBE |
| safe-units [45] | Compile-time unit types | TS | MIT | None | Yes | 2.0.1 (2024-05-21) | Low | MAYBE (code-level types only) |
| Pint [46] | Units (Python) | Python | BSD-3-Clause | None | Py | 0.26.2 (2026-10-19) | Active | USE in Python oracles |
| UnitsNet [47] | Units (.NET) | C# | MIT-0 | None | No | active | Active | AVOID (wrong platform) |
| uom [48] | Units (Rust) | Rust | Apache-2.0 OR MIT | None | WASM possible | 2026-04 push | Active | AVOID (wrong platform) |
| HyperFormula [49][50] | Excel-like formula engine | TS | **v4.0.0+: proprietary**; **≤3.5.0: GPL-3.0-only** | **Prop. / Strong** | Yes | 4.0.0 (2026-12-02) | Active | **AVOID** |
| Formula.js [51] | Excel function implementations (SUM, IF…) | JS | MIT | None | Yes | 4.6.1 (2026-07-28) | Active | MAYBE (function library only, not a parser) |
| expr-eval [52] | Small expression parser | JS | MIT | None | Yes | 2.0.2 (2019-09-28) | **Unmaintained; CVE-2025-13204 (prototype pollution → RCE, CVSS 9.8 per CISA-ADP)** | **AVOID** |
| dependency-graph [75] | DAG plus topological order | JS | MIT | None | Yes | 1.0.0 (2023-12-06) | Stable | MAYBE |
| @dagrejs/graphlib [76] | Graph algorithms: topsort, cycle finding | TS | MIT | None | Yes | 4.1.0 (2026-12-10) | Active | **USE** (or write about 50 lines ourselves) |
| workerpool [80] | Run formula evaluation in Web Workers | JS | Apache-2.0 | None | Yes | 10.0.3 (2026-07-01) | Active (math.js author) | MAYBE |
| **Export** |
| SheetJS CE (`xlsx`) [53][54] | XLSX read and write | JS | Apache-2.0 | None | Yes | **0.20.x from cdn.sheetjs.com only**; npm stuck at 0.18.5 (2022, vulnerable) | Maintained off-npm | **USE (CDN tarball ≥0.20.2)** |
| ExcelJS [55] | XLSX with rich styling | JS | MIT | None | Yes | 4.4.0 (2023-10-19) | **Inactive** (Snyk) | MAYBE |
| exceljs-community [56] | Maintained fork of ExcelJS | JS | MIT | None | Yes | 5.3.0 (2026-12-06) | New, 9★ | MAYBE |
| write-excel-file [56] | Write-only styled XLSX | JS | MIT | None | Yes | 4.1.21 (2026-12-19) | Active | MAYBE |
| **pdfmake** [57] | Declarative PDF (strong on tables) | JS | MIT | None | Yes | 0.3.16 (2026-12-04) | Active, 12k★ | **USE** |
| jsPDF [58] | Imperative PDF | JS | MIT | None | Yes | 4.2.1 (2026-03-17) | Active; fixed CVEs in 4.0/4.1 | MAYBE (≥4.1.0 only) |
| @react-pdf/renderer [59] | PDF from React components | TS | MIT | None | Yes | 4.9.2 (2026-11-26) | Active | MAYBE |
| Typst + typst.ts [60] | Typesetting engine compiled to WASM | Rust/TS | Apache-2.0 | None | Yes (WASM) | typst 0.15.1 (2026-07-17); typst.ts 0.7.0 (2026-06-01) | Very active | MAYBE (best-looking reports; large bundle **(size unverified)**) |
| **UI grids, trees, charts** |
| **TanStack Table** [62] | Headless table with expandable sub-rows | TS | MIT | None | Yes | @tanstack/react-table 9.3.4 (2026-12-21) | Very active | **USE** |
| AG Grid Community [61] | Full-featured grid | TS | MIT (community); **Enterprise is commercial** | None / Prop. | Yes | 37.0.0 (2026-12-09) | Very active | MAYBE (**Tree Data is Enterprise-only**) |
| Glide Data Grid [63] | Canvas grid, very fast | TS | MIT | None | Yes | 6.0.3 (2024-02-03) | Slowing | MAYBE |
| Univer [77] | Full spreadsheet component | TS | Apache-2.0 | None | Yes | @univerjs/core 1.6.3 (2026-12-05) | Very active, 33k★ | MAYBE (v2 "sheet view") |
| ECharts [65] | Charts | TS | Apache-2.0 | None | Yes | 6.1.0 (2026-05-19) | Very active | **USE** |
| uPlot [66] | Tiny, fast time-series charts | JS | MIT | None | Yes | 1.6.32 (2025-03-14) | Maintained | USE (power-vs-time plots) |
| Plotly.js [64] | Scientific charts | JS | MIT | None | Yes | 4.3.1 (2026-11-27) | Active | MAYBE (large bundle) |
| **Collaboration and backend** |
| **Yjs** [67] | CRDT for real-time collaboration | JS | MIT (GitHub API reports "NOASSERTION"; the text is MIT) | None | Yes | 13.6.33 (2026-09-23) | Very active, 23k★ | **USE** (v1.5/v2) |
| Hocuspocus [69] | Yjs WebSocket server | TS | MIT | None | Server | @hocuspocus/server 4.11.0 (2026-12-16) | Active | USE (with Yjs) |
| Automerge [68] | CRDT (JSON-like documents) | Rust/WASM/JS | MIT | None | Yes | 3.6.0 (2026-12-18) | Active | MAYBE |
| Liveblocks [70] | Hosted real-time service | TS | Client: Apache-2.0; **`@liveblocks/server`: AGPL-3.0-or-later**; hosted service proprietary | Mixed / **Network** | Yes (client) | client 3.25.3 / server 1.10.0 (2026-12) | Active | AVOID (lock-in; no production self-host) |
| ElectricSQL [71] | Postgres sync engine | Elixir/TS | Apache-2.0 | None | Client yes | @electric-sql/client 1.5.28 (2026-09-09) | **Acquired by Databricks 2026-08; Electric Cloud winding down** | MAYBE (later) |
| **Supabase** [72] | Postgres, auth, realtime, storage | TS/Elixir/Go | Apache-2.0 (server); supabase-js MIT | None | Client yes | supabase-js 2.121.0 (2026-12-21) | Very active, 116k★ | **USE** (but note free-tier pausing) |
| PocketBase [73] | Single-binary backend on SQLite | Go | MIT | None | Server | v0.40.6, last GitHub release (2026-10-23); **moved off GitHub** | Active, pre-1.0, single maintainer | MAYBE |
| Firebase | Google backend-as-a-service | — | Proprietary service (SDKs Apache-2.0) **(not re-checked)** | Prop. | Client yes | — | — | AVOID (lock-in, against open-source ethos) |

---

## 3. Details by category

### 3.1 Requirements management

**Goal for v1:** requirements such as "total dry mass shall not exceed 4 kg", each linked to a parameter and evaluated live as pass (green) or fail (red). None of the tools below does that out of the box. They are document- or Git-centric and none links a requirement to a live computed value. **We should build the requirement object ourselves** as a small part of our own data model, and use these tools only for interoperability and ideas.

- **StrictDoc** (Apache-2.0) [1][2][3]. Python. It has a text format (`.sdoc`), static HTML export, a web editing UI the docs call work-in-progress and not for public networks, **ReqIF import/export**, XLSX import/export, JSON export, and PDF via Sphinx/LaTeX or an experimental HTML-to-PDF path [2]. It is very active: release 0.33.1 on 2026-12-11. The project leans toward embedded and safety documentation; the docs include DO-178C technical notes [2]. *Practical use:* a v2 feature could be "export to StrictDoc `.sdoc`", or ReqIF round-tripping through its `reqif` library. It is not suitable as a browser dependency.
- **reqif (Python, Apache-2.0)** [4]. Maintained by the StrictDoc author. It is the most credible open ReqIF parser and unparser.
- **ReqIF in JavaScript.** `reqif-ts` [9] is an Apache-2.0 TypeScript port of the Python library, but it is not published to npm and was last pushed 2025-03. `reqif-preview` [10] is MIT and new (0.3.0, 0 stars). **Feasibility:** ReqIF is an OMG XML schema. A **minimal ReqIF export** (SPEC-OBJECTS with ID, text and status attributes) is feasible in the browser with our own code, using these two libraries as references. Full round-tripping with DOORS or Polarion is a v2+ job and needs real test files from those tools **(unverified which tools StrictDoc has tested against; its docs do not name them)**.
- **Doorstop** (**LGPL-3.0**) [5]. Stores requirements as YAML files in Git. LGPL only matters if we link or distribute it, and we would not run it in the browser anyway. Treat it as an idea source: one file per requirement, Git-friendly. Note that PyPI also lists a "Proprietary" classifier on it, which is odd metadata; the LICENSE.md is LGPL-3.0.
- **sphinx-needs** (MIT) [6] is a strong documentation-as-code tool, but it is tied to Sphinx and the wrong shape for a live web app.
- **rmtoo** (**GPL-3.0-or-later**) [7]. Avoid.
- **OpenReq** (**EPL-2.0**) [8]. An EU Horizon-2020 research project. Its repos are mostly dormant since 2019–2024. Avoid.

### 3.2 Orbits and astrodynamics

**What v1 needs:** (a) propagate a TLE/OMM, or convert Keplerian elements to an initial state; (b) eclipse fraction per orbit, ideally with penumbra; (c) ground-station passes (AOS, LOS, max elevation, duration) above an elevation mask; (d) contact minutes per day feeding the data budget.

**satellite.js (MIT, v7.2.0, 2026-11-11) — the core** [11][12][13]
- This is a TypeScript port of the Vallado/Rhodes SGP4 code (it is MIT because python-sgp4 is MIT [11]). It handles TLE and OMM input, ECI/ECF/geodetic conversions, `ecfToLookAngles` (azimuth, elevation, range), `dopplerFactor`, and a WASM bulk propagator [12].
- **Eclipse:** `sunPos()` is a fast, low-precision Sun vector ("0.01° for 1950–2050"). `shadowFraction(rsun, rsat)` returns 0 for fully lit, 0–1 for penumbra and 1 for umbra. It uses a **spherical Earth of radius 6378.135 km and the Sun's finite radius (695 700 km)**, which makes it a **conical model with penumbra** [13].
- **Trust warning:** the changelog records real defects. In v7.1.0 (2026-07-23), `sunPos` was "up to 1.1° off" because of a radians bug. In v7.2.0 (2026-11-12), a NaN in `shadowFraction` at penumbra boundaries was fixed, and `eciToGeodetic` returned about −6400 km height on the rotation axis [12]. **Pin ≥7.2.0 and keep a regression suite against Orekit/Skyfield.** Also note that `dopplerFactor` velocity semantics change in the next major version [12].
- **Passes:** there is no pass predictor. We write one: propagate on a coarse grid (for example every 30–60 s), compute elevation, bracket each crossing of the mask, refine by bisection or Brent's method, and find maximum elevation by golden-section search. That is roughly 100–200 lines. Validate against Skyfield `find_events` [20] and Orekit `ElevationDetector` **(Orekit class name from general knowledge; not re-checked)**.

**Orekit (Apache-2.0, v14.0, 2026-12-09) — the gold-standard oracle** [16][17]
- `EclipseDetector` models the occulting Earth as a `OneAxisEllipsoid` (an oblate Earth, since v10), detects **umbra** by default and **penumbra** via `withPenumbra()`, and supports angular margins [17].
- It is Java and **no JS or WASM port was found**. TeaVM could in principle compile Java to JS/WASM, but nobody has published an Orekit build that way, and Orekit's data files and reflection make it hard. Use it from Python (`orekit-jpype`, Apache-2.0, 13.1.9.1) [18] in a **CI validation harness**, not in the app.

**Skyfield (MIT, 1.55) and python-sgp4 (MIT, 2.27) — second oracle** [19][20][21]
- I read the source. `is_sunlit()` intersects the line from the satellite to the **centre of the Sun** with a **spherical Earth**. The result is a boolean "conical to the Sun's centre" test with no penumbra. It gives eclipse entry and exit roughly at the middle of the penumbra [19].
- `find_events()` returns rise, culminate and set events above a chosen elevation [20]. That is ideal for checking our pass predictor.

**Vallado SGP4 reference code** [22]. CelesTrak's FAQ says the code "has no license" and may be used for any purpose. Its verification TLE set and expected outputs (published with AIAA 2006-6753) should be our first unit test for SGP4.

**Eclipse model choice, cylindrical vs conical:**
- *Cylindrical* (the SMAD-style analytic formula from beta angle and altitude) is trivial to implement ourselves. It is good for circular orbits and quick what-ifs, and it slightly overstates umbra **(magnitude in LEO is a fraction of a percent of the orbit; unverified, so quantify in validation)**.
- *Conical with penumbra* (satellite.js `shadowFraction`, Orekit) is the right default for a "trustworthy" tool. Each penumbra transition in LEO lasts on the order of ten seconds **(unverified)**.
- **Recommendation:** show the numerical conical result as the main number, and display the analytic cylindrical value beside it as a sanity check. If they disagree by more than a threshold, flag it.

**Other orbital options**
- **ootk** (**AGPL-3.0-or-later**, v8.4.0) [26]. It has SGP4, `calculatePasses()`, `rae()`, orbit determination, Lambert solvers and covariance. Its README does not document an eclipse function. It is technically the best fit, but bundling it into our client makes the combined work AGPL (see §4).
- **KeepTrack.space** (**AGPL-3.0**) [27]. Same issue.
- **tle.js** (MIT) [29]. It provides ground tracks, `getSatelliteInfo` and `getVisibleSatellites`. Its README mentions no passes or eclipses. It is a light convenience layer on satellite.js.
- **Astronomy Engine** (MIT) [31]. Higher-precision Sun vector; satellite.js docs explicitly suggest it as an alternative input to `shadowFraction` [13].
- **CesiumJS** (Apache-2.0) [28] for a 3D globe and ground tracks in v2. Cesium's default imagery and terrain come from the commercial **Cesium ion** service, which needs a token **(not re-checked; we can use OpenStreetMap or other imagery instead)**.
- **hapsira** [14] is **dormant**: last release 2023-12, last commit 2024-01, open bug reports from 2025–2026 unanswered. **poliastro** [15] has been **archived** since 2023. Avoid both.
- **GMAT** [24] (Apache-2.0 per its GitHub mirror; R2025a confirmed, R2026a referenced) and **Basilisk** (ISC) [25] are desktop tools. They are only useful for manual cross-checks.
- **astropy** (BSD-3) [23]. Time scales and frames for the Python test harness.
- **Space-Track client** `spacetrack` (MIT) [32]. Server-side only: Space-Track credentials must never ship to the browser.

**Could Pyodide run Skyfield or sgp4 in the browser?** [33]
- sgp4 2.27, skyfield 1.55 and jplephem 2.24 all publish **pure-Python `py3-none-any` wheels** on PyPI, which I checked. NumPy, SciPy and astropy are on Pyodide's prebuilt package list. So `micropip.install("skyfield")` should work **(unverified: not executed)**.
- **Downsides:** the Pyodide runtime download is several MB. Skyfield's Sun position needs a JPL ephemeris such as `de421.bsp` (about 17 MB, **size unverified**). python-sgp4 would fall back to its slower pure-Python path. Two maths stacks also mean two sets of bugs.
- **Verdict:** keep the shipped app pure TypeScript (satellite.js). Use native Python (Skyfield, Orekit) in **CI** to generate golden reference values. Pyodide stays a fallback option. Pyodide is MPL-2.0: using it unmodified is fine (§4).

### 3.3 Link budgets

- **ESA OpenSatCom is not a library.** It is an ESA ARTES/RNC activity by Libre Space Foundation and Inno3 that studies open-source development models in satcom and catalogues projects [34]. Do not plan on "using OpenSatCom".
- **`opensatcom` (Python, MIT, 0.8.0, 2026-12-06)** [35]. It computes EIRP, G/T, C/N0, Eb/N0 and margin, and covers DVB-S2 and multibeam. Its author states the propagation models are simplified and "ITU-R-inspired", not a full ITU-R implementation. It is young (7★, one author). Use it to cross-check our formulas.
- **pylink-satcom (BSD-3, 0.9, 2020)** [36]. A DAG-based link budget solver with PDF/LaTeX reports. The author has closed his business. Its **architecture** is useful inspiration (nodes referencing nodes, like our formula graph), but do not depend on it.
- **ITU-Rpy (MIT code, 0.4.0, 2023-02)** [37]. Implements P.618-13 (rain/scintillation), P.676-12 (gases), P.835/836/837/838/839/840, P.1510/1511 and more. It is validated against the "ITU Validation examples rev 5.1" for most of these [37]. **Caveat:** it bundles ITU digital map data files (`itur/data`) with no separate data licence stated. pycraf, by contrast, documents that ITU allowed redistribution of similar data only for **non-commercial** use [38]. If we port ITU maps into our app, **check ITU's terms first (unverified for ITU-Rpy's specific files)**. For typical CubeSat UHF/S-band links, rain attenuation is small and the P.676 gaseous loss is a fraction of a dB, so v1 can use **user-entered atmospheric/rain loss** plus a documented simple model. Then use ITU-Rpy offline to generate reference values for X/Ka-band in v2.
- **pycraf (GPL-3.0 plus non-commercial ITU data)** [38]. Avoid.
- **Recommendation:** write the link-budget maths ourselves in TypeScript. It is about 20 well-known equations: FSPL, EIRP, G/T, C/N0, Eb/N0, required Eb/N0 per modulation/coding, pointing and polarisation losses, margin. Every equation should have a citation and a unit test checked against opensatcom, pylink and a worked SMAD/textbook example. The slant range and elevation input comes from our pass predictor.

### 3.4 Units and formula engine

**Recommendation: math.js (Apache-2.0, 15.3.0)** [39]. It is the only mature browser library that combines an **expression parser** (`parse` → abstract syntax tree → `compile` → `evaluate`) with **first-class units**: expressions like `"2.1 kg + 300 g"`, `to(x, W)` and `createUnit` for custom units. It also offers BigNumber/Fraction and matrices.
- **Dependencies:** we can walk the parsed tree for `SymbolNode`s to find which parameters a formula references, then feed those edges into a graph library (`@dagrejs/graphlib` MIT [76], or `dependency-graph` MIT [75]) for **topological ordering and cycle detection**. A hand-written Kahn's algorithm is also fine.
- **Security:** the math.js docs say the evaluator is sandboxed and has not used JS `eval` since v4. They still warn of possible unknown vulnerabilities and recommend disabling `import`, `createUnit` and `reviver` on user-facing instances, and running evaluation in a **Web Worker** (for example via `workerpool`, Apache-2.0) [40][80]. Formulas are shared between team members, so we should do both.
- **Alternatives:**
  - **js-quantities** (MIT) [41]: good unit handling, but no formula parser.
  - **UnitMath** [44] and **@buge/ts-units** [43]: low activity.
  - **convert-units** [42]: its npm release is from 2018.
  - **safe-units** [45]: compile-time types only.
  - **Pint** [46] is the Python equivalent, for use in oracles.
- **Formula engines to avoid:**
  - **HyperFormula**: since **4.0.0 (2026-12-02) it is proprietary**. Every use needs a Handsoncode licence. PR #1885 states the reason: "GPLv3 lets a vendor run HyperFormula in a SaaS product without a commercial license." Versions ≤3.5.0 remain **GPL-3.0-only** [49][50]. Forking 3.x would put a GPL-3.0 component into our browser bundle (§4), and upstream is now hostile to that use. **AVOID.**
  - **expr-eval**: unmaintained since 2019, with **CVE-2025-13204** (prototype pollution leading to code execution; CVSS 9.8 per CISA-ADP, 7.3 per Red Hat) [52]. **AVOID.**
  - **Formula.js** (MIT) [51] only implements Excel functions such as SUM and IF. We could expose some of them through math.js if users want spreadsheet-style functions.

### 3.5 Supporting pieces

**Spreadsheet export**
- **SheetJS Community Edition** is Apache-2.0 with an attribution requirement [53]. **The npm `xlsx` package is frozen at 0.18.5 (2022)** after a dispute between SheetJS and npm [54]. That version is affected by **CVE-2023-30533** (prototype pollution, fixed in 0.19.3) and **CVE-2024-22363** (ReDoS, fixed in 0.20.2) [54]. Install the tarball from `cdn.sheetjs.com` (0.20.x) and vendor it into our repo.
- **ExcelJS** (MIT) has had no release since 2023-10, and Snyk marks it "Inactive" [55]. The fork `exceljs-community` (MIT, 5.3.0) is very new. `write-excel-file` (MIT) is active and write-only [56].
- For design-review exports, writing is all we need, so SheetJS CE or write-excel-file is enough.

**PDF export**
- **pdfmake** (MIT, 0.3.16) [57]: declarative, strong tables, runs in the browser. This is the best fit for budget tables and requirement lists.
- **jsPDF** (MIT): use **≥4.1.0**. CVE-2025-68428 (path traversal, Node build only) was fixed in 4.0.0; a BMP-decoder denial of service (CVE-2026-24133) and an AcroForm injection were fixed in 4.1.0 [58].
- **@react-pdf/renderer** (MIT) [59]: good if we use React.
- **Typst** (Apache-2.0) with **typst.ts** (Apache-2.0) compiled to WASM gives LaTeX-quality reports in the browser [60]. It is attractive for a polished design-review pack, but the bundle is heavier **(size unverified)**. A browser print stylesheet (HTML to "Save as PDF") is a zero-dependency fallback.

**Tree/table UI**
- **TanStack Table** (MIT) [62] is headless and supports expandable sub-rows (`getSubRows`). It is the best fit for a product tree with editable cells and roll-up columns.
- **AG Grid Community** is MIT, but **Tree Data, tree aggregation and the Tree Filter are Enterprise (commercial) features**. Unlicensed Enterprise shows a watermark [61]. Avoid relying on Enterprise in an open-source project.
- **Glide Data Grid** (MIT) [63]: very fast canvas grid, but its last release was 2024-02.
- **Univer** (Apache-2.0) [77]: a full spreadsheet UI, for a possible "spreadsheet view" later.

**Charts**
- **ECharts** (Apache-2.0) [65]: general dashboards and budget bars.
- **uPlot** (MIT) [66]: power-versus-orbit-time traces, tiny and fast.
- **Plotly.js** (MIT) [64]: capable, but a much larger bundle **(size unverified)**.

**Real-time collaboration**
- **Yjs** (MIT) [67] plus **Hocuspocus** (MIT) [69] is the mature, self-hostable pair.
- **Automerge** (MIT) [68] is the alternative.
- **Liveblocks** has Apache-2.0 clients, but its sync server is **AGPL-3.0-or-later**. The company does not offer or recommend production self-hosting, so it is effectively a proprietary hosted dependency [70]. Avoid.
- **ElectricSQL** (Apache-2.0): Databricks acquired it in **August 2026**. Its open-source parts stay open, but **Electric Cloud is winding down** [71].
- **Recommendation:** v1 can be single-editor-per-item with Supabase Realtime change notifications. Add Yjs in v1.5/v2 when concurrent editing is truly needed.

**Backend-as-a-service**
- **Supabase** (server Apache-2.0, client MIT) [72] provides Postgres, Row-Level Security, auth, realtime and storage, and it can be self-hosted. **Free-tier caveats:** projects **pause after about 1 week of inactivity** (restorable for up to a year), limits are 500 MB DB and 2 active projects, and there are **no automatic backups** on Free [72]. Student teams go quiet over breaks, so plan for a Pro plan or nightly exports.
- **PocketBase** (MIT) [73] is a single Go binary on SQLite and very simple to self-host. It is still pre-1.0, has one maintainer, and **left GitHub on 2026-10-26**. v0.40.6 is the last GitHub release; the module path changes from v0.41.0.
- **Firebase** is proprietary. Avoid it for an open-source project.

---

## 4. Copyleft red flags and what they mean for us

| Dependency | Licence | What happens if we use it | Verdict |
|---|---|---|---|
| **HyperFormula ≤3.5.0** | GPL-3.0-only | Our app ships JS to every user's browser, which counts as *distribution*. A combined bundle containing GPL code must be offered under GPL-3.0 terms, with corresponding source, so it **forces our client licence to GPL-3.0**. Upstream has also moved to proprietary for 4.x, so there would be no future fixes under GPL [49][50][81]. | **AVOID** |
| **HyperFormula ≥4.0.0** | Proprietary (licence agreement required) | Cannot be used in an open-source project without paying Handsoncode [49]. | **AVOID** |
| **ootk / KeepTrack** | AGPL-3.0(-or-later) | AGPL adds a network clause: anyone interacting with a modified version over a network must be offered its source. Bundling ootk makes our client AGPL. If it runs server-side, the server must be AGPL too. That is incompatible with an MIT/Apache project and deters startups that want to self-host a modified version [26][27][81]. | **AVOID** (acceptable only if we deliberately pick AGPL for the whole project) |
| **@liveblocks/server** | AGPL-3.0-or-later | Same network clause if we modify and host it. Production self-hosting isn't supported anyway [70]. | **AVOID** |
| **rmtoo** | GPL-3.0-or-later | Any integration that links it into our distributed code inherits GPL [7]. | **AVOID** |
| **pycraf** | GPL-3.0, plus ITU data "not… primarily intended for… financial gain" | GPL inheritance, and the bundled ITU data cannot be used commercially. That would hurt startup users [38]. | **AVOID** |
| **ITU-Rpy bundled data** | Code MIT; data licence **unstated** | Fine as an offline CI oracle. Do **not** redistribute ITU map files inside our app without checking ITU's terms [37][38]. | CAUTION |
| **Doorstop** | LGPL-3.0 | Weak copyleft: changes to Doorstop itself must be shared, and users must be able to replace it. Running it as a separate tool or importing it unmodified in Python is fine. Not needed anyway [5]. | AVOID (no need) |
| **Pyodide** | MPL-2.0 | File-level copyleft: if we *modify* Pyodide's files we must publish those files. Using the unmodified runtime from its CDN imposes nothing on our code [33][81]. | OK if used |
| **OpenReq** | EPL-2.0 | Module-level weak copyleft. Its "Secondary Licenses" clause aside, EPL-2.0 is not GPL-compatible by default. Dormant anyway [8]. | AVOID |
| **AG Grid Enterprise / Cesium ion / Firebase / Liveblocks Cloud** | Commercial services or licences | No copyleft, but **paywalls and lock-in** in an open-source tool, and contributors cannot run the full app for free [61][70]. | AVOID in core |
| **SheetJS CE** | Apache-2.0 | Permissive. Apache-2.0 requires keeping the NOTICE/attribution. **Install from the CDN, not npm**, for security [53][54]. | OK |

**Bottom line:** every recommended runtime dependency is MIT, Apache-2.0 or BSD/ISC. This leaves the project's own licence choice fully open (MIT, Apache-2.0, MPL-2.0 or AGPL-3.0; see the legal research). The only reason to go AGPL would be a deliberate choice, for example to stop a vendor from turning our tool into closed SaaS. It would also let us use ootk.

---

## 5. Recommended shortlist

**Ship in the browser app (all permissive):**
1. **satellite.js ≥7.2.0** (MIT): SGP4/OMM, look angles, `sunPos` and `shadowFraction` (conical, with penumbra). Optionally use **Astronomy Engine** (MIT) for a higher-precision Sun vector.
2. **Our own code** for: the pass predictor (elevation-mask root-finding), the analytic cylindrical eclipse cross-check, the orbit-averaged power/energy balance and the link-budget equations. Each one gets a cited formula and golden tests.
3. **math.js** (Apache-2.0): formulas plus units, in a hardened instance running in a Web Worker. Add **@dagrejs/graphlib** (MIT) for the dependency DAG and cycle detection.
4. **TanStack Table** (MIT): product-tree grid.
5. **ECharts** (Apache-2.0) and/or **uPlot** (MIT): charts.
6. **pdfmake** (MIT): PDF reports. **Typst/typst.ts** (Apache-2.0) is the upgrade path.
7. **SheetJS CE 0.20.x from cdn.sheetjs.com** (Apache-2.0), or **write-excel-file** (MIT): XLSX export.
8. **Supabase** (Apache-2.0/MIT): auth, Postgres with Row-Level Security, realtime. Plan for the free-tier pause.
9. Later: **Yjs + Hocuspocus** (MIT) for concurrent editing; **CesiumJS** (Apache-2.0) for 3D ground tracks; a minimal **ReqIF export** written by us, referencing `reqif`/`reqif-ts`.

**Validation harness (CI only, never shipped):** Orekit 14 via orekit-jpype (Apache-2.0), Skyfield + python-sgp4 (MIT), the Vallado SGP4 verification vectors (any use), ITU-Rpy (MIT code), opensatcom/pylink (MIT/BSD) for link formulas, and astropy/Pint (BSD).

**Do not use:** HyperFormula (proprietary from 4.0, GPL-3.0 before), ootk/KeepTrack (AGPL), expr-eval (critical CVE, unmaintained), npm `xlsx@0.18.5` (CVEs), AG Grid Enterprise tree features (commercial), Liveblocks (AGPL server, hosted lock-in), pycraf (GPL plus non-commercial data), rmtoo (GPL), hapsira/poliastro (dormant/archived).

---

## 6. Unverified items and open questions
- Pyodide + Skyfield was not executed. The claim that it works rests on pure wheels being available on PyPI.
- Download and bundle sizes for typst.ts, Plotly, Pyodide and `de421.bsp` are not measured.
- The exact eclipse difference between cylindrical and conical models in LEO, and penumbra duration, need quantifying in our own validation runs.
- Licence terms for ITU-Rpy's bundled ITU data files.
- The GMAT licence text in the official NASA release (Apache-2.0 per the GitHub mirror) and the R2026a release date.
- PocketBase's latest version on its new host (sources conflict: v0.40.6 vs v0.42.x).
- Firebase SDK licensing and Cesium ion token requirements were not re-checked in this pass.

---

## Sources
1. StrictDoc repo and LICENSE: https://github.com/strictdoc-project/strictdoc
2. StrictDoc user guide: https://strictdoc.readthedocs.io/en/stable/stable/docs/strictdoc_01_user_guide.sdoc.html
3. StrictDoc on PyPI: https://pypi.org/project/strictdoc/
4. reqif (Python): https://github.com/strictdoc-project/reqif
5. Doorstop LICENSE.md: https://github.com/doorstop-dev/doorstop
6. sphinx-needs: https://github.com/useblocks/sphinx-needs
7. rmtoo COPYING: https://github.com/florath/rmtoo
8. OpenReq organisation: https://github.com/OpenReqEU
9. reqif-ts: https://github.com/benhowes/reqif-ts
10. reqif-preview: https://github.com/antoineTsinga/reqif-preview
11. satellite.js: https://github.com/shashwatak/satellite-js
12. satellite.js CHANGELOG: https://github.com/shashwatak/satellite-js/blob/develop/CHANGELOG.md
13. satellite.js Sun & Shadow docs and src/shadow.ts: https://github.com/shashwatak/satellite-js/blob/develop/docs/docs/sun-and-shadow.md
14. hapsira: https://github.com/pleiszenburg/hapsira
15. poliastro (archived): https://github.com/poliastro/poliastro
16. Orekit: https://github.com/CS-SI/Orekit
17. Orekit EclipseDetector API: https://www.orekit.org/site-orekit-development/apidocs/org/orekit/propagation/events/EclipseDetector.html
18. orekit-jpype on PyPI: https://pypi.org/project/orekit-jpype/
19. Skyfield source (`positionlib.py`, `is_sunlit`): https://github.com/skyfielders/python-skyfield
20. Skyfield Earth satellites docs: https://rhodesmill.org/skyfield/earth-satellites.html
21. python-sgp4: https://github.com/brandon-rhodes/python-sgp4 and https://pypi.org/project/sgp4/
22. CelesTrak AIAA 2006-6753 FAQ (SGP4 code licence): https://celestrak.org/publications/AIAA/2006-6753/faq.php
23. astropy: https://github.com/astropy/astropy
24. GMAT: https://sourceforge.net/projects/gmat/ ; https://software.nasa.gov/software/GSC-19468-1 ; mirror https://github.com/ChristopherRabotin/GMAT
25. Basilisk: https://github.com/AVSLab/basilisk
26. ootk: https://github.com/thkruz/ootk
27. KeepTrack.space: https://github.com/thkruz/keeptrack.space
28. CesiumJS: https://github.com/CesiumGS/cesium
29. tle.js: https://github.com/davidcalhoun/tle.js
30. orb.js: https://github.com/lizard-isana/orb.js
31. Astronomy Engine: https://github.com/cosinekitty/astronomy
32. spacetrack (Python): https://github.com/python-astrodynamics/spacetrack
33. Pyodide: https://github.com/pyodide/pyodide ; https://pyodide.org/en/stable/usage/loading-packages.html ; https://pyodide.org/en/stable/usage/packages-in-pyodide.html
34. ESA OpenSatCom: https://opensatcom.org/ ; https://connectivity.esa.int/projects/opensatcom
35. opensatcom (J. Hodge): https://github.com/jman4162/opensatcom ; https://pypi.org/project/opensatcom/
36. pylink: https://github.com/harrison-caudill/pylink
37. ITU-Rpy: https://github.com/inigodelportillo/ITU-Rpy
38. pycraf licences (README, COPYING, LICENSE.ITU): https://github.com/bwinkel/pycraf/tree/master/licenses
39. math.js: https://github.com/josdejong/mathjs
40. math.js security docs: https://mathjs.org/docs/expressions/security.html
41. js-quantities: https://github.com/gentooboontoo/js-quantities
42. convert-units: https://github.com/convert-units/convert-units
43. @buge/ts-units: https://github.com/buge/ts-units
44. UnitMath: https://github.com/ericman314/UnitMath
45. safe-units: https://github.com/jscheiny/safe-units
46. Pint: https://github.com/hgrecco/pint
47. UnitsNet: https://github.com/angularsen/UnitsNet
48. uom: https://github.com/iliekturtles/uom
49. HyperFormula LICENSE.txt: https://github.com/handsontable/hyperformula/blob/develop/LICENSE.txt
50. HyperFormula PR #1885 (GPLv3 → proprietary): https://github.com/handsontable/hyperformula/pull/1885
51. Formula.js: https://github.com/formulajs/formulajs
52. expr-eval CVE-2025-13204: https://github.com/advisories/GHSA-8gw3-rxh4-v6jx
53. SheetJS licence: https://docs.sheetjs.com/docs/miscellany/license/ ; CDN: https://cdn.sheetjs.com/
54. SheetJS advisories and npm move: https://cdn.sheetjs.com/advisories/CVE-2023-30533 ; https://git.sheetjs.com/sheetjs/sheetjs/issues/2667 ; https://git.sheetjs.com/sheetjs/sheetjs/src/branch/master/CHANGELOG.md
55. ExcelJS: https://github.com/exceljs/exceljs ; https://security.snyk.io/package/npm/exceljs
56. exceljs-community: https://www.npmjs.com/package/exceljs-community ; write-excel-file: https://gitlab.com/catamphetamine/write-excel-file
57. pdfmake: https://github.com/bpampuch/pdfmake
58. jsPDF and advisories: https://github.com/parallax/jsPDF ; https://github.com/advisories/GHSA-f8cm-6447-x5h2 ; https://github.com/advisories/GHSA-95fx-jjr5-f39c
59. react-pdf: https://github.com/diegomura/react-pdf
60. Typst: https://github.com/typst/typst ; typst.ts: https://github.com/Myriad-Dreamin/typst.ts
61. AG Grid Community vs Enterprise and Tree Data: https://www.ag-grid.com/javascript-data-grid/community-vs-enterprise/ ; https://www.ag-grid.com/javascript-data-grid/tree-data/
62. TanStack Table: https://github.com/TanStack/table
63. Glide Data Grid: https://github.com/glideapps/glide-data-grid
64. Plotly.js: https://github.com/plotly/plotly.js
65. Apache ECharts: https://github.com/apache/echarts
66. uPlot: https://github.com/leeoniya/uPlot
67. Yjs: https://github.com/yjs/yjs
68. Automerge: https://github.com/automerge/automerge
69. Hocuspocus: https://github.com/ueberdosis/hocuspocus
70. Liveblocks LICENSE and blog: https://github.com/liveblocks/liveblocks/blob/main/LICENSE ; https://liveblocks.io/blog/open-sourcing-the-liveblocks-sync-engine-and-dev-server
71. Electric repo and acquisition: https://github.com/neondatabase/electric ; https://electric.ax/blog/2026/08/11/electric-joining-databricks
72. Supabase repo, pausing and pricing: https://github.com/supabase/supabase ; https://supabase.com/docs/guides/platform/free-project-pausing ; https://supabase.com/pricing
73. PocketBase repo and migration discussion: https://github.com/pocketbase/pocketbase ; https://github.com/pocketbase/pocketbase/discussions/7841
74. (reserved — Firebase not re-checked)
75. dependency-graph: https://github.com/jriecken/dependency-graph
76. graphlib: https://github.com/dagrejs/graphlib
77. Univer: https://github.com/dream-num/univer
78. tudatpy: https://github.com/tudat-team/tudatpy
79. Registry metadata: https://registry.npmjs.org/ and https://pypi.org/pypi/PACKAGE/json (queried 2026-12-21)
80. workerpool: https://github.com/josdejong/workerpool
81. Licence FAQs: GPL FAQ https://www.gnu.org/licenses/gpl-faq.html ; AGPL https://www.gnu.org/licenses/agpl-3.0.html ; MPL-2.0 FAQ https://www.mozilla.org/en-US/MPL/2.0/FAQ/ ; EPL-2.0 FAQ https://www.eclipse.org/legal/epl-2.0/faq/
