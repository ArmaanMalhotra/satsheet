# 04: Existing open-source (and vibecoded) attempts at a Valispace-like tool

*Research date: 2026-12-21. Every licence, star count and last-push date below was checked live with the GitHub API (`gh api repos/...`) on that day unless marked otherwise. "Unverified" means I could not confirm the claim from a primary source.*

---

## 1. Summary

**Bottom line: nobody has built an open-source, web-based, Valispace-style tool for small space teams that is mature, maintained and permissively licensed. Nothing is worth forking as a base. Several projects are worth borrowing from: their data-model ideas, their UI patterns and their test cases.**

Key findings:

1. **No direct open-source clone of Valispace exists.** Searches on GitHub, Hacker News (Algolia API), AlternativeTo and the general web turned up no project that calls itself an open-source Valispace [1][2][59][60]. The only Valispace-named repositories are Valispace's own MIT-licensed API clients and integrations, plus interview-challenge repositories [56].
2. **The heavyweight open-source concurrent-design platforms are real, but they are the wrong shape for us.**
   - **CDP4-COMET** (Starion, formerly RHEA) is the ESA CDF reference tool. Its web app, server and desktop app are **AGPL-3.0**, its SDKs are **LGPL**, and it is built on C#/.NET/Blazor [7]–[12].
   - **DLR Virtual Satellite 4** is **EPL-2.0** and an Eclipse/Java desktop app. Its last formal release was 4.18.0 in November 2024 [16]–[18].
   - **CEDESK** (Skoltech) is **Apache-2.0** but has been dormant since 2022. It is a Java desktop client [19]–[21].
   - **Nanospace/NSS** (ISAE-SUPAERO) is **AGPL-3.0**, web-based (Angular + Neo4j), but its code host `sourceforge.isae.fr` no longer resolves [22]–[25].
   - **SysON** (Obeo/Eclipse) is an active, web-based SysML v2 modeller (EPL-2.0). It is a diagramming tool, not a budgets tool [26].

   All of these are built for ECSS-trained engineers in agencies, not for a student team that needs a live mass/power table by Friday.
3. **There is a 2025–2026 wave of small, often AI-assisted ("vibecoded") CubeSat budget tools.** Examples are ARA1421, EPS Calculator, CubeSat-Budget-Tool, System Budget Studio and SpaceMissionStudio [34]–[41]. Every one has 0–1 stars, a single author and no evidence of a real team using it. Several show clear AI-agent commit trailers. The most ambitious one, *System Budget Studio* (an offline power/mass/thermal/link tool with XLSX/PDF export), **now returns HTTP 404**. It was deleted or made private after a run of releases up to v2.4.0 [34]. This is direct evidence of the risk we face: vibecoded tools appear fast and vanish fast, and none has yet earned an engineering team's trust.
4. **Closed, free-to-use web competitors are appearing**: Defiant Smallsat [57], Vesper [58] and Cascade Designer [48]. None is open source. That makes open source, trustworthy maths and self-hosting our real differentiators.
5. **The best borrowable assets are:**
   - **The ECSS-E-TM-10-25 data model as implemented in COMET.** It provides ElementDefinition/ElementUsage, Parameter with *computed / manual / reference* value switch, Option, finite states (≈ modes) and ParametricConstraint (≈ requirement checks) [13]. We take the **concepts only, not the AGPL code**.
   - **Oneil** (MPL-2.0, Care Weather): parameters with units, limits, min/max extreme-case propagation and built-in tests [32].
   - **Cascade's `spacelink`** (MIT) and **`pylink`** (BSD-3) for link budget maths and test vectors [48][49].
   - **Steven Jenkins' `rollupTree`/`massProps`** (MIT, R): rollup semantics, including RSS uncertainty [54].
   - **The MIT-licensed hobby tools** (ARA1421, EPS Calculator, BAC notebooks) as cross-check test cases [36][37][55].

**Recommendation: build fresh under a permissive licence (MIT or Apache-2.0).** Steal ideas, not code, from anything copyleft. Section 6 has the details.

---

## 2. Method and limitations

- **GitHub:** I ran about 70 repository searches through `gh search repos`. Queries included "valispace", "mass budget", "power budget cubesat", "link budget", "cubesat design tool", "spacecraft budget", "concurrent design", "mbse", "SysML v2", "requirements management", "systems engineering tool", "product tree", "cubesat designer", "spacecraft power" and "mass properties rollup". I then pulled metadata for about 80 candidate repositories via `gh api` [1]. GitHub search returns at most the top results per query, so very obscure repositories can be missed.
- **Hacker News:** I queried the Algolia API for "valispace", "systems engineering tool" (Show HN), "cubesat" (Show HN), "MBSE", "spacecraft design" (Show HN), "satellite budget" and "hardware requirements engineering tool" [2]–[6].
- **Reddit: not accessible.** Both the fetch tool and the search tool are blocked from reddit.com, and general web searches for r/cubesat or r/aerospace threads about Valispace alternatives returned nothing indexed. **Reddit sentiment is therefore unverified.** A human should spend 15 minutes searching r/cubesat, r/aerospace and r/systems_engineering.
- **Academic sources:** I ran web searches for theses and papers (Politecnico di Torino, ISAE-SUPAERO, UPM, Strathclyde, Cal Poly). Several PDFs (HAL, Springer) were behind bot protection or paywalls, so their contents are summarised from abstracts and search snippets and marked as such.

---

## 3. Candidate table

Legend for "Fork?": **No** = not useful as a base. **Borrow** = take ideas, test cases or data-model concepts. **Use** = could be a dependency or library. Licence flags: ⚠️ copyleft (GPL/AGPL/LGPL/EPL/MPL/EUPL), ⛔ not open source.

### 3a. Direct attempts: budgets / systems-engineering tools for small spacecraft

| Project | What it is | Licence (SPDX) | Stars | Last push | Stack | Maturity | Fork? |
|---|---|---|---|---|---|---|---|
| **System Budget Studio** (0h3xn4) [34] | Offline desktop and CLI tool: power, mass, thermal and RF link budgets from one YAML spacecraft model; XLSX/PDF/DOCX/JSON/CSV export | Unknown (repo gone) | n/a | **Repo 404 on 2026-12-21** | Desktop, YAML | Releases up to v2.4.0 seen in search index, then removed | No (gone); the idea is a useful reference |
| **SpaceMissionStudio** (0h3xn4) [35] | Desktop app for mission analysis on top of Basilisk (sister of the above) | Basilisk fork ISC; app **EUPL-1.2** ⚠️ | 1 | 2026-12-21 | Python desktop | v2.30.0; 95 of the last 100 commits carry AI-agent trailers | No |
| **ARA1421** [36] | Local-first CubeSat mass/volume, orbit-average power, eclipse battery and UHF link budget | MIT | 0 | 2026-12-18 | Node 22, zero dependencies, local JSON API | 8 commits; tests against hand calculations | Borrow (test cases) |
| **EPS Calculator** [37] | Client-side EPS sizing workbench: components, custom modes, BOL/EOL, eclipse, cell arrangements | **No licence file** (all rights reserved by default) | 0 | 2026-12-01 | React, TypeScript, Vite | v1.0, 11 commits | Borrow ideas only (no licence) |
| **CubeSat-Budget-Tool** [38] | Text-to-CubeSat design: parts database, mass/power/cost checks, 3D layout, STEP export, AI via Claude | **No licence file** | 0 | 2026-10-31 | Python server and JS front end | 28 of 55 commits AI-trailered | No |
| cubesat-power-systems [39] | Educational power-budget model | MIT | 1 | 2026-10-24 | Python | Author says eclipse is not modelled in detail | No |
| cubesat-power-budget (AbdelrahmanBassemAli) [40] | Orbit-average power, eclipse from beta angle, battery sizing | MIT | 0 | 2026-11-15 | Jupyter | 5 commits | Borrow (eclipse/beta check) |
| cubesat-budget (anshulec23-cloud) [41] | 3U sizing: orbit, eclipse, passes, power, UHF link, "validated eclipse model" | MIT | 0 | 2026-11-22 | MATLAB | 1 commit | Borrow (cross-check) |
| **UTAT Architect** [33] | University of Toronto Aerospace Team's systems-engineering design library (optical, electrical, thermal models, trade studies) | **Unlicense** (public domain) | 9 | 2024-04-02 | Python library | 385 commits, then dormant | Borrow (model library) |
| **Oneil** (Care Weather) [32] | Design-specification language: parameters, units, limits, extreme-range calculation, tests | **MPL-2.0** ⚠️ (file-level copyleft) | 20 | 2026-12-03 | Rust and Python | v1.0.1 (Sept 2026), used in-house by a satellite company | Borrow (concepts) |
| Ephemeris [31] | Systems engineering and requirements app: stakeholders, requirements, functions, products, V&V, Gantt | MIT | 78 | 2023-03-02 | JS, NW.js desktop (+ web demo) | Last release v9.20.11 (May 2020); successor "Ephemeris-next" has no licence | Borrow (UI ideas) |
| SpaDes / matlab-spacecraft-design (Cornell SEAK Lab) [63] | Spacecraft design/sizing scripts | No licence | 1 / 11 | 2025 / 2016 | Python / MATLAB | Research code | No |
| SmallSat-MBSE (thesis) [64] | MS thesis: Capella models plus Python budget code | No licence | 0 | 2025-11-06 | Capella, Python | Thesis artefact | Borrow (reading) |

### 3b. Concurrent-design and MBSE platforms (heavyweight)

| Project | What it is | Licence (SPDX) | Stars | Last push | Stack | Fork? |
|---|---|---|---|---|---|---|
| **CDP4-COMET Web CE** [7] | Web app for ECSS-E-TM-10-25 concurrent design | **AGPL-3.0** ⚠️ (common library Apache-2.0) | 6 | 2026-12-18 (web-10.1.1) | C#, Blazor, DevExpress | No; borrow data model |
| COMET WebServices CE [10] | Server and REST API | **AGPL-3.0** ⚠️ | 16 | 2026-12-16 | C#/.NET, PostgreSQL (per docs) | No |
| COMET IME CE [11] | Desktop client and Excel integration | **AGPL-3.0** ⚠️ | 30 | 2026-12-21 | C# WPF | No |
| COMET SDK CE / SDKP [8][9] | C# and Python SDKs for the data model | **LGPL-3.0** / **LGPL-2.1** ⚠️ | 14 / 3 | 2026-12 | C#, Python | Borrow (class model as reference) |
| ESA OCDT [15] | Older ESA open concurrent design tool | ESA Community Licence (restricted to ESA member-state entities; not OSI) ⛔ | n/a | Superseded by COMET in ESA Academy [14] | .NET/Excel | No |
| **DLR Virtual Satellite 4** (Core, CEF) [16][17] | MBSE and concurrent engineering for DLR's CEF | **EPL-2.0** ⚠️ | 38 / 10 | 2026-02 / 2025-01 | Java, Eclipse RCP | No |
| **CEDESK** (Skoltech) [19][20] | Collaborative parametric conceptual design | **Apache-2.0** | 4 | 2022-09-01 | Java desktop client and server | No (dormant); borrow ideas |
| **Nanospace / NSS** (ISAE-SUPAERO) [22]–[25] | Web concurrent design for CubeSats | **AGPL-3.0** ⚠️ | n/a | Code host offline | Angular, Neo4j, REST | No |
| **SysON** [26] | Web graphical and textual SysML v2 modeller | **EPL-2.0** ⚠️ (+ LGPL parts) | 372 | 2026-12-19 (v2026.11.5) | Java (Sirius Web) and React | No |
| OpenMBEE MMS / View Editor [27] | Model repository and web document views for Cameo/MagicDraw models | Apache-2.0 | 31 / 48 | 2026-12 / 2025-11 | Java, AngularJS | No |
| OpenSysML / sysml_view_editor [27] | New (Aug 2026) SysML v2 runtime in Go; sandbox browser SysML v2 editor | Apache-2.0 | 84 / 3 | 2026-12-21 | Go, TypeScript | Watch (possible future SysML v2 import/export) |
| Eclipse Capella + Basic Mass viewpoint [28] | Desktop MBSE (Arcadia); add-on rolls mass from leaves to parents | **EPL-2.0** ⚠️ | 358 / 6 | 2026-12-21 | Java, Eclipse | No |
| Gaphor [29] | Desktop UML/SysML modeller (used by the Nanospace SysML parser [24]) | Apache-2.0 | 2,307 | 2026-12-16 | Python, GTK | No |
| SysML v2 Pilot Implementation [30] | OMG reference implementation | **EPL-2.0 / LGPL-3.0** ⚠️ | 276 | 2026-12-16 | Java | No |

### 3c. Requirements-oriented open-source tools

| Project | What it is | Licence | Stars | Last push | Relevance |
|---|---|---|---|---|---|
| **StrictDoc** [45] | Text-based requirements and documentation, HTML/ReqIF/PDF export | Apache-2.0 | 503 | 2026-12-21 | Candidate dependency or export format (see 05_building_blocks) |
| Doorstop [46] | Requirements in version control (YAML) | **LGPL-3.0** ⚠️ | 718 | 2026-12-07 | Reference |
| rmtoo [47] | Requirements management toolchain | **GPL-3.0** ⚠️ | 233 | 2025-09-26 | Reference only |
| **VeriReq** [43] | Browser workbench for space-project requirements: NASA/DoD/ECSS/CCSDS profiles, trace, verification closure, ReqIF/Excel | Apache-2.0 | 1 | 2026-12-04 | Borrow (requirement quality rules, verification fields); v0.2, AI-assisted |
| OpenSESA [42] | Django systems-engineering platform: requirements, interfaces/N2, V&V, baselines, GSN safety | **AGPL-3.0** ⚠️ | 1 | 2026-06-18 | Borrow ideas only |
| PeriapSys [44] | AI-assisted Phase 0/A functional decomposition and requirement synthesis (ECSS-E-10-05A) | **AGPL-3.0** ⚠️ | 1 | 2026-04-24 | No |

### 3d. Calculation libraries worth reusing or cross-checking (full treatment in `05_building_blocks_and_licences.md`)

| Project | Purpose | Licence | Stars | Last push |
|---|---|---|---|---|
| **spacelink** (Cascade Space) [48] | RF and link budget Python library; powers Cascade's commercial Designer | MIT | 58 | 2026-12-09 |
| **pylink** [49] | Link budget DAG solver | BSD-3-Clause | 46 | 2024-06-07 |
| SatLink [50] | Satellite downlink budget, ITU-R atmospheric models | MIT | 36 | 2024-10-30 |
| Link-Budget-Toolbox [51] | Modular link budget (TU Delft student project) | **GPL-3.0** ⚠️ | 13 | 2021-06-11 |
| link-budget (igorauad) [52] | Link budget CLI | **GPL-3.0** ⚠️ | 22 | 2023-03-22 |
| MIT STAR Lab Optical-Link-Budget [53] | Optical links | **LGPL-3.0** ⚠️ | 30 | 2026-11-24 |
| **rollupTree / massProps** (S. Jenkins) [54] | General tree rollup; mass properties with uncertainty | MIT | 4 / 1 | 2026-02 |
| BAC power and link budget notebooks [55] | marimo notebooks: per-face illumination, modes, battery SOC, AMSAT/IARU-style link table | MIT (repo) | 1 | 2026-12-17 |
| Basilisk [62] | Astrodynamics simulation | ISC | 440 | 2026-12-21 |

### 3e. Closed or free-to-use web tools (not forkable; UX and competitive reference)

| Product | Notes |
|---|---|
| **Defiant Smallsat** [57] | "Free all-in-one CubeSat & SmallSat design software": real-time mass/power/link/data budgets, pass prediction, PDF reports, AI copilot. Licence not stated, so treat as proprietary. No product tree, modes-per-component or requirements mentioned. |
| **Vesper** [58] | "PCPartPicker for spacecraft": component database with live mass/power/link margins and interface checks. Free sign-up; closed. Founder discussed it on HN [5]. |
| **Cascade Designer** [48] | Commercial comms-design platform built on the open `spacelink` library. |
| **Reqlio** [59] | Proprietary hosted EU requirements tool positioning itself as a Valispace alternative. |
| Sysmodeler.ai [6] | AI-native SysML modelling, commercial. |
| OpenC3 COSMOS [61] | Ground C2, not systems engineering. ⛔ Its LICENSE.md is now the "OpenC3 Builder's License V2". This is source-available but **not open source**: it bans hosted-service use and competing products. Worth knowing because it shows the space-software licence landscape shifting. |

---

## 4. Detailed entries (serious candidates)

### 4.1 CDP4-COMET Community Edition (Starion Group, formerly RHEA) [7]–[14]

- **What it is:** The open implementation of **ECSS-E-TM-10-25A** (the ESA engineering design model data-exchange standard). It consists of a server (WebServices), a desktop client with Excel integration (IME), a Blazor web app, and SDKs in C# and Python. ESA chose CDP4-COMET as its preferred CDF software [12], and ESA Academy's 2025 Concurrent Engineering Challenge requires COMET [14].
- **Licences:**
  - Web app, server and IME are **AGPL-3.0**. The web app carries a GPL §7 additional permission for bundled components with incompatible licences, such as DevExpress.
  - `COMET.Web.Common` is **Apache-2.0**.
  - The SDK is **LGPL-3.0** and SDKP is **LGPL-2.1** [7]–[11].
- **Activity:** Very active. Web release web-10.1.1 came out on 2026-12-16.
- **Why not fork:**
  1. **AGPL** would force our whole hosted product to be AGPL.
  2. **C#/.NET/Blazor plus DevExpress** (a commercial UI library) is a poor fit for vibecoding and for free hosting.
  3. The ECSS model is heavy. It has Iterations, DomainsOfExpertise with ownership, Subscriptions, Publications, Options and Finite-State lists, which is far more ceremony than a 10-person student team will tolerate.
  4. It has no built-in orbit, eclipse or link analysis. ESA CDF subsystem engineers do those in their own tools.
- **What to borrow (concepts only, not code):** The ECSS-E-TM-10-25 vocabulary, verified as classes in the SDK source [8]:
  - `ElementDefinition` (a reusable component type) vs `ElementUsage` (an instance in the tree). This is how Valispace-style "catalogue part used three times" works.
  - `Parameter` / `ParameterOverride` with a **`ParameterSwitchKind` of COMPUTED / MANUAL / REFERENCE**. Each parameter carries a computed value, a manually entered value and a reference value, plus a switch that says which one is live [13]. This is an elegant answer to "estimate vs. measured vs. datasheet" and maps directly onto maturity margins.
  - `PossibleFiniteStateList` / `ActualFiniteState`: state-dependent parameter values. **This is exactly "power per operating mode".**
  - `Option`: design alternatives (trade studies).
  - `RequirementsSpecification` / `Requirement` / `ParametricConstraint`: requirements carrying machine-checkable constraints on parameters. **This is our green/red requirement.**
  - Being able to import or export ECSS-E-TM-10-25 JSON later would give ESA-Academy alumni an exchange path. That is a *later* feature, not v1.

### 4.2 DLR Virtual Satellite 4 [16]–[18]

- **What it is:** DLR's MBSE tool, in use since 2007 at the Bremen Concurrent Engineering Facility. VirSat 4 has a customisable data model extended by "concepts" (plug-ins that add data types, UI and functionality). Product lines are Core, CEF and FDIR.
- **Licence:** **EPL-2.0**. The DLR name and logo are trademarks.
- **Activity:** Last formal release **4.18.0 (2024-11-14)**. Snapshot builds in 2026. Core has 38 stars.
- **Stack:** Java 8+, Eclipse RCP and Sirius, desktop install, SVN/Git-backed model files.
- **Verdict:** Do not fork. It is desktop-only and Eclipse-heavy, EPL is weak copyleft, and development has slowed. **Borrow** the "concepts" idea: a small core model plus pluggable domain packs, such as a power pack, link pack and thermal pack. This is a good architectural pattern for us too.

### 4.3 CEDESK, Skoltech [19]–[21]

- **What it is:** "Concurrent Engineering Data Exchange Skoltech", built by Dominik Knoll and Nikolay Groshkov and released in 2017. It is a multi-user parametric model tree for conceptual design of space missions, with a Java client and server.
- **Licence:** **Apache-2.0**. This is the only permissive one in this class.
- **Activity:** Last push 2022-09-01, 4 stars. Dormant.
- **Useful artefact:** Its tool-comparison page [21] puts Valispace next to IDM-CIC, VirSat, OCDT, CDP and OpenMBEE. In that comparison, Valispace stands out as the only "own web UI" tool in the conceptual-design class.
- **Verdict:** Apache-2.0 would allow forking, but Java desktop plus dormancy means a rewrite would be needed anyway. Read its documentation [19] for the parameter-exchange model and its CEDL modelling language.

### 4.4 Nanospace / Nanostar Software Suite (ISAE-SUPAERO) [22]–[25]

- **What it is:** The closest academic precedent to our idea. It is a **web-based** concurrent engineering framework for CubeSat preliminary design, with an Angular GUI, a Neo4j graph database and a REST API. Expert tools plug in as web apps. It was presented at the Open Source CubeSat Workshop 2019 [22] and published at IEEE in 2021 [23] and in *Systems Engineering* in 2025 [25]. A related 2024 paper generates power and data budgets from a SysML model built in Gaphor. That paper's parser is **GPL-3.0**, hosted at `gitlab.isae-supaero.fr/preliminary-design/mbse-cubesat-sysml` [24].
- **Licence:** **AGPL-3.0**, according to the 2019 abstract [22].
- **Availability:** The original host, `sourceforge.isae.fr/projects/nanospace`, **does not resolve** (DNS failure on 2026-12-21). The ISAE GitLab did not respond within 30 s. I found no GitHub mirror. **Treat the code as effectively unavailable** unless the authors (T. Gateau, ISAE-SUPAERO) are contacted.
- **What to borrow:** The papers themselves.
  - The 2024 paper's SysML stereotypes (SystemComp, Battery, SolarArray, Transmitter, Receiver, Orbit, GroundStation, **OperatingMode**) are a clean, validated minimal ontology for CubeSat budgets [24].
  - Its stated limitations are a useful warning list for our scope: only nominal LEO modes, no safe/detumble modes, and no ΔV budget.
  - Emailing Gateau could get us academic validation partners.

### 4.5 SysON (Eclipse / Obeo) [26]

- Web-based graphical, textual and form editors for **SysML v2**, built on Sirius Web (Java backend, React frontend, Docker). It is very active (372 stars, monthly releases) and **EPL-2.0** with some LGPL.
- It does not do budget rollups, operating-mode power tables, orbit analysis or green/red requirement checks out of the box.
- **Verdict:** Not a base. If PULSE-A or later users want SysML v2 interoperability, plan a **SysML v2 textual export** later. OpenMBEE's new Apache-2.0 **OpenSysML** (Go, created August 2026) [27] could be a permissive parser to test against.

### 4.6 Oneil (Care Weather) [32]

- **What it is:** A design-specification language from Care Weather, a satellite company. A *model* is a set of parameters, independent or dependent through equations, with **units, limits, automatic extreme-range (min/max) propagation, built-in tests**, dependency trees, caching and change reports. There is a Rust CLI (v1.0.1, September 2026), a Python API and VS Code highlighting. It was posted as a Show HN in 2024 [3].
- **Licence:** **MPL-2.0**. This is file-level copyleft: modified Oneil files must stay MPL, but our own files can carry any licence. It is still the most "engineer-first" open-source model of parameters we found.
- **What to borrow:**
  - Propagate **min/nominal/max** with every value, the way Valispace's worst-case propagation works (a Valispace founder discussed it on HN [2]).
  - Units are first-class.
  - Every model ships with "reality-check tests".
  - Equations live next to their documentation.

  We could also offer Oneil import/export later.

### 4.7 UTAT Architect (University of Toronto Aerospace Team) [33]

- A Python library of analytical, object-oriented models (optical, electrical, mechanical, thermal, space systems) built by a **student CubeSat team** for trade studies. It is **Unlicense** (public domain), 385 commits, and dormant since April 2024.
- **Why it matters:** It is evidence that a real student team found spreadsheets insufficient and built its own tooling. It went the "code library" route, not the "web table" route. The models are public domain, so they can be ported freely, for example as calculation templates.

### 4.8 The vibecoded wave (2025–2026)

These are the "someone already vibecoded it" cases. None has users, but they show what is easy to build and what tends to be missing.

- **System Budget Studio** [34]. Release notes captured in the search index describe:
  - an offline desktop and CLI tool with one YAML spacecraft model;
  - power, mass, thermal and RF link budgets, with pass tables and an Eb/N0 explanation at the lowest-margin sample of a pass;
  - XLSX/PDF/DOCX/JSON/CSV exports with "byte-identical reports";
  - orbits imported from the author's SpaceMissionStudio.

  The v2.4.0 notes admitted that **52 of 55 equations lacked citations** and that the installers had not been tested on real machines. **The repository is now 404.** The same author's SpaceMissionStudio shows 95 of its last 100 commits with AI-agent trailers and ships `AGENTS.md` and `.claude/` [35]. Lesson: a polished-looking AI-built tool without cited, validated equations does not survive.
- **ARA1421** [36]: MIT, Node, zero dependencies, English/Portuguese/Spanish, tests against hand-computed values. Honest README limitations: a single average solar input, and a link budget that ignores atmospheric and pointing losses.
- **EPS Calculator** [37]: React/TypeScript/Vite, entirely client-side. It has the nicest UX ideas for the power page: modes, BOL/EOL toggle, equations shown with results, and explicit validation status. **No licence**, so we may read it but not copy it.
- **CubeSat-Budget-Tool** [38]: an LLM turns a mission sentence into a spec, picks parts from a 330-part database drawn from NASA's 2026 small-spacecraft state-of-the-art survey, checks mass and power, and produces a 3D layout. No licence. Its parts-database idea is notable, and a JSON extraction of the NASA SoA report also exists (HaralDev/nasa-smallsat-soa, which has no licence file; the underlying NASA report is a US-government work) [67].
- Others: VeriReq, OpenSESA, PeriapSys (requirements and functional tools [42]–[44]), and many single-commit student repositories.

**Pattern:** every one of them does *calculators*. None does the hard, valuable part of Valispace: **a shared, multi-user, versioned product tree where values are referenced by requirements and roll up live.** None validates its eclipse or pass numbers against an independent reference such as GMAT, STK or Orekit, with the exception of the single-commit MATLAB repo [41], which claims a validated eclipse model.

### 4.9 Ephemeris [31]

- A JS systems-engineering and requirements app by Stéphane Huart: stakeholders, requirements, functions and products linked together, a product breakdown, interface matrices, V&V, Gantt, and diagram generation. It is MIT, 78 stars and dormant since 2023. It is a desktop NW.js app with a web demo. The successor, Ephemeris-next (2022–2024), has no licence.
- There are **no numeric parameters or budgets**. It is useful for its UI ideas on requirement–product linking and traceability views.

### 4.10 Valispace's own public repositories [56]

- The Valispace organisation publishes **MIT**-licensed clients: ValispacePythonAPI (20 stars, last push October 2024), a MATLAB toolbox, an Excel plugin, a Google Docs add-on, an STK integration and `valifn-python`, the scripting-module runtime image.
- The Python client exposes REST resources named `valis/`, `components/`, `matrices/` and `project/`, plus `vali/functions/datasets/`. This confirms the core objects: **vali, component, matrix, dataset**.
- These are useful for (a) understanding the data model (see `01_valispace_product_and_internals.md`) and (b) **a future importer from Valispace**, which would be a strong migration hook. Re-implementing a compatible API *shape* is generally fine; using the Valispace *name or logo* is not (see the legal section of the main report).

---

## 5. Licence implications at a glance

| Licence | Found in | What it means if we copy code |
|---|---|---|
| MIT / BSD-3 / Apache-2.0 / ISC / Unlicense | spacelink, pylink, SatLink, CEDESK, OpenMBEE, Gaphor, StrictDoc, VeriReq, ARA1421, rollupTree, Basilisk, UTAT Architect | Free to reuse with attribution. Apache adds a patent grant and a NOTICE file. |
| **MPL-2.0** | Oneil | File-level copyleft. Modified MPL files stay MPL; the rest of our code is unaffected. |
| **LGPL-2.1/3.0** | COMET SDKs, Doorstop, MIT optical link | Can be linked as a library without relicensing our code. Changes to the library itself must be shared. Awkward in bundled JS. |
| **EPL-2.0** | Virtual Satellite, SysON, Capella, SysML v2 pilot | Weak copyleft at module level. Modified EPL files stay EPL, and there is a secondary-licence clause. |
| **EUPL-1.2** | SpaceMissionStudio app | Copyleft, compatible with GPL/AGPL. Avoid copying. |
| **GPL-3.0** | Link-Budget-Toolbox, igorauad/link-budget, rmtoo, Nanospace SysML parser | Copying code makes our distributed work GPL. |
| **AGPL-3.0** | COMET web, server and IME, Nanospace, OpenSESA, PeriapSys, nanoSatView (README claim) [65] | Copying code makes our **hosted** service AGPL too: users of the website must get the source. |
| No licence | EPS Calculator, CubeSat-Budget-Tool, SpaDes, Ephemeris-next | All rights reserved. Read for ideas only. |
| Source-available, not open source | OpenC3 COSMOS (Builder's License), ESA OCDT (community licence) | Do not use. |

**Practical rule for vibecoding:** tell the coding agent never to paste code from GPL, AGPL, EPL, EUPL or unlicensed repositories. Re-derive the equations from SMAD and textbooks, and use the MIT/BSD/Apache projects as **test oracles**: same inputs, compare outputs.

---

## 6. Fork or build?

### Recommendation: **build new**, permissively licensed (MIT or Apache-2.0). Do not fork.

Why:

1. **Nothing has the right shape.** The mature platforms (COMET, VirSat, SysON, Capella) are agency-grade, desktop or .NET/Java-heavy, and copyleft. The light tools (ARA1421, EPS Calculator and similar) are single-user calculators with no shared product tree, no requirement links and no collaboration. The gap between them is exactly the Valispace-for-small-teams niche, and it is **empty in open source**.
2. **Forking COMET (AGPL) or Nanospace (AGPL) would force our project to be AGPL**, and would tie a non-technical founder to C#/Blazor or Angular-plus-Neo4j codebases we did not design. Vibecoding works best on a codebase the AI wrote in a mainstream stack such as TypeScript/React, where we control every file.
3. **Permissive licensing maximises adoption** by student teams and startups. Startups are often wary of AGPL. Choosing AGPL ourselves is a legitimate option (it protects against closed SaaS forks, and would let us borrow AGPL code). That is a **decision for the founder**: see the decisions list in the main report.

### What to borrow (ranked by value)

| # | Borrow | From | How |
|---|---|---|---|
| 1 | Data-model concepts: definition vs usage; computed/manual/reference value switch; finite states = modes; options = trades; parametric constraints = requirement checks | ECSS-E-TM-10-25 via COMET [8][13] | Re-implement the concepts in our own schema. Standards concepts are not copyrightable code. |
| 2 | min/nominal/max propagation, units everywhere, model "tests" | Oneil [32] | Design idea |
| 3 | Link budget equations and test vectors | spacelink (MIT) [48], pylink (BSD) [49], SatLink (MIT) [50] | Port the maths to TypeScript or run Python in the browser (Pyodide); use their outputs as golden tests |
| 4 | Rollup semantics (sum, RSS uncertainty, overrides) | rollupTree / massProps (MIT) [54] | Port the algorithm and its documentation |
| 5 | Minimal CubeSat ontology (component, battery, solar array, transmitter, ground station, orbit, operating mode) | Luccisano et al. 2024 [24] | Design reference, citable in our docs |
| 6 | Cross-check test cases | ARA1421 (MIT) [36], BAC notebooks (MIT) [55], UTAT Architect (Unlicense) [33] | Golden-file tests |
| 7 | UX ideas: equations shown beside results, BOL/EOL toggle, validation badges, mode editor | EPS Calculator [37] (no licence: ideas only), Defiant Smallsat [57], Vesper [58] | Design inspiration |
| 8 | Requirement-quality rules and verification fields (method, status, evidence) | VeriReq (Apache-2.0) [43]; StrictDoc (Apache-2.0) [45] | Reuse or port; StrictDoc/ReqIF as an export format |
| 9 | Future interop: ECSS-E-TM-10-25 JSON, SysML v2 text, Valispace import | COMET [8], OpenSysML [27], ValispacePythonAPI (MIT) [56] | Later versions |
| 10 | Pluggable "concept" packs (power, comms, thermal) on a small core | Virtual Satellite [16] | Architecture pattern |

### People and organisations worth contacting (possible allies, validators, early users)

- **Thibault Gateau (ISAE-SUPAERO):** Nanospace author; could provide validation cases or test users [22]–[25].
- **Care Weather (Oneil):** a satellite startup that open-sourced its modelling language [32].
- **UTAT Space Systems (Toronto):** a student team that built its own systems-engineering tool [33].
- **Cascade Space:** maintains MIT `spacelink`; a natural link-budget partner [48].
- **Build a CubeSat / CubeSat Resources:** an MIT-licensed educational community with an existing audience of student teams [55].

---

## 7. Open questions / unverified

- **Reddit:** inaccessible to this agent. Search r/cubesat, r/aerospace and r/systems_engineering manually for "valispace", "mass budget tool" and "open source systems engineering".
- **Nanospace code:** status unknown, because the host is down. Email the authors.
- **UPM "Concurrent Design Application" (CEAS Space Journal, 2026):** an online CDA tool used with 24 master's students for a 6U CubeSat. The paper is paywalled, and code or licence are unknown [69].
- **Politecnico di Torino thesis tools** [68]: spreadsheet/MATLAB budget tools. Covered in `03_current_tools_landscape.md`.
- **System Budget Studio:** whether it was moved, relicensed or abandoned is unknown (repo 404).
- **Defiant Smallsat, Vesper:** pricing, team and licence are not disclosed on their landing pages.

---

## Sources

1. GitHub repository search and REST API (`gh search repos`, `gh api repos/...`), queries run 2026-12-21. https://docs.github.com/rest
2. Hacker News Algolia search, "valispace". https://hn.algolia.com/api/v1/search?query=valispace&hitsPerPage=50 (includes Valispace founder comment on worst-case propagation, item 18794869)
3. Show HN: Oneil, design specification language for rapid system modeling (2024-07-09). https://news.ycombinator.com/item?id=40920013
4. Show HN: Spacelink, link budget / comm system modeling Python library (2025-12-12). https://news.ycombinator.com/item?id=46250136
5. HN thread, "A Guide to CubeSat Mission and Bus Design" (Vesper discussion). https://news.ycombinator.com/item?id=47906666
6. Show HN: Sysmodeler.ai (2025-08-08). https://news.ycombinator.com/item?id=44835547
7. STARIONGROUP/COMET-WEB-Community-Edition. https://github.com/STARIONGROUP/COMET-WEB-Community-Edition
8. STARIONGROUP/COMET-SDK-Community-Edition (and wiki). https://github.com/STARIONGROUP/COMET-SDK-Community-Edition
9. STARIONGROUP/COMET-SDKP-Community-Edition. https://github.com/STARIONGROUP/COMET-SDKP-Community-Edition
10. STARIONGROUP/COMET-WebServices-Community-Edition (LICENSE). https://github.com/STARIONGROUP/COMET-WebServices-Community-Edition/blob/development/LICENSE
11. STARIONGROUP/COMET-IME-Community-Edition. https://github.com/STARIONGROUP/COMET-IME-Community-Edition
12. Starion: CDP4-COMET product page. https://www.stariongroup.eu/services-solutions/system-engineering/concurrent-design/cdp4-comet/ ; User manual (Aug 2024): https://www.stariongroup.eu/wp-content/uploads/2024/10/CDP4-COMET-User-Manual-Aug-2024.pdf
13. COMET SDK `ParameterSwitchKind.cs` (COMPUTED / MANUAL / REFERENCE). https://github.com/STARIONGROUP/COMET-SDK-Community-Edition/blob/development/CDP4Common/AutoGenPoco/ParameterSwitchKind.cs
14. ESA Academy: Concurrent Engineering Challenge 2025. https://www.esa.int/Education/ESA_Academy/Concurrent_Engineering_Challenge_2025_Applications_Open_to_Universities
15. ESA OCDT. https://ocdt.esa.int/ ; ESA OCDS archive page: https://www.esa.int/Enabling_Support/Space_Engineering_Technology/CDF/Open_Concurrent_Design_In_the_CDF
16. virtualsatellite/VirtualSatellite4-Core. https://github.com/virtualsatellite/VirtualSatellite4-Core
17. virtualsatellite/VirtualSatellite4-CEF. https://github.com/virtualsatellite/VirtualSatellite4-CEF
18. DLR: Virtual Satellite. https://www.dlr.de/en/sc/research-transfer/software-solutions/virtual-satellite
19. CEDESK website and documentation. https://cedesk.github.io/ ; https://cedesk.github.io/documents/CEDESK-documentation.pdf
20. cedesk/data-exchange. https://github.com/cedesk/data-exchange
21. CEDESK tool comparison. https://cedesk.github.io/comparison/
22. Gateau & Senaneuch, "Cubesat Subsystems Preliminary Design: Nanostar Software Suite (NSS) First Prototype", Open Source CubeSat Workshop 2019. https://events.libre.space/event/3/contributions/54/
23. Gateau et al., "Open-source Framework for the Concurrent Design of CubeSats", IEEE 2021. https://ieeexplore.ieee.org/document/9582549/ ; https://oatao.univ-toulouse.fr/28699/
24. Luccisano, Salas Cordero, Gateau, Viola, "Open-Source Data Formalization through MBSE for Concurrent Preliminary Design of CubeSats", *Aerospace* 11(9):702, 2024. https://www.mdpi.com/2226-4310/11/9/702
25. Gateau et al., "Hierarchical Planning Applied to the Preliminary Design of CubeSats: Nanospace Study", *Systems Engineering*, 2025. https://incose.onlinelibrary.wiley.com/doi/10.1002/sys.21803
26. eclipse-syson/syson. https://github.com/eclipse-syson/syson
27. OpenMBEE: https://github.com/Open-MBEE/exec-mms ; https://github.com/Open-MBEE/exec-ve ; https://github.com/Open-MBEE/OpenSysML ; https://github.com/Open-MBEE/sysml_view_editor
28. Eclipse Capella: https://github.com/eclipse-capella/capella ; Basic viewpoints: https://github.com/eclipse-capella/capella-basic-vp ; Add-ons: https://mbse-capella.org/addons.html
29. gaphor/gaphor. https://github.com/gaphor/gaphor
30. Systems-Modeling/SysML-v2-Pilot-Implementation. https://github.com/Systems-Modeling/SysML-v2-Pilot-Implementation
31. shuart/ephemeris. https://github.com/shuart/ephemeris ; https://github.com/shuart/Ephemeris-next
32. careweather/oneil. https://github.com/careweather/oneil
33. utat-ss/architect. https://github.com/utat-ss/architect
34. 0h3xn4/SystemBudgetStudio (HTTP 404 on 2026-12-21; release pages seen in search index, e.g. v2.4.0). https://github.com/0h3xn4/SystemBudgetStudio/releases/tag/v2.4.0
35. 0h3xn4/basilisk_space-mission-studio (SpaceMissionStudio). https://github.com/0h3xn4/basilisk_space-mission-studio
36. allyxzs/ara1421. https://github.com/allyxzs/ara1421
37. Tarun-create8/eps-calculator. https://github.com/Tarun-create8/eps-calculator
38. edy3490/CubeSat-Budget-Tool. https://github.com/edy3490/CubeSat-Budget-Tool
39. pedroosccoh-cloud/cubesat-power-systems. https://github.com/pedroosccoh-cloud/cubesat-power-systems
40. AbdelrahmanBassemAli/cubesat-power-budget. https://github.com/AbdelrahmanBassemAli/cubesat-power-budget
41. anshulec23-cloud/cubesat-budget. https://github.com/anshulec23-cloud/cubesat-budget
42. edevbuild/OpenSESA. https://github.com/edevbuild/OpenSESA
43. intelligent-design-llc/verireq. https://github.com/intelligent-design-llc/verireq
44. ClearEdge-Scouting/PeriapSys. https://github.com/ClearEdge-Scouting/PeriapSys
45. strictdoc-project/strictdoc. https://github.com/strictdoc-project/strictdoc
46. doorstop-dev/doorstop. https://github.com/doorstop-dev/doorstop
47. florath/rmtoo. https://github.com/florath/rmtoo
48. cascade-space-co/spacelink. https://github.com/cascade-space-co/spacelink ; Docs: https://cascade-space-co.github.io/spacelink/ ; Cascade Designer: https://cascade.space/designer/ ; Seed funding: https://www.businesswire.com/news/home/20250724004279/en/Cascade-Space-Announces-$5.9M-Seed-Funding-to-Build-End-To-End-Space-Communication-Platform
49. harrison-caudill/pylink. https://github.com/harrison-caudill/pylink
50. cfragoas/SatLink. https://github.com/cfragoas/SatLink
51. LMaiorano/Link-Budget-Toolbox. https://github.com/LMaiorano/Link-Budget-Toolbox
52. igorauad/link-budget. https://github.com/igorauad/link-budget
53. MIT-STARLab/Optical-Link-Budget. https://github.com/MIT-STARLab/Optical-Link-Budget
54. jsjuni/rollupTree and jsjuni/massProps (CRAN packages). https://github.com/jsjuni/rollupTree ; https://github.com/jsjuni/massProps
55. buildacubesat/bac-utils. https://github.com/buildacubesat/bac-utils ; CubeSat Resources tools page: https://cubesat-resources.space/development/tools/
56. Valispace GitHub organisation and ValispacePythonAPI. https://github.com/valispace ; https://github.com/valispace/ValispacePythonAPI
57. Defiant Smallsat. https://defiantsmallsat.com/
58. Vesper. https://vesperastro.com/
59. Reqlio: Valispace alternative page. https://reqlio.eu/valispace-alternative
60. AlternativeTo: Valispace alternatives. https://alternativeto.net/software/valispace/
61. OpenC3/cosmos (LICENSE.md, "OpenC3 Builder's License V2"). https://github.com/OpenC3/cosmos
62. AVSLab/basilisk. https://github.com/AVSLab/basilisk
63. Cornell SEAK Lab: https://github.com/seakers/SpaDes ; https://github.com/seakers/matlab-spacecraft-design
64. pkline11/SmallSat-MBSE. https://github.com/pkline11/SmallSat-MBSE
65. m0Zahed/nanoSatView. https://github.com/m0Zahed/nanoSatView
66. LunCoSim/lunco-sim (Apache-2.0 collaborative co-simulator; not a budgets tool). https://github.com/LunCoSim/lunco-sim
67. HaralDev/Space-Systems-Engineering-Resources and HaralDev/nasa-smallsat-soa. https://github.com/HaralDev/Space-Systems-Engineering-Resources ; https://github.com/HaralDev/nasa-smallsat-soa
68. Politecnico di Torino thesis, "Concurrent design of miniaturised spacecraft: tools for supporting the system definition and sizing". https://webthesis.biblio.polito.it/29583/1/tesi.pdf
69. "Concurrent engineering as a pedagogical tool: a cubesat preliminary design experience in higher education", *CEAS Space Journal*, 2026 (paywalled; abstract and snippet only). https://link.springer.com/article/10.1007/s12567-026-00730-2
