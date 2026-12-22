# 01 — Valispace: the product, the company, and how it was built

*Research date: 2026-12-21. Sources are numbered [n] and listed at the end. Anything marked **(unverified)** or **(inferred)** could not be confirmed from a primary source.*

---

## TL;DR

- **What it is:** Valispace was a browser-based tool for systems engineering and requirements engineering, built by former satellite engineers in Bremen, Germany (founded 2016). Its main idea is the **"Vali"**: a named engineering value with a unit, a formula, plus and minus margins, min/max limits and full change history. Valis sit on a **tree of components** (later called "Blocks"). Totals roll up through functions like `soc()` ("sum of children"). Values that depend on operating mode are stored as **matrices keyed by a "modelist"**. Requirements quote Valis in their text, and **"Rules"** (boolean comparisons) turn them green or red automatically [5][6][7][8][9][12][13].
- **Who used it:** Airbus, ESA, DLR, OHB, Momentus, ispace, GomSpace, LuxSpace, BMW and Commonwealth Fusion Systems, plus student teams such as KTH MIST, Sherbrooke QMSat, Manitoba Iris and Sapienza's BOREALIS [17][18][19][20][21][22].
- **Altium acquisition:** Altium bought **100 % of Valispace GmbH on 21 Dec 2023** for **US$19.979 M**: US$15.564 M in cash plus US$4.415 M deferred and tied to milestones over 3 years. It was announced on 27 Feb 2024 [2][3]. **Renesas** then bought Altium for **A$9.1 B (about A$68.50 per share)**, closing **1 Aug 2024 (Tokyo time)** [4].
- **What happened after:** Valispace moved onto Altium 365 as the **"Requirements & Systems Portal" (RSP)**. Old `customer.valispace.com` deployments were migrated, and some features and integrations were dropped or paused [10]. Since about **Oct 2025** the successor is the **"Requirements Portal"**, bundled in **Altium Develop ($995/yr)**, Agile Teams and Agile Enterprise [11][14][15]. It is much more requirements-centric and aimed at electronics and PCB teams. The heavy system-design features (modes, analyses, scripting, budgets) now appear mainly in "legacy" documentation **(inferred)**. In Dec 2025, baselines and the API were reported missing [14]. The API came back on 6 Aug 2026, and a "Time Machine" (spec history) came back on 26 Nov 2026 [16].
- **Pricing history:**
  - Pre-acquisition list prices were €100 / €150 / €300 per collaborator per month (Starter / Pro / Enterprise).
  - An **education flat fee of €1,000/yr** covered unlimited students and professors [23].
  - On Altium 365 the price was **$999/user/yr with a 3-user minimum** [24], later **$995/yr** in Develop [15]. One analyst reads this as unlimited authors for about €960/yr [14].
  - **There is no free tier today.** Altium's free Student Lab covers Altium Designer, but not the Requirements Portal as far as the public pages show [25].
- **How it was built:** Python/**Django** REST backend (Django-Swagger at `/rest/`, OAuth2 password grant at `/o/token/`), **PostgreSQL**, **Pint** for units, an **Angular** frontend, Docker-isolated Python/Octave script runners, and docxtpl for Word export. It ran in the cloud, with optional on-prem for Enterprise [12][26][27][28][29][30][31].
- **For us:** The core that small space teams loved (valis + tree roll-up + margins + modes + live requirement checks) is now an afterthought inside an electronics-design suite. That leaves a real gap for a free, space-focused tool. Valispace's own docs give us a well-tested vocabulary and margin semantics to copy (concepts, not code or branding).

---

## Q1. Valispace itself

### 1.1 Company facts

| Item | Fact | Source |
|---|---|---|
| Founded | 2016, Bremen, Germany. A Portuguese subsidiary "Galactic (Purpose) Unipessoal LDA" ran engineering in Lisbon. Some outlets say 2018 (likely the GmbH incorporation or seed date); the valifn licence reads "Copyright 2015-present". | [17][18][3][29][14] |
| Founders | Marco Witzmann (CEO; previously a systems engineer on Meteosat Third Generation at OHB) and Louise Lindblad (COO/CPO; previously ESA, drones and satellites in Portugal). Simon Vanden Bussche is listed as a co-founder by Dealroom/Tracxn (unverified). Nelson Monteiro was software architect. | [17][18][32] |
| Origin story | The founders met at Startup Weekend Space Bremen in 2015. Airbus was one of the first customers in 2016. | [18][32] |
| Funding | HTGF led the 2018 seed. JOIN Capital led a €2.2 M (about $2.4 M) seed extension in Apr 2020, with HCVC (Hardware Club). Total raised is about $7.1–7.4 M (Tracxn/YourStory; unverified). Incubated at ESA BIC Northern Germany (2019). | [1][17][32] |
| Positioning | "GitHub for hardware" (2020); later "Where the world builds hardware". Competitors named in 2020: RHEA CDP4, Innoslate, Jama, and the status quo (spreadsheets). | [17] |

### 1.2 What it does, in plain English

Valispace replaces the "master spreadsheet" a spacecraft team keeps for mass, power, data and link numbers, along with the separate Word document of requirements. Everything lives in one web database:

1. **You build a product tree** (spacecraft → subsystems → units) [8].
2. **Every node has numbers ("Valis")** such as mass, power and cost. Each has a unit, an optional formula, margins and limits [5][7].
3. **Totals roll up automatically.** A parent's mass is `soc()` (sum of children), so changing a battery updates the spacecraft total instantly [5][9].
4. **Mode-dependent numbers** (power in safe, nominal, payload or downlink mode) are matrices over a list of modes. Parent modes map to child modes, and totals per mode roll up the same way [6].
5. **Requirements** are text that embeds live Valis ("mass shall be < $Sat.mass_max"). They link to Blocks and are verified by Rules that compare values and flip status automatically when the design changes [12][13][33].
6. **Analyses** are live documents: text, budget tables (mass budget with margins), charts and requirement tables that update when values change [9][34].
7. **Scripting** runs Python or Octave for anything formulas can't do (orbit simulations, for example), reading and writing Valis [35].
8. **History** is stored automatically for every Vali, with a graph and a table of before/after/reason. "Impacts" notify you when an upstream change affects a requirement [5][36].

### 1.3 Core concepts and vocabulary (as documented)

| Concept | What it is | Key details | Source |
|---|---|---|---|
| **Workspace / Project / Project Group** | Containers. Workspaces hold projects. After the Altium migration, workspaces became "Project Groups". | A shared "Constants" project is recommended for reusable values; formulas can reference other projects. | [5][10] |
| **Component → "Block"** | A node in the product tree ("Block tree"). Can be physical (structure) or logical (orbit, operations). The "top Block is usually your product". | Has description, image, tags, part number, owner, block type, files, CAD viewer, "connected copies" (linked reuse), and "alternative containers" (design alternatives/trade options). Renamed from "Component" in the Altium migration. | [8][10] |
| **Block type / component type** | User-defined classification of blocks (e.g., "Electronics" was added by Altium). | Requirements' **Applicability** field targets block types. | [10][13] |
| **Vali** | A design parameter attached to a Block, Requirement or Analysis. | Fields: name, value, **formula**, **unit (mandatory)**, optional display unit, type, description, **min/max** (limits; warnings shown when exceeded), **margin_plus / margin_minus (%)**, worst cases (`wc_minus`, `wc_plus`), ID, references / using / used by / impacts. | [5][7] |
| **Vali types (by kind)** | Vali (scalar), **Matrix** (grid of Valis, used for modes), **TextVali**, **DateVali**, **Dataset** (x–y data, e.g. a curve). | Datasets support `aod()` / `sod()` point-wise average/sum. | [5][12] |
| **Valitype** | A reusable property *definition* (mass, power, cost, length): name + unit + default formula + description. "Add by default" auto-adds it to new blocks. | Each Block can hold only one Vali of a given Valitype. This makes `soc()` work: it sums same-type Valis in children. This is the closest thing to a "dictionary/template". | [9] |
| **Formulas** | Reference other Valis with `$Block.vali`. | Operators `+ − * / % ^`; `sqrt exp log10 ln log`, trig/hyperbolic, `fabs`, `round`; `if(cond,a,b)`, `min`, `max`; aggregations `soc` (sum), `rssoc` (root-sum-square), `aoc` (average), `poc` (product), `minoc`, `maxoc` of children; `property($v, 'min'/'max'/'wc_minus'/'wc_plus')`. | [5] |
| **Margins & worst case** | Users enter only `margin_plus` / `margin_minus` in %. | `wc_plus = value·(1+m+/100)`, `wc_minus = value·(1−m−/100)`. Through formulas: an "absolute worst case", evaluating the formula with the worst-case inputs that push the result furthest (e.g., for `c = a − b`, `wc_plus(c) = (wc_plus(a) − wc_minus(b))·(1+m+_c)`), then applying the Vali's own margin. If one Vali appears several times, cases are compared to avoid overly extreme results. Total margin = `wc/value − 1`. Worked example: a = 10 ± 10 %, b = 5 (+20 %/−0 %), c = a − b with ±10 % gives c = 5, wc+ = 6.6 (+32 %), wc− = 2.7 (−46 %). | [7] |
| **Units** | Uses the **Pint** Python library. | Display-unit conversion (50 kg → 110.23 lbs). Dimension mismatch is flagged with a warning icon. Undefined units are treated as dimensionless with a warning. Case-sensitive. Custom units are defined by admins on top of Pint units. `dB` is dimensionless; `dBW` is *not* converted to linear (a limitation for link budgets). EUR↔USD uses a fixed rate (1.123 by default). Temperatures follow Pint's offset-unit rules. | [12] |
| **Modelist / Modes** | A modelist is a named list of modes on a block, a "schema for arrays (Matrix Valis)". | Make a Vali "mode dependent" by choosing a modelist; you then enter a value or formula per mode. Parent modes are linked to child modes in a "Linked Modes" table (data flows sub-system → top). Levels can be skipped. The top-level matrix uses `soc()` per mode. **Durations and energy per orbit are *not* built in**; you would model them yourself. | [6] |
| **Matrix (API)** | `number_of_rows`, `number_of_columns`, `cells[row][col]` = Vali IDs. | Each cell is a full Vali (own formula, unit, margins). | [26] |
| **Requirement** | Fields: Identifier (e.g., BAT-001), auto ID, Title, Text (embeds `$valis` and other requirements), Rationale, Specification, Section, path-to-section, **Parents / Children**, Images, **Type** (functional/performance/system plus custom), **State** (draft / in review / final plus custom; automatic transitions on edit), **V&V Methods**, **Compliance** (compliant / partially / non-compliant / NA) + comment, V&V Activities, **V&V Status**, **V&V Rules** (verified/total), Design References, Owner, **Applicability** (block types), Tags, **Properties** (Valis used in text), Position, Created/Updated, custom fields. | | [13][37] |
| **Specification / Section / Folder** | A document-like grouping of requirements (stakeholder, regulatory, system, design). | Default applicable Blocks are set per specification. Master–follower and reuse features exist. Versioning and releasing apply per requirement. | [13][33][38] |
| **Verification methods** | Defaults: Analysis, Inspection, Review, **Rules**, **Tests**. | **Rules** and **Tests** are automatic. A Rule is "a boolean expression to compare the requirement Valis with the system design Vali" and is re-evaluated continuously. If either side changes so it fails, status becomes Not Verified. Closeout references (evidence) are per method. | [33][39] |
| **V&V module (newer)** | V&V Activity → Steps → Runs. V&V Item links a requirement/Block to an activity. | Generates .docx reports. Test campaigns. Since 14 Apr 2026 in the new Requirements Portal, "V&V rules no longer affect status" (they are shown separately). | [40][16] |
| **Analyses** | Live documents in folders: text, graphs, tables, **budget tables** (choose a top-level `soc()` Valitype to get a breakdown with margins and worst cases), charts, requirement tables. Copy-paste to Excel. | | [9][34] |
| **Scripting module** | Python or Octave in isolated Docker containers ("valifn" images). Triggers: manual, **automations** (on requirement change or block creation), dashboard buttons. User secrets. Run queue and history. | On-prem customers can add Python packages. | [35][29] |
| **Automations / Workflows / Tags** | Event-triggered scripts and state transitions; tags for grouping/filtering; per-script permissions. | The Automations doc page now 404s, so details are thin (unverified). | [35][41] |
| **History / Time Machine / Baselines** | Per-Vali change log (time, before, after, reason). A "time machine" and baselining let you view past states. | Baselines were missing in the Altium Requirements Portal as of Dec 2025 [14]. "Time Machine" for specifications came back on 26 Nov 2026 [16]. | [5][36][14][16] |
| **Impacts / Notifications / Warnings** | Mark that a Vali "impacts" another. Subscribe to Valis. Warnings appear when min/max or a dimension check is violated. API filter `valis_marked_as_impacted`. | | [5][26] |
| **Project module** | Collaborators, permissions, ownerships, discussions, tasks and timeline, dashboards, warnings. | Per-block ownership. | [41] |
| **ValiAssistant (AI)** | LLM features (2023+): write, improve and decompose requirements, find inconsistencies, extract parameters ("Valify"). Deprecated on 20 Aug 2026 and replaced by Altium's "Engineering Assistant" (skills, background agents). | Altium's filings cite "Valispace's patented artificial intelligence technology" [3]; we could not locate the patent (unverified). | [42][16][3] |
| **"States"** | In the docs, "state" refers to **requirement State** (draft / in review / final). It is *not* a separate system-state concept; operating states are modelled as **Modes**. | | [13][37] |

### 1.4 Integrations

Valispace's legacy documentation listed: Epsilon3 (test procedures), Duro PLM, SolidWorks (later "no longer supported"), Word export from templates, Word add-in (dynamic fields), Excel add-in (VBA, `.xlam`), MATLAB toolbox, Satsearch (component catalogue), Word specification import, and SimScale [43][44]. Older marketing also mentioned Onshape, Jira, OSLC, Google Docs add-on and a Jama Connect partnership [45][46][47]. The public GitHub org has MIT-licensed **ValispacePythonAPI** (`pip install valispace`), **ValispaceExcelPlugin**, **ValispaceMatlabToolbox**, **valifn-python**, and an **epsilon3** integration [26][29][48].

After the move to Altium 365 (Feb 2025 migration guide), these were **not yet supported**: the Word, Excel, SolidWorks, MATLAB, Epsilon3 and Satsearch integrations (they needed user tokens). Username/password API login was removed [10]. The new Requirements Portal adds native links to **Altium Designer** PCB projects, e.g. automatically checking board layer count against a requirement [15][49].

### 1.5 Pricing and tiers (history)

| Period | Offer | Source |
|---|---|---|
| ~2017–2020 | Demo account "with a few clicks"; free accounts for COVID ventilator projects (2020); student teams sponsored case by case (e.g., QMSat 2019). | [17][50][20] |
| Up to Feb 2024 (page "Pricing (old 2/8/24)") | **Starter €100**/collaborator/month (≤5 collaborators); **Pro €150** (≤50; one free viewer per collaborator; scripting, workflows, SSO); **Enterprise €300** (unlimited; on-prem optional). Viewers: read-only plus 10 writes/month. **Education: flat €1,000/yr for unlimited students and professors** on non-commercial projects or teaching. 2-week trial. | [23] |
| 2024–2025 (Altium 365) | **$999 per user/yr, minimum 3 users** (about $3k/yr floor); Enterprise by quote with on-prem and a staging server. No education offer on the page. 30-day trial. | [24] |
| Oct 2025 → now | **Requirements Portal** included in **Altium Develop ($995/yr)**: requirements, traceability, verification, parametric requirements, AI with limited tokens, basic access control, **no test-case management or customisation**. **Agile Teams** (contact sales): unlimited AI, roles, test management. **Agile Enterprise**. 30-day trial. Jastram (Dec 2025): effectively unlimited full users for about €960/yr, though the terms are "well hidden" and public pricing is inconsistent. | [15][11][14] |
| Students now | Altium Student Lab (free, 1-year renewable, Windows-only) covers **Altium Designer**; the Requirements Portal is **not listed**. "Team Sponsorships" exist, with criteria not published. | [25] |

**Bottom line:** Valispace never had a permanent free tier. The cheapest legitimate route for a student team was the €1,000/yr education licence or a sponsorship, and that offer no longer appears publicly.

### 1.6 Notable users

- **Industry (vendor-reported):** Airbus (one of the first customers, 2016), ESA, DLR, OHB, Momentus, ispace (lunar lander/rover case study), GomSpace, LuxSpace, ClearSpace, Citadel Space Systems, BMW, Commonwealth Fusion Systems, DMG MORI [17][18][19][32][51].
- **Universities (case studies or papers):** KTH MIST CubeSat (2017; central store for power and mass budgets; *main challenge: team turnover every half-year*), Université de Sherbrooke **QMSat** (2019; "preferred instead of an Excel sheet"), University of Manitoba **Iris** (student licence for requirements), UNSAM FOCUS (Argentina), Sapienza **BOREALIS** 6U (2025 MDPI paper: Valispace "chosen as the main software platform to manage all mission design data", *but built first as a simplified Excel model, then fed into Valispace*) [20][21][22][50][52].
- **Not verified:** We found no public evidence for Isar Aerospace or ICEYE as customers.

### 1.7 The Altium / Renesas story (timeline)

| Date | Event | Source |
|---|---|---|
| 21 Dec 2023 | Altium gains control of Valispace GmbH and Galactic Unipessoal LDA (100 %). Consideration US$19.979 M = **US$15.564 M cash + US$4.415 M deferred/contingent** over 3 years on milestones and integration. Goodwill + intangibles US$19.616 M. Rationale cited: "Valispace's patented artificial intelligence technology" and talent. | [3] |
| 27 Feb 2024 | Public announcement. Framed as the "first business app on Altium 365"; Valispace complements Altium 365 from requirements through PCB design. | [2][3] |
| 15 Feb 2024 | Renesas signs a deal to buy Altium at A$68.50/share (about A$9.1 B equity). | [4] |
| 1 Jul 2024 | CFIUS clearance. | [4] |
| 31 Jul / 1 Aug 2024 | Renesas completes the Altium acquisition. | [4] |
| 18 Sep 2024 | "Requirements & Systems Portal" launch article on Altium. | [53] |
| Jan–Feb 2025 | Legacy Valispace release line ends at 2.19 (21 Feb 2025). Migration guide published: `*.valispace.com` URLs retired, components renamed Blocks, multi-workspace not supported, integrations paused. The docs.valispace.com help desk was announced to go offline on 1 Mar 2025 (still reachable in Dec 2026). | [10][54][55] |
| Oct 2025 | Altium relaunches as **Altium Discover / Develop / Agile**; the Requirements Portal is the Valispace successor inside Develop/Agile. | [11] |
| Dec 2025 | Jastram: "Valispace reloaded". No baselines, no API (both promised for 2026); generous flat licence. | [14] |
| 2026 | AI importer (Jan); REST API returns (6 Aug); ValiAssistant replaced by Engineering Assistant (20 Aug); "Simple Start", which enables only the Requirements module by default, with Blocks and V&V optional (16 Nov); Time Machine (26 Nov). | [16] |

**Interpretation (inferred):** The product has been repositioned from a space-heritage systems-engineering tool into a requirements add-on for PCB/electronics customers. The newest documentation does not mention modes, analyses/budgets or scripting at all; these live under "Requirements & Systems Portal (Legacy)". Jastram noted in 2024 that the Renesas/Altium focus is electronics, "leaving mechanics and software out" [56]. For a CubeSat team that needs mass/power/data budgets by mode, the current Altium offering is a poor fit and a paid one.

### 1.8 What users praise and complain about

Public review volume is very small: Capterra lists about 1 review, and G2 has a handful under "Requirements & Systems Portal". Reddit and Hacker News turned up **no substantive threads**, which itself suggests weak grassroots or student adoption. Review sites (G2, Capterra, GetApp) blocked direct fetching, so the quotes below come via search snippets.

**Praised**
- A live calculation engine: one change propagates to requirements, architecture, verification and documents [57][17].
- Replaces the spreadsheet as a single source of truth for budgets, valued especially by distributed and student teams [20][21].
- Responsive support (G2 support score 9.4) and easy setup (8.2 vs DOORS Next 6.2); traceability 9.0 [57][58].
- Parameterisation "quickly create[s] tangible added value"; modern web UI (Jastram 2020) [59].
- Affordable flat licence for small teams after the Altium repricing [14].

**Complained about**
- **Immaturity:** "some features aren't totally implemented and we also found a few bugs" (Capterra) [57].
- **UX:** "UI is very old fashioned and not intuitive… folder structures… cumbersome" (G2 snippet). It is "difficult to use without reading the documentation" (Jastram) [58][59].
- **Online-only:** "requires a constant internet connection… helpful to have some offline functionality" (Software Advice/GetApp) [57].
- **Requirements weak in early years** (no formatted text or attributes in 2020) [59]; low G2 scores for debugging (5.8) and systems modelling (6.5) [58].
- **Post-acquisition churn:** migrations, URL changes, paused integrations, missing baselines and API for a period, no published education pricing, and confusing pricing pages [10][14].
- **Cost for students:** €1,000/yr (then) or about $1–3k/yr (now) is real money for a student team. Team turnover makes training costly (KTH) [20][23][24].
- **Modes but no time:** modes give per-mode power, but there are no built-in mode durations, orbit-average energy or eclipse handling [6] (inferred from documentation scope).

---

## Q2. How it was built (public evidence) and what our data model should look like

### 2.1 Tech stack evidence

| Layer | Evidence | Confidence |
|---|---|---|
| Backend: **Python + Django + Django REST Framework** | Job posts: "Python and Django flowing through your veins" (Lisbon, 2024/2025) [27]. API docs: "The Rest page shows the Django Swagger with all the existing endpoints" [31]. Forks of `django-currentuser` [48]; `mozilla-django-oidc` in the OSS licence list [28]; DRF-style filters like `parent__project__workspace__name=` [26]. | High |
| Database: **PostgreSQL** | `psycopg2-binary` in the OSS licence list [28]. | High |
| Units: **Pint** (Python) | Docs say so explicitly; the org maintains a Pint fork [12][48]. | High |
| Auth: **OAuth2** (django-oauth-toolkit style `/o/token/`, password grant, `client_id="ValispaceREST"`), later Bearer user tokens valid 3 months; SSO/SAML/OIDC | Python SDK source [26]; RSP API docs [31]; pricing page (SSO, MFA, IP whitelisting, SIEM API) [24]. | High |
| Frontend: **Angular** (+ Angular Material) | Fork "ng-material-treetable… adapted for the Valispace stack"; SDK calls `ui/angular-settings/` [48][26]. | High |
| Graph layout | `klayjs` (EPL-1.0) in the licence list, probably for the connections graph [28]. | Medium |
| Documents | `docxtpl`, `html2docx` fork for Word export; rich text stored as HTML [28][48][31]. | High |
| Scripting | `valifn-python` / `valifn-octave` Docker images run user scripts in "safe and isolated Docker container[s]" [29][35]. | High |
| Search | Endpoint `fuzzysearch/Vali/name/{term}/`; Elasticsearch suspected (unverified) [26]. | Low |
| Deployment | Multi-tenant-looking SaaS at `customer_name.valispace.com` (one deployment per customer), plus on-prem/private cloud for Enterprise (setup.valispace.com, login required); now inside Altium 365 (AWS-hosted Altium cloud; GovCloud variant exists for Altium 365) [10][23][24][3]. | Medium |
| AI | `vali-assistant/general-custom-prompt/` endpoint with "offline assistant" vs cloud `service_type` (suggesting an on-prem LLM option) [26]. | Medium |

### 2.2 The REST API (what's public)

Base: `https://<deployment>/rest/` (trailing slash required). Token from `/o/token/` (legacy) or Settings → User Tokens (Altium) [26][31]. Endpoints seen in the official SDK (v0.1.24.1, uploaded 9 Jan 2024, MIT) [26]:

```
GET/POST   valis/                ?project= &parent= &parent__unique_name= &tags__id= &tags__name=
                                 &valis_marked_as_impacted= &fields=id,name
GET/PATCH  valis/{id}/
GET        valis/{id}/impact-analysis-graph-for/{target}/?range_min&range_max&range_step_size
POST       valis/{id}/convert-to-dataset/ ;  valis/{id}/import-dataset/
GET/PATCH  matrices/{id}/        -> {number_of_rows, number_of_columns, cells[[vali_id]]}
GET/POST   components/  components/{id}/  components/types/?workspace=
GET/POST   textvalis/  tags/  datasets/  vali/functions/datasets/points/...
GET        project/  project/{id}/  project/?name=
GET        requirements/?project=  requirements/specifications/?project=
           requirements/specifications/folders?project=  requirements/groups?project=
           requirements/versions/search/  requirements/verification-methods/
           requirements/requirement-vms/  requirements/component-vms/{id}
GET        fuzzysearch/Vali/name/{term}/ ; contenttypes/ ; ui/angular-settings/
GET        alexa_what_if/{vali}/{target}/{value}/   (yes, an Alexa "what-if" demo)
PUT        vali-assistant/general-custom-prompt/
```

**Writable Vali fields** (SDK `_writable_vali_fields`): `reference, margin_plus, margin_minus, unit, formula, description, parent, tags, shortname, minimum, maximum` [26]. The POST example adds `type` and `uses_default_formula` [30]. Read-only computed fields include `value` and worst-case values (`wc_plus`/`wc_minus`, per the formula docs [5]). Exact JSON names beyond these are unverified. Requirement ↔ verification is modelled as **Requirement-VMS** (requirement × method) → **Component-VMS** (per applicable block) [31]. `contenttypes/` shows Django's generic ContentType framework is used for polymorphic links such as tags, history and AI targets (inferred) [26].

### 2.3 The implied Valispace data model (reconstructed, inferred)

```
Workspace 1─* Project 1─* Component(Block) ─┐ parent (self-FK tree), type→ComponentType
                                            ├─* Vali (parent=Component|Requirement|Analysis)
                                            │      shortname, formula, unit, value*, minimum, maximum,
                                            │      margin_plus, margin_minus, wc_plus*, wc_minus*,
                                            │      type→Valitype, reference, uses_default_formula, tags
                                            ├─* Matrix (rows×cols of Vali ids; rows/cols ← Modelist)
                                            ├─* TextVali / DateVali / Dataset(points)
                                            └─* Modelist ─* Mode ; LinkedMode(parent_mode→child_mode)
Project 1─* Specification ─* Section ─* Requirement (identifier, title, text(html w/ $refs), rationale,
            type, state, compliance, owner, applicability→ComponentType*, parents*/children*, tags)
Requirement *─* VerificationMethod  via RequirementVMS ─* ComponentVMS(component, status, closeout)
Rule (boolean expr over Valis) ; V&V Activity ─* Step ; Run
Analysis(document blocks) ; Script(+runs) ; Automation(trigger→script) ; Tag ; History(audit log)
(* = computed)
```

### 2.4 What the data model of *our* tool needs to look like

Design principles (our recommendations):
- **Every number is a Quantity:** magnitude + unit, stored in SI internally and displayed in the user's unit.
- **Formulas are text and computed values are a cache.** The source of truth is (inputs, formulas). Values are recomputed by a dependency-graph engine, never typed in twice.
- **Mode-dependency is an attribute of a parameter, not a separate object type.** A per-mode value table replaces Valispace's "matrix" for the common case.
- **Time-in-mode and orbit context are first-class.** This is our differentiator: Valispace stopped at per-mode power.
- **Requirements are checks over expressions.** "Pass/fail" is computed, not typed.
- **Append-only history** lets us show any past state ("what was the mass at CDR?") and cut baselines.

#### Entities (plain English)

1. **Organisation / Team.** Who owns the projects. Members have roles.
2. **User & Membership.** A person, with a role per project (owner, editor, viewer) and optionally per-subsystem ownership.
3. **Project.** One mission (e.g., PULSE-A). Holds settings: unit system, default margin policy, the orbit definition, and mission phase (for maturity-margin rules).
4. **Component (Block).** A node in the product tree with parent, name, type (subsystem/unit/assembly/logical), part number, owner, quantity (×N copies), "included in budgets" flag, and optional **catalogue link** (reused COTS part).
5. **Property type (Valitype / dictionary).** Project-wide definitions such as `mass [kg]`, `power [W]`, `data_rate [bit/s]`, `cost`, `volume`, `temp_min/max`. Each says which unit dimension is allowed, the default aggregation (sum, max, RSS, none) and whether it is mode-dependent by default.
6. **Parameter (Vali).** One property on one component (or a free-standing project/orbit constant). Fields: name, property type, **expression** (a number with unit, or a formula referencing other parameters), unit, computed value, **margin policy** (+/− %; or "maturity class", e.g. COTS 5 %, modified 10 %, new design 20 %, following ESA/AIAA-style margin classes), optional min/max limits, **mode-dependent flag**, source/notes, last changed by/at.
7. **Mode set & Mode.** The project's operating modes (safe, nominal, payload-on, downlink, …). Each has a description and, crucially, a **duty definition**: duration per orbit, % of orbit, or "only during ground-station pass" / "only in sunlight/eclipse". Components can have their own local modes mapped to system modes (Valispace's "linked modes") — optional in v1.
8. **Mode value.** For a mode-dependent parameter, one expression per mode (power of the radio in each mode). If missing, it falls back to the base value or 0.
9. **Orbit / Scenario.** TLE or Keplerian elements plus epoch, ground stations (lat, lon, alt, min elevation), and analysis span. Derived parameters (period, eclipse fraction min/avg/max, sunlit time, passes/day, mean contact minutes/day) are published as **read-only parameters**, so budgets can reference them like any other value (`$orbit.eclipse_fraction_max`).
10. **Analysis / Budget view.** A saved configuration of a budget or analysis: mass budget, power/energy balance per mode and per orbit (battery depth of discharge), data budget (generated vs downlinked per day), and link budget (a structured calculator whose inputs and outputs are parameters). It stores only its configuration; numbers always come from the live model.
11. **Requirement.** Identifier, title, text (may embed `{{param}}` references that render live values), rationale, type, status (draft / in review / approved), parents/children (derivation), allocated components, verification method(s) (analysis, inspection, review, test, **auto-check**), owner, tags.
12. **Check (Rule).** The machine-readable part of a requirement: `left_expression  operator  right_expression` (e.g., `$Spacecraft.mass_dry.wc_plus <= 4 kg`), with an optional "evaluate over modes: all/any/specific" setting. It computes a status (pass, fail, warn when within X % of the limit, or error when it can't evaluate) and the actual margin. This is what turns a requirement green or red.
13. **Verification record.** For non-automatic methods: status, evidence (file/link), verified by/at. Comes after v1.
14. **Change event (history).** Append-only log: who, when, entity, field, old → new, reason/comment. Derived values are logged too ("changed because battery.mass changed") (Valispace does this [5]).
15. **Baseline / Snapshot.** A named, frozen copy of all inputs at a time (e.g., "PDR 2027-03"). Supports diff between baselines and export of a baseline.
16. **Comment / Discussion** (later), **Tag** (simple labels), **Attachment** (later).

#### Compact schema sketch (relational; Postgres-style; illustrative only)

```sql
project(id, org_id, name, mission_phase, settings_json, created_at)
member(project_id, user_id, role)                                  -- owner|editor|viewer
component(id, project_id, parent_id NULL, name, kind, part_number,
          quantity INT DEFAULT 1, owner_id, in_budget BOOL, sort_index)
property_type(id, project_id, key, label, dimension,               -- e.g. 'mass','[mass]'
              display_unit, aggregation, mode_dependent_default BOOL)
parameter(id, project_id, component_id NULL, property_type_id NULL, name,
          expression TEXT, unit TEXT, mode_dependent BOOL,
          margin_plus_pct NUMERIC NULL, margin_minus_pct NUMERIC NULL,
          maturity_class TEXT NULL, limit_min TEXT NULL, limit_max TEXT NULL,
          notes TEXT, updated_by, updated_at,
          -- cached results (recomputable):
          value_si DOUBLE, wc_plus_si DOUBLE, wc_minus_si DOUBLE, eval_error TEXT)
mode(id, project_id, name, sort_index,
     duty_kind TEXT,           -- fixed_minutes | fraction | sunlit | eclipse | gs_pass | remainder
     duty_value NUMERIC NULL)
mode_value(parameter_id, mode_id, expression TEXT,
           value_si DOUBLE, wc_plus_si DOUBLE, wc_minus_si DOUBLE)    -- PK(parameter_id, mode_id)
orbit(id, project_id, source TEXT /*tle|kepler*/, tle_line1, tle_line2,
      a_km, e, i_deg, raan_deg, argp_deg, nu_deg, epoch, span_days)
ground_station(id, project_id, name, lat_deg, lon_deg, alt_m, min_elev_deg)
-- orbit results are written into parameter rows flagged read_only (e.g. orbit.eclipse_fraction_max)
requirement(id, project_id, identifier, title, text, rationale, type, status,
            owner_id, parent_ids INT[], verification_methods TEXT[], tags TEXT[])
requirement_allocation(requirement_id, component_id)
check(id, requirement_id, lhs_expression, operator, rhs_expression,
      mode_scope TEXT /*all|any|mode:<id>|none*/, use_worst_case BOOL, warn_band_pct,
      status TEXT, actual_si DOUBLE, limit_si DOUBLE, margin_pct DOUBLE, evaluated_at)
change_event(id, project_id, at, user_id, entity, entity_id, field,
             old_json, new_json, cause_event_id NULL, comment)
baseline(id, project_id, name, created_at, created_by, snapshot_json)  -- or event-id watermark
```

(A document-store or local-first variant would hold the same shapes as JSON. The *shapes* matter more than the database choice; stack choice is covered in `07_stack_architecture_hosting.md`.)

#### Dependency graph and formula evaluation

- **Parse** each expression into an AST with a safe, sandboxed expression language. Never `eval()` user strings. References look like `$Component.param`, `$param`, `$orbit.period`, or `$X.param[mode]`. Built-ins should include Valispace's set (`sum_children`/`soc`, `rss_children`, `max_children`, `min_children`, `avg_children`, `if`, `min`, `max`, `sqrt`, trig, `log10`, `ln`, `round`, `abs`) plus space-specific helpers (`db()`, `undb()`, `orbit_avg(param)`, `energy_per_orbit(param)`).
- **Build a DAG:** nodes are parameters and (parameter, mode) cells; edges are references. Implicit child-aggregation edges are added for `soc()`-style functions, so adding a child component re-wires the parent automatically.
- **Detect cycles** at edit time and refuse to save with a clear message showing the cycle path.
- **Recompute incrementally:** on change, topologically sort the affected subgraph downstream of the edited node and recompute only that. This gives "change battery mass → spacecraft total updates instantly". Spreadsheet-scale models (hundreds to a few thousand parameters) recompute in milliseconds in the browser.
- **Modes:** evaluate each mode as a separate "scenario" pass. A non-mode-dependent parameter has the same value in every mode. Orbit-average power = Σ(P_mode × t_mode)/T_orbit. Energy per orbit = Σ(P_mode × t_mode). Battery DoD follows from eclipse duration and eclipse-mode load.
- **Worst case:** propagate (value, wc_minus, wc_plus) together. Valispace's documented rule is "evaluate with whichever input bound pushes the result furthest", i.e. interval arithmetic [7]. **Recommendation:** implement this as interval arithmetic, which gets subtraction and division right. Plain interval arithmetic over-widens the result when the same variable appears more than once (the "dependency problem", which Valispace also flags [7]). In that case, evaluate the formula at the corners of the input ranges (feasible for small formulas) or use monotonicity checks. Also offer **RSS** combination as an alternative for independent uncertainties. Unit-test against Valispace's published example (c = a − b → 6.6 / 2.7) [7].
- **Units:** every literal carries a unit; dimensional analysis happens at evaluation time. Adding kg to W is an error, not a warning. This is stricter than Valispace, which lets undefined units through as dimensionless [12]. Store SI and convert for display. Treat **dB quantities explicitly** (dB, dBW, dBm, dBi, dB-Hz, dBK) as logarithmic types with explicit `db()`/`undb()` conversions, because link budgets live in dB and Valispace/Pint do *not* convert dBW ↔ W automatically [12]. Library choices (e.g., a JS unit library with custom log units) are covered in the building-blocks research.
- **Requirement checks** are just more nodes in the DAG. Their status updates in the same recompute pass, so green/red is always consistent with the numbers on screen.
- **History:** store input edits as events. Derived-value history can be recomputed or cached. Baselines are a pointer to an event ID (cheap) plus an exported frozen snapshot (portable).

#### Permissions (v1 vs later)

- **v1:** project roles (owner/editor/viewer) plus a share link. Optionally, per-component "owner" as a soft lock (the power lead owns the EPS subtree).
- **Later:** subsystem-level write permissions, review/approval states on requirements, and SSO. Valispace's Pro tier gated SSO, workflows and scripting [23]; these matter little to student teams.

---

## Key takeaways for our project

1. **The gap is real and widening.** Valispace's systems-design core (valis, product tree, `soc()` roll-ups, margins, modes, live rule checks, budget tables) was its space-industry heart. Under Altium it has become a requirements module for PCB teams. The newest version enables only Requirements by default, and the modes, analyses and scripting documentation sits under "Legacy" [16][15]. There is no free tier, the student option has vanished from public pages, and it costs about $1k/yr or more [15][23][24].
2. **Copy the concepts, not the brand or code.** The vocabulary (parameter with unit + formula + ±margin + limits; property types; sum-of-children; mode tables; rule-based verification; history; baselines) is generic engineering practice and is well documented publicly [5][6][7][9][33]. Use our own names (e.g., "parameter" not "Vali"). Their only open-source code is MIT-licensed API clients and plugins [26][29][48], which have nothing useful for us beyond the field list.
3. **Improve where Valispace stopped:** (a) **time-in-mode and orbit-aware energy/data budgets**, missing from Valispace's mode docs [6]; (b) **strict units with proper dB handling** [12]; (c) **interval-arithmetic worst case with tests**; (d) **free, no-install, offline-tolerant**, answering the "requires a constant internet connection" complaint [57]; (e) **fast onboarding**, because team turnover every semester was KTH's main pain [20] and "difficult to use without reading the documentation" was a critique [59].
4. **Trust is a feature.** Valispace's margin and worst-case formulas give us concrete regression tests (the c = a − b example) [7]. We should publish our maths and our test cases.
5. **Integrations to prioritise later:** spreadsheet import/export (every team starts in Excel, as BOREALIS did [22]), a Python client/REST API, and Word/PDF export. CAD and PLM links are low priority for student teams.
6. **Data model:** adopt the entity list in §2.4. Its key innovations over Valispace are `mode.duty_kind`, orbit-derived read-only parameters, `check` as an expression-based node in the same dependency graph, and event-sourced history with cheap baselines.

---

## Sources

1. Aviaspace Bremen, "Elevating Engineering with Valispace's Acquisition by Altium" (22 May 2024). https://www.aviaspace-bremen.de/en/2024/05/22/elevating-engineering-with-valispaces-acquisition-by-altium/ ; HTGF, "HTGF Exit Valispace" (27 Feb 2024). https://www.htgf.de/en/htgf-exit-valispace/
2. Valispace, "Valispace Joins Forces with Altium in a Strategic Acquisition" (27 Feb 2024). https://www.valispace.com/valispace-joins-forces-with-altium/ ; PCD&F, "Altium Acquires Valispace Software Platform" (7 Mar 2024). https://pcdandf.com/pcdesign/index.php/editorial/menu-news/design-news/17930-altium-acquires-valispace-software-platform
3. Altium Limited, Appendix 4D & Half-Year Report, 31 Dec 2023, Note 12 and Directors' report (primary filing). https://cdn.files.altium.com/sites/default/files/2024-02/ALU%204D%20and%20HY_24.pdf
4. Renesas, "Renesas Completes Acquisition of Altium" (1 Aug 2024). https://www.renesas.com/en/about/newsroom/renesas-completes-acquisition-altium ; Altium press release. https://www.altium.com/company/newsroom/press-releases/renesas-completes-acquisition-altium
5. Valispace Help Desk, "Valis and Calculations". https://docs.valispace.com/vhd/valis
6. Valispace Help Desk, "Mode management in the Requirements and Systems Portal". https://docs.valispace.com/vhd/mode-management-in-valispace
7. Valispace Help Desk, "Margins". https://docs.valispace.com/vhd/margins (mirror: https://www.altium.com/documentation/altium-365/requirements-systems-portal/valis-calculations/margins)
8. Altium docs, "System Design Module" (RSP legacy). https://www.altium.com/documentation/altium-365/requirements-systems-portal/system-design-module
9. Valispace Help Desk, "Valitypes". https://docs.valispace.com/vhd/valitypes
10. Altium docs, "Migration to Requirements & Systems Portal on Altium 365 – What You Need to Know" (updated 4 Feb 2025). https://www.altium.com/documentation/altium-365/requirements-systems-portal/migration-what-you-need-know
11. Altium Newsroom, "One Vision, Three Powerful Solutions: Introducing Altium Discover, Altium Develop, and Altium Agile" (Oct 2025). https://www.altium.com/company/newsroom/announcement
12. Valispace Help Desk, "Units and Automatic Unit Conversions". https://docs.valispace.com/vhd/units-and-automatic-unit-conversions
13. Altium docs, "Requirement Fields". https://www.altium.com/documentation/altium-365/requirements-systems-portal/requirements-module/requirement-fields
14. M. Jastram, "Valispace reloaded: Altium Requirements Portal with generous license model", Systems Engineering Trends (11 Dec 2025). https://www.se-trends.de/en/valispace-altium-requirements-portal/
15. Altium, "Requirements Portal | Altium Develop" (pricing/tiers page, accessed Dec 2026). https://www.altium.com/capabilities/requirements/c ; https://www.altium.com/capabilities/requirements/requirements-management
16. Altium docs, "New in Requirements Portal" (release notes Sep 2025 – 14 Dec 2026). https://www.altium.com/documentation/altium-365/requirements-portal/new ; overview: https://www.altium.com/documentation/altium-365/requirements-portal
17. TechCrunch, "Valispace raises $2.4M lead by JOIN Capital to become the 'Github for hardware'" (3 Apr 2020). https://techcrunch.com/2020/04/03/valispace-raises-2-4m-lead-by-join-capital-to-become-the-github-for-hardware/
18. Aviaspace Bremen, "Valispace: Rocket-like rise of a Bremen start-up" (14 Sep 2020). https://www.aviaspace-bremen.de/en/2020/09/14/valispace-rocket-like-rise-of-a-bremen-start-up-2/
19. Valispace, iSpace case study. https://www.valispace.com/leveraging-valispace-in-space-engineering-a-case-study-of-why-ispace-chose-the-engineering-platform/
20. Valispace, "How engineering students at KTH keep track of their satellite design data" (2017; now redirects to Altium). https://www.valispace.com/how-engineering-students-at-kth-keep-track-of-their-satellite-design-data/
21. Valispace, "User Stories Student Projects Edition: QMSat" (2019; now redirects). https://www.valispace.com/user-stories-student-projects-edition-qmsat/
22. Nardi et al., "Integrating Model-Based Systems Engineering into CubeSat Development: A Case Study of the BOREALIS Mission", *Aerospace* 12(3):256 (2025). https://www.mdpi.com/2226-4310/12/3/256
23. Valispace, "Pricing (old 2/8/24)". https://www.valispace.com/pricing-old-2/
24. Valispace, "Pricing" (current, "Now on Altium 365"). https://www.valispace.com/pricing/
25. Altium Student Lab. https://www.altium.com/education/students
26. `valispace` Python package v0.1.24.1 (PyPI, uploaded 2024-01-09; MIT), source inspected. https://pypi.org/project/valispace/ ; https://github.com/valispace/ValispacePythonAPI
27. J. Gonçalves, "We are hiring! Valispace is searching for backend engineers" (27 Mar 2024; reposted Mar 2025). https://joaofogoncalves.com/posts/2024/03/2024-03-27-we-are-hiring-valispace-is-searching-for-backend/ ; https://joaofogoncalves.com/posts/2025/03/2025-03-27-we-are-hiring-valispace-acquired-by-altium-altium/
28. Valispace, "Open Source Licenses". https://www.valispace.com/open-source-licenses/
29. GitHub, valispace/valifn-python (MIT). https://github.com/valispace/valifn-python
30. GitHub, ValispacePythonAPI README (vali POST example). https://github.com/valispace/ValispacePythonAPI
31. Altium docs, "REST API and Python API Documentation". https://www.altium.com/documentation/altium-365/requirements-systems-portal/rest-python-api-documentation
32. Dealroom, Valispace profile. https://app.dealroom.co/companies/valispace ; Tracxn profile. https://tracxn.com/d/companies/valispace/__AX53hCj4p8pf7cyBX4pDbQ2HcwitmngA-opbVnjZDdo
33. Valispace Help Desk, "Verifications within the Requirements and Systems Portal". https://docs.valispace.com/vhd/verifications-within-valispace
34. Altium docs, "Analyses Module". https://www.altium.com/documentation/altium-365/requirements-systems-portal/analyses-module
35. Altium docs, "Scripting Module". https://www.altium.com/documentation/altium-365/requirements-systems-portal/scripting-module
36. Valispace, "Change History Tracking" feature page. https://www.valispace.com/valispace_features/change-history-tracking/
37. Valispace Help Desk, "Requirement Fields" / "Requirements Settings". https://docs.valispace.com/vhd/requirements-fields ; https://docs.valispace.com/vhd/requirements-settings
38. Valispace Help Desk, "Requirement Versioning and Releasing". https://docs.valispace.com/vhd/versions-in-valispace
39. Altium docs, "Verifying the System" (tutorial) and "Flow 4: Manual and Rules Verification flow". https://www.altium.com/documentation/altium-365/requirements-systems-portal/tutorial/verifying-system ; https://www.altium.com/documentation/altium-365/requirements-systems-portal/verification-validation-module/flow-4-manual-rules-verification-flow
40. Altium docs, "Verification & Validation Module". https://www.altium.com/documentation/altium-365/requirements-systems-portal/verification-validation-module
41. Altium docs, "Features Explained" and "Project Module". https://www.altium.com/documentation/altium-365/requirements-systems-portal/features-explained ; https://www.altium.com/documentation/altium-365/requirements-systems-portal/project-module
42. Valispace, "AIxValispace" / ValiAssistant pages. https://www.valispace.com/ai/ ; https://www.valispace.com/how-to-do-ai-assisted-systems-engineering-and-how-can-valiassistant-help-you/
43. Valispace Help Desk, "Integrations". https://docs.valispace.com/vhd/integrations
44. Altium docs, "Integrations" (RSP). https://www.altium.com/documentation/altium-365/requirements-systems-portal/integrations
45. Valispace, "External Tool Integrations (Matlab, Python, CAD)". https://www.valispace.com/valispace_features/external-tool-integrations-matlab-python-cad/
46. Valispace, "Integration of the Engineering Toolchain". https://www.valispace.com/cases/engineering-toolchain/
47. Valispace, "Valispace and JAMA Connect". https://www.valispace.com/valispace-and-jama-connect/
48. GitHub organisation "valispace" (repo list, licences, forks). https://github.com/valispace
49. Altium, "Automating Requirements: How Altium 365 Is Changing Engineering". https://resources.altium.com/p/automating-requirements-altium-365-changing-engineering
50. University of Manitoba Iris Project, "Valispace Instructions". https://sites.google.com/site/manitobasat1/systems-engineering/valispace-instructions ; Valispace, "ValiStudents | FOCUS, UNSAM". https://www.valispace.com/valistudents-focus-universidad-nacional-de-san-martin/
51. Valispace, "Case Studies" (incl. ClearSpace, Citadel). https://www.valispace.com/case-studies/ ; https://www.valispace.com/citadel-space-systems-uses-valispace-to-design-cubesats-for-science-and-interplanetary-exploration/
52. Altium podcast, "Revolutionary System Design: How Valispace is Changing Engineering". https://resources.altium.com/p/revolutionary-system-design-how-valispace-changing-engineering
53. Altium, "Introducing Altium Requirements Portal" (created 18 Sep 2024, updated 11 Feb 2026). https://resources.altium.com/p/requirements-and-systems-portal-launch
54. Altium docs, "Legacy Valispace – Release Notes" (1.27.7 Feb 2021 → 2.19 21 Feb 2025). https://www.altium.com/documentation/altium-365/legacy-valispace/release-notes
55. Valispace Help Desk landing page (notice of move; "permanently taken offline on 1st March 2025"). https://docs.valispace.com/vhd/
56. M. Jastram, "Acquisition chain: Renesas buys Altium buys Valispace", SE Trends (14 Mar 2024). https://www.se-trends.de/en/renesas-buys-altium-buys-valispace/
57. Capterra / GetApp / Software Advice listings for "Requirements Portal" (review snippets via search; direct fetch blocked). https://www.capterra.com/p/205080/Requirements-Portal/ ; https://www.getapp.ae/software/2052985/requirements-portal ; https://www.softwareadvice.com/requirements-management/valispace-profile/
58. G2, "Requirements & Systems Portal" reviews and comparisons (snippets via search; direct fetch blocked). https://www.g2.com/products/requirements-systems-portal/reviews ; https://www.g2.com/compare/ibm-engineering-requirements-management-doors-next-vs-valispace ; https://www.g2.com/compare/vitech-corporation-genesys-vs-requirements-systems-portal ; https://www.g2.com/compare/enterprise-architect-vs-requirements-systems-portal
59. M. Jastram, "Valispace – Focus on hardware", SE Trends (9 Apr 2020). https://www.se-trends.de/en/valispace/

**Verification notes:** Review-site text (G2, Capterra, GetApp, Software Advice) could not be fetched directly (HTTP 403), so quotes come from search-engine snippets. The Valispace on-prem docs (setup.valispace.com) require login. The ~$7.1–7.4 M total funding and the third co-founder come from aggregators only. The "patented AI technology" claim comes from Altium's filing, but no patent was located. No Reddit or Hacker News discussion of Valispace was found.
