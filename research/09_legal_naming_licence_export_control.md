# 09 — Legal: Naming, Trademark, Licence, Export Control, Data Terms, University IP

*Research date: 2026-12-21. Prepared by an AI research agent for a non-technical founder.*

> **This is research, not legal advice.** It summarises public regulations, policies and commentary so that you can ask a lawyer and the UChicago Export Control Office better questions. Export-control and IP outcomes depend on facts that only you and they can assess. Claims marked **(unverified)** could not be confirmed against a primary source on the research date.

---

## TL;DR

1. **Name.** Do not use "Valispace", "Vali", anything ending in "-space" that echoes it, or its logo, colours, screenshots, docs or icons. You *may* say "an open-source alternative to Valispace" in a README sentence or comparison table (nominative fair use), but never in the product name, logo, domain, package name or ads. No US trademark filing for VALISPACE turned up in the USPTO database [1]. That does **not** mean the name is free: Valispace GmbH (now owned by Altium/Renesas) almost certainly has unregistered and/or EU rights in it. Some name candidates were clean in every quick check (USPTO, GitHub, npm, .com/.org/.dev): **Tallysat**, **Sattally**, **NominalSat**, **Systally**. Several more are clean apart from the .com (§1.6).
2. **Licence.** The recommendation is **Apache-2.0 plus a DCO sign-off (no CLA)**. It is the most adoption-friendly licence that also comes with an explicit patent grant. It matches every dependency recommended in report 05, and it is what NASA GMAT, Orekit, OpenMBEE, StrictDoc, F´ and Open MCT use. AGPL-3.0 is the right choice *only* if stopping a company from running a closed hosted fork matters more to you than adoption by startups and defense-adjacent teams. Avoid FSL, BSL and "Builder's"-style licences: they are not open source.
3. **Export control on the code.** Software that is published openly on GitHub without restrictions is **not subject to the EAR** (15 CFR 734.3(b)(3), 734.7) [16][17]. Standard HTTPS needs **no BIS encryption notification** since the March 2021 rule, unless you invent "non-standard cryptography" (don't) [18][19]. The tool implements textbook engineering maths: mass roll-ups, power balance, Friis link budgets, eclipse geometry. That is "general scientific, mathematical or engineering principles", which ITAR excludes from "technical data" (22 CFR 120.33(b)) [22]. **Develop in public from day one.** Don't add space-situational-awareness, conjunction or maneuver-planning features without a review.
4. **The real risk is user data, not the code.** Startups with defense work may upload ITAR, CUI or 9E515 data. Generic clouds (Vercel, Supabase and similar) are not set up for that, and GitHub itself says it is not designed for ITAR data [31]. The answer has three parts. (a) The hosted terms of service forbid controlled data. (b) A **local-only / self-host mode** keeps data off your servers. (c) Host in a US region and block sign-ups from comprehensively sanctioned regions.
5. **Data sources.** Use **CelesTrak** as the default. Cache on the server, at most once per 2-hour update, with attribution [37]. Space-Track gives blanket approval to redistribute *basic* data (TLE/OMM, SATCAT, decay) **with citation**. Its accounts must not be shared, and its API is rate-limited [36]. **Note:** 5-digit catalog numbers ran out on 2026-07-11, so new objects have no TLE format. The app must accept OMM/CSV/JSON as well as TLEs [37].
6. **UChicago IP.** The University owns "inventions, discoveries, or device-like software" from activities "carried out at the University, or with substantial aid of its facilities or funds" (Statute 18) [39][40]. Enrolment alone does not give it ownership [39]. Building this *as part of PULSE-A*, on University computers, or with **University-provided Claude access** could bring it under the policy; a UChicago law professor said exactly this about Claude in Oct 2026 [42]. Build on personal accounts and equipment, and **get written confirmation from the Polsky Center before the first public release.**

---

## 1. Naming and trademark

### 1.1 Who owns "Valispace", and what is registered

- **Corporate owner.** Valispace GmbH, Bremen (HRB 31369 HB) [2]. Altium acquired it (completed 21 Dec 2023), and Renesas acquired Altium (closed 1 Aug 2024). See report 01 for the acquisition details. The product now lives on inside Altium 365 as the "Requirements Portal".
- **USPTO.** On 2026-12-21 the USPTO's public trademark search backend returned **0 records (live or dead)** for "valispace" in the word-mark field [1]. Searching "Altium" did return Altium LLC / Altium Limited marks: ALTIUM, ALTIUM 365, ALTIUM DESIGNER, ALTIUM DEVELOP, ALTIUM AGILE (Classes 9 and 42) [1].
- **EUIPO / WIPO / Germany (DPMA) / Portugal (INPI).** **Not verified.** The EUIPO eSearch page could not be fetched by automated tools. Valispace was founded in Portugal and Germany, so an EU or national registration is plausible **(unverified)**. Check it yourself at euipo.europa.eu/eSearch and WIPO's Global Brand Database.
- **Why it doesn't matter much for you.** Even with no registration, a company that has used a name in commerce since about 2016 has common-law rights (US) and possibly unregistered rights (EU) wherever it trades. Treat "Valispace" as a protected mark in every case. Software marks usually sit in **Class 9** (downloadable software) and **Class 42** (SaaS) [6]. Those are exactly the classes your product would fall into.

### 1.2 What you can and can't say: nominative fair use

US law lets you use a competitor's name to *refer to the competitor*, if three conditions hold. (1) You need the name to identify their product. (2) You use only as much as necessary: the word, not the logo or stylised font. (3) Nothing suggests sponsorship or endorsement. This is the Ninth Circuit's *New Kids on the Block* / *Toyota v. Tabari* test. Circuits differ, and the Third Circuit treats it as an affirmative defence [4]. In *Jack Daniel's v. VIP* (2023) the Supreme Court held that when someone uses another's mark *as a source identifier for their own goods*, the special First Amendment-based protections do not apply [5].

| Use | Risk | Guidance |
|---|---|---|
| README sentence: "X is a free, open-source tool for spacecraft budgets. Teams coming from Valispace or spreadsheets will find..." | Low | OK. Plain text, no logo. |
| Factual comparison table ("Feature / X / Valispace / Spreadsheet") | Low | OK if accurate and dated. Add a footer: "Valispace is a trademark of its respective owner. X is not affiliated with or endorsed by Altium or Valispace." |
| Tagline "open-source alternative to Valispace" on the website hero | Low to moderate | Acceptable in a description. Avoid making it the headline brand. One court refused to dismiss a "[Mark] alternative" product naming case at summary judgment [4]. |
| Product name, repo name, npm package or domain containing "valispace", "vali", "openvali", "valispace-oss", "freevalispace" | **High** | **Don't.** This uses the mark as your source identifier. |
| Using "Vali" as your term for a parameter | Moderate | Avoid. "Vali" is Valispace's coined term. Use "parameter", "property" or "value". Generic concepts (components, modes, requirements, analyses, budgets, margins) are free for anyone to use. |
| Google/Reddit ads bidding on "Valispace" | Moderate | Avoid for now. Keyword ads on competitor marks are contested. |
| Valispace logo, colours, screenshots | **High** | **Don't.** |

### 1.3 Copying the UI, docs, API and trade dress

- **Ideas and methods are free; expression is not.** US copyright does not protect "any idea, procedure, process, system, method of operation" (17 U.S.C. §102(b)) [46]. A product tree with roll-up totals, mode-dependent power tables, and requirements turning green or red are *ideas*. Anyone can build them.
- **Don't copy expression.** That means documentation text, help-centre articles, tutorial wording, icons, illustrations, screenshots, marketing copy, the specific visual layout and colour scheme, and the API's endpoint names and field names *verbatim*. Valispace's own terms say the "homepage layout, the graphics and images used… [and] system presentation texts" are protected content [2 §8.1].
- **Trade dress.** A distinctive, non-functional overall look can be protected. Functional elements (trees, tables, sidebars) generally cannot. Design your own visual identity: a different palette, typography and iconography (for example an open icon set such as Lucide, MIT/ISC).
- **API.** Design your own data model and API naming. Report 01 notes that Valispace's public REST API has field names like `formula`, `valis` and `components`. Don't mirror them one-to-one. A **CSV/Excel importer** that reads a user's *own* Valispace export is fine: it serves interoperability, and the user owns that data.
- **AI-assisted coding caveat.** When you prompt an AI, don't paste Valispace documentation and ask it to reproduce or rewrite it. Describe the *behaviour* you want in your own words.

### 1.4 Valispace Terms of Service: reverse engineering and confidentiality

The 05.10.2022 "current" Terms of Use of Valispace GmbH [2] (the 2021 version is similar [3]) say:

- **§8.2:** the customer may not "modify, adapt, translate, decompile, disassemble or derive the Software, to carry out reverse engineering or otherwise attempt to derive the source code". Statutory rights under the German Copyright Act are reserved.
- **§8.5–8.6:** "The Software and its algorithms qualify as Valispace's business secrets." Customers must keep them confidential and must not disclose them to third parties. **This survives termination.**
- **§6.1:** the customer is solely responsible for complying with export-control and sanctions laws for its content. **§4:** the software may not be used to develop "war weapons" under the German War Weapons Control Act.
- **§16:** German law applies, with exclusive jurisdiction in Berlin.
- Altium now hosts the product, so the current terms are probably Altium's **(unverified; check before relying on them)**.

**Clean-room implications.** You are not a Valispace customer, so these clauses don't bind *you*. They **do bind anyone who has had a Valispace or Altium account**, which could include PULSE-A members or contributors from companies that use it. Practical policy:

1. Build only from **public** information: marketing pages, public docs, papers, reviews, and textbooks such as SMAD.
2. Contributors who have had Valispace access must not share non-public docs, screenshots of internal screens, or "how Valispace computes X" from inside the product. Put this in CONTRIBUTING.md.
3. Keep a short **design-provenance log** (for example `docs/design-notes/`) showing where each feature idea came from (a textbook, PULSE-A's needs). It is cheap insurance.

### 1.5 Protect your own name

- Use your chosen name consistently, mark it with ™ and publish a **trademark policy**. Forks may use the code but must rename. Mozilla, Rust, Kubernetes and the CNCF do this. With a permissive licence, the trademark is the main lever against a confusing commercial fork.
- Consider a USPTO filing in Classes 9 and 42 once the name is settled. The government fee is a few hundred dollars per class **(approximate; check the current USPTO fee schedule)**. An attorney clearance search costs more but is worth it before you buy branding.
- Have one owner hold the domain, GitHub org and trademark: you, an LLC, or a fiscal sponsor such as Open Source Collective, Software Freedom Conservancy or NumFOCUS **(decision for you)**.

### 1.6 Candidate names: quick knockout checks (2026-12-21)

How the checks were done:
- **USPTO:** live marks in the word-mark field, Classes 9 and 42 [1].
- **GitHub:** repository-name search count and user/org handle [43].
- **npm:** package name [43].
- **Domains:** RDAP lookups, where 404 means not registered [43].
- **Web:** a quick search for each name.

**This is a knockout screen, not a clearance search.** EUIPO and state registrations were not checked.

Design principles: no "Vali-", no "-space" suffix, nothing that sounds like Valispace. Something short, easy to say, and suggestive of tallying, margins or spacecraft.

| # | Name | USPTO live (Class 9/42) | GitHub repos / handle | npm | .com / .org / .dev | Notes |
|---|---|---|---|---|---|---|
| 1 | **Tallysat** | 0 | 0 / free | free | free / free / free | **Top pick.** "Tally" plus "sat". Clear meaning, easy to say. |
| 2 | **Sattally** | 0 | 0 / taken* | free | free / free / free | Same idea; the double "t" is slightly awkward. |
| 3 | **NominalSat** | 0 | 0 / taken* | free | free / free / free | Pun on "nominal mode" and "nominal value". Engineers will get it. |
| 4 | **Systally** | 0 | 0 / free | free | free / free / free | "Systems tally". Can be misheard as "systole". |
| 5 | **Keelbook** | 0 | 0 / handle taken | free | taken / free / free | "Keel" is the backbone of a ship. Many unrelated "Keel" apps exist. |
| 6 | **Satsheet** | 0 | 0 / taken* | free | taken / free / free | Says "spreadsheet replacement" directly. |
| 7 | **Marginbook** | 0 | 2 tiny / free | free | taken / free / free | Margins are central to the tool. |
| 8 | **Cubetally** | 0 | 1 / free | free | taken / free / free | The one existing repo is a "cubetally-claude-plugin". Check whether someone is building something similar. |
| 9 | **Satledger** | 0 | 2 tiny / free | free | taken / taken / free | "Ledger" carries finance and crypto associations. |
| 10 | **Massline** | 0 | 12 tiny / taken | free | taken / taken / free | Mass-centric only. |

\*GitHub returned HTTP 403 (rate limit) for some handle checks. Re-check by hand.

**Rejected after checks:**
- Parametra: an Italian CPQ software company uses it.
- Apsidal: live US marks in Classes 9/42.
- Trimtab: a live mark held by 3DNA Corp.
- Ballast, Truss, Plinth, Margo, Rollcall: live marks or crowded namespaces.
- Tallymark: npm and all three domains taken.
- OpenMargin: domains taken.
- Anything starting "Cubit": Sandia's CUBIT meshing tool.

A note on "CubeSat": the only USPTO filing found was a **dead** 2001 application [1]. The word is effectively generic, but Cal Poly runs the CubeSat program, so don't imply affiliation.

---

## 2. Licence choice for the project

### 2.1 What we want from the licence

- Maximum adoption by student teams (no friction) and startups (their lawyers must say yes quickly).
- Compatibility with the dependencies chosen in report 05: all MIT, Apache-2.0, BSD or ISC, with MPL-2.0 acceptable [15].
- A view, still to be decided, on whether a company should be able to take the code and run it as a closed hosted service.
- Clarity about patents and contributions.

### 2.2 Comparison

| Licence | Type | Patent grant | Can a company make a closed fork or SaaS? | Corporate/defense acceptance | Notes |
|---|---|---|---|---|---|
| **MIT** | Permissive | No explicit grant | Yes | Universal | Shortest. Weaker patent protection. |
| **Apache-2.0** | Permissive | **Yes, explicit**, with termination if the licensee sues over patents | Yes | Universal; the default at NASA, Google and similar | Can be included in GPLv3 projects, but not GPLv2 [8]. Requires keeping the NOTICE file. |
| **MPL-2.0** | Weak (file-level) copyleft | Yes | Yes, but changes to *our files* must be shared. New files can be closed. | High | A middle path. Compatible with GPL via its secondary-licence clause. |
| **GPL-3.0** | Strong copyleft | Yes | Closed *distribution* no. Closed **SaaS yes** (the "ASP loophole") | Moderate. Many companies restrict it. | Browser JS counts as distribution (report 05 §4). |
| **AGPL-3.0** | Network copyleft | Yes | **No.** Anyone running a modified version for network users must offer them the source (§13) [10] | **Low.** Many corporate and defense-contractor policies ban AGPL outright **(common practice; unverified as a statistic)**. | The ASF lists GPL and AGPL as "Category X" that cannot be included in Apache projects [9]. Would allow using ootk, which is AGPL (report 05). |
| **BSL / FSL / Elastic-style** ("fair source", "source-available") | Proprietary until a change date | Varies | No competing use, for 2 years (FSL) or about 4 (BSL) | Mixed | **Not OSI open source** [12]. Contradicts "free, open-source". Can make foundations and grants ineligible. |

### 2.3 How comparable projects chose (verified via GitHub licence metadata and licence files, 2026-12-21) [13][14]

| Project | Licence |
|---|---|
| NASA GMAT | Apache-2.0 |
| Orekit (CS Group) | Apache-2.0 |
| OpenMBEE (MMS / View Editor repos) | Apache-2.0 |
| StrictDoc | Apache-2.0 |
| NASA F´ (fprime), NASA Open MCT | Apache-2.0 |
| Basilisk (CU Boulder AVS Lab) | ISC (MIT-like) |
| Eclipse Capella, Eclipse SysON, DLR Virtual Satellite 4 | EPL-2.0 (weak copyleft; the Eclipse ecosystem default) |
| ESA pykep | MPL-2.0 |
| satellite.js | MIT; mathjs: Apache-2.0 |
| **OpenC3 COSMOS** | **GPL-3.0 (Ball era) → AGPL-3.0 (OpenC3 v5/v6) → "OpenC3 Builder's License V2" (from v7, 2026)**. This is a modified Elastic License 2.0 that forbids offering it "as any part of a hosted or managed service", forbids commercial distribution of changes, and forbids building a "competing product". OpenC3 could relicense because it required a **CLA** under which it "maintains all rights to all code contributed… including the right to license it under other terms" [13]. |

**Lesson from OpenC3.** A CLA lets the company that holds it change the licence later, including to a non-open-source licence. A **DCO** does not. With a DCO, every contributor keeps their copyright, so relicensing requires everyone's consent. For a community project, the DCO is the promise to contributors that "this stays open".

### 2.4 Things specific to *this* project

- **AI-written code and copyright.** The US Copyright Office (Jan 2025) concluded that purely AI-generated material is not copyrightable, and that prompts alone are not enough for authorship. Human selection, arrangement and modification can be protected [7]. A vibecoded codebase may therefore carry **thinner copyright** than usual. Copyleft (GPL/AGPL) is enforced *through* copyright, so its practical bite is weaker here. A permissive licence loses little from this. This is a real argument for Apache-2.0 **(inference; untested in court)**.
- **Dependencies.** With Apache-2.0 we can use every permissive library recommended in report 05. We **cannot** bundle GPL or AGPL code (HyperFormula 3.x, ootk, KeepTrack) [15]. With AGPL we could use them, but we would lose most startup and defense-adjacent adopters.
- **Patents.** Apache-2.0's explicit patent licence and patent-retaliation clause reassure corporate lawyers. MIT has no equivalent.
- **What actually stops a closed competitor.** In practice it is not the licence. It is (a) your trademark, (b) the canonical hosted instance and its community, and (c) the speed of development. Many permissively licensed tools hold their position this way.

### 2.5 Contributor terms

- **Use a DCO** (Developer Certificate of Origin v1.1: `Signed-off-by:` on each commit) [11]. Enforce it with the free DCO GitHub App. It adds no paperwork and is used by the Linux kernel and the CNCF.
- **No CLA** unless you deliberately want the option to relicense or dual-license later. That is a decision for you, and §2.3 shows the trade-off.
- Add `LICENSE` (Apache-2.0), `NOTICE`, `THIRD_PARTY_LICENSES` (generated from dependencies), SPDX headers (`SPDX-License-Identifier: Apache-2.0`), `CONTRIBUTING.md` (DCO, clean-room rule, no controlled data in issues or examples), `TRADEMARKS.md` and `SECURITY.md`.
- Docs and example data: put docs under CC-BY-4.0 and use only **publicly published** example spacecraft numbers.

---

## 3. Export control (ITAR / EAR)

### 3.1 EAR: the code itself

- **Published software is not subject to the EAR.** Under 15 CFR 734.3(b)(3), "published" information and software (as described in §734.7) is outside the EAR, along with fundamental research results (§734.8), catalog-course instruction and patents [16]. §734.7 treats unclassified software as published once it is available to the public without restrictions on further dissemination. That explicitly includes public posting on the internet. The exceptions are certain encryption (5D002) and firearms CAD files [17]. **A public GitHub repo under an OSI licence is "published".**
- **Encryption.** Publicly available *encryption source code* in 5D002 is outside the EAR under §742.15(b). Since the **29 March 2021 rule (86 FR 16482)**, the email notification to BIS/NSA is required **only for "non-standard cryptography"** [18][19]. Our app uses the browser's and hosting provider's standard TLS and implements no cryptography itself. Even before 2021, software whose primary function is not information security and that only calls standard crypto was generally outside 5D002 **(general understanding; the details are in the Cat. 5 Part 2 notes)**. **Action: none, as long as we never write custom crypto.**
- **Would it be 9D515 or 9E515 if it *were* subject?** ECCN 9D515 covers software "specially designed" for the development, production or operation of 9A515/9B515 spacecraft items. 9E515 covers technology "required" for them [20].
  - Our reading is that a general budgeting and roll-up tool would escape "specially designed" through the **release paragraphs of 15 CFR 772.1(b)** [47]. **(b)(4)** releases software developed knowing it would be used with *both* controlled and uncontrolled items. **(b)(5)** releases software "developed as a general purpose… software" with no knowledge of use with a particular type of commodity.
  - **Caveat:** (b)(5) may not fit cleanly, because the tool is marketed for *spacecraft*. (b)(4) fits better: the same tool budgets uncontrolled hardware such as drones, rovers, lab instruments and most CubeSat subsystems. **(b)(4)–(b)(6) require "documents contemporaneous with its 'development'"** to prove the release applies [47].
  - The likely classification would then be **EAR99**: subject to the EAR but not on the Commerce Control List. EAR99 needs a licence only for embargoed destinations, prohibited end users and prohibited end uses [16]. **(Our reading; confirm with counsel or the ECO.)**
  - **Practical value:** write a short design note *now*, committed to the repo with a date, stating that the tool is general-purpose systems engineering software intended for spacecraft and non-space hardware alike. That is exactly the kind of contemporaneous document (b)(4)/(b)(5) ask for. All of this is a fallback: published code is not subject to the EAR in the first place.
- **Watch-list features.** A 2024 BIS proposal added **9D515.c, "space situational awareness" software** that models or optimises spacecraft maneuvers, trajectory planning or debris tracking [20]. The **Combined Space Reform interim final rule was published today, 21 Dec 2026**. Most of its provisions take effect on **1 June 2027**, and comments are due 19 Feb 2027. It revises 9A515, 9D515 and 9E515, and DDTC is running a parallel ITAR rule for USML Categories IV and XV [21]. Pass prediction and eclipse fraction are classic, published astrodynamics. **Conjunction screening, maneuver optimisation or SSA tracking would move toward controlled territory.** Published software is still not subject to the EAR, but get a review before adding such features, and never develop them in a private repo shared with foreign persons.
- **Develop in public.** The one gap is *unpublished* code in a private repo shared with foreign collaborators. That could be a "deemed export" if the code were controlled. For EAR99 code it isn't an issue, but public-from-day-one removes the question entirely.
- **Pending law.** The **Remote Access Security Act** (H.R. 2683) passed the House on 12 Jan 2026. It would give BIS authority over "remote access" (for example cloud access) to EAR items. The latest status found is "referred to Senate Banking" [29] **(check Congress.gov)**.

### 3.2 ITAR: the code itself

- **"Technical data" excludes general principles and public-domain information.** 22 CFR 120.33(b) excludes "information concerning general scientific, mathematical, or engineering principles commonly taught in schools, colleges, and universities", information in the public domain (§120.34), and basic marketing information [22]. Mass roll-ups, margin policies, power and energy balance, the Friis equation, eclipse geometry and SGP4 are all SMAD-textbook material.
- **Public domain (22 CFR 120.34, post-2022 numbering).** "Published and generally accessible" through the eight listed routes, including (a)(8) **fundamental research** at accredited US universities "where the resulting information is ordinarily published and shared broadly". Research loses this status if the university accepts publication restrictions, or if federal funding carries specific access and dissemination controls [23]. Note that ITAR's list does **not** expressly include "posting on the internet" the way the EAR does. §120.34(b) is "[Reserved]" [23]. Self-publishing genuinely ITAR-controlled data online is therefore *not* a safe harbour. That is why the code must stay general-purpose.
- **USML Category XV(a)** controls spacecraft with specified capabilities, such as certain imaging or SIGINT, autonomous tracking, inspection or servicing, and classified features. Spacecraft without them fall under the EAR. **XV(f)** controls technical data and defense services "directly related" to XV(a)–(e) articles [24]. A generic budgeting tool is not "directly related" to any USML article.
- **Defense services (22 CFR 120.32).** Your personal risk is not the code. It is **hands-on help**: if you or your team helped a *foreign* organisation design a USML-controlled spacecraft, that could be a defense service even if you only used public data. Most CubeSats are EAR-controlled after the 2014 reforms, but keep support to "how to use the tool", not "here's how to design your payload".
- **UChicago guidance.** The Export Control Office says freely downloadable open-source software "may be excluded from the export controls, where there are exceptions available". It asks people to consult the office for their specific case. UChicago avoids sponsored agreements with publication restrictions so as to keep the Fundamental Research Exclusion [27]. Contact: **exportcontrol@uchicago.edu** (the FAQ also lists exportcontrol@lists.uchicago.edu) [27].

### 3.3 The bigger risk: user data on a hosted instance

**Why it matters.** The code is clean, but *users' designs* may not be:
- A student CubeSat team doing fundamental research generally produces publishable, uncontrolled data.
- A **startup with defense or government work** may hold ITAR technical data, EAR 9E515 technology, or **CUI** under DFARS 252.204-7012 / CMMC. Its contract may require FedRAMP-Moderate-equivalent hosting **(general; varies by contract)**.
- Even university teams can receive third-party proprietary or controlled information, such as vendor datasheets under NDA. The FRE does not cover that [27].

**Who is the "exporter"?**
- **Under the EAR**, BIS advisory opinions (2009, 2011, 2014) said a cloud or SaaS provider is generally **not** the exporter of data its users upload. The *user* is responsible. Foreign-national IT staff of the provider don't trigger deemed-export licences for user data. The provider is still bound by any actual "knowledge" it has [28]. These opinions are fact-specific and could be revisited if the Remote Access Security Act passes [28][29].
- **Under ITAR**, there is no equivalent comfort. Storing ITAR data where foreign persons, including provider support staff or your own foreign contributors with admin access, can access it may be an unauthorised release (22 CFR 120.50). A US-person definition applies (22 CFR 120.62) [30].
- **The encryption carve-outs** (ITAR 120.54(a)(5); EAR 734.18(a)(5)) say storing **end-to-end-encrypted** data (FIPS 140-2 or AES-128-equivalent) isn't an export, provided it isn't stored in prohibited countries [25][26]. A normal web app **is not end-to-end encrypted**, because the server can read the data. So this carve-out does *not* protect a standard hosted instance.

**Cloud options.**
- **AWS GovCloud (US)** restricts physical and logical administration to US persons and markets itself for ITAR workloads. AWS says there is no formal "ITAR certification", and access control inside your account remains your responsibility [30]. GovCloud costs more and is more complex, which is not appropriate for a free community instance.
- Mainstream developer platforms (Vercel, Netlify, Supabase, Render, Fly.io) do not, to our knowledge, offer US-person-only support or ITAR assurances **(unverified; check each provider's compliance page)**.
- **GitHub explicitly says GitHub.com is not designed to host ITAR-controlled data**, and that users are responsible for the export compliance of what they post [31].

**Recommended model:**
1. **Hosted community instance (free) is for uncontrolled data only.** Its terms state that users must not upload ITAR technical data, EAR-controlled technology other than EAR99, CUI or classified information. The user warrants that they have the right to store the data and that it isn't controlled. Show a one-line banner at project creation: "Don't store export-controlled or classified data here. Use local or self-hosted mode."
2. **Local-only mode.** Data lives in the browser (IndexedDB) or in files on the user's disk and never reaches your server. This is the cleanest answer and fits a "no installs" web app.
3. **Self-host package.** A one-command Docker deployment lets a startup run it inside its own GovCloud, on-prem or CUI enclave. Your project never touches the data. This is how OpenC3 COSMOS and most enterprise open-source tools serve regulated users.
4. Host the community instance in a **US region**. Keep admin access to a small set of named maintainers. Don't give foreign contributors production database access **(prudent, not legally required for uncontrolled data)**.
5. No "ITAR-compliant" claims anywhere.

### 3.4 Sanctions (OFAC) and who may use a free service

- Comprehensively sanctioned jurisdictions as of late 2026: **Cuba, Iran, North Korea, and the Crimea / so-called DNR / LNR regions of Ukraine**. Syria's comprehensive programme was revoked effective 1 July 2025. Russia is subject to extensive *targeted* sanctions [32] **(secondary sources; check OFAC's programmes page)**. You must also not serve SDN-listed persons.
- OFAC's general licence for internet communications services to Iran (formerly GL D-2, codified at 31 CFR 560.540 in May 2024) covers collaboration-type software and services, with basic due diligence [32]. **Whether an engineering-budget SaaS counts as "communications" is unclear (unverified).** Don't rely on it.
- **Practical approach for a free tool:** block sign-ups from comprehensively sanctioned regions using the hosting provider's IP geolocation. Add ToS representations that the user is not in a sanctioned region and not a restricted party. Don't take payments from those regions. **GitHub's own policy** keeps *public* repos available to most sanctioned-region developers. North Korea is fully blocked, and Crimea/DNR/LNR are limited to personal, non-commercial use [31]. The source code can be public worldwide. It is the *hosted service* you control.

### 3.5 Precedent: how others handle export notices

- **NASA:** every software release, including open source, goes through a Center Export Administrator review under **NPR 2210.1E** before approval. Open-source release counts as an export because any foreign person can access it [33]. The NASA Software Catalog uses release categories (e.g., "Open Source" for GMAT [34]; others are "U.S. Release Only" or "U.S. Government Purpose"). NASA's software *classes* (NPR 7150.2D Appendix D, Classes A–F) concern engineering rigour and safety, not export [33].
- **Open-source space tools** (GMAT, Basilisk, Orekit, F´, Open MCT, NOS3): none of their READMEs carries an export-control notice. They rely on the "published" status of the code (verified by text search of the READMEs on 2026-12-21) [14]. NASA cFS links an export-control-reviewed overview deck [35].
- **Implication:** you don't need an export notice in the README. A short "Export & data notice" in the hosted instance's terms (§3.3), plus a CONTRIBUTING rule banning controlled data in issues or examples, is proportionate.

---

## 4. Other legal topics

### 4.1 Space-Track.org vs CelesTrak

| | Space-Track.org (USSPACECOM / 18th & 19th SDS) | CelesTrak (Dr T.S. Kelso) |
|---|---|---|
| Account | Required. One person or entity per account. Credentials may not be shared. Multiple accounts must not be used to get around API limits [36]. | None required. |
| Redistribution | The user agreement says not to transfer data to other entities without prior express approval. **However**, USSPACECOM gives **express blanket approval to redistribute *basic* SSA data (TLE/OMM, SATCAT, decay/reentry) "conditioned on appropriate citation"** [36]. Other products, such as conjunction data messages, are *not* covered. | The usage policy addresses load, not redistribution. Asking for attribution is good practice [37]. |
| Rate limits | <30 requests/min and <300/hour. GP/TLE data at most hourly, at a random minute off the hour [36]. | GP data updates every 2 hours: download once per update. Repeated requests return HTTP 403, and IPs can be firewalled. Use a caching proxy, gzip/brotli, and CSV over JSON [37]. |
| Format note | — | **5-digit catalog numbers ran out on 2026-07-11.** New objects (≥100000) have **no TLE format**. Use OMM (CSV/JSON/XML) [37]. |

**Recommendation:**
- The hosted instance fetches *only the satellites users ask for* from CelesTrak through a **server-side cache** (at most once per 2-hour update per object or group), and displays "Orbital data: CelesTrak / USSPACECOM via Space-Track".
- Let users paste their own TLE/OMM or orbital elements. That's what pre-launch teams like PULSE-A need anyway.
- Space-Track is optional. In self-hosted deployments the deployer enters *their own* credentials. Don't route all users through one shared Space-Track account.

### 4.2 Privacy

- **FERPA** applies to education records held by educational institutions that receive Department of Education funds. An independent open-source tool run by you is not such an institution, and budgets are not education records. **Not applicable** unless the University itself adopts and runs it for coursework **(general understanding)** [45].
- **GDPR** applies to non-EU services that *target* people in the EU, whether or not the service is free. Mere accessibility from the EU isn't enough. Signals of targeting include EU languages or currencies and references to EU users [38]. If you actively court European university teams, which is likely given ESA's student programmes, you should assume GDPR applies. That means a privacy policy, a lawful basis (contract or legitimate interest), data minimisation (email plus display name), export and delete functions, a sub-processor list, and possibly an **EU representative (Art. 27)** [38].
- **US:** CCPA-type laws mostly apply to for-profit businesses above revenue or data thresholds, so a free project is unlikely to be covered **(general; verify if you form a company)**. Set a minimum age of 13 (16 for EU) in the terms to avoid COPPA issues.
- Also publish: a privacy policy, an engineering **"no warranty / verify independently"** disclaimer (the numbers inform but don't replace engineering judgement for flight decisions), and data-ownership terms (users own their content, and you hold only a licence to host it).

### 4.3 University of Chicago IP policy

- **Statute 18.1:** "Where research or other activities carried out at the University, or with substantial aid of its facilities or funds administered by it, result in inventions, discoveries, or **device-like software**, such intellectual property… shall be the property of the University from inception" [40][41]. "Device-like software" and "substantial" are **not defined** [40].
- **Students:** Statute 18 "does not give the University ownership of the work of students merely because they are enrolled". Graduate students sign a Patent Agreement and Assignment (PAA). Undergraduates sign only for University-sponsored research or employment [39]. Questions go first to the **Polsky Center**. Students can appeal to the Committee on Intellectual Property [39]. Statute 18.2 lets the University **release** rights it doesn't wish to keep [40].
- **Copyright:** the PAA FAQ says the PAA "has no effect on… policies… with respect to copyrighted works" [41]. A student-specific copyright policy was not found online **(unverified)**. A web app is arguably copyright-centric "software" rather than "device-like software", but that is a judgement call for the University.
- **Recent news (Chicago Maroon, 12 Oct 2026):** UChicago mistakenly pushed the PAA to undergraduates in September 2026, then retracted it. Law professor Jonathan Masur said a signature may still bind until formally undone. He said **University-sponsored Claude access could count as "substantial aid"** if it did a substantial share of the coding or ideation. He recommended getting "your own subscription to an AI service" [42].
- **Risk factors for you:**
  - Building it as a PULSE-A deliverable (a University project).
  - Using University computers, servers, funds or **the University's Claude licence**.
  - Being a graduate student with a signed PAA.
  - Having signed the erroneous undergraduate PAA in September 2026.
- **Mitigations:**
  1. Use **personal** AI subscriptions, laptops, GitHub and hosting accounts.
  2. Treat PULSE-A as a *user*, not the owner of the tool.
  3. Before the first public release, email **Polsky (polskylicensing@uchicago.edu)** describing the project and ask for written confirmation that the University claims no interest, or a Statute 18.2 release, or consent to release under Apache-2.0 [41].
  4. If you signed the 2026 PAA in error, ask the Registrar for written confirmation that it is void.

  This matters because if the University owned the code, your open-source licence grant could be defective, and that would scare off adopters.
- **PULSE-A's own data:** PULSE-A is a laser-communication CubeSat. Its research outputs are probably fundamental research, but vendor data under NDA and some optical-comms details may not be. Ask the ECO before PULSE-A's real design numbers go into a public example or the public hosted instance.

### 4.4 Contributor agreements (summary)

DCO, no CLA, a clean-room clause, and a "no controlled or proprietary data" clause (see §2.5). If you later form a legal entity or join a fiscal sponsor, the sponsor can hold the trademark and domains. Contributors keep their copyright under the DCO.

---

## Recommendations

1. **Licence:** **Apache-2.0** for code, **CC-BY-4.0** for docs, **DCO** for contributions, plus `TRADEMARKS.md`. Revisit AGPL only if you decide that preventing closed SaaS forks outweighs adoption. That decision is yours, and it should be made before the first outside contribution.
2. **Name:** shortlist **Tallysat / NominalSat / Satsheet / Keelbook**. Re-run the checks by hand (USPTO, EUIPO, GitHub org, npm, domains). Register the domains and GitHub org the same day. Get a low-cost attorney clearance before investing in a logo.
3. **Valispace references:** only in descriptive text with a non-affiliation footer. No "Vali" terminology. No copied docs, icons, screenshots or API naming. Adopt the clean-room note in CONTRIBUTING.md.
4. **Export control:** develop in a **public repo from day one**. Implement no custom crypto. Commit a dated design note recording the general-purpose intent (for 15 CFR 772.1(b)). Get ECO review before adding SSA, conjunction or maneuver features. No export notice is needed in the README.
5. **Hosted instance:** uncontrolled data only (ToS clause plus banner). US region. Block sign-ups from sanctioned regions. Restrict admin access to named maintainers. Ship **local-only mode** and a **self-host Docker** option as the answer for controlled data.
6. **Orbit data:** default to CelesTrak with a server-side cache and attribution. Support OMM, not just TLE. Space-Track only with each deployer's own credentials.
7. **University IP:** personal accounts and equipment only. Get Polsky's written position **before** the first public release. Keep PULSE-A as the first user, not the owner.
8. **Privacy:** minimal personal data, a privacy policy, export and delete functions, GDPR-ready if you court EU teams.
9. **Entity:** consider an LLC or a fiscal sponsor before running a public hosted service, to hold the trademark and domain and to limit personal liability (decision for you).

## Questions for a real lawyer / the UChicago Export Control Office

**For the UChicago Export Control Office (exportcontrol@uchicago.edu):**
1. We will publish general-purpose spacecraft budgeting software (mass, power, data, link budgets, eclipse and pass prediction) as open source on GitHub. Do you agree it is "published" under 15 CFR 734.7 and contains no ITAR technical data under 22 CFR 120.33(b)?
2. Does the 21 Dec 2026 Combined Space Reform IFR, or the parallel DDTC Category XV rule, change anything for software of this type, especially the 9D515.c SSA software paragraph?
3. Can PULSE-A's mass, power and link-budget numbers be used in a public example dataset and on a public hosted instance? Does any vendor-NDA or optical-terminal information need to be excluded?
4. If foreign-national students contribute code or help run the hosted service, is any Technology Control Plan or screening needed, given that the service is for uncontrolled data only?
5. Is the ToS language "do not upload ITAR/EAR-controlled data" sufficient, or do you recommend additional measures, such as an attestation checkbox or geoblocking?

**For the Polsky Center / an IP lawyer:**
6. Is a web application "device-like software" under Statute 18? Does building it on personal equipment and AI subscriptions, outside PULSE-A deliverables, keep it outside the University's claim?
7. If any University resources were used, including University-provided Claude access, will the University issue a Statute 18.2 release or consent to an Apache-2.0 release?
8. If I signed the September 2026 PAA in error, is it void?

**For a trademark / open-source lawyer:**
9. Clearance of the final name in the US and EU (Classes 9 and 42). Is "open-source alternative to Valispace" safe in marketing copy?
10. Apache-2.0 vs AGPL-3.0 for our goals. Given AI-generated code, how should the copyright notice and NOTICE file be worded?
11. Hosted-service ToS and privacy policy: liability caps, the engineering-accuracy disclaimer, the GDPR representative question, and whether to form an LLC or join a fiscal sponsor first.
12. OFAC: are sign-up geoblocking plus ToS representations adequate for a free engineering SaaS, and does 31 CFR 560.540 apply?

---

## Sources

1. USPTO Trademark Search (tmsearch.uspto.gov), queried through its public search backend on 2026-12-21 for "valispace" (0 hits), "altium", "cubesat" and each candidate name. https://tmsearch.uspto.gov/
2. Valispace GmbH, Terms of Use, status 05.10.2022 (§§4, 6.1, 8.1–8.6, 16). https://www.valispace.com/wp-content/uploads/2022/11/Valispace-ToS_current.pdf
3. Valispace GmbH, Terms of Use, status 03.12.2021. https://www.valispace.com/wp-content/uploads/2021/12/Valispace-ToS.pdf
4. Nominative fair use overviews (New Kids / Toyota v. Tabari, 610 F.3d 1171; Century 21 v. LendingTree; Dwyer "alternative" case): Greenberg Traurig, https://www.gtlaw.com/-/media/files/webinars/ian-ballon-sept-19/2019midwestipinst-fairuselanhamact.pdf ; DuetsBlog chapter, https://www.duetsblog.com/files/2020/10/IPBOOKChapter07-20.pdf
5. Jack Daniel's Properties, Inc. v. VIP Products LLC, 599 U.S. 140 (2023). https://www.supremecourt.gov/opinions/22pdf/22-148_3e04.pdf
6. USPTO, Goods and services (classification). https://www.uspto.gov/trademarks/basics/goods-and-services
7. U.S. Copyright Office, *Copyright and Artificial Intelligence, Part 2: Copyrightability* (Jan 2025). https://www.copyright.gov/ai/Copyright-and-Artificial-Intelligence-Part-2-Copyrightability-Report.pdf
8. Apache Software Foundation, GPL compatibility. https://www.apache.org/licenses/GPL-compatibility.html
9. ASF third-party licence policy (Category X). https://www.apache.org/legal/resolved.html
10. GNU AGPL-3.0, §13. https://www.gnu.org/licenses/agpl-3.0.html
11. Developer Certificate of Origin v1.1. https://developercertificate.org/
12. Functional Source License. https://fsl.software/ ; Fair Source licences, https://fair.io/licenses/
13. OpenC3 COSMOS LICENSE.md (Builder's License V2, CLA clause). https://github.com/OpenC3/cosmos/blob/main/LICENSE.md ; OpenC3 licence docs, https://docs.openc3.com/docs/meta/licenses ; v7.0.0-rc1 release notes, https://github.com/OpenC3/cosmos/releases/tag/v7.0.0-rc1
14. GitHub API licence metadata and README text checks (2026-12-21) for: eclipse-syson/syson, eclipse-capella/capella, strictdoc-project/strictdoc (LICENSE: Apache-2.0), AVSLab/basilisk, nasa/GMAT, CS-SI/Orekit, virtualsatellite/VirtualSatellite4-Core, esa/pykep, nasa/openmct (LICENSE.md: Apache-2.0), nasa/fprime, nasa/nos3, Open-MBEE org repos; npm registry for satellite.js and mathjs. https://api.github.com/ ; https://registry.npmjs.org/
15. Internal: research/05_building_blocks_and_licences.md (dependency licences, GPL/AGPL flags).
16. 15 CFR 734.3 (scope; (b)(3) not subject to EAR; EAR99). https://www.law.cornell.edu/cfr/text/15/734.3
17. 15 CFR 734.7, "Published". https://www.ecfr.gov/current/title-15/subtitle-B/chapter-VII/subchapter-C/part-734/section-734.7
18. 15 CFR 742.15, Encryption items. https://www.ecfr.gov/current/title-15/subtitle-B/chapter-VII/subchapter-C/part-742/section-742.15
19. 86 FR 16482 (29 Mar 2021), Wassenaar 2019 implementation; elimination of encryption reporting. https://www.federalregister.gov/documents/2021/03/29/2021-05481/export-administration-regulations-implementation-of-wassenaar-arrangement-2019-plenary-decisions ; Goodwin summary, https://www.goodwinlaw.com/en/insights/publications/2021/03/03_31-spring-cleaning-us-department-of-commerce
20. 9x515 rules: 78 FR (24 May 2013), https://www.federalregister.gov/documents/2013/05/24/2013-11986/export-administration-regulations-ear-control-of-spacecraft-systems-and-related-items-the-president ; Oct 2024 space rules, https://www.federalregister.gov/documents/2024/10/23/2024-23958/export-administration-regulations-revisions-to-space-related-export-controls ; ArentFox Schiff summary, https://www.afslaw.com/perspectives/alerts/bis-and-ddtc-announce-new-rules-modernize-space-related-export-controls
21. BIS, "Export Administration Regulations: Combined Space Reform (CSR)", interim final rule, FR Doc. 2026-25903 (21 Dec 2026). https://www.federalregister.gov/documents/2026/12/21/2026-25903/export-administration-regulations-combined-space-reform-csr ; public inspection PDF, https://public-inspection.federalregister.gov/2026-25903.pdf ; Justia, https://regulations.justia.com/regulations/fedreg/2026/12/21/2026-25903.html
22. 22 CFR 120.33, Technical data. https://www.law.cornell.edu/cfr/text/22/120.33
23. 22 CFR 120.34, Public domain. https://www.ecfr.gov/current/title-22/chapter-I/subchapter-M/part-120/subpart-C/section-120.34 (also https://www.law.cornell.edu/cfr/text/22/120.34)
24. 22 CFR 121.1, USML Category XV. https://www.law.cornell.edu/cfr/text/22/121.1
25. 22 CFR 120.54(a)(5) (end-to-end encryption carve-out). https://www.law.cornell.edu/cfr/text/22/120.54
26. 15 CFR 734.18(a)(5), (b). https://www.law.cornell.edu/cfr/text/15/734.18
27. UChicago URA, Export Control Guidance & Procedures, https://ura.uchicago.edu/policy-library/export-control-guidance-procedures ; Export Controls FAQ, https://ura.uchicago.edu/resource-library/export-controls-frequently-asked-questions
28. BIS advisory opinion on grid/cloud computing (2009), https://www.bis.gov/media/documents/application-ear-grid-cloud-computing-services.pdf ; ECTI summary of the 2009/2011/2014 opinions, https://learnexportcompliance.com/insights/what-happens-in-the-cloud-stays-in-the-cloud-bis-reinforces-export-control-insulation-for-cloud-based-computing-and-processing
29. H.R. 2683, Remote Access Security Act (119th Congress). https://www.congress.gov/bill/119th-congress/house-bill/2683 ; Baker McKenzie, https://sanctionsnews.bakermckenzie.com/us-house-passes-remote-access-security-act/
30. AWS GovCloud (US) ITAR guidance, https://docs.aws.amazon.com/govcloud-us/latest/UserGuide/govcloud-itar.html ; https://aws.amazon.com/compliance/itar/ ; commentary on 22 CFR 120.50/120.62, https://stribog.com/blog/itar-export-controlled-workloads-us-person-access-enclave
31. GitHub, "GitHub and Trade Controls". https://docs.github.com/en/site-policy/other-site-policies/github-and-trade-controls
32. OFAC, Sanctions Programs and Country Information, https://ofac.treasury.gov/sanctions-programs-and-country-information ; OFAC FAQ 1110 (GL D-2 → 31 CFR 560.540), https://ofac.treasury.gov/faqs/1110 ; GL D-2, https://www.federalregister.gov/documents/2022/10/13/2022-22233/publication-of-iranian-transactions-and-sanctions-regulations-web-general-license-d-2 ; Syria/jurisdiction summaries (secondary), https://sanctionslawyers.net/blog-en/ofac-sanctioned-countries-list-2026/
33. NASA NPR 2210.1E (Release of NASA Software), https://nodis3.gsfc.nasa.gov/displayDir.cfm?Internal_ID=N_PR_2210_001E_&page_name=Chapter2 ; NPR 7150.2D Appendix D (software classes), https://nodis3.gsfc.nasa.gov/displayDir.cfm?Internal_ID=N_PR_7150_002D_&page_name=AppendixD
34. NASA Software Catalog, GMAT R2022a. https://software.nasa.gov/software/GSC-19097-1
35. NASA cFS README (link to export-control-reviewed overview). https://github.com/nasa/cFS ; https://cfs.gsfc.nasa.gov/cFS-OviewBGSlideDeck-ExportControl-Final.pdf
36. Space-Track.org documentation, user agreement and API limits. https://www.space-track.org/documentation
37. CelesTrak Usage Policy. https://celestrak.org/usage-policy.php ; GP data formats, https://celestrak.org/NORAD/documentation/gp-data-formats.php
38. GDPR Art. 3, https://gdpr-info.eu/art-3-gdpr/ ; EDPB Guidelines 3/2018 on territorial scope, https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_3_2018_territorial_scope_after_public_consultation_en_1.pdf
39. UChicago Student Manual, Inventions and Discoveries. https://studentmanual.uchicago.edu/university-policies/inventions-and-discoveries/
40. UChicago Statute 18 (Patent Policy). https://provost.uchicago.edu/handbook/clause/patent-policy-statute-18
41. Polsky Center, Policies, https://polsky.uchicago.edu/policies/ ; PAA FAQ for students, https://polsky.uchicago.edu/wp-content/uploads/2024/09/Frequently_Asked_Questions_Students.pdf
42. Chicago Maroon, "UChicago Erroneously Assigned Patent Agreement to Undergraduates" (12 Oct 2026). https://chicagomaroon.com/53982/news/uchicago-erroneously-assigned-patent-agreement-to-undergraduates/
43. Name checks (2026-12-21): RDAP (rdap.verisign.com for .com; rdap.publicinterestregistry.org for .org; pubapi.registry.google for .dev), npm registry, GitHub search API. Results are snapshots and change daily.
44. Parametra (conflicting software company). https://www.parametra.it/en
45. U.S. Dept. of Education, FERPA. https://studentprivacy.ed.gov/ferpa
46. 17 U.S.C. §102(b). https://www.law.cornell.edu/uscode/text/17/102
47. 15 CFR 772.1, definition of "specially designed" (release paragraph (b)). https://www.law.cornell.edu/cfr/text/15/772.1
