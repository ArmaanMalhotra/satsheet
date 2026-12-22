# 07: Stack, Architecture, Hosting, Accounts and Vibecoding Guardrails

*Research date: 2026-12-21. Prices were checked against live vendor pages where I could reach them. Anything marked **[unverified]** comes only from third-party sources or from my own judgement. Recheck all prices before you spend money, because they change often (Hetzner raised prices twice in 2026, PocketBase moved off GitHub in October 2026, and Fly.io changed its free plan in November 2026).*

---

> ## RECOMMENDATION (one-box summary)
>
> **Language:** TypeScript (strict mode) everywhere, so there is only one language for the AI and the founder to deal with.
>
> **Frontend:** **React + Vite** as a single-page app (SPA), with **shadcn/ui + Tailwind** for the UI and **TanStack Table** (MIT) for the product-tree grid. Don't use Next.js: the app needs no server rendering, and Next.js adds server concepts the AI can get wrong.
>
> **Maths:** a **pure-TypeScript calculation engine** split into small packages (`engine`, `units`, `orbit`, `linkbudget`, `requirements`). It has no UI code and no network calls, and every formula is unit-tested against textbook and published values. The same code runs in the browser and in Node, so the tests check exactly the code users run. **satellite.js** (MIT) handles SGP4. **Python is used only in CI** (Skyfield / Orekit) as an *independent reference* that the TypeScript results must match. Python is not used inside the product: Pyodide downloads about 14 MB and takes seconds to start [32].
>
> **Data, in phases:**
> - **v1 is local-first with no backend.** The project lives in the browser (IndexedDB) and can be saved or opened as a **versioned JSON file** that teams can keep in Git. That costs $0, leaves no auth or database to secure, works offline, and keeps export-controlled data on the team's own machines.
> - **v1.5 adds a hosted multi-user version on Supabase** (Postgres + auth + realtime + row-level security). The free tier is fine for development, and Pro at $25/month is worth it once real teams depend on it [1].
> - **Self-hosting** means serving the static app plus the file mode from an intranet. A Supabase docker-compose deployment comes later for teams that want shared servers on-premises.
> - **PocketBase** is plan B for self-hosting. It is a single binary and MIT-licensed, but it is pre-1.0, has one maintainer, and left GitHub in October 2026 [16].
>
> **Repo:** a pnpm monorepo (`packages/*`, `apps/web`, `validation/`), tested with Vitest + fast-check + Playwright, with CI on GitHub Actions (free for public repos [10]), Dependabot, CodeQL and a licence check that blocks GPL/AGPL dependencies.
>
> **Hosting:** **Cloudflare (Workers static assets, which replace Pages)**. Static requests are free and unlimited [6]. The registrar sells domains at cost.
>
> **Monthly cost:**
> - Static demo: about **$1/month** (just the domain).
> - 5-team hosted beta: **$0** on free tiers, or about **$27/month** recommended (Supabase Pro + domain).
> - 50 teams: about **$30–75/month**.
>
> The vibecoding subscription costs extra: **Claude Pro is $20/month, Max is $100/month** [2].
>
> **Biggest risk:** the main danger is not the stack. It is AI-written maths nobody checks, and AI-written database permissions. Guardrails are covered in section 4.

---

## Contents
1. [Stack and architecture](#1-recommended-stack-and-architecture)
2. [Hosting and costs](#2-hosting-and-costs)
3. [Accounts and keys](#3-accounts-and-keys-the-founder-needs)
4. [Vibecoding practicalities and guardrails](#4-vibecoding-practicalities-and-guardrails)
5. [Sources](#sources)

---

## 1. Recommended stack and architecture

### 1.1 What we are optimising for

| Goal | What it implies |
|---|---|
| (a) A non-programmer builds it with AI | A popular, well-documented stack that is heavily represented in AI training data. Strong types and tests catch the AI's mistakes automatically, and there is one language end to end. |
| (b) Users install nothing | Runs in the browser and loads from a URL. No Python or desktop install. |
| (c) Numbers people can trust | A deterministic engine separated from the UI, with tests against published values and an independent cross-check. |
| (d) Cheap or free hosting | The app is static files with as little server as possible. |
| (e) Self-hosting for export-controlled data | Must work with **no server at all**, and the optional server should be something a team can run itself. |

### 1.2 Language: TypeScript (strict)

TypeScript is JavaScript plus a type checker. For an AI-assisted project it does two jobs:
- **It catches a class of AI mistakes before anything runs.** A PLDI 2025 study (ETH Zurich / UC Berkeley) found that in LLM-generated TypeScript only about 6% of compile errors were syntax errors. The rest were type errors, which a type checker catches automatically [39].
- **It is not a substitute for tests.** Evil Martians ran coding agents on a Ruby codebase and found that adding types barely changed whether agents finished tasks (57–61% vs 58%), and the type checker found no bug the tests didn't [40]. A wrong formula, such as using the sine where the cosine belongs, still type-checks.

**Conclusion:** use TypeScript in `strict` mode with no `any`, and treat **tests as the real safety net for the maths** (section 4).

### 1.3 Frontend framework

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **React + Vite (SPA)** | React is the most-used frontend framework: 42% of developers in the Stack Overflow 2026 survey, second only to Node.js [27]. It has the largest ecosystem and the most AI training data. Vite builds a pure static site that any static host can serve, which keeps hosting at $0, makes self-hosting trivial, and allows offline use. | You choose your own router and state library. | **Recommended** |
| **Next.js** | Popular, with good docs. | Built around server rendering and server components, which this app doesn't need. It adds a server/client split the AI often gets wrong, its features push you towards Vercel hosting (see the 2.4 restriction), and its static export disables many features. | Not recommended |
| **SvelteKit** | Very well liked (64% "admired" in the Stack Overflow 2026 survey [27]), with small bundles and simple reactivity. | Smaller ecosystem and much less AI training data than React. Fewer ready-made grid and tree components. | A good choice for a human team, but the second choice here |

**UI kit:**

| Kit | Notes | Verdict |
|---|---|---|
| **shadcn/ui** (MIT, built on Radix + Tailwind) | The component source is copied into your repo, so the AI can read and edit it. It is the de facto output style of AI UI generators. Accessible. | **Recommended** |
| **Mantine** (MIT) | Batteries included: it has a Tree, forms, notifications and dates, all well documented. | A good alternative. Choose one and stick with it. |

**Grid and tree components.** The product tree is the heart of the UI.

- **TanStack Table** (MIT) supports sub-rows and expand/collapse, and with **TanStack Virtual** it handles thousands of rows. It is "headless", meaning you draw the cells yourself, which suits shadcn/ui well. **Recommended.**
- **react-arborist** (MIT) is an option for a drag-and-drop tree sidebar.
- **Avoid AG Grid's paid features.** In AG Grid, row grouping, aggregation and Excel export are Enterprise-only [28]. Third-party sources say Tree Data is Enterprise-only too **[unverified on AG Grid's own page]**. Enterprise is reported at around $999 per developer **[unverified]**. The free Community edition is MIT but lacks exactly the features we need.
- **Avoid HyperFormula as the formula engine.** Version 4.0 (December 2026) moved to a proprietary licence. The last GPLv3 release (3.5) is unmaintained [29].

**Charts:** Apache ECharts (Apache-2.0) or Recharts (MIT), for power-vs-time and energy-balance plots.

### 1.4 Calculation engine (the trust-critical part)

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Pure TypeScript package, run in the browser and in Node for tests** | The same code runs everywhere. Results are instant (live roll-ups need sub-millisecond updates). Works offline and needs no server. Easy to unit-test with Vitest. | Some astrodynamics must be written in TS or wrapped (satellite.js covers SGP4). | **Recommended** |
| **Python in the browser via Pyodide** | Can reuse Python astro libraries. | The core download is about 13–14 MB (around 30 MB with NumPy/pandas), first load took 7–13 seconds in a December 2026 test, and it runs up to 2.7× slower than native [32]. It also means two languages. | Not for the core. It might later power an optional "advanced analysis" panel. |
| **Python backend (FastAPI)** | Full Python ecosystem (Orekit, hapsira). | Every change makes a server round trip, so roll-ups are no longer instant. It needs an always-on server, so it costs money, doesn't work offline, and is harder to self-host. | Not recommended for v1 |

**Best of both:** use Python **in CI as an independent reference**. A GitHub Actions job computes eclipse fractions, pass times and link margins for a set of reference orbits with Skyfield or Orekit, and fails the build if the TypeScript engine disagrees beyond a stated tolerance. Two independent implementations agreeing is far stronger evidence than one implementation passing its own tests.

**How the reactive dependency graph works, in plain English:**

- Every number in the model (a "parameter", the equivalent of Valispace's "vali") is a **node**. A node is either an input (battery mass = 0.31 kg) or a formula (`total_mass = sum(children.mass) * (1 + margin)`).
- When you edit a formula, the engine works out which nodes it reads, and so builds a **directed graph**.
- When an input changes, the engine walks the graph **in dependency order** (a "topological sort") and recomputes **only the nodes downstream** of the change. That is how "change the battery and the total updates instantly" works.
- **Circular references** (A depends on B, which depends on A) are detected and shown as a clear error. They are never silently resolved.
- **Units are part of the value.** Values are stored internally in SI (kg, W, J, bit/s) with a dimension tag. Adding kg to W is an error, and the user chooses display units (g, mW, kbps). The units library is covered in report 05. Candidates are math.js units (Apache-2.0), js-quantities (MIT), or a small purpose-built module that is very thoroughly tested.
- **Formulas are never `eval`-ed.** They are parsed into a syntax tree by a restricted parser, such as math.js's parser or a small hand-written one, and only whitelisted functions are allowed. This blocks code injection from shared project files. Note that the `expr-eval` npm library reportedly had a 2025 code-execution CVE **[unverified detail]**.
- The UI subscribes to computed values through a light reactive layer (React state, Zustand or signals). The **engine stays framework-free** so that it can be tested on its own.
- Heavy work, such as orbit propagation over days for pass prediction, runs in a **Web Worker** so the UI never freezes.

**Determinism rules for the engine** (to go in CLAUDE.md):
- No `Date.now()`, randomness or network calls inside the engine. Time is always an explicit input (the epoch).
- Requirement checks compare with **explicit tolerances**, never floating-point equality.
- Rounding happens only for display. Exports carry full precision plus the displayed value.

**Reactive store alternative worth knowing:** TinyBase (MIT) is a reactive store with IndexedDB persistence and a built-in CRDT sync option [37]. It could handle storage and sync, but the formula graph and unit logic should stay in our own engine.

### 1.5 Data and collaboration

| Option | What it is | Pros | Cons | Fit |
|---|---|---|---|---|
| **Local-first file mode** (IndexedDB + a JSON project file) | The whole project is one JSON document, validated by a schema, autosaved in the browser and exportable or importable as `my-sat.cubesat.json`. | $0. No server to secure, so no vibecoded auth or RLS bugs. Works offline. Data never leaves the team, which matters most for export control. Diffable and reviewable in Git ("project as code"), which engineers like. | No live co-editing; teams merge via Git or take turns. Direct "save to disk" only works in Chromium browsers: Firefox and Safari don't support `showSaveFilePicker`, so they fall back to download/upload [33]. | **v1 (recommended)** |
| **Supabase** | Managed Postgres + auth + realtime + row-level security (RLS). Open source and self-hostable. | Batteries included. Mainstream and well documented, so the AI knows it well. Realtime for live roll-ups across users. Free tier: 2 projects, 500 MB database, 50,000 monthly active users [1]. | RLS mistakes are **the #1 security failure in vibecoded apps** (section 4). Free projects **pause after 1 week of inactivity** [1], which could hit over a summer break. Self-hosting means about 12 Docker containers and roughly 4 GB of RAM **[unverified, vendor blog]** [38]. | **v1.5 hosted multi-user (recommended)** |
| **PocketBase** | A single Go binary with SQLite, auth, realtime (Server-Sent Events) and an admin UI. MIT. | Easiest self-hosting there is: one file, and backup is copying a folder. Runs on about $4/month hardware. | Pre-1.0, "full backward compatibility is not guaranteed"; one maintainer; the GitHub repo was **archived on 26 October 2026** and moved to the author's own site [16]. SQLite allows one writer at a time, which is fine at our scale. Less AI training data than Supabase. | **Plan B** for a self-host server edition |
| **Yjs / Automerge + sync server** (e.g. Hocuspocus, MIT) | CRDTs: each browser holds a full copy and edits merge automatically. | True offline co-editing, Google-Docs-style. Yjs is MIT [36]. Hocuspocus is a self-hostable Yjs server (v4 in 2026) [34]. Automerge 3 cut memory use by more than 10× [35]. | The hardest option to get right. Merges are *syntactically* safe but can be *semantically* wrong (two people change the same margin). Permissions and history are DIY. | Later, only if teams demand offline co-editing |
| **Firebase** | Google's managed backend. | Easy. | Not open source and **can't be self-hosted**, so export-controlled teams can't use it. Lock-in. Since February 2026, Cloud Storage requires the paid Blaze plan [23]. | **Reject** |

**Key design decision: one schema and one engine, with swappable storage.**

- The project is defined once as a **typed schema** (Zod, MIT), which generates both TypeScript types and a JSON Schema.
- File mode, IndexedDB and Supabase are just **storage adapters** behind a single interface. The engine never knows where the data came from.
- Every saved file carries a `schemaVersion`, and the code includes migrations, so a file saved in 2027 still opens in 2029.

**Export-control angle.** Detail is in the legal report.
- With file mode plus a self-served static app, a team with ITAR or EAR data runs the app on a laptop or intranet and keeps files in its own approved Git server. Our servers never see the data.
- The hosted version should state plainly that it is **not for controlled technical data**.

### 1.6 Monorepo layout

```
repo/
├── apps/
│   └── web/                 React + Vite app (UI only; imports packages)
├── packages/
│   ├── schema/              Zod schema, JSON Schema, file-format migrations
│   ├── units/               Units and dimensions (SI internally), parsing/formatting
│   ├── engine/              Dependency graph, roll-ups, margins, modes, power/energy balance
│   ├── orbit/               satellite.js wrapper, eclipse fraction, ground-station passes
│   ├── linkbudget/          Link budget equations
│   ├── requirements/        Requirement ↔ parameter links, pass/fail evaluation
│   ├── export/              XLSX and PDF report builders (consume engine output only)
│   └── storage/             Adapters: IndexedDB, JSON file, Supabase (later)
├── validation/
│   ├── golden/              Golden datasets (SMAD examples, published CubeSat budgets,
│   │                        PULSE-A numbers), each with a provenance note
│   └── reference-python/    Skyfield/Orekit scripts that independently compute expected values
├── docs/                    User docs, ADRs (architecture decision records), VALIDATION.md
├── CLAUDE.md                Rules for the AI (see §4)
└── .github/                 CI workflows, Dependabot, CODEOWNERS, PR template
```

- **Tooling:** pnpm workspaces, optionally with Turborepo for caching. Use ESLint or Biome, and add a "boundaries" rule (e.g. dependency-cruiser) that **forbids `packages/engine` from importing React, the browser or the network**.
- **Exports:**
  - **XLSX:** upstream ExcelJS has had no release since October 2023. A maintained MIT fork, `exceljs-community`, exists [30]. SheetJS Community Edition (Apache-2.0) is current only on its own CDN; the npm copy is stale and has a known CVE [31]. Pick one deliberately and pin it.
  - **PDF:** pdfmake (MIT) or @react-pdf/renderer (MIT), or a print-styled HTML page.
  - Exports must only *read* engine results and never recompute anything.

### 1.7 Testing

| Layer | Tool (licence) | What it proves |
|---|---|---|
| Unit | **Vitest** (MIT) | Each formula matches its textbook or published value within a stated tolerance. |
| Property-based | **fast-check** (MIT) | Invariants hold for thousands of random inputs. For example: the parent total equals the sum of its children; adding a 0 kg part changes nothing; eclipse fraction stays between 0 and 0.5; energy balance is invariant to the order of mode segments; converting units there and back is the identity. |
| Golden datasets | Vitest + JSON fixtures in `validation/golden` | Whole-spacecraft budgets reproduce published or known results end to end. |
| Cross-implementation | Python job in CI | The TypeScript orbit and link maths agree with Skyfield or Orekit. |
| Mutation testing (later) | Stryker (Apache-2.0) | Deliberately breaks engine code to check the tests notice. This catches tests that "pass by accident", which is common with AI-written tests. |
| End to end | **Playwright** (Apache-2.0) | A user can build a small tree, change a mass and see the total and the requirement colour update. Export produces a file. |

**CI on GitHub Actions**, on every pull request:
1. Typecheck.
2. Lint.
3. Unit, property and golden tests, with a coverage threshold on `packages/engine`, `packages/orbit` and `packages/linkbudget` (for example 95%).
4. The Python cross-check.
5. Playwright tests.
6. Production build.
7. A preview deploy.
8. A licence check that fails if any dependency is GPL or AGPL.

Standard runners are free and unmetered for public repositories [10].

### 1.8 Architecture in plain English

Think of the app as **a calculator with a filing cabinet**:

- **The screen** (React app) shows the product tree, modes, orbit, link budget and requirements. It never does maths itself.
- **The calculator** (engine packages) is a sealed box. Numbers go in, numbers come out, and the same inputs always give the same outputs. It's tested against textbooks and against a second, independent calculator (Python) every time anyone changes code.
- **The filing cabinet** (storage) keeps the project:
  - In v1, it's your browser plus a file you can save and put in Git.
  - In v1.5, it can also be a shared online cabinet (Supabase) so the whole team sees changes live.
- **The orbit helper** runs in the background (a Web Worker), turning a TLE into eclipse fraction and pass times that feed the power and data budgets.
- **The report printer** (export) turns calculator output into XLSX or PDF for design reviews.

```mermaid
flowchart LR
    subgraph Browser["User's browser (nothing to install)"]
        UI["Screen: React + shadcn/ui<br/>tree grid, modes, requirements"]
        ENG["Calculator: engine + units<br/>(pure TypeScript, deterministic)"]
        ORB["Orbit worker<br/>satellite.js SGP4, eclipse, passes"]
        LB["Link budget"]
        REQ["Requirements check<br/>green / red"]
        EXP["Export: XLSX / PDF"]
        IDB[("IndexedDB<br/>autosave")]
        UI <--> ENG
        ENG <--> ORB
        ENG <--> LB
        ENG --> REQ --> UI
        ENG --> EXP
        ENG <--> IDB
    end
    FILE[("project.json<br/>in team's Git")]
    IDB <-->|save / open| FILE
    CT["CelesTrak TLEs<br/>(via small cached proxy)"] --> ORB
    SB[("v1.5: Supabase<br/>auth + Postgres + realtime")]
    IDB <-.->|optional sync| SB
    CI["GitHub Actions CI<br/>tests + Python cross-check"] -.->|guards| ENG
```

ASCII version:

```
 ┌──────────────────────── Browser (zero install) ────────────────────────┐
 │  [ UI: tree / modes / orbit / link / requirements ]                    │
 │                 │  ▲                                                   │
 │                 ▼  │                                                   │
 │  [ ENGINE (pure TS) ] ──> [ REQUIREMENTS: green/red ]                  │
 │     │      │      │                                                    │
 │  [units] [orbit worker] [link budget]      [ EXPORT: XLSX/PDF ]        │
 │     │                                                                  │
 │  [ IndexedDB autosave ] <──> project.json  (save to disk / Git)        │
 └─────────────────────────────────────┬──────────────────────────────────┘
                                       │ (v1.5, optional)
                              [ Supabase: auth + DB + realtime ]
 CI (GitHub Actions): typecheck → tests → golden data → Python cross-check → deploy
```

**TLE data flow.** CelesTrak updates GP (TLE/OMM) data only every 2 hours and temporarily blocks clients that download too often [26]. A tiny Cloudflare Worker that caches CelesTrak responses for about 2 hours protects us from being blocked. It also avoids any browser cross-origin (CORS) problems; whether CelesTrak allows direct browser calls is **[unverified]**. Users can always paste a TLE or Keplerian elements by hand.

---

## 2. Hosting and costs

### 2.1 Static hosting (the app itself)

| Host | Free tier (checked Dec 2026) | Gotchas | Verdict |
|---|---|---|---|
| **Cloudflare Workers (static assets)** | **Static asset requests are free and unlimited.** Worker code gets 100,000 requests/day free; the paid plan starts at $5/month [6][7]. | Cloudflare now says "start new projects with Workers" rather than Pages. Pages is still supported but no longer gets new features [8]. | **Recommended** |
| **GitHub Pages** | Free. Published site up to 1 GB, soft limit of 100 GB/month bandwidth [9]. | GitHub's docs say Pages is not for running "commercial software as a service" [9]. A free open-source tool is probably fine, but it's a grey area if a startup forms later. No server functions. | Fine for docs or a demo |
| **Vercel Hobby** | Generous: 100 GB transfer, 1 million function invocations [4]. | The Terms say: *"You shall only use the Services under a Hobby plan for your personal or non-commercial use"*, and "commercial" isn't defined [5]. Pro costs $20 per developer per month [4]. | Avoid; the licensing ambiguity isn't worth it |
| **Netlify Free** | 300 credits/month with a hard cap [11]. | **A production deploy costs 15 credits and 1 GB of bandwidth costs 20** [11]. Frequent vibecoding deploys, about 20 a month, would use up the allowance, and **all sites on the account pause** if one goes over. | Avoid |

### 2.2 Backend options (v1.5 and later)

| Option | Free | Paid | Notes |
|---|---|---|---|
| **Supabase Free** | 2 active projects, 500 MB database, 50,000 monthly active users, 5 GB egress, 1 GB storage. **Pauses after 1 week of inactivity** [1]. | - | Fine for development and early testing. 500 MB is plenty: a CubeSat project is kilobytes to a few MB. |
| **Supabase Pro** | - | **From $25/month per organisation.** Includes $10 of compute credit (one Micro instance), 8 GB disk, 250 GB egress and 100,000 monthly active users. Never pauses. Daily backups [1]. | The right choice once a real team depends on it. Extra projects (e.g. staging) cost from about $10/month each [1]. |
| **Supabase Team** | - | From $599/month [1] | Not needed. |
| **PocketBase on Fly.io** | Fly's Free plan gives $5 of usage a month once a card is added, for up to 3 Machines [12]. | shared-cpu-1x 512 MB costs $3.69/month, volumes $0.15/GB-month [12]. | About $4–5/month, probably covered by the $5 free usage. Fly's free-plan terms changed in November 2026, so recheck. |
| **PocketBase on Hetzner** | - | CX23 (EU) about €5.49–5.99/month after the April and June 2026 rises [15]. US locations use a pricier catalogue **[unverified]**. | Ordering for new customers was restricted from June to November 2026 [15]. Cheap but unpredictable. |
| **Railway** | $0 plan with $5/month of credit; services sleep when idle [13]. | Hobby costs $5/month, including $5 of usage [13]. | OK |
| **Render** | Free web services sleep after 15 minutes idle and take about 1 minute to wake [14]. | Always-on instances from about $7/month **[unverified exact]**. | The wake delay is bad for an interactive tool |

### 2.3 Supporting services

| Service | Free tier | Paid | Notes |
|---|---|---|---|
| **Domain** (Cloudflare Registrar, sold at cost) | - | `.org` about $8.50 first year and $11.20 renewal; `.dev` about $12/year; `.com` about $11/year **[third-party trackers]** [22] | About $1/month |
| **Email for auth** (magic links, invites): **Resend** | 3,000 emails/month, 100/day **[third-party]** [17] | Pro $20/month for 50,000 | **Required with Supabase:** its built-in sender is capped at **2 emails per hour** and only delivers to the project team. It's "not meant for production" [Supabase docs, see Sources]. Offering GitHub or Google sign-in reduces email volume. |
| **Error monitoring: Sentry** | Developer plan: 1 user, 5,000 errors/month **[third-party]** [18] | Team from about $26/month **[unverified]** | Sentry offers **free sponsored accounts for open-source projects** [19]; apply. |
| **Analytics: Umami Cloud** | Hobby: free up to 100,000 events/month [20] | Pro about $20/month | MIT, and can be self-hosted. Privacy-friendly, so no cookie banner is needed. |
| **Analytics: Plausible** | No free cloud plan; from $9/month [21] | - | The self-hosted Community Edition is AGPL **[licence per other research; not re-verified]**, which is fine because we would only run it, not ship it. |
| **CI: GitHub Actions** | Unlimited on standard runners for **public** repos. Private repos get $12 of credit, about 2,000 Linux minutes [10]. | $0.006/min Linux beyond that [10] | Keep the repo public. |
| **TLE proxy: Cloudflare Worker** | 100,000 requests/day free [6] | $5/month paid | Uses Workers KV or the Cache API to cache CelesTrak data. |

### 2.4 Realistic monthly cost scenarios

| Scenario | Hosting stack | Monthly cost |
|---|---|---|
| **(a) Static demo only** (v1: file and local mode) | Cloudflare static assets, GitHub (public repo, Actions), a domain, an optional Worker TLE proxy (free tier) | **About $1/month** (domain). $0 if you use a free `*.workers.dev` or `*.github.io` address. |
| **(b) Hosted multi-user beta, about 5 teams / 50 users** | Above + Supabase + Resend Free + Sentry Free/OSS + Umami Hobby | **$1/month** fully on free tiers, but Supabase may pause after a quiet week. **About $26–27/month recommended** (Supabase Pro + domain). |
| **(c) About 50 teams / 500–1,000 users** | Supabase Pro, possibly a bigger compute add-on or a staging project (about +$10–15) [1]; Resend Pro if invite and magic-link emails exceed 3,000/month (+$20); Cloudflare Workers Paid optional (+$5) | **About $30–75/month** |
| **Alternative (c) with PocketBase** | One Fly.io machine + volume + off-site backups | **About $5–15/month**, but more operations work for the founder |

**Not included above:** the vibecoding subscription. Claude Pro costs $20/month ($17/month billed annually), Max $100/month, Ultra $200/month [2]. In practice this will be **the largest line item by far**.

---

## 3. Accounts and keys the founder needs

| # | Account | Needed when | Cost | Notes |
|---|---|---|---|---|
| 1 | **GitHub** (personal, then a free **organisation** for the project) | Day 1 | Free (public repo) | Turn on 2FA. Enable Dependabot, secret scanning with push protection, CodeQL, and branch protection on `main`. |
| 2 | **Claude subscription** (Claude Code) | Day 1 | **Pro $20/month; Max $100/month; Ultra $200/month** [2] | Claude Code isn't in the Free plan [2]. Start on Pro and upgrade to Max during heavy build months if you keep hitting limits. |
| 3 | **Password manager** (e.g. Bitwarden) | Day 1 | Free | Keeps all keys and recovery codes in one place. **Never paste keys into chat or commit them.** |
| 4 | **Cloudflare** (hosting + registrar + DNS) | When the first demo goes online | Free; domain about $9–15/year | One account covers hosting, the domain and the TLE proxy Worker. |
| 5 | **Domain name** | Before public launch | About $9–15/year | Pick a name that doesn't infringe Valispace's trademark (see the legal report). |
| 6 | **Supabase** | v1.5 (hosted multi-user) | Free → **Pro $25/month** [1] | **The `service_role` key is a master key.** It must never appear in frontend code or the repo. |
| 7 | **Resend** (or another SMTP provider) | v1.5 (auth emails) | Free up to 3,000/month [17] | Needs DNS records on your domain (SPF/DKIM). |
| 8 | **Google / GitHub OAuth apps** | v1.5 (social login) | Free | Saves users a password and saves you email volume. |
| 9 | **Sentry** | At beta | Free / OSS-sponsored [18][19] | |
| 10 | **Umami Cloud** | At beta | Free Hobby plan [20] | Optional. |
| 11 | **CelesTrak** | v1 (orbit) | **No account needed** | Respect the 2-hour update cycle and cache responses [26]. |
| 12 | **Space-Track.org** | Optional, later | Free, but you must accept a US government user agreement [25] | **One account per person, and credentials can't be shared** [24][25]. That makes it awkward to use from a shared app server. API limit is under 30 requests/minute and 300/hour [24]. Basic TLE/SATCAT data may be redistributed with citation [24]. **v1 doesn't need it: CelesTrak is enough.** |
| 13 | **npm account** | Optional (if you publish the engine as a library) | Free | Turn on 2FA. |

**Total recurring cost to the founder:** the Claude subscription (from $20/month) plus a domain (about $1/month), and from v1.5 onwards optionally Supabase Pro ($25/month). Everything else fits in free tiers at our scale.

---

## 4. Vibecoding practicalities and guardrails

### 4.1 What goes wrong (evidence)

1. **Broken access control, especially Supabase RLS.**
   - CVE-2025-48757: about 170 Lovable-built sites exposed user data because RLS policies were missing or wrong. Lovable disputes the severity rating [45].
   - Escape.tech scanned about 5,600 vibecoded apps and found more than 2,000 high-impact vulnerabilities [45].
   - An August 2026 scan of reachable Supabase-backed vibecoded apps found **57% allowed unauthenticated table reads** **[vendor report]** [46].
   - An arXiv study of 200 deployed vibecoded apps reported 90% vulnerable, with broken access control the top class at 36% **[seen via summary; verify against the paper]** [47].
   - **The lesson:** the scanner checked that RLS policies *existed*, not that they *worked* [45].
2. **Insecure code in general.** Veracode's 2026 testing found about 38–44% of AI code-generation tasks introduced a known vulnerability. JavaScript scored worse than Python [44].
3. **Tangled, duplicated code.** GitClear's 2026 analysis found duplicated code blocks up 81% since 2023 and refactoring down about 70% vs 2022 across the industry. That is correlated with AI adoption, not proven to be caused by it [48]. In practice the AI tends to copy a formula into three places. When one copy gets fixed, the other two silently disagree, which is fatal for a budget tool.
4. **Untested or self-confirming maths.**
   - The AI writes the formula *and* the test, so the test just repeats the bug.
   - Under pressure, the AI may "fix" a failing test by changing the expected value.
   - Anthropic's own guidance warns that you have to be explicit about test-driven development, or Claude will write mock implementations [42].
5. **Types help only partially.** Types catch structural slips [39], not wrong physics [40].
6. **Keys leaked into the repo or the frontend**, such as a Supabase service key or an API key in client code.
7. **Scope creep and losing the thread.** Long AI sessions drift, and big changes become impossible to review.

Simon Willison distinguishes "vibe coding" (not caring what code is produced) from responsible AI-assisted engineering. The latter relies on automated tests, version control, documentation, planning, linters and strong code review [43]. Our guardrails aim squarely at the second.

### 4.2 Guardrails (concrete)

**A. Architecture choices that remove whole classes of risk**
- **Ship v1 with no backend** (file and local mode). No auth, no RLS, no server means nothing to breach. This is the single biggest risk reduction available.
- **Keep the engine a sealed, framework-free package**, enforced by a lint rule. Every number on screen and in exports comes from one place.
- **Formulas live in exactly one place.** The UI and exports call the engine and never re-implement maths.

**B. `CLAUDE.md` conventions.** Anthropic recommends putting the exact test, typecheck and lint commands in it, and keeping it short [41]. Suggested contents (a short outline, not app code):
- How to run `typecheck`, `test`, a single test file, `lint` and `e2e`, and the rule "run all of them before saying you're done".
- **"Never edit any file under `validation/golden/` or any expected value in a test without explicit human approval. If a golden test fails, stop and report."**
- "Every new formula: (1) write the failing test first using a cited reference value (book, equation number, page); (2) show it failing; (3) implement; (4) add a doc comment citing the source and the units of every input and output."
- "The engine may not import React, browser APIs, `Date.now`, `Math.random` or the network."
- "All quantities carry units; never pass bare numbers across package boundaries."
- "No new dependency without stating its licence; GPL/AGPL are forbidden."
- "Never put secrets in code; never use the Supabase service key in `apps/web`."
- "Small changes: one feature per branch/PR; if a change touches more than about 10 files, stop and propose a plan first."

**C. Tests-first for every formula, plus golden datasets.**
- Each formula gets reference cases from a textbook or published source, recorded in `validation/golden/` with **provenance**: source, page, input values, expected values, tolerance and who checked it. Candidate sources are the SMAD worked examples, published CubeSat budgets and PULSE-A's own spreadsheet values.
- Property-based tests (fast-check) state *physical invariants* that hold for random inputs, which catches bugs no hand-picked example would.
- An **independent cross-check** in CI: Python (Skyfield / Orekit) reference scripts compute orbit and link quantities separately.
- Later, mutation testing (Stryker) on the engine to prove the tests can catch bugs.
- Publish `docs/VALIDATION.md`: a generated table of every validated quantity, its reference, our result and the difference. **That is the trust story to show engineers.**

**D. Typed schema at every boundary.** Use Zod schemas for the project file, imports and any database rows. Invalid or old files get a readable error or are migrated, never half-loaded.

**E. Process: small PRs, CI gates and humans in the loop.**
- Work on branches only, with **branch protection on `main`**: CI must pass, and at least one review is required.
- **CODEOWNERS:** changes to `packages/engine`, `packages/orbit`, `packages/linkbudget`, `validation/` and anything touching auth or the database **require approval from a named technical reviewer**. That could be a programmer friend or a PULSE-A engineer for the physics.
- Use plan mode or a written mini-spec before each feature. Record big decisions as ADRs in `docs/adr/`.
- AI code review (e.g. a second Claude session reviewing the diff) is a useful *extra* pass, not a replacement for the human reviewer. Anthropic suggests having one Claude write tests and another write code [42].
- Tag releases with a changelog, and keep the validation report per release.

**F. Security automation** (free for public GitHub repos):
- Dependabot for dependency updates and alerts.
- CodeQL code scanning.
- Secret scanning with push protection.
- A licence checker in CI.
- `npm audit` / `pnpm audit` in CI.

**G. When the backend arrives (v1.5), a Supabase checklist:**
- RLS **enabled on every table**, with one simple, reusable membership rule ("the user is a member of this project's team").
- **Automated access tests in CI.** Act as an anonymous user, as a user from another team, and as a viewer versus an editor, and assert they *cannot* read or modify each other's data. This tests that policies *work*, not just that they exist [45].
- Run Supabase's built-in security advisor before every release. The `service_role` key lives only in server-side code and CI secrets.
- Custom SMTP (Resend) and sensible auth rate limits.
- Point-in-time or daily backups (Pro), plus a "download my project as JSON" button so users are never locked in.

**H. Human checkpoints the founder should schedule**
- Before v1: a technical friend reviews the engine architecture and the CLAUDE.md file (about 2 hours).
- Before the PULSE-A pilot: a PULSE-A engineer reproduces their own spreadsheet in the tool and signs off on the differences.
- Before v1.5 goes live: a security-minded reviewer reads the RLS policies and access tests.

---

## Sources

1. Supabase pricing (fetched 2026-12-21): https://supabase.com/pricing
2. Claude plans and pricing (fetched 2026-12-21): https://claude.com/pricing
3. Vercel Fair Use Guidelines (updated 2026-12-15): https://vercel.com/docs/limits/fair-use-guidelines
4. Vercel Hobby plan docs: https://vercel.com/docs/plans/hobby
5. Vercel Terms of Service, §4 Hobby: https://vercel.com/legal/terms
6. Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
7. Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
8. Cloudflare: migrate from Pages to Workers: https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/ ; context: https://cogley.jp/articles/cloudflare-pages-to-workers-migration
9. GitHub Pages limits: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
10. GitHub Actions 2026 pricing changes: https://github.com/resources/insights/2026-pricing-changes-for-github-actions ; https://runs-on.com/github-actions/pricing/
11. Netlify pricing and credit plans: https://www.netlify.com/pricing/ ; https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/
12. Fly.io resource pricing (fetched 2026-12-21): https://docs.fly.io/about/pricing
13. Railway plans: https://docs.railway.com/pricing/plans
14. Render free tier: https://render.com/docs/free
15. Hetzner cost-optimised cloud and 2026 price changes: https://www.hetzner.com/cloud/cost-optimized/ ; https://devshot.co/blog/hetzner-cloud-pricing ; https://northflank.com/blog/hetzner-cloud-server-price-increases
16. PocketBase GitHub repo (archived 2026-10-26, moved): https://github.com/pocketbase/pocketbase ; https://theterminal.space/software/pocketbase-leaves-github-v0-40-6-last-release
17. Resend pricing: https://resend.com/pricing ; https://www.usecarly.com/blog/resend-pricing/
18. Sentry pricing: https://sentry.io/pricing/ ; https://realuptime.io/blog/sentry-free-tier-limits
19. Sentry for Open Source: https://sentry.io/for/open-source/
20. Umami pricing: https://umami.is/pricing
21. Plausible plans: https://plausible.io/docs/subscription-plans
22. Cloudflare Registrar prices: https://pricing.registrar.cloudflare.com/ ; https://tld-list.com/registrars/cloudflare
23. Firebase pricing plans: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
24. Space-Track documentation (rate limits, redistribution): https://www.space-track.org/documentation
25. Space-Track account creation and user agreement: https://www.space-track.org/auth/createAccount
26. CelesTrak GP data formats and usage limits: https://celestrak.org/NORAD/documentation/gp-data-formats.php
27. Stack Overflow Developer Survey 2026, web frameworks: https://survey.stackoverflow.co/2026/technology/data/web-framework ; https://stackoverflow.blog/2026/10/06/the-results-of-the-2026-developer-survey-are-here/
28. AG Grid Community vs Enterprise: https://www.ag-grid.com/react-data-grid/community-vs-enterprise/ ; tree-data claim (third-party): https://www.tabulator.info/blog/ag-grid-pricing/
29. HyperFormula 4.0 licence change: https://handsontable.com/blog/hyperformula-4-0-56-new-functions-closer-excel-compatibility-and-a-new-license/
30. exceljs-community fork: https://www.npmjs.com/package/exceljs-community
31. SheetJS CE installation and npm status: https://docs.sheetjs.com/docs/getting-started/installation/nodejs/ ; licence: https://docs.sheetjs.com/docs/miscellany/license/
32. Pyodide load and size measurements: https://fastero.com/blog/online-python-compiler ; https://github.com/tlockney/ganymede-ui/issues/258 ; https://pyodide.com/
33. showSaveFilePicker browser support: https://caniuse.com/mdn-api_window_showsavefilepicker ; https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker
34. Hocuspocus (Yjs server): https://github.com/ueberdosis/hocuspocus ; https://news.ycombinator.com/item?id=48208834
35. Automerge 3.0: https://automerge.org/blog/automerge-3/
36. Yjs: https://github.com/yjs/yjs
37. TinyBase: https://tinybase.org/ ; https://github.com/tinyplex/tinybase
38. Supabase vs PocketBase self-hosting (vendor blogs): https://www.supascale.app/blog/supabase-vs-pocketbase-a-selfhosting-comparison-for-2026 ; https://selfhosting.sh/compare/pocketbase-vs-supabase/
39. Type-Constrained Code Generation with Language Models (PLDI 2025): https://arxiv.org/pdf/2504.09246
40. Evil Martians, type errors and coding agents: https://evilmartians.com/chronicles/type-errors-cost-our-coding-agents-under-one-percent-of-their-time
41. Claude Code best practices (current docs): https://code.claude.com/docs/en/best-practices
42. Anthropic, Claude Code best practices (2025 post, TDD workflow): https://www.anthropic.com/research/claude-code-best-practices
43. Simon Willison, "Vibe engineering": https://simonwillison.net/2025/Oct/7/vibe-engineering/
44. Veracode 2026 GenAI Code Security Report: https://www.veracode.com/blog/2026-genai-code-security-report-ai-risk/ ; https://www.businesswire.com/news/home/20260728207685/en/LLMs-Are-Getting-Smarter-But-Not-Safer-Veracode-2026-GenAI-Code-Security-Report-Finds-AI-Generated-Code-Security-Has-Stalled-at-56-Pass-Rate
45. Lovable/Supabase RLS exposure (CVE-2025-48757) and Escape.tech scan: https://www.ajayk.sh/blog/vibe-coded-apps-security-2026/ ; https://escape.tech/blog/methodology-how-we-discovered-vulnerabilities-apps-built-with-vibe-coding/
46. VibeEval August 2026 scan (vendor): https://vibe-eval.com/updates/vibe-coding-security-monthly-aug-2026/
47. "Understanding the (In)Security of Vibe-Coded Applications" (arXiv): https://arxiv.org/pdf/2606.23130
48. GitClear 2026 maintainability report: https://www.gitclear.com/the_ai_code_quality_maintainability_gap

Additional reference: Supabase custom SMTP and the 2-emails-per-hour default limit: https://supabase.com/docs/guides/auth/auth-smtp ; production checklist: https://supabase.com/docs/guides/deployment/going-into-prod
