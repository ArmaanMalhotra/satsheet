# 03 — What small space teams use today (current tools landscape)

*Research date: 2026-12-21. I used live web searches, primary sources where possible, and the GitHub API for repository licences and release dates. Inline citations [n] refer to the Sources list at the end. **[UNVERIFIED]** marks a claim I couldn't confirm from a primary source. **[INFERENCE]** marks my own judgement.*

---

## TL;DR

1. **Spreadsheets still win for student CubeSat teams, and for good reasons.** They are free, everyone already knows them, Google Sheets is shared in real time, and well-known templates exist: Jan King's AMSAT/IARU link-budget workbook [44], the University of Hawaii "Artemis CubeSat Kit" power-budget workbook [45], and the community CubeSat Resources mass-budget template [46]. A Politecnico di Torino team built its 2023 budget tool, "3SD", in **Excel**. They considered MATLAB and Python apps and chose Excel anyway [4]. Even ESA's Concurrent Design Facility still does per-discipline maths in **Excel workbooks** that sync by hand ("Rebuild"/"Submit") with the COMET database [14].
2. **Spreadsheets fail in predictable places.** Values drift between copies. Units are implicit. Margins get stacked or hidden. Orbit numbers (eclipse time, pass durations) are pasted in as static values from STK, GMAT or MATLAB and go stale when the orbit changes [45]. Requirements live in a separate document with no live link to the budget, and nothing tells you when a requirement goes red. Spreadsheet-error research finds errors in most audited operational spreadsheets: 86–94% in better-method audits, though the exact rates are disputed [51].
3. **Orbit tools are separate silos.** STK no longer has a free tier: the free base model ended after v12.2, and STK Cloud was shut down on 31 Dec 2025 [35][36]. MATLAB's `satelliteScenario` (Aerospace Toolbox) does eclipse and access analysis well but needs licences [39]. GMAT (Apache-2.0, R2026a released Apr/May 2026) is free but is a heavy desktop tool [41]. Most teams end up with home-made Python scripts (sgp4/Skyfield) whose output gets typed into the spreadsheet [46].
4. **The "proper" MBSE / concurrent-design tools are open source or free, but they are desktop-first, heavyweight, and built for agencies or for SysML specialists:**
   - **ESA OCDT** is effectively dead. Its site no longer resolves and Wikipedia lists it as unmaintained [11].
   - Its successor **CDP4-COMET** (Starion, formerly RHEA) is actively maintained (releases Dec 2026). Its components are **AGPL-3.0** (server, desktop and web apps) and **LGPL-3.0** (SDKs) [13]. ESA Academy uses it to teach student CubeSat teams [16].
   - **DLR Virtual Satellite** is EPL-2.0, Java/Eclipse RCP desktop software. Its last release was 4.18.0 (Nov 2024) [19].
   - **Capella** is EPL-2.0, Eclipse desktop software, actively released (v7.1.1, Nov 2026). It is an architecture tool with a steep learning curve, not a budget tool [21][22].
   - **SysON** is a web-based SysML v2 modeller (EPL-2.0, release v2026.11.0) [26].
   None of them gives a small team a "type a battery mass and watch the total and the requirement update" experience out of the box.
5. **The academic CubeSat-specific tools are papers, not products.**
   - **GREATCUBE+** (FH Wiener Neustadt + TU Dresden) is a MATLAB-based Phase 0/A sizing tool. I found no public download or licence; access is "in the framework of mutual cooperations" [1][2].
   - **PoliTo** has produced several theses and papers (3SD in Excel, a MATLAB budget tool, a SysML/Gaphor model with a GPLv3 parser), but nothing packaged for other teams [4][5][6].
   - **ISAE-SUPAERO's Nanospace** (web GUI + database + API, **AGPLv3**) is the closest academic analogue to what we want. It is research-grade and has limited visibility [7][8].
6. **New commercial and freemium web competitors exist.**
   - **Space Mission Designer** is a browser app with a free tier that covers orbit, eclipse, passes, power, data and link budgets on top of Orekit. Its marketing does not mention a product tree, mass roll-up or requirements, and it is not open source [37][38].
   - **Altium's Requirements Portal** (formerly Valispace) starts at about $995/yr through Altium Develop [54].
   - **Flow Engineering** charges $150–300 per editor per month [56].
   - **Sedaro**, **Istari** and **Cameo** are enterprise or defence products with quote-only pricing [32][57][58].
7. **The gap:** no free, open-source, zero-install web tool combines (a) a product tree with live mass, power and data roll-ups and margins, (b) operating modes, (c) orbit-derived eclipse and passes that *feed* the budgets automatically, (d) a link budget, and (e) requirements that turn green or red automatically. Every existing option covers one or two of these five.

---

## 1. Spreadsheets (Excel / Google Sheets)

### 1.1 What is out there

| Template / workbook | Maker | Licence / cost | What it covers |
|---|---|---|---|
| **AMSAT/IARU Link Model** (Jan King, W3GEY/VK4GEY). Rev 2.5.x "Annotated Link Model System" with 13 interconnected worksheets; Rev 1.6 basic analog-transponder version (Jan 2013) | AMSAT / IARU | Free "for amateurs and non-commercial satellite developers" [44] | Uplink and downlink link budgets with every gain/loss term annotated. It is the de facto student link-budget template; several versions circulate (2.4.1, 2.5.3, 2.5.5) and I couldn't confirm which is latest [44] **[UNVERIFIED: latest version]** |
| **Artemis CubeSat Kit Power Budget** | Hawaii Space Flight Lab / Univ. of Hawaii (textbook *A Guide to CubeSat Mission and Bus Design*, F. Zhu) | Book CC BY 4.0; no separate licence stated for the template [45] | Sheets for component list → on/off per mode → power by mode → mode sequence → energy over an orbit. **Generation input comes from STK** (1-orbit/24-h sim exported via Reports & Graphs to .csv); per-panel reporting "requires STK Pro" [45] |
| **CubeSat Resources Mass Budget Template** | buildacubesat community (GitHub `buildacubesat/CubeSat-Resources`, CC0-1.0, active Dec 2026) | Free, CC0 [46] | Component mass vs form-factor limits (1U–12U, 2 kg/U per CDS 14.1). Margin by maturity: **30% for datasheet values down to 5% for a measured flight part** [46]. This maps directly onto our "maturity margin" field |
| **BIRDS Project power analysis** | Kyushu Institute of Technology (2022) | Published paper | Worked 1U power budget against beta angle: about 36 min eclipse at β=0°, about 35 min at β=30°, none at β=73°, plus measured on-orbit generation from the Tsuru satellite [46]. **Useful validation data** |
| **"Power Budgets for Mission Success"** | Clyde Space (2011 CubeSat Workshop slides) | Free slides | Orbit-average power and how to avoid negative budgets [47] |
| **3SD — Small Space Systems Design** | Politecnico di Torino MSc thesis (A. Pettinicchio, 2023) | Thesis only, not distributed | Excel workbook plus a component database. Outputs power, energy, mass and link budgets. See §3 [4] |
| **NASA Small Spacecraft Technology State-of-the-Art report** (annual; latest May 2026) | NASA Ames SmallSat Institute | Public domain | **Not a template.** It is a component and technology reference (power, propulsion, etc.) that teams mine for typical specs. The 2014 edition gave the power subsystem as 20–30% of spacecraft mass; that is dated [48] |

Smaller items: free one-page web calculators such as HawkLogic's mass and power-by-mode calculators [60] and NovaSolver's CubeSat power simulator [61], plus team-published Excel budgets (e.g., Georgia Tech "CUBe-eyes", ASU Phoenix) [46][64].

### 1.2 Why teams stay on spreadsheets

- **Zero cost and zero install.** Google Sheets gives real-time co-editing and comments. Students already know it.
- **Transparency.** Every number is visible and every formula can be inspected. Reviewers in a PDR/CDR can follow the arithmetic. This is why the Jan King workbook is trusted: every link-budget term is annotated [44].
- **Flexibility.** Any new budget (pointing, thermal, data) is just another tab. CubeSat Resources explicitly says "a spreadsheet is fine" for a requirements traceability matrix and recommends one row per error term for a pointing budget [46].
- **Institutional precedent.** PoliTo considered MATLAB and Python apps and picked Excel because the other two "were more complex to carry on given the vastness of the database" [4]. ESA's own CDF started on an Excel "Integrated Design Model", and its domain experts still compute in Excel through the COMET Excel plugin [4][14].
- **Valispace's own marketing said it:** "most satellites are built with Excel" [52].

### 1.3 Where spreadsheets break (evidence and common failure modes)

1. **Copies drift; there is no single source of truth.** Valispace built its whole pitch on this [52]. A Bristol SmallSat paper on three successful university CubeSat programmes found that the teams used **GitHub/GitLab as the "single source of truth"** for documents and code, plus Google Docs and Redmine. Budgets are not mentioned as living anywhere structured [49].
2. **Static orbit numbers.** Eclipse duration, sunlight fraction and pass counts are computed once in STK, GMAT or MATLAB and pasted in. The Artemis template literally imports an STK .csv [45]. When the orbit (altitude, inclination, LTAN, launch date) changes, the power and data budgets quietly go stale.
3. **Margin errors.** Common mistakes listed by practitioners: peak loads used instead of duty-cycle-weighted averages; beginning-of-life power instead of end-of-life; a mild beta angle assumed instead of the worst case; the array assumed sun-pointing while the satellite tumbles; and **margins stacked across subsystems**, which can make a feasible design look infeasible [60]. CubeSat Resources: the mass budget "is the simplest to maintain and the one most often neglected until it's too late" [46].
4. **No units and no types.** mW vs W and g vs kg are the classic silent errors. **[INFERENCE]** This is the most likely cause of the "first wrong number" that makes engineers abandon a tool.
5. **Requirements are disconnected.** The requirement ("dry mass ≤ 4 kg") sits in a Word or Sheets RTM. Nothing turns it red when the budget crosses the line.
6. **Formula errors are endemic.** Field audits using sound methods found errors in at least 86% of operational spreadsheets, and 88% of 113 audited spreadsheets since 1995 contained errors [51]. Other reviewers dispute Panko's cell-error rates, but agree that errors are common [51].
7. **Student turnover.** NASA's CubeSat lessons-learned guide warns that long-running programmes face "substantial risks due to student and staff workforce transitions" [50]. A spreadsheet's logic often lives in one graduate's head.

**What we should copy from spreadsheets:** visible formulas, free-form tabs, CSV and XLSX in and out, comment threads, and a table-first UI. **[INFERENCE]** Our tool must feel like "a spreadsheet that understands spacecraft", not like an MBSE tool.

---

## 2. MATLAB / Python / STK / GMAT scripts

| Tool | Maker | Licence / cost | Platform | Notes for small teams |
|---|---|---|---|---|
| **Ansys STK** (formerly AGI) | Ansys, now part of Synopsys (Synopsys closed its acquisition of Ansys on 17 Jul 2025 **[UNVERIFIED: secondary source]**) | Commercial, quote-only. The free base model ended after STK 12.2; **STK Cloud discontinued 31 Dec 2025**, and paid subscribers lose access on 1 Mar 2026 [35][36]. Free 14-day licences come with certification training; academic licences go through the Ansys Academic Program [36] | Windows desktop | Industry standard for access and eclipse, and still used in student labs (Hawaii exports STK reports to .csv for the power sheet [45]; ESA Academy's Sept 2025 workshop used STK alongside COMET [16]). Losing the free tier means **student teams increasingly lack an easy eclipse/pass source**. A competitor estimates commercial seats at "tens of thousands of dollars per seat per year" [37] **[UNVERIFIED: vendor estimate]** |
| **MATLAB Aerospace Toolbox — `satelliteScenario`** | MathWorks | Commercial. Many universities have campus licences. Student pricing in 2026 is reportedly about $119/yr subscription **[UNVERIFIED]** [40] | Desktop / MATLAB Online | `eclipse()` uses a dual-cone Earth model by default, and access analysis is built in [39]. Excellent for scripts, but output is not linked to a shared budget. Example: a Nov 2026 MIT-licensed GitHub repo "cubesat-budget" (MATLAB: orbit, eclipse, passes, power and UHF link) — a one-off project with no stars [43] |
| **NASA GMAT** | NASA GSFC | **Apache-2.0**, free; R2026a released (SourceForge announcement Apr 2026; GitHub release 6 May 2026) [41] | Desktop (Win/Mac/Linux), scripting | Powerful and validated, but a mission-design tool with a steep learning curve. Eclipse/occultation location was improved in R2026a [41] |
| **Python: sgp4, Skyfield, poliastro → hapsira, Orekit (Java/Python)** | Community / CS GROUP | sgp4 MIT (active Nov 2026); Skyfield MIT (active Sep 2026); **poliastro MIT, archived Oct 2023**; hapsira (poliastro fork) MIT, last push May 2024; Orekit Apache-2.0 (active Dec 2026) [43] | Scripts / notebooks | CubeSat Resources recommends "Python scripts using SGP4 for propagation and pass prediction" over large commercial packages "for most teams" [46]. A community site now ships **marimo notebooks** for link budget, power budget and orbital lifetime, which it says are "not validated against flight data" [46] |
| **NASA 42**, **Basilisk** | NASA GSFC; CU Boulder AVS Lab | Open source; Basilisk ISC (active Dec 2026) [42] | Desktop / Python | ADCS and dynamics simulators. PULSE-A uses 42 for ADCS and orbital dynamics [62] |

**PULSE-A specifically:** its published ConOps names NASA 42, Ansys Zemax, CubeSpace D2S2 (power generation and ADCS power estimate), Thermal Desktop and Fusion360. It does **not** name a budget tool, spreadsheets, STK or GMAT [62]. Published numbers usable for validation: 3U bus, about 3.8 kg vs 4.8 kg max, 6.9 W max per panel, about 12 W requirement, 2s3p 7.2 V battery, an ISS-like 51.64°/450 km orbit used for thermal analysis [62]. **[INFERENCE]** Their budgets very likely live in spreadsheets; ask them.

**What we learn:** the maths teams trust comes from SGP4 + a cylindrical or dual-cone shadow model (MATLAB defaults to dual-cone [39]). We need to match those tools to within seconds on eclipse duration and pass times, and we can use MATLAB, GMAT and Skyfield outputs as test oracles.

---

## 3. Politecnico di Torino (PoliTo) budget tools: what actually exists

There is **no single named, distributed "PoliTo budget tool"**. What exists is a cluster of theses and papers from the PoliTo space systems group (Corpino, Stesina, Viola, Battipede) and its CubeSat Team, which flew e-st@r-I in 2012 and e-st@r-II in 2016 [65]:

1. **3SD (Small Space Systems Design)**, MSc thesis by A. Pettinicchio, supervised by S. Corpino, G. Ammirante and F. Stesina, AY 2023/24 [4].
   - An **Excel workbook** plus an Excel database of CubeSat components (drawn from literature and from the ESA and NASA state-of-the-art reports).
   - Guides Phase 0–B sizing and generates **power, energy, mass and link budgets**. Implementation options considered: "MatLab App, Python App, Excel Workbook"; Excel won [4].
   - Validated on the **SPEISAT / Spei Satelles** mission: tool mass 2593 g (2734 g with margin) vs actual 2688.15 g (2930 g), an error of 3.5% (6.7% with margin) [4]. **The SPEISAT mass table in the thesis is a published per-component dataset we can use for validation.**
   - The thesis reviews OCDT, COMET and Valispace, and notes that Valispace is "not open source" [4].
2. **MATLAB tool for automated calculation of CubeSat budgets with margins**, MSc thesis by E. Hoxha, 2023, done with the company Space Products and Innovation (SPiN) [5]. It simulates orbit and attitude across parameter ranges; its main output is power and data over an orbit. It is a company thesis, so availability is unlikely. A follow-on thesis extended it to a 1U parametric mechanical/thermal model.
3. **Open-source SysML CubeSat model and parser**, Luccisano (PoliTo), Salas Cordero, Gateau (ISAE-SUPAERO) and Viola, *Aerospace* 11(9):702, 2024 [6].
   - A SysML model with stereotypes **SystemComp, Battery, SolarArray, Transmitter, Receiver, Orbit, GroundStation, OperatingMode**, plus a Python parser that **only works with Gaphor**.
   - Demonstrated power and data budgets for a case study.
   - Code is on ISAE GitLab (`gitlab.isae-supaero.fr/preliminary-design/mbse-cubesat-sysml`) under **GPLv3** [6]. The GitLab host did not respond when I tried it on 2026-12-21.
   - **Its stereotype list is a good sanity check for our data model.**
4. **COMET at PoliTo.** A search snippet from a later PoliTo thesis says PoliTo began moving its concurrent-engineering facility to COMET in August 2022 **[UNVERIFIED: snippet only, full text not read]**.

**Verdict:** there is nothing to fork. The value is in the **validation data (SPEISAT)**, the **data-model ideas (the stereotype list)**, and the evidence that even a strong engineering school chose Excel for usability.

---

## 4. GREATCUBE+

- **What:** a conceptual design tool for CubeSats (Phase 0/A) with three layers: **empirical** (trade-off from flown missions), **analytical** (refinement) and **numerical** (final assessment) [1][2]. It recommends COTS components to match requirements and supports several payload types. It is single-payload; for multi-payload missions it advises using the heaviest, most power-hungry payload as the input [1].
- **Who:** University of Applied Sciences Wiener Neustadt (FHWN), Austria, with TU Dresden. Authors include Girardello, Tajmar and Scharlemann. Published in *CEAS Space Journal* (2024, vol. 16, p. 375) and *J. Spacecraft & Rockets* 61:217 (2024) [1][2].
- **Tech:** the CEAS abstract mentions a hybrid genetic algorithm in **MATLAB** [1] **[UNVERIFIED: full text paywalled]**.
- **Claimed accuracy:** about 100% on volume, about 90% on mass and about 80% on power generation vs real CubeSats (authors' own validation) [2].
- **Availability / licence:** **no public download or licence found.** The paper states it "will be used for the design process of future CubeSats at the FHWN and will be offered in the framework of mutual cooperations with other teams" [3].
- **Status:** an academic research tool; no release history.
- **Lesson:** a database of flown missions for "empirical" first guesses is a nice later feature (e.g., "typical 3U EPS mass"). It is not a v1 need. Its own authors say it "cannot substitute a team of engineers" [1].

---

## 5. ESA OCDT → CDP4-COMET, the CDF, and ECSS-E-TM-10-25

### 5.1 ECSS-E-TM-10-25A (the data-model standard)
- An ECSS technical memorandum (20 Oct 2010) standardising data exchange for **Phase 0/A concurrent design**.
- **Annex A** is the information model (SEIM, UML). **Annex B** is the reference data library (parameter types, disciplines). **Annex C** defines the web-service API and exchange file format. **Annex D** gives informative notes on margins and reference frames [11].
- Core concepts, from the CDP4 data-model docs [15]:
  - **ElementDefinition** (defined once) and **ElementUsage** (used many times; the equivalent of a SysML Part).
  - **Parameters** owned by a **DomainOfExpertise**.
  - **ParameterOverride** and **ParameterSubscription**, so other disciplines consume values without owning them.
  - **Options** (design alternatives).
  - **PossibleFiniteStateList / ActualFiniteState**, used for **operating modes**: a parameter can be state-dependent, e.g. power per mode.
  - **ParameterValueSet** with **MANUAL / COMPUTED / REFERENCE** values and a switch selecting which one is active [14][15].
  The exact value-switch enumeration is **[UNVERIFIED]**.
- **Why it matters to us:** it is the only published, agency-backed data model for exactly our problem (product tree, parameters, modes as states, ownership, published values). We should **borrow its concepts** (definition vs usage, state-dependent parameters, owner/subscriber, manual vs computed values, published snapshots) and **consider Annex C JSON export later** for interoperability with COMET. We don't need to implement the whole standard. **[INFERENCE]**

### 5.2 OCDT (Open Concurrent Design Tool)
- ESA's client/server implementation: an Excel add-in, REST API and PostgreSQL. It was used in ESA's CDF for about 8 years and 150+ studies [10][11].
- **Licence:** "ESA Community open source", distributed **only to qualified OCDT Community members** (ESA member-state entities), so not OSI open source [17].
- **Status: dead.** Replaced by COMET in the CDF in January 2022 [4][10]. Wikipedia lists it as "no longer maintained" [11]. `ocdt.esa.int` **did not resolve** when I tried it on 2026-12-21.

### 5.3 CDP4-COMET (Starion Group, formerly RHEA Group)
- **What:** the ECSS-E-TM-10-25 Annex A/C implementation now used by ESA's CDF. It is "fully backward compatible" with OCDT [10]. It is built in C# on .NET with PostgreSQL. Components:
  - **COMET-IME**: Windows desktop app with an Excel add-in.
  - **COMET-WEB**: Blazor web app.
  - **COMET-WebServices**: the server.
  - SDKs in C#, Java, TypeScript and Python [13].
- **Licences (GitHub, checked 2026-12-21) [13]:**
  - COMET-WebServices: **AGPL-3.0**
  - COMET-IME: **AGPL-3.0** with linking exceptions
  - COMET-WEB: **AGPL-3.0**
  - COMET-SDK (C#): **LGPL-3.0**
  - SDKJ (Java): LGPL-3.0
  - **SDKTs (TypeScript): LGPL-3.0**, last push Dec 2022
  - SDKP (Python): LGPL-2.1
  - CDP4-COMET-MODELS (example models): **CC-BY-4.0** [18]
  Starion notes that the Community Edition "relies on open source and proprietary licensed components" [12].
- **Maintenance:** very active. SDK 30.3.2 and web-10.1.1 were released 16 Dec 2026; IME 11.1.0 on 22 Sep 2026 [13].
- **How ESA actually uses it:** domain experts open a per-discipline **Excel workbook**, click **Rebuild** to pull parameters (including subscribed ones from other domains), compute in Excel, set the switch to COMPUTED, then **Submit**. Sync is manual. The example is a power engineer sizing an array from payload power subscriptions [14].
- **Student use:** ESA Academy's **CubeSat Concurrent Engineering Workshop** (e.g., 23–27 Feb 2026, ESEC-Galaxia) has university CubeSat teams use CDP4-COMET. Eligibility is limited to ESA Member/Associate states and Canada [16].
- **Good:** a rigorous, standard-based data model; ownership and subscriptions; options and states; mass and power budget reports [4]; an ESA pedigree; free Community Edition.
- **Bad for a small team:**
  - Running your own server stack (Docker/PostgreSQL); the "real" client is Windows desktop plus Excel.
  - The concurrent-design session workflow assumes a facilitator and domain experts.
  - No built-in orbit, eclipse or pass computation.
  - No requirements-to-value pass/fail.
  - **AGPL** means we can't copy its server or web code into a permissively licensed project. **[INFERENCE]** For a US student team it is overkill.
- **Reuse:** concepts yes; code only via the LGPL SDKs, and only if we went .NET or TypeScript. The CC-BY sample models are useful test fixtures.

### 5.4 Nanospace / Nanostar Software Suite (ISAE-SUPAERO): academic analogue
- Built under the Interreg-SUDOE **NANOSTAR** project for academic CubeSat preliminary design: "a GUI, a database and an API", web-based GUI, ACID database [7][8].
- **Licence: AGPLv3.** The prototype was on `sourceforge.isae.fr/projects/nanospace` [8].
- Published through 2025 (Systems Engineering journal, hierarchical planning + DSMs) [7]. NSS v1.1 was cited in 2024, and its authors note that it lacks UML/SysML integration [6].
- **Status:** research-grade, low public visibility. **[UNVERIFIED: current code availability]**
- **Lesson:** the closest prior art to "web-based shared parameter store for CubeSat teams". Its AGPL licence means no copying into a permissive codebase.

---

## 6. DLR Virtual Satellite (VirSat)

- **What:** DLR's MBSE tool for spacecraft. Developed since 2007 by the DLR Institute of Software Technology and the Institute of Space Systems. Used in DLR's Concurrent Engineering Facility (CEF) in Bremen. Version 4 is a full redesign with an extensible data model built from "concepts" in a concept store [20].
- **Tech:** Java on Eclipse RCP (desktop). Product lines: Core, Research and "Powered by" [20]. Other repos include FDIR, CEF and DEV-IDE [19].
- **Licence:** **EPL-2.0** (weak copyleft at file level; generally compatible with linking from other licences) [19].
- **Status:** latest GitHub release **Release_4.18.0, 14 Nov 2024**; last push Feb 2026; 38 stars [19]. Maintained, but slowly.
- **Good:** real concurrent-engineering use at DLR; open source; modular concepts (the CEF concept contains mass/power budgets **[UNVERIFIED: exact concept contents]**).
- **Bad for a small team:** a desktop Eclipse download (Java); a small community; documentation aimed at DLR users; no web client; no orbit/eclipse coupling.
- **Reuse:** read its CEF concept for budget and margin semantics. Don't fork: Eclipse RCP is the wrong platform for "no installs".

---

## 7. Capella (Eclipse / Thales, Arcadia method)

- **What:** an open-source MBSE workbench implementing Thales's **Arcadia** method (operational → system → logical → physical architecture) [21].
- **Licence / cost:** **EPL-2.0**, free [21].
- **Platform:** Eclipse-based desktop app. Browser access exists only by hosting it: **Capella Collaboration Manager** (DB Netz/DSD-DBS, Apache-2.0) runs Capella in a browser session, and **py-capellambse** offers headless Python access [25].
- **Status:** very active. **v7.1.1 released 16 Nov 2026**; 358 stars [21].
- **Small-team evidence:**
  - A USU/Hawaii SmallSat paper (Neutron-2 CubeSat) chose Arcadia/Capella partly because it is open source, but found that "steep learning curves and complex tools must be addressed through additional tutorials and a robust library of reusable models". Use was "limited to a few students" [22].
  - Glasgow's **GU Orbit** student team adopted Arcadia + ESA TASTE and won a 2023 IAC award [23].
  - A Colombian 1U CubeSat (3ColStar) combined Agile methods with Capella [24].
- **Good:** free, mature, good for functional architecture and interfaces, a strong community.
- **Bad for us:** it is an architecture-modelling tool, **not a budget calculator**. Mass and power roll-ups need add-ons or scripts; there is no orbit, eclipse or link analysis; it needs a desktop install; and the method takes training.
- **Reuse:** nothing to fork. **[INFERENCE]** Possible future import of a Capella physical architecture as a product tree via py-capellambse.

---

## 8. Other MBSE / SysML tools (brief)

| Tool | Maker | Licence / cost | Platform | Status | Note for small teams |
|---|---|---|---|---|---|
| **Cameo Systems Modeler / CATIA Magic** | Dassault Systèmes (No Magic) | Commercial; reseller "starting at" about $1,266–1,298 for a 12-month term; no published list price; demo limited to 20 blocks [32] | Java desktop | Active | The SysML v1 industry standard (NASA, defence). Expensive and heavy. Academic research licence availability unclear [32] **[UNVERIFIED: academic price]** |
| **SysML v2 Pilot Implementation** | OMG SST / Systems-Modeling | EPL-2.0 [28] | Eclipse/Jupyter | Release "2026-10" on 2 Dec 2026 | SysML v2 was formally adopted by OMG in July 2025 [29]. It has a textual notation and a standard API, which makes it a good **future export target** |
| **SysON** | Obeo / Eclipse | **EPL-2.0** [26] | **Web** (Sirius-Web; Docker) | v2026.11.0 (Nov 2026); releases about every 8 weeks; 372 stars [26][27] | The most modern open-source web SysML v2 modeller. 2026 releases added expressions and requirements [27]. Still a modelling tool, not a budget tool; Obeo sells enterprise and SaaS versions [27] |
| **Eclipse Papyrus** | Eclipse / CEA | EPL-2.0 | Desktop; **Papyrus-Web** since Apr 2026 [30] | Active | SysML 1.6; SysML v2 goes through SysON [30] |
| **Gaphor** | Community | Apache-2.0 (REUSE-licensed) [31] | Desktop (Python/GTK) | Active Dec 2026, 2.3k stars [31] | Simple UML/SysML tool used by the PoliTo/ISAE CubeSat model [6] |
| **OpenMBEE (MMS / Flexo)** | NASA JPL-origin community | Apache-2.0 [34] | Server + web | Active Dec 2026 | Model management for Cameo models; enterprise-oriented |
| **Innoslate** | SPEC Innovations | Commercial; **free academic tier with a .edu address** (full features; a 2018 post cited a 2,000-entity/project limit) [33] | **Web (cloud)** | Active | The only polished web MBSE + requirements tool with a free student tier. Generic, not spacecraft-aware: no orbit, eclipse or link maths [33] **[UNVERIFIED: current academic limits]** |
| **CubeSat System Reference Model (CSRM)** | INCOSE Space Systems WG / OMG | OMG profile | Cameo profile | — | A SysML starting point for CubeSats [46] |

---

## 9. Commercial and Valispace-like competitors (brief)

| Product | What it is | Price | Platform | Relevance |
|---|---|---|---|---|
| **Valispace → Altium "Requirements Portal"** | Requirements + "valis" (engineering values) + components + budgets. Acquired by Altium (Feb 2024, about $20M per Dealroom **[UNVERIFIED]**) [55] | Included in **Altium Develop, from $995/yr with unlimited users**; 30-day trial; one aggregator lists $499/user/yr (conflicting) [54] | Web | The product we're replacing. Old Valispace student case studies (KTH MIST mass/power budgets, Sherbrooke QMSat sponsorship, ISU workshop) now redirect to Altium pages [53] |
| **Flow Engineering** | Requirements and engineering-value tool for hardware teams ("agentic") | Basic $150, Pro $300 per editor/month; no free tier found [56] | Web | Strong UX benchmark. Too expensive for students |
| **Jama Connect, IBM DOORS, Trace.Space, Reqlio** | Requirements management | Enterprise, quote-only; Reqlio positions itself as an EU-hosted Valispace alternative [59][63] | Web / desktop | Requirements only; no spacecraft budgets |
| **Sedaro** | Spacecraft digital-twin simulation (SaaS) | Quote-only annual SaaS, tiered by compute [57] | Web | Simulation-heavy; defence focus |
| **Istari Digital** | "Digital thread" layer over Cameo, MATLAB, CAD, etc. | Enterprise | Web / self-host | Defence integration; not for students [58] |
| **Space Mission Designer (SMD)** | **Browser** mission analysis: SGP4/Orekit propagation, eclipse, ground-station access, power (SoC), data budget, RF link budget, constellations | **Free tier** (usage-capped, viewer sharing); Pro about $25/mo per a vendor blog [37][38] | Web | **Closest new competitor on the orbit side.** Its marketing mentions no product tree, mass roll-up, margins-by-maturity or requirements [38]. Closed source; maker not named on the site. Our differentiators: open source, product tree + requirements, transparency |
| **HawkLogic, NovaSolver calculators** | Free one-page mass/power/eclipse calculators | Free | Web | Shows demand. Single-user, no persistence, not linked |
| **Ansys STK, Ansys ModelCenter, 3DEXPERIENCE** | Enterprise mission analysis and MDAO | Expensive | Desktop | Out of reach for most student teams [35][36] |

---

## 10. What people actually say (community evidence)

- **Reddit:** targeted searches for r/cubesat, r/aerospace and r/systems_engineering discussions about budget tools **returned no indexable threads** through my search tools. **[UNVERIFIED: community sentiment on Reddit]** I recommend asking PULSE-A and posting a short survey to r/cubesat as primary research.
- **SmallSat Conference (Berthoud, Univ. of Bristol, SSC19-WKIII-07)** [49]:
  - All three successful university programmes studied (Stanford, Michigan MXL, Bristol) used **a version-controlled central repository (GitHub/GitLab) as the single source of truth**. MXL used Redmine, Slack and Google Docs.
  - Teams found it "difficult to motivate the students to prepare documentation when they are working outside the curriculum".
  - Cites a **40% failure rate** for university missions.
  - **[INFERENCE]** Our tool should integrate with GitHub-style workflows (export to a repo, diffable JSON or YAML) and must have near-zero documentation overhead.
- **NASA CubeSat Information & Lessons Learned (2023):** systems-engineering students "help to bridge the gap between various sub teams, technical requirements, budgets, and schedules"; workforce transitions are a major risk [50].
- **CubeSat Resources (community handbook, CC0):** recommends simple spreadsheets and Python SGP4 scripts; links the Jan King and Artemis workbooks; says no good data-budget template exists [46]. **This confirms the data budget, linked to passes, is an open gap.**
- **Academic reviews:** Gateau et al. (2022) say few efforts "really propose an Open-Source set of tools and a method to attain a preliminary design", a gap they identified in student training [7]. Luccisano et al. (2024) cite "fragmentation in data storage" and tools that "focus on proprietary software that not everyone has access to" [6].
- **New one-off GitHub projects keep appearing.** Examples: MATLAB "cubesat-budget" (Nov 2026, MIT) and Python "CubeSat-Budget-Tool" (Oct 2026, no licence) [43]. An "offline SystemBudgetStudio" project was listed in search results but its repo now returns 404. **[INFERENCE]** Lots of people are building the same calculator alone; nobody has built a shared, maintained one.

---

## 11. Comparison table

Legend: ✅ built in · ◐ partial or needs add-on/scripting · ❌ no

| Tool | Licence / cost | Install? | Product tree + live roll-up | Modes / power per mode | Orbit-aware eclipse/passes feeding budgets | Link budget | Requirements with auto pass/fail | Last release / activity | Fit for a 10–60 person student team |
|---|---|---|---|---|---|---|---|---|---|
| Excel / Google Sheets templates | Free / M365 | Sheets: none | ◐ (manual formulas) | ◐ (Artemis template) | ❌ (pasted from STK etc.) | ✅ (Jan King) | ❌ | n/a | **High today**, but error-prone |
| MATLAB Aerospace Toolbox | Paid (campus licence common) | Yes / MATLAB Online | ❌ | ◐ scripted | ✅ (scripts, not linked) | ◐ (Satcom Toolbox) | ❌ | R2026a | Medium (analysis only) |
| STK | Paid; no free tier since 12.2; Cloud killed 2025 | Yes (Windows) | ❌ | ◐ (EPS module) | ✅ | ✅ | ❌ | 13.1 (2026 R1) **[UNVERIFIED]** | Low (cost) |
| GMAT | Apache-2.0, free | Yes | ❌ | ❌ | ✅ (not linked) | ❌ | ❌ | R2026a (May 2026) | Low–medium |
| Python (sgp4/Skyfield/Orekit) | MIT / Apache | Yes (dev env) | ❌ | ◐ | ✅ (DIY) | ◐ DIY | ❌ | Active 2026 | Medium (needs a coder) |
| PoliTo 3SD / MATLAB tool | Thesis only | — | ◐ | ◐ | ❌ | ✅ | ❌ | 2023 | n/a (not distributed) |
| GREATCUBE+ | Not public | — | ◐ (sizing) | ◐ | ◐ | ◐ | ❌ | 2024 papers | n/a |
| ESA OCDT | ESA community only | Yes + Excel | ✅ | ✅ (states) | ❌ | ❌ | ❌ | Dead (replaced 2022) | None |
| CDP4-COMET CE | AGPL-3.0 apps / LGPL-3.0 SDKs, free | Server + Windows/Excel (web app exists) | ✅ | ✅ (finite states) | ❌ | ❌ | ◐ (has requirements objects **[UNVERIFIED: auto pass/fail]**) | Dec 2026 | Low–medium (server, training) |
| Nanospace (ISAE) | AGPLv3 | Server | ◐ | ◐ | ◐ (linked tools) | ◐ | ❌ | Research (2025 paper) | Low (research-grade) |
| DLR Virtual Satellite | EPL-2.0, free | Yes (Eclipse RCP) | ✅ | ◐ | ❌ | ❌ | ◐ | 4.18.0 (Nov 2024) | Low |
| Capella | EPL-2.0, free | Yes (Eclipse) | ◐ (add-ons) | ◐ (modes/states modelling) | ❌ | ❌ | ◐ (links, no numeric check) | 7.1.1 (Nov 2026) | Low–medium (learning curve) |
| SysON (SysML v2) | EPL-2.0, free | Self-host web | ◐ (expressions) | ◐ | ❌ | ❌ | ◐ | 2026.11 | Low–medium |
| Cameo | ≈$1.3k+/seat/yr | Yes | ◐ (parametrics) | ◐ | ❌ (plug-ins) | ❌ | ◐ | Active | Low (cost, skill) |
| Innoslate | Free academic | No (web) | ◐ | ◐ | ❌ | ❌ | ✅ (generic) | Active | Medium (generic) |
| Altium Requirements Portal (ex-Valispace) | from ≈$995/yr | No (web) | ✅ | ✅ | ❌ (needs scripts) **[UNVERIFIED]** | ◐ (via valis/scripts) | ✅ | Active | Medium (cost) |
| Flow Engineering | $150–300/editor/mo | No | ◐ | ◐ | ❌ | ❌ | ✅ | Active | Low (cost) |
| Space Mission Designer | Freemium, closed | No (web) | ❌ (not advertised) | ◐ | ✅ | ✅ | ❌ | Active (2026) | Medium (orbit side only) |
| **Our tool (target)** | **Permissive OSS, free hosted** | **No (web)** | **✅** | **✅** | **✅ (feeds budgets live)** | **✅** | **✅** | — | **High** |

---

## 12. Gap our tool fills

1. **One live model instead of five disconnected files.** Today a team keeps a mass sheet, a power sheet with an STK .csv pasted in, a Jan King link workbook, a data-budget tab (if any), and an RTM in Word. No free tool connects all five. COMET and VirSat connect parameters but not orbits or requirements checks. SMD connects orbits and power but not the product tree or requirements. Valispace/Altium connects most of it, but it is paid, closed, and has no native orbit engine **[UNVERIFIED for Altium]**.
2. **Orbit-aware budgets that update themselves.** Change altitude, inclination or LTAN (or paste a new TLE), and eclipse fraction, pass count and minutes per day recompute and flow into the energy balance and data budget. Nobody in the free or open space does this inside a budget tool. With STK's free tier gone, demand for this has risen [35][36].
3. **Requirements that turn green or red automatically against live values.** This is standard in Valispace, Flow and Innoslate, and absent from every free spacecraft-specific tool.
4. **Zero install, free, open source, permissive licence.** Every open alternative is either desktop Eclipse/Windows (Capella, VirSat, COMET-IME) or AGPL server software (COMET, Nanospace). A permissively licensed (e.g., Apache-2.0 or MIT) browser app that a team can use hosted or self-host is unique. **[INFERENCE]**
5. **Built for student-team realities.** Fast onboarding (minutes, not a training course). Templates prefilled from the Artemis/CubeSat Resources patterns. Maturity-based margins (30% → 5%) [46]. XLSX/CSV round-trip so nobody is locked in. Diffable JSON export to GitHub, because that is where successful teams keep their "single source of truth" [49]. PDF export for PDR/CDR.
6. **Trust through transparency and validation.** Show every formula, as spreadsheets and the Jan King workbook do. Publish a validation suite against GMAT, MATLAB `satelliteScenario`, Skyfield, the BIRDS eclipse numbers (≈36 min at β=0°), the SPEISAT mass table, and PULSE-A's own figures.

### What we should reuse or learn (not fork)

| From | Take |
|---|---|
| ECSS-E-TM-10-25 / COMET | Definition-vs-usage, state-dependent parameters (modes), owner/subscriber, MANUAL vs COMPUTED values, published snapshots; later, Annex C JSON export; CC-BY sample models as fixtures [13][15][18] |
| COMET Excel workflow | Let engineers keep spreadsheet-style computations: a "formula" field plus XLSX round-trip [14] |
| Jan King AMSAT/IARU workbook | The term-by-term link budget layout reviewers expect [44] |
| Artemis power template | The component × mode on/off matrix → power by mode → orbit energy balance flow [45] |
| CubeSat Resources mass template | Maturity-based margin table (30% → 5%) [46] |
| Luccisano et al. SysML stereotypes | Entity checklist: SystemComp, Battery, SolarArray, Transmitter, Receiver, Orbit, GroundStation, OperatingMode [6] |
| PoliTo 3SD / SPEISAT; BIRDS; PULSE-A ConOps | Published numbers for regression tests [4][46][62] |
| HawkLogic error list | Built-in sanity checks: EOL vs BOL, worst-case beta, duty-cycled loads, no margin stacking [60] |
| SysML v2 / SysON | A future export target for teams who graduate to MBSE [26][28] |

**Licence cautions for reuse:** COMET apps and server are **AGPL-3.0**, Nanospace is **AGPLv3**, and the PoliTo/ISAE parser is **GPLv3**. Don't copy their code into a permissive project. LGPL SDKs (COMET) can be *linked* but add obligations. EPL-2.0 (Capella, VirSat, SysON) is weak copyleft and generally safe to depend on, but modified EPL files must stay EPL. Orbit libraries (sgp4, Skyfield, satellite.js: MIT; Orekit: Apache-2.0) are permissive [13][19][21][26][43].

---

## Sources

1. Girardello et al., "GREATCUBE+: conceptual design tool for CubeSat's design," *CEAS Space Journal* 16:375 (2024). https://link.springer.com/article/10.1007/s12567-023-00509-9 (ADS: https://ui.adsabs.harvard.edu/abs/2024CEAS...16..375G/abstract)
2. "Conceptual Development of CubeSat Missions with GREATCUBE+: Methodology and Possible Applications," *J. Spacecraft & Rockets* 61:217 (2024). https://arc.aiaa.org/doi/10.2514/1.A35741
3. ResearchGate record of [2] (availability statement). https://www.researchgate.net/publication/375274130_Conceptual_Development_of_CubeSat_Missions_with_GREATCUBE_Methodology_and_Possible_Applications
4. A. Pettinicchio, "Concurrent design of miniaturised spacecraft: tools for supporting the system definition and sizing," MSc thesis, Politecnico di Torino, 2023. https://webthesis.biblio.polito.it/29583/ (PDF: https://webthesis.biblio.polito.it/29583/1/tesi.pdf)
5. E. Hoxha, "Development of a MATLAB tool for Automated Calculation of CubeSat Budgets with Margins," MSc thesis, Politecnico di Torino / Space Products and Innovation, 2023. https://webthesis.biblio.polito.it/27925/
6. G. Luccisano, S. Salas Cordero, T. Gateau, N. Viola, "Open-Source Data Formalization through Model-Based Systems Engineering for Concurrent Preliminary Design of CubeSats," *Aerospace* 11(9):702 (2024). https://www.mdpi.com/2226-4310/11/9/702
7. T. Gateau, S. Salas Cordero, J. Puech, R. Vingerhoeds, "Nanospace and Open-source Tools for CubeSat Preliminary Design: Review and Pedagogical Use-case," 4th SSEA, Barcelona, 2022. https://upcommons.upc.edu/handle/2117/370802 ; follow-up: Gateau et al., *Systems Engineering* (2025). https://incose.onlinelibrary.wiley.com/doi/10.1002/sys.21803
8. "Cubesat Subsystems Preliminary Design: Nanostar Software Suite (NSS) First Prototype," Open Source CubeSat Workshop 2019. https://events.libre.space/event/3/contributions/54/
9. Gateau et al., "Open-source framework for the concurrent design of CubeSats," IEEE ISSE 2021. https://hal.science/hal-03514139v1/file/Gateau_28699.pdf
10. ESA, "COMET upgrade for ESA's mission design centre," 13 Apr 2022. https://www.esa.int/Enabling_Support/Space_Engineering_Technology/COMET_upgrade_for_ESA_s_mission_design_centre
11. Wikipedia, "ECSS-E-TM-10-25A." https://en.wikipedia.org/wiki/ECSS-E-TM-10-25A
12. Starion Group, "CDP4-COMET." https://www.stariongroup.eu/services-solutions/system-engineering/concurrent-design/cdp4-comet/
13. Starion Group GitHub repositories, licence and release metadata checked via the GitHub API on 2026-12-21: https://github.com/STARIONGROUP/COMET-SDK-Community-Edition , https://github.com/STARIONGROUP/COMET-WebServices-Community-Edition , https://github.com/STARIONGROUP/COMET-IME-Community-Edition , https://github.com/STARIONGROUP/COMET-WEB-Community-Edition , https://github.com/STARIONGROUP/COMET-SDKTs-Community-Edition
14. ESA CDF COMET documentation, "COMET Excel Plugin." https://comet.io.esa.int/content/2-domain-expert/13-excel.html
15. CDP4 Data Model Documentation. https://comet-dev-docs.mbsehub.org/
16. ESA Academy, "Apply for the CubeSat Concurrent Engineering Workshop 2026." https://www.esa.int/Education/ESA_Academy/Apply_for_the_CubeSat_Concurrent_Engineering_Workshop_2026
17. H.-P. de Koning et al., "Open Concurrent Design Tool: ESA Community Open Source Ready to Go!" https://www.researchgate.net/publication/288827354_Open_Concurrent_Design_Tool_ESA_Community_Open_Source_Ready_to_Go
18. CDP4-COMET-MODELS (CC-BY-4.0). https://github.com/STARIONGROUP/CDP4-COMET-MODELS
19. Virtual Satellite GitHub (EPL-2.0; Release_4.18.0, 14 Nov 2024). https://github.com/virtualsatellite/VirtualSatellite4-Core
20. DLR, "Virtual Satellite — model-based systems engineering for space systems." https://www.dlr.de/en/sc/research-transfer/software-solutions/virtual-satellite
21. Eclipse Capella GitHub (EPL-2.0; v7.1.1, 16 Nov 2026). https://github.com/eclipse-capella/capella ; resources: https://mbse-capella.org/resources.html
22. "Developing a Model-Based Systems Engineering Methodology for Academic CubeSat Missions," Small Satellite Conference. https://digitalcommons.usu.edu/cgi/viewcontent.cgi?article=6295&context=smallsat ; thesis: https://scholarspace.manoa.hawaii.edu/items/e0528a44-a408-47fb-8b36-2a2e5f2a989a
23. Obeo, "Adopting Model-Based Practices with Capella and TASTE for Student-Developed CubeSat Systems." https://news.obeosoft.com/en/post/adopting-model-based-practices-with-capella-and-taste-for-student-developed-cubesat-systems
24. "Preliminary Design of Satellite Systems through the Integration of MBSE and Agile Methodologies: Application to the 3ColStar Mission," *Aerospace* 11(9):758 (2024). https://www.mdpi.com/2226-4310/11/9/758
25. Capella Collaboration Manager (Apache-2.0). https://github.com/DSD-DBS/capella-collab-manager ; py-capellambse: https://github.com/DSD-DBS/py-capellambse
26. Eclipse SysON GitHub (EPL-2.0; v2026.11.0). https://github.com/eclipse-syson/syson
27. SysON site and Obeo blog, "SysON 2026.7 & 2026.9." https://mbse-syson.org/ ; https://blog.obeosoft.com/syson-2026-9
28. SysML v2 Pilot Implementation (EPL-2.0). https://github.com/Systems-Modeling/SysML-v2-Pilot-Implementation
29. OMG, "Object Management Group Approves Final Adoption of the SysML V2 Specification," 21 Jul 2025. https://www.omg.org/news/releases/pr2025/07-21-25.htm
30. Eclipse Papyrus. https://eclipse.dev/papyrus/
31. Gaphor GitHub. https://github.com/gaphor/gaphor
32. TriMech, "CATIA Magic (Cameo) MBSE Buying Guide." https://enterprise.trimech.com/catia-magic-cameo-mbse-buying-guide-licensing-roles-and-costs/ ; Dassault: https://www.3ds.com/products/catia/no-magic/cameo-systems-modeler ; PivotPoint demo limits: https://ptcorp.com/faq/cameo-demo-licenses.html
33. SPEC Innovations, "Innoslate for Education." https://specinnovations.com/innoslate-for-education ; 2018 blog: https://blog.innoslate.com/back-to-school-using-innoslate-as-a-systems-engineering-research-tool/
34. OpenMBEE MMS. https://github.com/Open-MBEE/mms
35. AGI/Ansys, "STK Cloud software discontinued." https://www.agi.com/stk-cloud-discontinued
36. LSAS TEC, "Free STK Options." https://lsas-tec.freshdesk.com/support/solutions/articles/150000140879-free-stk-options
37. Space Mission Designer, "SMD vs STK: An Honest Engineering Comparison" (13 Nov 2026; vendor content). https://spacemissiondesigner.com/blog/smd-vs-stk-comparison/
38. Space Mission Designer homepage. https://spacemissiondesigner.com/
39. MathWorks, `eclipse` (satelliteScenario) documentation. https://www.mathworks.com/help/aerotbx/ug/matlabshared.satellitescenario.satellite.eclipse.html ; Satellite Mission Analysis: https://www.mathworks.com/help/aerotbx/satellite-mission-analysis.html
40. Student Deals Lab, "MATLAB Student Discount" (third-party; unverified). https://studentdealslab.com/tools/mathworks-matlab-student-discount/ ; MathWorks pricing: https://www.mathworks.com/pricing-licensing.html
41. GMAT R2026a announcement. https://sourceforge.net/p/gmat/news/2026/04/announcing-gmat-r2026a-release/ ; https://github.com/nasa/GMAT
42. Basilisk (ISC). https://github.com/AVSLab/basilisk
43. GitHub repositories (metadata via GitHub API, 2026-12-21): https://github.com/poliastro/poliastro (archived) , https://github.com/pleiszenburg/hapsira , https://github.com/skyfielders/python-skyfield , https://github.com/brandon-rhodes/python-sgp4 , https://github.com/CS-SI/Orekit , https://github.com/shashwatak/satellite-js , https://github.com/anshulec23-cloud/cubesat-budget , https://github.com/edy3490/CubeSat-Budget-Tool
44. Jan King Link Budget Spreadsheets (IARU Sat Coordinator). https://iaru.amsat-uk.org/spreadsheet.htm ; AMSAT tools page: https://www.amsat.org/tools-for-calculating-spacecraft-communications-link-budgets-and-other-design-issues/
45. F. Zhu (ed.), *A Guide to CubeSat Mission and Bus Design*, "Software Lab for Power Systems" (CC BY 4.0). https://pressbooks-dev.oer.hawaii.edu/epet302/chapter/software-lab-for-power-systems/
46. CubeSat Resources (buildacubesat, CC0): Tools https://cubesat-resources.space/development/tools/ ; Systems Engineering https://cubesat-resources.space/development/systems-engineering/ ; repo https://github.com/buildacubesat/CubeSat-Resources
47. Clyde Space, "Power Budgets for CubeSat Mission Success," CubeSat Workshop 2011. http://mstl.atl.calpoly.edu/~workshop/archive/2011/Spring/Day%203/1610%20-%20Clark%20-%20Power%20Budgets%20for%20CubeSat%20Mission%20Success.pdf
48. NASA, State-of-the-Art of Small Spacecraft Technology. https://www.nasa.gov/smallsat-institute/sst-soa/ ; May 2026 edition: https://www.nasa.gov/wp-content/uploads/2026/05/soa-2026.pdf ; 2014 edition: https://www.nasa.gov/wp-content/uploads/2017/03/small_spacecraft_technology_state_of_the_art_2014.pdf
49. L. Berthoud, "University CubeSat Project Management for Success," SSC19-WKIII-07, 33rd Small Satellite Conference, 2019. https://s3vi.ndc.nasa.gov/ssri-kb/static/resources/University%20CubeSat%20Project%20Management%20for%20Success.pdf
50. NASA, "CubeSat Information and Lessons Learned," 2023-08-07. https://www.nasa.gov/wp-content/uploads/2023/08/cubesat-information-and-lessons-learned-2023-08-07.pdf
51. R. Panko, "Spreadsheet Errors: What We Know. What We Think We Can Do." https://arxiv.org/pdf/0802.3457 ; Powell, Baker, Lawson, "A critical review of the literature on spreadsheet errors." http://mba.tuck.dartmouth.edu/spreadsheet/product_pubs_files/literature.pdf
52. Valispace, "Single Source of Truth" case. https://www.valispace.com/cases/single-source-of-truth/
53. Valispace student stories (KTH MIST, QMSat; now redirect to Altium): https://www.valispace.com/how-engineering-students-at-kth-keep-track-of-their-satellite-design-data/ → https://resources.altium.com/p/revolutionary-system-design-how-valispace-changing-engineering ; https://www.valispace.com/category/students/
54. Altium Develop pricing / Requirements Portal. https://www.altium.com/develop/pricing ; https://www.altium.com/capabilities/requirements/requirements-management
55. Dealroom, Valispace profile. https://app.dealroom.co/companies/valispace
56. Flow Engineering pricing. https://www.flowengineering.com/pricing
57. Sedaro docs. https://docs.sedaro.com/ ; use cases: https://sedaro.com/use-cases
58. Istari Digital. https://www.istaridigital.com/
59. Reqlio, "Valispace alternative" (vendor content). https://reqlio.eu/valispace-alternative
60. HawkLogic, "How to build a CubeSat power budget." https://hawklogicsystems.com/blog/cubesat-power-budget-solar-array-battery ; calculators: https://hawklogicsystems.com/tools/mass-budget
61. NovaSolver, CubeSat Power Budget Simulator. https://novasolver.jp/en/tools/cubesat-power-budget.html
62. PULSE-A Concept of Operations (arXiv 2506.20014). https://arxiv.org/html/2506.20014v1
63. CB Insights, Valispace alternatives. https://www.cbinsights.com/company/valispace/alternatives-competitors
64. ASU Phoenix CubeSat documents. https://phxcubesat.asu.edu/resources/documents
65. "CubeSat Team of Politecnico di Torino: Past, Present and Future Projects," SSEA 2015. https://cisas.unipd.it/sites/cisas.unipd.it/files/SSEA2015_A2-Mozzillo-PRESENTATION.pdf
