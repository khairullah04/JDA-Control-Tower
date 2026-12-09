# Requirements Engineering and Software Engineering Record: TriCipta AI and the JDA Control Tower

|                      |                                                                                                                                                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Document**         | Requirements engineering and software engineering record (SRS, process record, test record)                                                                                                                                                                                                            |
| **System**           | TriCipta AI public site + JDA Control Tower (progress tracker, Invoice Tracker)                                                                                                                                                                                                                        |
| **Repositories**     | `JDA-Control-Tower` (version 1, 7 Oct – 27 Oct 2026); `jda-control-tower-v2` (version 2, 28 Oct 2026 – now)                                                                                                                                                                                            |
| **Live**             | Vercel project `tricipta-ai-site`, production branch `main` (fed by `launch`); Firebase project `tricipta-ai-site`                                                                                                                                                                                     |
| **Period covered**   | 7 October 2026 – 9 December 2026                                                                                                                                                                                                                                                                       |
| **Product owner**    | The owner (TriCipta AI, PETRONAS Carigali), who set every requirement and decision recorded here                                                                                                                                                                                                       |
| **Development team** | Claude Code (AI pair programmer) with review agents, directed by the owner                                                                                                                                                                                                                             |
| **Sources**          | `docs/OWNER_LOG.md` (every owner decision, dated), `TODO.md` (backlog and change log), `docs/LAUNCH.md`, `docs/DEPLOY.md`, `docs/HANDOVER.md`, `docs/TEST_CASES.md`, `docs/EXCEL_TEMPLATE.md`, `FUTURE_PLAN.md` and `README.md` of version 1, the git history of both repositories (104 + 178 commits) |
| **Status**           | Release "Everything" prepared on `launch` (9 Dec 2026); the owner merges `launch` → `main` to publish                                                                                                                                                                                                  |

How to read this document: sections 1–5 set the scene (why the system exists, who it is for, what limits it); sections
6–10 are the requirements themselves (functional, non-functional, business rules, use cases, user stories); sections
11–13 describe the design; sections 14–16 are the Scrum process record (sprints, releases, everything the owner did,
in order); sections 17–19 are verification (test strategy, test cases, traceability); sections 20–24 cover quality,
risks, incidents, the open backlog and the lessons learned. Every requirement carries an ID, its source (the owner's
words and the date, from `docs/OWNER_LOG.md`) and its status.

---

## Table of contents

1. Introduction
2. Glossary
3. Product vision and goals
4. Stakeholders and personas
5. Current situation (as-is), constraints and assumptions
6. Requirements elicitation: how the requirements were gathered
7. Functional requirements
8. Non-functional requirements
9. Business rules
10. Use cases
11. User stories and acceptance criteria
12. System architecture and design
13. Data model
14. Development process: Scrum as practised
15. Sprint record
16. Release history
17. Verification and validation: test strategy
18. Test cases
19. Requirements traceability matrix
20. Quality assurance: reviews and audits
21. Risk register
22. Incidents and post-incident reviews
23. Change control and decision log
24. Product backlog: what is still open
25. Lessons learned
26. Appendix: commands, branches, environments

---

## 1. Introduction

### 1.1 Purpose

This document records, in requirements engineering and software engineering form, everything the owner asked for,
decided, tested and changed while building the TriCipta AI public site and the JDA Control Tower, from the first
commit of version 1 (7 October 2026) to the release prepared for going live on 9 December 2026. It serves as:

- the **Software Requirements Specification (SRS)**: what the system must do and how well (sections 7–11);
- the **design record**: how it is built (sections 12–13);
- the **process record**: how the work was planned, done and reviewed, sprint by sprint (sections 14–16);
- the **verification record**: how it was tested, and which test proves which requirement (sections 17–19);
- the **project record**: risks, incidents, decisions and what remains (sections 20–25).

### 1.2 Scope

In scope:

- **TriCipta AI public site**: the landing page and one page per JDA with its projects, open to anyone without a
  sign-in, edited by signed-in staff in **Edit public site** (by hand or from an Excel workbook).
- **JDA Control Tower** (private, sign-in): the dashboard of all JDAs; each JDA's progress (Overall progress, Weekly
  progress, project and task pages, Update from Excel, Agreement & BRD); the audit log and error log.
- **Invoice Tracker** (private, sign-in): Approvals (Microsoft List → tracker → approval email), the invoice register
  (Invoice history), the approval steps, CJI3 payment matching, Payment tables, Sanctioned amounts, Projects &
  settings.

Out of scope (decided or deferred): Microsoft sign-in (blocked by PETRONAS, 18 Nov); reading the Microsoft List
directly (needs IT's app registration); Teams reminders (Phase 3); exports leaving the company; per-JDA access
control; an AI assistant ("Ask AI later").

### 1.3 Definitions of priority and status used

- **Priority (MoSCoW):** **M** must have, **S** should have, **C** could have, **W** won't have (this release).
- **Status:** **Done** (built and tested), **Live** (on the live site), **Release** (in the release prepared on
  9 Dec, live once merged), **Open** (backlog), **Dropped** (decided against).

---

## 2. Glossary

| Term                              | Meaning                                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **JDA**                           | Joint Development Agreement. Three exist: JDA 1, JDA 2, JDA 3. Each has projects, partners, a progress report and invoices.                                              |
| **TriCipta AI**                   | The programme (PETRONAS Carigali) that the JDAs belong to; the public site carries its name.                                                                             |
| **Partner**                       | A company delivering work under a JDA (e.g. T.AI, IBM, Tridiagonal, AFED, BF). Invoices and sanctioned amounts are per partner.                                          |
| **Project**                       | A piece of work within a JDA. In the Invoice Tracker a project has a short code (e.g. AA, CA); in the progress tracker it has a name, an owner, planned dates and tasks. |
| **MVP**                           | Minimum viable product: a delivery step of a project (MVP 1, 2a, 2b…), shown on the public roadmaps; in the Payment table, the deliverable a sanctioned amount pays for. |
| **Sanctioned amount (PT amount)** | Money approved for a partner on a project in a month, before and with tax. "PT" = Payment Table.                                                                         |
| **Invoice**                       | A partner's bill: number, date, project, amount before and with tax, currency, supporting document.                                                                      |
| **Microsoft List**                | The SharePoint/Microsoft List where invoices are first recorded. Read weekly as an uploaded file (CSV/Excel/Markdown).                                                   |
| **CJI3**                          | The SAP report of actual payments posted against a WBS (project). Uploaded weekly; each line is a payment.                                                               |
| **WBS**                           | Work Breakdown Structure element in SAP; identifies the project a CJI3 line belongs to.                                                                                  |
| **Stage / approval step**         | Where an invoice is: Received, With PM, Pending Lead, Approved (To be paid), Paid, Rejected.                                                                             |
| **PM / Project Lead / PD**        | Project Manager (validates), Project Lead (approves), Project Director (older route, removed).                                                                           |
| **Data date**                     | The date a JDA's progress figures are "as of".                                                                                                                           |
| **Actual % / Planned % / Gap**    | Progress worked out from tasks / where the plan says it should be / actual minus planned, in percentage points (pp).                                                     |
| **S-curve**                       | Chart of planned against actual progress, week by week.                                                                                                                  |
| **Status (progress)**             | Ahead, On track, At risk, Behind, Not measured, from the gap.                                                                                                            |
| **Workbook / template**           | The Excel file used to update a project's progress (one per project, the same for every JDA).                                                                            |
| **FOR3NSIQ**                      | JDA 3's own dashboard and site (github.com/hritthh/FOR3NSIQ), used as the model for the public JDA pages and evaluated for the progress tracker.                         |
| **Emulator**                      | The Firebase emulators used for local work and tests; no real data.                                                                                                      |
| **`launch` / `main`**             | `launch` holds the release; the owner merges it into `main`, which Vercel publishes.                                                                                     |
| **Working file**                  | Branch `tracker-automatch-email` in `/workspaces/tracker-preview`, where work is built and tried first.                                                                  |

---

## 3. Product vision and goals

### 3.1 Vision

> One place where TriCipta AI's people, up to the boss, see every JDA at a glance (how far each is against its plan,
> what it has cost against what was sanctioned, what is late and what is worrying), keep it up to date in minutes a
> week, and approve and track every invoice from the Microsoft List to the SAP payment, while the public sees a
> polished, always-current site about the programme.

### 3.2 Business goals

| ID  | Goal                                                                                      | Measure                                                                                          |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| G1  | Replace scattered spreadsheets and the old HTML Control Tower with one maintained web app | One app, one sign-in; old repository frozen                                                      |
| G2  | Make approval and payment tracking reliable                                               | Every invoice traceable from List to CJI3; no payment counted twice; amounts agree to the sen    |
| G3  | Make progress honest and comparable across JDAs                                           | Progress worked out from tasks and plan dates, the same rules for every JDA; status from the gap |
| G4  | Keep updating cheap                                                                       | Weekly update by typed form or one Excel workbook per project; no approval step                  |
| G5  | Present the programme publicly                                                            | Public site live on Vercel, editable without a developer                                         |
| G6  | Run on free tiers until budget is approved                                                | Vercel Hobby + Firebase Spark                                                                    |
| G7  | Be maintainable by others                                                                 | Plain TypeScript, tests at every level, records in `TODO.md` and `docs/OWNER_LOG.md`             |

---

## 4. Stakeholders and personas

### 4.1 Stakeholder register

| Stakeholder                                      | Interest                                                                                 | Influence         | How involved                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------- |
| **Owner (Product Owner)**                        | Builds and runs the system for TriCipta AI; sets every requirement                       | High              | Daily: requests, tests, decisions (section 16)                                                |
| **The boss / senior management**                 | Sees everything at a glance; trusts the figures; the wording must suit senior management | High              | Indirect: the owner speaks for them ("the boss sees everything", "be more polite and formal") |
| **JDA leads and Project Leads**                  | Approve invoices; read their JDA's progress                                              | High              | Approval emails; progress pages                                                               |
| **Project Managers**                             | Validate invoices with supporting documents                                              | Medium            | Approval route (validation route)                                                             |
| **JDA team members**                             | Update progress weekly; keep tasks current                                               | Medium            | Typed form and Excel workbook                                                                 |
| **Accountants**                                  | Upload the List and CJI3 files; follow payments                                          | Medium            | Approvals, CJI3 payments, Payment tables                                                      |
| **Partners (T.AI, IBM, Tridiagonal, AFED, BF…)** | Their invoices are paid; their completion shown                                          | Low               | Indirect                                                                                      |
| **Public visitors, sponsors, stakeholders**      | Read about the programme                                                                 | Medium            | Public site (shown to stakeholders 1 Dec)                                                     |
| **JDA 3 team (FOR3NSIQ)**                        | Their site and dashboard became the model                                                | Low               | Their design copied into JDA 3's pages; their dashboard evaluated                             |
| **PETRONAS IT**                                  | App registration, Microsoft sign-in, SharePoint, Power Automate                          | High (gatekeeper) | Requests pending (section 24)                                                                 |
| **Future developers**                            | Inherit and debug it                                                                     | Medium            | Records, tests, handover doc                                                                  |

### 4.2 Personas

- **Aina, the accountant:** uploads the week's Microsoft List and CJI3 files, completes invoices that arrive
  incomplete, writes the approval email. Wants: no retyping, no invoice lost, amounts that agree to the sen.
- **The Project Lead:** approves invoices, sometimes many at once. Wants: bulk approve, a clear reason when something
  is refused, nothing paid that was not approved.
- **A JDA member:** updates tasks every Friday. Wants: download the project's workbook, change what changed, upload,
  publish, done.
- **The boss:** opens the Control Tower first thing. Wants: every JDA compared in one table (progress, gap, status,
  overdue tasks, open high concerns, cost), figures that add up, no repetition.
- **The editor of the public site:** keeps the landing page and JDA pages current from Excel or by hand, without a
  developer.

---

## 5. Current situation (as-is), constraints and assumptions

### 5.1 The system before (version 1, `JDA-Control-Tower`, 7–27 Oct 2026)

- Plain HTML, CSS and ES modules with a Node + Express server; Firebase for sign-in and data; Google Drive and the
  Claude API to read documents.
- A public landing page, each JDA's Info page (Master Page), a private Control Tower (`jda-report.html`: Overall and
  Weekly progress per JDA), and a separate Invoice Tracker (CJI3 register, Payment Tables).
- Progress was a **typed percentage** and a **typed S-curve**; T.AI and IBM shares were hard-coded; there was no
  history of past figures.
- A five-role code review (12 Oct) found silent data loss (saves from the browser could overwrite each other),
  passkeys stored in files, and weak error handling; fixed before the move to version 2.
- Pain points that drove version 2: hard to test, browsers writing data directly, Google Drive and the Claude API to
  be replaced by Microsoft tooling, no build step or type checking.

### 5.2 Constraints

| ID  | Constraint                                                                                                                                                       | Source          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| C1  | Free plans: Vercel Hobby, Firebase Spark ("I'm not using Blaze", "I don't have Vercel Pro for now")                                                              | Owner, 24 Nov   |
| C2  | Platform direction: Microsoft tooling (SharePoint, Power Automate, AI Builder, Lists); Firebase stays for now; no new features on Google Drive or the Claude API | Owner, 12 Oct   |
| C3  | Microsoft sign-in blocked by PETRONAS ("restricted by your admin")                                                                                               | Tested 18 Nov   |
| C4  | Reading the Microsoft List directly needs IT's app registration; until then, weekly file uploads                                                                 | Owner, 18 Nov   |
| C5  | A request on Vercel is limited to about 4.5 MB: uploads capped at 4 MB on the live site                                                                          | Platform        |
| C6  | Firestore document limit 1 MiB: one progress report per JDA, refused above 900 KB                                                                                | Platform        |
| C7  | Spark: 50,000 reads a day                                                                                                                                        | Platform        |
| C8  | Exports may not leave the company                                                                                                                                | Owner, 8 Dec    |
| C9  | Wording must suit senior management ("be more polite and formal")                                                                                                | Owner, 19 Nov   |
| C10 | The public site never shows progress reports or invoices                                                                                                         | Owner, 15 Nov   |
| C11 | Every change described for the public pages applies to all JDAs **except JDA 3** (its FOR3NSIQ copy stays)                                                       | Owner, 26 Nov   |
| C12 | Development in a Codespace with 8 GB of memory (local app stopped from outside repeatedly)                                                                       | Observed, 9 Dec |

### 5.3 Assumptions

| ID  | Assumption                                                                                                           | Risk if wrong                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| A1  | Everyone signed in may do every step (no roles yet)                                                                  | Someone approves what they should not; mitigated by the audit log |
| A2  | CJI3's amount includes tax ("it's a paid amount")                                                                    | Matching would fail; confirmed 7 Dec                              |
| A3  | A project's weight and the status thresholds (+2 / −2 / −10) are defaults until decided ("idk yet, KIV")             | Statuses read differently than expected                           |
| A4  | The progress template fits JDA 3's real workbook (built from their dashboard's structure; no real workbook received) | Template changes after first use                                  |
| A5  | A few hundred invoices a year fit Spark's read limits                                                                | Reads exceed 50,000/day                                           |

---

## 6. Requirements elicitation: how the requirements were gathered

| Technique                              | How it was used here                                                                  | Examples                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Direct requests (interviews)**       | The owner states needs in plain words; each is logged verbatim with the date          | "approval is going to take forever: add an approve and reject button … bulk approve or reject" (8 Dec)      |
| **Clarifying questions**               | Multiple-choice questions with a recommended option when a decision is the owner's    | Go-live scope "Everything" (9 Dec); demo page kind (9 Dec); review approach (9 Dec)                         |
| **Prototyping and screenshots**        | Build, show screenshots, adjust ("looks ugly", "those circles should be in December") | Roadmap beads (27 Nov); Tools menu (9 Dec)                                                                  |
| **Document analysis**                  | Existing artefacts read for requirements                                              | The payment sheet's columns (23 Nov); JDA 3's FOR3NSIQ site (23 Nov) and dashboard (8 Dec)                  |
| **Benchmarking**                       | Another team's product used as the model                                              | FOR3NSIQ: "a direct copy … everything down to the last minute detail" (23 Nov)                              |
| **Multi-perspective reviews (agents)** | Reviewer agents with roles walk the system and report                                 | 9 reviewers on FOR3NSIQ (8 Dec); 5 on content redundancy (9 Dec); stakeholder and system reviewers (26 Nov) |
| **Acceptance testing by the owner**    | The owner tries the app with test files and reports                                   | "why is it that every single invoice in the list is incomplete" (8 Dec)                                     |
| **Test files as specifications**       | Invented files that exercise every rule                                               | `samples/owner-test/` (List + CJI3), `samples/progress-workbook/`                                           |

Elicitation produced **explicit requirements** (stated), **derived requirements** (needed to satisfy a stated one,
e.g. the data date for honest progress) and **corrections** (where the team misread a request; recorded in
section 23).

---

## 7. Functional requirements

Each requirement: ID, statement ("The system shall…"), priority, source (owner's words and date) and status.

### 7.1 Sign-in and access (AUTH)

| ID     | Requirement                                                                                                                                                      | Pri | Source                                                                                         | Status          |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ---------------------------------------------------------------------------------------------- | --------------- |
| AUTH-1 | The system shall sign people in with email and password only; accounts are created by the owner in Firebase (no sign-up, no email verification, no domain rule). | M   | "just a username and password, and account creation I'll do directly on the database" (19 Nov) | Live            |
| AUTH-2 | The system shall refuse every private page and every download to a person not signed in, sending them to sign in and back to where they were going.              | M   | Security baseline; version 1 review (12 Oct)                                                   | Live            |
| AUTH-3 | The system shall not tell a visitor whether an account exists when sign-in fails.                                                                                | M   | Security                                                                                       | Live            |
| AUTH-4 | The system shall let everyone signed in do every step (no per-JDA or per-role limits for now).                                                                   | M   | Approval steps decided (27 Oct)                                                                | Live            |
| AUTH-5 | The system shall offer a local command to add an account to the local emulators (`npm run add-user`).                                                            | S   | Emulator dashboard could not save accounts (19 Nov)                                            | Done            |
| AUTH-6 | Microsoft sign-in.                                                                                                                                               | W   | Blocked by PETRONAS (18 Nov)                                                                   | Dropped for now |

### 7.2 Public site (PUB)

| ID    | Requirement                                                                                                                                                                                                                                                                                 | Pri | Source                                                               | Status                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------- | --------------------- |
| PUB-1 | The system shall show a public landing page and one page per JDA, open to anyone without a sign-in.                                                                                                                                                                                         | M   | "just the public viewing part" (24 Nov)                              | Live                  |
| PUB-2 | The public site shall never show progress reports or invoices.                                                                                                                                                                                                                              | M   | 15 Nov                                                               | Live (tested SYS-N06) |
| PUB-3 | JDA 3's pages shall copy FOR3NSIQ exactly, all editable; its project pages are the deeper page behind each solution.                                                                                                                                                                        | M   | "a direct copy … everything down to the last minute detail" (23 Nov) | Live                  |
| PUB-4 | JDA 1 and JDA 2 shall follow the new structure: landing (Overview, Partnership Model, Joint Development Agreement, Press Release, Events), JDA page (Business Outcome, Project Overview, High-Level Roadmap, Partners, Activity), project page (Overview, Key Features max 3, MVP Roadmap). | M   | "NEW STRUCT GO" (26 Nov)                                             | Live                  |
| PUB-5 | Roadmaps shall show projects as rows and MVPs as nodes with pop-ups; statuses Completed, In progress (yellow), Awaiting sanction (orange square); a part-sanctioned MVP split in two.                                                                                                       | M   | 26–27 Nov                                                            | Live                  |
| PUB-6 | Each project page shall carry optional User Testimonials, a picture beside Project Overview only when uploaded, and an optional title and link under the banner.                                                                                                                            | S   | 27 Nov                                                               | Live                  |
| PUB-7 | Pictures shall open enlarged; pages may be hidden from the top bar, side menu and Projects section by switches.                                                                                                                                                                             | S   | 25 Nov                                                               | Live                  |
| PUB-8 | The public site shall be on hold (no further work unless asked).                                                                                                                                                                                                                            | M   | "the public is officially on hold" (1 Dec)                           | In force              |

### 7.3 Editing the public site (EDIT)

| ID     | Requirement                                                                                                                                   | Pri | Source                                                                      | Status |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------- | --- | --------------------------------------------------------------------------- | ------ |
| EDIT-1 | Signed-in staff shall edit every text, picture and item of the public pages in **Edit public site** (tabs: Main page, JDA 1–3, each project). | M   | "as customisable as before" (23 Nov)                                        | Live   |
| EDIT-2 | The editor shall use + and × on every list, change at once on screen, and save once at the end.                                               | M   | "just use + and x … auto update in the editor" (24 Nov)                     | Live   |
| EDIT-3 | Each tab shall fill its page from its own Excel workbook (download, fill, upload, preview), with messages naming the cell.                    | M   | "process the same kind of template and display whatever is inside" (24 Nov) | Live   |
| EDIT-4 | Two editors at once shall never lose work: a later save on the same page is refused, not silently overwritten.                                | M   | Asked 24 Nov                                                                | Live   |
| EDIT-5 | Every page editor shall have "Add a block" and "Add a section".                                                                               | M   | "this fatal flaw" (26 Nov)                                                  | Live   |

### 7.4 Control Tower dashboard (CT)

| ID   | Requirement                                                                                                                                                    | Pri | Source                                              | Status  |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --------------------------------------------------- | ------- |
| CT-1 | After sign-in, the system shall open the Control Tower: "All JDAs at a glance".                                                                                | M   | Go-live "Everything" (9 Dec)                        | Release |
| CT-2 | The dashboard shall compare the JDAs in one table: progress, planned, gap, status, overdue tasks, open high concerns, cost (paid of sanctioned) and data date. | M   | "cost beside progress: yes" (8 Dec)                 | Release |
| CT-3 | Each JDA tab shall show its progress ring and status, project count, latest key update, cost ring, pending invoices, key insights and open concern titles.     | M   | Overhaul decisions (Oct); redundancy review (9 Dec) | Release |
| CT-4 | A figure set by hand (paid override) shall be marked "Set by hand" wherever it shows.                                                                          | M   | Redundancy review (9 Dec)                           | Release |
| CT-5 | The dashboard shall not repeat a figure in the same view (no % on the tab labels; no second "as of" date).                                                     | S   | "recheck content wise … for redundancy" (9 Dec)     | Release |
| CT-6 | Key insights are the owner's text, edited with Edit page; never reworded by the system.                                                                        | M   | Standing rule                                       | Release |

### 7.5 Progress tracker (PRG)

| ID     | Requirement                                                                                                                                                                                                                                        | Pri | Source                                                       | Status          |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------ | --------------- |
| PRG-1  | Each JDA shall have Overall progress, Weekly progress, project and task pages, Update from Excel, and Agreement & BRD.                                                                                                                             | M   | 17 Nov; 8 Dec                                                | Release         |
| PRG-2  | Progress shall be worked out, not typed: a task's % (Done = 100; else checklist share; else typed %; capped at 99 until Done); a project's actual = its tasks' (weighted) average; a typed % only while a project has no tasks.                    | M   | "do it" (8 Dec)                                              | Release         |
| PRG-3  | A project's planned % shall follow an S-curve between its planned start and end; none without dates ("Not measured").                                                                                                                              | M   | 8 Dec                                                        | Release         |
| PRG-4  | Gap = actual − planned; status Ahead (≥ +2), On track (≥ −2), At risk (≥ −10), Behind; a status set by hand needs a reason and is marked.                                                                                                          | M   | 8 Dec (thresholds KIV, adjustable)                           | Release         |
| PRG-5  | A JDA's actual, planned and gap shall be over the same projects (those with planned dates), so actual − planned = gap; a project with no tasks and no typed % is Not measured, never 0%.                                                           | M   | Phase 1 review (9 Dec)                                       | Release         |
| PRG-6  | Each JDA shall have a data date (not in the future); every figure is as of it; a stale or missing data date is flagged.                                                                                                                            | M   | 8 Dec                                                        | Release         |
| PRG-7  | Each change shall record the JDA's figures for its week; the S-curve draws planned (shaded) and actual (as recorded); a week already recorded is never rewritten by a data date moved back.                                                        | M   | 8–9 Dec                                                      | Release         |
| PRG-8  | The S-curve shall offer choices that grow with the plan: Whole plan, each year (8+ weeks), Last 6 months, Next 6 months; a view over 18 months drawn monthly; the % axis fits a closer view.                                                       | M   | "a problem when this project hits their 3 year mark" (9 Dec) | Release         |
| PRG-9  | Projects shall have owner, description, planned dates, weight, counted-in-total, partners with their own %; tasks shall have description, owner, status, priority, start, due, progress, weight, checklist, **Notes** and **Blockers** (separate). | M   | 8 Dec; "note and blockers should be their own boxes" (9 Dec) | Release         |
| PRG-10 | Each JDA shall keep concerns (severity, owner, catch-up plan and date, open/closed), action items, next week's focus and key updates.                                                                                                              | M   | 8 Dec                                                        | Release         |
| PRG-11 | Overdue tasks shall be measured against the data date on every page; the "All N overdue tasks" link opens Weekly progress filtered.                                                                                                                | M   | Redundancy review (9 Dec)                                    | Release         |
| PRG-12 | Everyone may update; no approval step.                                                                                                                                                                                                             | M   | 8 Dec                                                        | Release         |
| PRG-13 | Reminders by Teams.                                                                                                                                                                                                                                | S   | 8 Dec                                                        | Open (Phase 3)  |
| PRG-14 | Admin settings for thresholds, project weights and partner shares.                                                                                                                                                                                 | C   | KIV (8 Dec)                                                  | Open (Phase 1b) |

### 7.6 Update from Excel (XLS)

| ID    | Requirement                                                                                                                                                                                                   | Pri | Source                                                   | Status                    |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------- | ------------------------- |
| XLS-1 | One workbook per project, the same template for every JDA (JDA 3 included).                                                                                                                                   | M   | "for JDA 3 use the same template as JDA 1 and 2" (8 Dec) | Release                   |
| XLS-2 | The workbook shall download filled with the project as it is now, or blank for a new project; sheets Project, Partners, Tasks, Key updates, Concerns, Actions, Focus, How to fill in.                         | M   | "just do phase 2" (8 Dec)                                | Release                   |
| XLS-3 | Upload shall read and check the workbook: mistakes named by sheet and row stop it; warnings do not; nothing changes until Publish.                                                                            | M   | 8 Dec                                                    | Release                   |
| XLS-4 | The preview shall show figures before → after for the project and the JDA, and tasks new / changed / removed.                                                                                                 | M   | 8 Dec                                                    | Release                   |
| XLS-5 | Publish shall replace only that project (others untouched); a task with the same name keeps its history; a workbook for another JDA is refused.                                                               | M   | 8 Dec                                                    | Release                   |
| XLS-6 | Every publish shall save the report first (last 10 kept) with Restore.                                                                                                                                        | M   | 8 Dec                                                    | Release                   |
| XLS-7 | A workbook older than a change made in the app shall be flagged before publishing; renamed projects are still found; percentage cells read as shown; a task finished in a workbook is dated by its data date. | M   | "fix the phase 2 stuff too" (9 Dec)                      | Release                   |
| XLS-8 | Several workbooks uploaded at once, one preview, one Publish; a History sheet to load past progress into the S-curve.                                                                                         | M   | "go with option 1 and history sheet" (9 Dec)             | Open (paused for go-live) |

### 7.7 Invoice Tracker: Microsoft List and approval requests (LIST)

| ID     | Requirement                                                                                                                                                                                        | Pri | Source                                                                   | Status          |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------ | --------------- |
| LIST-1 | Accountants shall upload the week's Microsoft List as a file (Markdown, CSV or Excel).                                                                                                             | M   | "uploaded weekly in Markdown format" (18 Nov)                            | Live            |
| LIST-2 | The List shall carry an amount before tax and with tax; the invoice keeps the List's exact total with tax for CJI3 matching.                                                                       | M   | 20 Nov                                                                   | Live            |
| LIST-3 | The List shall carry Project and Invoice Date, so invoices arrive complete.                                                                                                                        | M   | "then add it" (8 Dec)                                                    | Release         |
| LIST-4 | Complete invoices shall go into the tracker by themselves (Ready tab); incomplete ones wait on the Incomplete tab until filled and Verified, then appear on Ready. No "Add to the tracker" button. | M   | "2 tabs ready and incomplete no add to the tracker button" (8 Dec)       | Release         |
| LIST-5 | No invoice shall be emailed until it is complete and the email form (To, Project Lead's name, sender's full name and designation) is filled; CC optional.                                          | M   | "every field must be completed first" (20 Nov); "cc is optional" (7 Dec) | Release         |
| LIST-6 | The approval email shall add up per currency with one total and close formally, signed with full name and designation.                                                                             | M   | "doesn't sum up properly and the regards is bull crap" (20 Nov)          | Live            |
| LIST-7 | The List file shall be kept until the end of Sunday (Malaysia time), then cleared; Delete empties it at once.                                                                                      | S   | 19 Nov                                                                   | Live            |
| LIST-8 | Read the List directly from SharePoint.                                                                                                                                                            | S   | 18 Nov                                                                   | Open (needs IT) |

### 7.8 Invoice Tracker: register and approval steps (INV, APR)

| ID    | Requirement                                                                                                                                 | Pri | Source                                             | Status  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------- | ------- |
| INV-1 | The system shall keep an invoice register: JDA, project, partner, vendor, number, dates, currency, amount, tax, link, description, remarks. | M   | 12 Oct                                             | Live    |
| INV-2 | Amounts shall stay in their own currency; MYR is what CJI3 paid (no rate asked).                                                            | M   | "the change to MYR is only done post CJI3" (8 Dec) | Release |
| INV-3 | The same invoice number twice for one project shall be refused (ignoring spaces and case; hyphens, dots and slashes count).                 | M   | 20 Nov                                             | Live    |
| INV-4 | A delete shall only hide an invoice; restore brings it back; a Paid invoice cannot be deleted or have its amount changed.                   | M   | Review (12 Oct); 7 Dec                             | Live    |
| INV-5 | Invoice history shall have Paid / Not paid yet / All tabs, a Paid (CJI3) column and a clickable document link column.                       | M   | 20 Nov; 8 Dec                                      | Release |
| APR-1 | Approval steps: Pending → Approved (by hand) → Paid (only from CJI3); Reject and Restore with a reason; Undo approval with a reason.        | M   | 27 Oct                                             | Live    |
| APR-2 | Approve and Reject shall work on many invoices at once (bottom right).                                                                      | M   | "approval is going to take forever" (8 Dec)        | Release |
| APR-3 | An approved invoice that is edited shall go back to Pending, to be approved again.                                                          | M   | 7 Dec                                              | Release |
| APR-4 | People may approve their own invoices.                                                                                                      | M   | 7 Dec                                              | Release |
| APR-5 | Route 1 (straight to "Sent to PD") removed.                                                                                                 | M   | "we not using that any more" (8 Dec)               | Release |

### 7.9 Invoice Tracker: CJI3 and payments (CJI3, PAY, SAN)

| ID     | Requirement                                                                                                                                                                                                  | Pri | Source                                    | Status  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ----------------------------------------- | ------- |
| CJI3-1 | Uploading a CJI3 file shall match its lines to invoices at once ("Upload and match"); a line uploaded before approval waits and pays the invoice the moment it is approved.                                  | M   | "automatch" (19 Nov; 7 Dec)               | Release |
| CJI3-2 | A line pays an invoice only if the amounts agree to the sen (no tolerance) and the vendor in brackets at the end of the line's Name is the invoice's partner.                                                | M   | 27 Oct; 7 Dec                             | Release |
| CJI3-3 | Each CJI3 file holds only new payments; the same file twice is refused; identical lines are flagged.                                                                                                         | M   | 20 Nov                                    | Live    |
| CJI3-4 | A part payment counts as spent and leaves the invoice Approved until fully paid; a reversal takes it back.                                                                                                   | M   | 7 Dec                                     | Release |
| CJI3-5 | Lines that match nothing wait to be matched by hand; a person may Confirm Paid when the vendor or amount differs.                                                                                            | M   | 7 Dec                                     | Release |
| CJI3-6 | An upload can be deleted, unpaying what its lines paid.                                                                                                                                                      | M   | 19 Nov                                    | Live    |
| PAY-1  | Payment tables shall be by JDA → project → partner, with tabs per JDA and project; columns ID, Month (PT), Partner, PT Amount (MYR), PT Amount w Tax, Total Amt Invoiced, Total Amount Paid, Remaining, MVP. | M   | 23 Nov; 8 Dec                             | Release |
| PAY-2  | Paid shall count in the month CJI3 paid it; every invoice counts as invoiced.                                                                                                                                | M   | "use the month invoice paid it" (8 Dec)   | Release |
| PAY-3  | Partners are found from the data; a new partner gets its own table; IDs by partner and month (e.g. IBM-2508).                                                                                                | M   | "replace the code with partners" (23 Nov) | Live    |
| SAN-1  | Sanctioned amounts shall be entered per project, partner and month (or spread over months), with the MVP they pay for.                                                                                       | M   | 23 Nov                                    | Live    |

### 7.10 Records, tools and housekeeping (AUD, TOOL)

| ID     | Requirement                                                                                                                                                                                                                                                                                   | Pri | Source                                                  | Status       |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------- | ------------ |
| AUD-1  | Every change shall leave an audit line: who, when, what changed field by field.                                                                                                                                                                                                               | M   | Version 1 review (12 Oct)                               | Live         |
| AUD-2  | An error shall show a reference to report, and the error log shall hold it.                                                                                                                                                                                                                   | M   | 12 Oct                                                  | Live         |
| AUD-3  | Steps and audit shown as a timeline and change cards.                                                                                                                                                                                                                                         | S   | "too ugly, fix it" (20 Nov)                             | Live         |
| TOOL-1 | The Tools menu shall offer things to do on the page: Upload a CJI3 file; Download a progress workbook (the JDA's, the project's, or blank); Download this table (Excel) on Payment tables and Invoice history; Print this page; Copy link. No Add an invoice; pages stay in the sidebar only. | M   | "build it with those six but … the add invoice" (9 Dec) | Release      |
| TOOL-2 | A demo copy with made-up data for all three JDAs, separate from real data.                                                                                                                                                                                                                    | C   | "can you make a demo page" (9 Dec)                      | Done (local) |

---

## 8. Non-functional requirements

| ID         | Quality (ISO/IEC 25010) | Requirement                                                                                                                                                     | Verification                                   | Status       |
| ---------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------ |
| NFR-SEC-1  | Security                | Browsers never read or write the database; every read and write goes through the server (Firestore rules deny all).                                             | `firebase/firestore.rules`; database tests     | Live         |
| NFR-SEC-2  | Security                | Every server action checks the sign-in first; every private page and file route requires a session.                                                             | Code review (health check, 9 Dec); SYS-N01/N02 | Live         |
| NFR-SEC-3  | Security                | Uploaded pictures are checked by their bytes (JPEG/PNG/WebP), never SVG; names derived from content.                                                            | Code review                                    | Live         |
| NFR-SEC-4  | Security                | No secrets in the repository (`.env.local`, service accounts excluded).                                                                                         | Git hygiene                                    | Live         |
| NFR-SEC-5  | Security                | Macros refused: a workbook containing `vbaProject.bin` is rejected even when named .xlsx.                                                                       | Unit tests                                     | Live         |
| NFR-INT-1  | Integrity               | Every change is one transaction that re-reads what it changes, so two people saving at once both keep their work.                                               | PRG-P14; INV tests                             | Live         |
| NFR-INT-2  | Integrity               | Money is held in whole minor units (sen) with exact decimal arithmetic; no floating-point totals.                                                               | Money unit tests                               | Live         |
| NFR-INT-3  | Integrity               | A report that would exceed the database's document size is refused, never cut short.                                                                            | PRG-N13                                        | Release      |
| NFR-REL-1  | Reliability             | Every publish of a workbook and every restore saves the previous report (last 10).                                                                              | Database tests                                 | Release      |
| NFR-REL-2  | Reliability             | Local data: saved every 5 minutes; a save never replaced by a much smaller one.                                                                                 | Run on 9 Dec                                   | Done (local) |
| NFR-PERF-1 | Performance             | Pages open "fast and snappy": built ahead, warmed up after start.                                                                                               | Owner, 19 Nov                                  | Live         |
| NFR-PERF-2 | Performance             | Saved versions list reads only counts, never the saved copies.                                                                                                  | Phase 2 review                                 | Release      |
| NFR-USE-1  | Usability               | Wording polite and formal, for senior management; one name per concept (Key updates, Concerns, Data date, Overdue, Edit page, Invoice history, Payment tables). | Owner, 19 Nov; review, 9 Dec                   | Release      |
| NFR-USE-2  | Usability               | Refusals say what is wrong and where (field, or sheet and row), and keep what was typed.                                                                        | Test cases (section 18)                        | Live         |
| NFR-USE-3  | Usability               | Dates written one way: "5 Dec 2026".                                                                                                                            | Review, 9 Dec                                  | Release      |
| NFR-USE-4  | Usability               | The design is kept as it is ("I like what we have so keep the design").                                                                                         | Owner, 9 Dec                                   | In force     |
| NFR-ACC-1  | Accessibility           | Tables with header scopes, buttons with names, live regions for messages, visible focus.                                                                        | Code review                                    | Live         |
| NFR-MAIN-1 | Maintainability         | TypeScript strict; lint and format checks; pure rules separate from the database code.                                                                          | `npm run check`                                | Live         |
| NFR-MAIN-2 | Maintainability         | Every change recorded in `TODO.md` (change log) in the same commit; every owner decision in `docs/OWNER_LOG.md`.                                                | Standing rule (27 Oct; 19 Nov)                 | In force     |
| NFR-MAIN-3 | Maintainability         | Others must be able to debug it: comments say why, tests at three levels.                                                                                       | Owner, 17 Nov                                  | In force     |
| NFR-PORT-1 | Portability             | Runs fully on emulators with no accounts; on Vercel + Firebase in production; hosting-neutral code.                                                             | Local and live                                 | Live         |
| NFR-COST-1 | Cost                    | Free tiers only until budget: Vercel Hobby, Firebase Spark.                                                                                                     | Owner, 24 Nov                                  | In force     |
| NFR-COMP-1 | Compliance              | Exports stay inside the company; downloads only for signed-in staff.                                                                                            | Owner, 8 Dec                                   | In force     |
| NFR-COMP-2 | Compliance              | Real finance data only after a human developer's review.                                                                                                        | `TODO.md`                                      | Open         |

---

## 9. Business rules

| ID    | Rule                                                                                                            | Decided        |
| ----- | --------------------------------------------------------------------------------------------------------------- | -------------- |
| BR-1  | Pending → Approved only by a person; Paid only from CJI3.                                                       | 27 Oct         |
| BR-2  | CJI3 must agree to the sen; no tolerance.                                                                       | 27 Oct         |
| BR-3  | CJI3's amount includes tax.                                                                                     | 7 Dec          |
| BR-4  | The vendor in brackets at the end of a CJI3 line's Name must be the invoice's partner.                          | 7 Dec          |
| BR-5  | A part payment counts as spent.                                                                                 | 7 Dec          |
| BR-6  | An approved invoice that is edited must be approved again.                                                      | 7 Dec          |
| BR-7  | People may approve their own invoices.                                                                          | 7 Dec          |
| BR-8  | Invoice numbers: spaces and case ignored; hyphens, dots and slashes count.                                      | 20 Nov         |
| BR-9  | Each CJI3 file holds only new payments; the same file twice is refused.                                         | 20 Nov         |
| BR-10 | Amounts stay in their own currency; MYR is what CJI3 paid.                                                      | 8 Dec          |
| BR-11 | Paid counts in the month CJI3 paid it; every live invoice counts as invoiced.                                   | 8 Dec          |
| BR-12 | Cost on the dashboard = paid ÷ sanctioned (with tax), not invoiced.                                             | Oct (overhaul) |
| BR-13 | Payment table row ID = partner and month (IBM-2508).                                                            | 23 Nov         |
| BR-14 | Nothing emailed until complete; CC optional; formal close with full name and designation.                       | 20 Nov; 7 Dec  |
| BR-15 | Progress: Done = 100, otherwise at most 99; planned on an S-curve; thresholds +2 / −2 / −10 (adjustable later). | 8 Dec          |
| BR-16 | Everyone may update progress; no approval.                                                                      | 8 Dec          |
| BR-17 | One workbook template for every JDA, JDA 3 included.                                                            | 8 Dec          |
| BR-18 | Public pages: changes apply to all JDAs except JDA 3.                                                           | 26 Nov         |
| BR-19 | The public site never shows progress or invoices.                                                               | 15 Nov         |

---

## 10. Use cases

### UC-1 Approve the week's invoices

|                    |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Actors**         | Accountant (primary), Project Lead                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Preconditions**  | Signed in; projects exist in Projects & settings                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Trigger**        | The week's Microsoft List export is ready                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Main flow**      | 1. Accountant opens Approvals and uploads the List file. 2. The system reads it; complete invoices go into the tracker and show on **Ready**; incomplete ones on **Incomplete**, with what is missing. 3. Accountant completes an incomplete one and presses **Verify**; it moves to Ready. 4. Accountant ticks invoices, fills the email form (To, Project Lead's name, own name and designation) and writes the email. 5. The Project Lead approves, by hand, on Invoice history (one, or many at once). |
| **Alternatives**   | 2a. A project in the List is not one of the JDA's projects: said on the List, not added. 4a. A field is missing: the invoice cannot be chosen. 5a. Reject with a reason.                                                                                                                                                                                                                                                                                                                                   |
| **Postconditions** | Invoices Approved; each step in the invoice's history and the audit log                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Requirements**   | LIST-1–7, APR-1–4, BR-14                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### UC-2 Record payments from CJI3

|                  |                                                                                                                                                                                                                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Actors**       | Accountant                                                                                                                                                                                                                                                                                                 |
| **Main flow**    | 1. Upload the week's CJI3 file on CJI3 payments (JDA 1 + 2, or JDA 3). 2. The system matches every line (this file's and any waiting) to invoices: same reference, amounts to the sen, the vendor matches, the invoice approved. 3. Matched invoices become Paid; Payment tables update in the month paid. |
| **Alternatives** | 2a. One sen off → "Amount to check"; 2b. another vendor → "Vendor to check"; 2c. invoice not approved yet → waits, paid on approval; 2d. no invoice → match by hand. 2e. The same file again → refused.                                                                                                    |
| **Requirements** | CJI3-1–6, PAY-1–3, BR-1–5, BR-9, BR-11                                                                                                                                                                                                                                                                     |

### UC-3 Update a project's progress from Excel

|                  |                                                                                                                                                                                                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Actors**       | JDA member                                                                                                                                                                                                                                                              |
| **Main flow**    | 1. Update from Excel → download the project's workbook. 2. Change what changed. 3. Upload. 4. The system reads and checks it and shows what publishing would change. 5. Publish. 6. The report is saved first; the project is replaced; figures and the S-curve update. |
| **Alternatives** | 4a. Mistakes: listed by sheet and row; no Publish; Discard and upload again. 4b. The project was changed in the app after the download: flagged in the preview and the Publish dialog. 4c. A workbook for another JDA: refused. 6a. Restore a saved version.            |
| **Requirements** | XLS-1–7, PRG-2–7                                                                                                                                                                                                                                                        |

### UC-4 Update progress by typing

|                  |                                                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Actors**       | JDA member                                                                                                                                                            |
| **Main flow**    | Edit page on Overall progress (data date, concerns, actions, focus, projects) or Weekly progress (tasks, key updates); each change saved at once with its audit line. |
| **Requirements** | PRG-1–12                                                                                                                                                              |

### UC-5 See every JDA at a glance

|                  |                                                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Actors**       | The boss                                                                                                                                                              |
| **Main flow**    | Sign in → the Control Tower: the JDAs compared; open a JDA's tab; open its Overall progress; choose a stretch of the S-curve; open Payment tables from the cost ring. |
| **Requirements** | CT-1–6, PRG-8, PAY-1                                                                                                                                                  |

### UC-6 Keep the public site current

|                  |                                                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Actors**       | Editor                                                                                                                        |
| **Main flow**    | Edit public site → a tab → edit by hand (+ and ×, one Save) or download the page's workbook, fill it, upload, preview, apply. |
| **Requirements** | EDIT-1–5, PUB-1–7                                                                                                             |

---

## 11. User stories and acceptance criteria

Written in the form _As a … I want … so that …_, with acceptance criteria in Given / When / Then. Each maps to the
tests that prove it (section 19).

**US-1 (APR-2) Bulk approval.** As a Project Lead, I want to tick many pending invoices and approve or reject them
together, so that approval does not take forever.

- Given three Pending invoices, when I tick them and press Approve with a note, then all three are Approved, each with
  its history line.
- Given one of them was deleted meanwhile, then the others are approved and the missing one is reported, not fatal.

**US-2 (LIST-4) Ready and Incomplete.** As an accountant, I want complete List invoices to go into the tracker by
themselves and incomplete ones to wait, so that nothing half-filled reaches the boss.

- Given a List row without an invoice date, when the List is read, then it is on Incomplete, saying what is missing.
- When I fill the date and press Verify, then it goes into the tracker and the Ready tab opens with it.

**US-3 (CJI3-2) Matching to the sen.** As an accountant, I want a CJI3 line to pay an invoice only when the amount
agrees to the sen and the vendor matches, so that no wrong payment is recorded.

- Given an approved RM 1,080.00 invoice, when a CJI3 line of RM 1,080.01 arrives, then the invoice stays Approved and
  the line shows "Amount to check".
- Given the line names AFED and the invoice is IBM's, then "Vendor to check".

**US-4 (INV-2) Own currency.** As an accountant, I want a USD invoice to stay in USD until CJI3 pays it, so that MYR
reflects the real rate paid.

- Given a USD 1,080.00 invoice, when saved, then no rate is asked and its MYR is empty until a CJI3 line pays it.

**US-5 (PRG-2, PRG-5) Honest progress.** As the boss, I want progress worked out from tasks and plans, so that the
figures cannot be inflated by hand.

- Given a project with tasks Done and 40%, then its actual is 70% (equal weights).
- Given a project with no tasks and no typed %, then it is "Not measured" and does not pull the JDA to 0%.
- Given any JDA, then actual − planned = gap.

**US-6 (XLS-3, XLS-4) Preview before publish.** As a JDA member, I want to see what my workbook would change before it
changes anything, so that I can catch mistakes.

- Given a workbook with Planned end before Planned start, when uploaded, then "Project, row 7: Planned end is before
  Planned start" and no Publish button.

**US-7 (XLS-7) Stale workbook.** As a JDA member, I want to be warned when someone changed the project after I
downloaded my workbook, so that I do not undo their work.

- Given a workbook downloaded before a change in the app, when uploaded, then the preview and the Publish dialog say
  the project was changed after the download.

**US-8 (PRG-8) S-curve over three years.** As the boss, I want to choose the stretch of the S-curve to look at, so
that a three-year project stays readable.

- Given a plan from 2026 to 2028, then the choices are Whole plan, 2026, 2027, 2028, Last 6 months, Next 6 months;
  Whole plan is drawn monthly.

**US-9 (PRG-9) Notes and Blockers.** As a JDA member, I want Notes and Blockers as separate fields, so that blockers
stand out.

- Given a task, then the task page has a Notes box and a Blockers box; the Weekly row shows each under its heading;
  the workbook has a Blockers column; an older workbook without it still reads.

**US-10 (TOOL-1) Tools menu.** As any user, I want the Tools menu to offer what I can do on this page, so that I do
not hunt for downloads.

- On a JDA page: Upload a CJI3 file, Download a progress workbook, Print, Copy link; no "Download this table".
- On Payment tables: also "Download this table (Excel)" with the page's JDA and year.

**US-11 (AUTH-2) Locked doors.** As the owner, I want every private page and download refused to anyone signed out.

- Given no session, when any of the 16 private pages or the downloads is requested, then the response is a redirect
  to sign in (the home page to the public site).

**US-12 (EDIT-4) No lost edits.** As an editor, I want a stale page's save refused rather than overwriting a
colleague's change.

---

## 12. System architecture and design

### 12.1 Technology stack

| Layer     | Choice                                                                                                                          | Why (decision)                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Framework | Next.js 16 (App Router, server components, server actions), React 19, TypeScript (strict)                                       | New stack decided 28 Oct: typed, testable, one codebase for pages and server |
| Styling   | Tailwind CSS 4 + shadcn/base-ui components; the previous system's stylesheets ported (`ct-styles`, `site-styles`, `jda-styles`) | "Do not mess with my flow": the old look kept (17 Nov)                       |
| Database  | Cloud Firestore through the Firebase Admin SDK only (server side)                                                               | Firebase kept (28 Oct); browsers never write data (version 1 review)         |
| Sign-in   | Firebase Authentication, email + password, session cookie checked on the server                                                 | 19 Nov                                                                       |
| Files     | ExcelJS (workbooks), CSV and Markdown readers; pictures in Firebase Storage / Vercel Blob                                       | Weekly uploads (18 Nov); free plans (24 Nov)                                 |
| Charts    | Chart.js (S-curve)                                                                                                              | Version 1 used it                                                            |
| Hosting   | Vercel (Hobby), production branch `main`; Firebase project `tricipta-ai-site` (Spark, Firestore in Singapore)                   | 24 Nov                                                                       |
| Tests     | Vitest (unit, emulator projects), Playwright (browser), Firebase emulators                                                      | Test-first rule                                                              |
| Local     | Firebase emulators; `npm run local` (built, autosave), `npm run demo` (demo copy, port 3001)                                    | 9 Dec                                                                        |

### 12.2 Context and containers (C4, levels 1–2)

```
   Public visitor ──► [ Public site /public/* ] ─┐
                                                 │        ┌───────────────────────────┐
   Staff (signed in) ──► [ Control Tower /, /progress/*, │        │  Next.js app on Vercel    │
                           Invoice Tracker /list,/cji3,  ├──────► │  server components +      │
                           /invoices,/payments, ...,     │        │  server actions (all      │
                           Edit public site /site ]      │        │  reads/writes)            │
                                                         │        └──────┬───────────┬────────┘
   Weekly files (Microsoft List export, CJI3 export,      │               │ Admin SDK │
   progress workbooks, public-site workbooks) ────────────┘               ▼           ▼
                                                              [ Firestore ]   [ Firebase Auth ]
                                                              [ Storage / Vercel Blob: pictures ]
   Later (adapters ready, switched off): Microsoft Graph (List), Outlook (send email), Teams (reminders)
```

### 12.3 Code structure (components)

```
src/app/public/...            public site (landing, JDA pages, project pages), no sign-in
src/app/(app)/page.tsx        Control Tower (signed in)
src/app/(app)/progress/...    JDA pages: Overall, Weekly, project, task, upload, documents, template routes
src/app/(app)/list|cji3|invoices|payments|sanctioned|projects|audit|errors|site
src/lib/progress/rules.ts     progress rules (pure): figures, status, S-curve, ranges
src/lib/progress/template.ts  the progress workbook: write, read, check, apply, preview (pure)
src/lib/finance/*             money, register, approval steps, CJI3 reading/matching, sheets (pure)
src/lib/data/*                the only code that touches Firestore: one transaction per change, audit lines
src/lib/files/workbooks.ts    files → sheets of text; sheets → .xlsx
src/lib/adapters/*            outside services with a "now" and a "later" version (List, mail, Microsoft)
src/components/ct/*           Control Tower pieces: frame (sidebar, top bar, Tools), snapshot, S-curve, rings
tests/emulator, tests/e2e     database tests and browser tests
```

Design principles applied: **pure rules separated from storage** (unit-testable); **one transaction per change**
that re-reads what it changes (no lost updates); **every change audited**; **adapters** for outside services so
"later" integrations switch on without rewrites; **server-only data access**.

### 12.4 Key designs

- **Progress figures** (`rules.ts`): task share → project actual (weighted) → planned from the S-shape `3x² − 2x³`
  between planned dates → gap → status; JDA combines projects by weight over the measured ones.
- **Weekly records**: each change writes the JDA's figures for its week (`progressWeeks/{jda}_{monday}`); the report
  remembers the latest week recorded (`recordedTo`) so a moved-back data date never rewrites history.
- **Workbook publish**: read → draft (`progressDrafts`) → preview → publish in one transaction that saves the previous
  report to `progressVersions`, uses up the draft, and writes the report and the week's point.
- **CJI3 matching** (`payments.ts`, `cji3.ts`): each line keyed by its SAP fields; candidates by reference within the
  file's JDA group; a settlement decides Paid / Part paid / Amount to check / Vendor to check / waiting; every upload
  re-matches all waiting lines.
- **Approval steps** (`workflow.ts`): a table of allowed moves, each with whether it needs a reason; Paid only by
  CJI3; undoing a match returns the invoice to the stage it came from.

### 12.5 User interface map

Sidebar: Control Tower · JDAs (JDA 1–3) · Public site (Edit public site) · Invoice Tracker (Approvals, CJI3 payments,
Invoice history, Payment tables, Sanctioned amounts) · Records (Projects & settings, Audit log, Error log) · View public
site. Top bar: JDA tabs (on JDA pages), Tools, account. JDA sub-menu: Agreement & BRD, Overall progress, Weekly
progress, Update from Excel, Invoice history, Master Page (public).

---

## 13. Data model

| Collection                           | Holds                                                                                        | Key                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------- | -------------------- |
| `jdas`                               | The three JDAs                                                                               | `jda1`–`jda3`        |
| `projects`                           | Invoice Tracker projects (codes) per JDA                                                     | `{jda}_{CODE}`       |
| `invoices`                           | Invoice register (amounts in minor units, stage, status, paid, missing fields, history refs) | generated            |
| `invoiceKeys`                        | Duplicate guard: JDA + project + normalised invoice number                                   | key string           |
| `stages`                             | Each approval step taken (from, to, note, by, at)                                            | generated            |
| `sanctioned`                         | Sanctioned amounts per project, partner, month, MVP                                          | generated            |
| `cji3Lines`, `cji3Imports`           | Payment lines (match state) and the uploads they came in                                     | line key / generated |
| `listPulls`, `listEmails`, `outbox`  | The List as last read; approval requests; emails written                                     | generated            |
| `progressReports`                    | One per JDA: projects, tasks, key updates, concerns, actions, focus, data date               | `jda1`–`jda3`        |
| `progressWeeks`                      | The JDA's figures per week (S-curve actual line)                                             | `{jda}_{monday}`     |
| `progressDrafts`, `progressVersions` | Uploaded workbooks waiting; saved reports for Restore (last 10)                              | generated            |
| `site`                               | Public site content per page                                                                 | page id              |
| `settings`                           | Tax rate, CJI3 date order per file group                                                     | fixed                |
| `audit`, `errors`                    | Audit lines; error log                                                                       | generated            |

Limits enforced: 100 projects, 1,000 tasks, 500 key updates, 100 concerns, 200 actions, 100 focus items per JDA; a
report above 900 KB is refused; uploads 4 MB on Vercel.

---

## 14. Development process: Scrum as practised

### 14.1 Roles

| Scrum role       | Who                                                                                                                                                                                                                       | In practice                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Product Owner    | The owner                                                                                                                                                                                                                 | Sets and orders the backlog; accepts or rejects each increment, usually with screenshots |
| Development Team | Claude Code, with specialist review agents (software engineer, web designer, team leader, team member, stakeholder, system reviewer, accountant, approver, architect, content editor, UX designer, reviewers per persona) | Builds, tests, reviews, documents                                                        |
| Scrum Master     | Shared: the owner sets the rules of work; the team keeps them (test before push, track everything)                                                                                                                        | Standing rules in memory and `TODO.md`                                                   |

### 14.2 Artefacts

| Artefact               | Where                                                                |
| ---------------------- | -------------------------------------------------------------------- |
| **Product backlog**    | `TODO.md` (sections per feature, open items `[ ]`), "Needs you" list |
| **Sprint backlog**     | The current section of `TODO.md` and the owner's latest requests     |
| **Increment**          | Each pushed commit on the working branch; each release on `launch`   |
| **Definition of Done** | See 14.4                                                             |
| **Decision record**    | `docs/OWNER_LOG.md` (every decision, dated, in the owner's words)    |
| **Change log**         | `TODO.md` "Change log", newest first, one line per change            |

### 14.3 Events

| Event              | As practised                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Sprint planning    | The owner states the next goal ("just do phase 2", "NEW STRUCT GO"); options are proposed with a recommendation; the owner chooses |
| Daily work         | Continuous: request → build → test → screenshots → report                                                                          |
| Sprint review      | The owner tries the increment in the browser and reports ("looks ugly", "fix both")                                                |
| Retrospective      | After incidents: cause found, rule added (e.g. tests on separate ports; separate project names; test before push)                  |
| Backlog refinement | Reviewer agents and health checks produce findings; the owner picks ("do 8 9 10", "fix all of them")                               |

### 14.4 Definition of Done

A change is done when: (1) it does what the owner asked, in the owner's terms; (2) format, lint and type checks pass;
(3) unit, database (emulator) and browser tests pass, with new tests for the change (a failing test first for a bug);
(4) screenshots are looked at for anything visible; (5) `TODO.md` and `docs/OWNER_LOG.md` are updated in the same
commit; (6) it is pushed to the working branch; for a release, merged onto `launch` and tested again there; (7) the
owner's local app is restarted with its data checked.

### 14.5 Branching and environments

| Branch / place                                                    | Purpose                                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `main` (v2)                                                       | Production: Vercel builds it; the owner merges into it                      |
| `launch`                                                          | The release; only finished, tested work                                     |
| `tracker-automatch-email` (`/workspaces/tracker-preview`)         | The "working file": where everything is built and tried                     |
| `weekly-files`, `old-ui`, `feat/jda2-architecture`, step branches | Earlier stages kept; shelved features                                       |
| `JDA-Control-Tower` (v1)                                          | Frozen previous system                                                      |
| Local emulators                                                   | `demo-jda` (working copy), `demo-showcase` (demo copy), `demo-test` (tests) |

---

## 15. Sprint record

Commit counts are across both repositories for the period.

| Sprint | Dates         | Goal                                                                 | Delivered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Commits |
| ------ | ------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| **0**  | 7–12 Oct      | The previous system and its finance core                             | Version 1 repository; CJI3 register and Payment Tables from the owner's rules; five-role code review; fixes for silent data loss, access, error handling; backup script; platform direction (Microsoft tooling)                                                                                                                                                                                                                                                                                                                                                         | 14      |
| **1**  | 13–27 Oct     | Overhaul of version 1                                                | One sign-in (passkeys removed); cost = paid ÷ sanctioned; Master Page public only; Edit public site with tabs; Tools dropdown; Microsoft List view replaces the approvals queue; approval steps decided (Pending → Approved → Paid by CJI3); tracking rule (`TODO.md`); future plan for a new stack                                                                                                                                                                                                                                                                     | 87      |
| **2**  | 28 Oct–14 Nov | Version 2 foundation                                                 | New stack decided; skeleton; finance rules ported to TypeScript with tests; schema; core screens (Invoice history, CJI3 payments, Payment Tables, Sanctioned amounts); adapters; deploy config; hand-over guide; List invoices and the approval email                                                                                                                                                                                                                                                                                                                   | 12      |
| **3**  | 15–19 Nov     | The previous look and flow, weekly files                             | Public site lives in the app (no progress or invoices on it); the whole Control Tower rebuilt from the old code ("do not mess with my flow"); weekly uploads (Markdown/CSV/Excel); Agreement & BRD; Upload and match; filters; Delete for weekly files; formal wording; email + password sign-in, `add-user`; speed (`preview`, warm-up); owner log started                                                                                                                                                                                                             | 19      |
| **4**  | 20–23 Nov     | Rules for real use; public JDA pages                                 | List with two amounts; CJI3 only new payments; duplicate rule; approval email totals and formal close; "complete before email"; Paid (CJI3) column and tabs; timeline and change cards; nightly run; partners instead of codes; Payment table rebuilt to the owner's sheet; FOR3NSIQ public pages stages 1–2 (JDA 3 copied, editable)                                                                                                                                                                                                                                   | 9       |
| **5**  | 24–27 Nov     | **Launch 1: the public site**                                        | `launch` branch with the public site and Edit public site only; Vercel and Firebase set up; live on `tricipta-ai-site.vercel.app`; Excel per page with `docs/EXCEL_TEMPLATE.md` and the Copilot prompt; + and × editor; new structure for JDA 1 and 2; roadmaps (rows, beads, pop-ups, statuses); testimonials; reviews by stakeholder and system agents                                                                                                                                                                                                                | 117     |
| **6**  | 28 Nov–8 Dec  | **Launch 2: Invoice Tracker v1.0**; progress tracker phases 1a and 2 | Public site on hold (1 Dec); automatic CJI3 matching; Ready / Incomplete with Verify; owner's rules (tax, re-approval, part payments, vendor, self-approval); Route 1 removed; bulk approve / reject; own currency until CJI3; document links; Payment tables and Sanctioned by JDA → project → partner; paid in the month paid; Invoice Tracker v1.0 live (8 Dec); FOR3NSIQ dashboard evaluated by 9 reviewers; progress Phase 1a (worked out, gap, status, data date, weekly S-curve, concerns, actions, focus, JDAs compared); Phase 2 (Update from Excel, versions) | 11      |
| **7**  | 9 Dec         | Quality, then **Launch 3: everything**                               | Health check and reviews; Phase 1 and Phase 2 review fixes; 280 test cases; content redundancy (5 reviewers, 21 fixes); Tools menu; demo copy; Notes and Blockers; S-curve ranges; local built mode and autosave; tests as their own project; go-live release prepared on `launch`                                                                                                                                                                                                                                                                                      | 13      |

### 15.1 Velocity and size

- Version 2 code: about 30,000 lines of TypeScript (pages, rules, data), 12,300 lines of tests, 420 files.
- Release "Everything": 411 unit tests, 202 database tests, 20 browser tests.
- Version 1: 104 commits; version 2: 178 commits.

---

## 16. Release history and the complete timeline

### 16.1 Releases

| Release                            | Date                | Content                                                                                                           | How                                                                                   |
| ---------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Version 1 (internal)               | Oct 2026            | HTML Control Tower, Info pages, Invoice Tracker, Express server                                                   | `JDA-Control-Tower` repository                                                        |
| **Launch 1: public site**          | 24–27 Nov 2026      | Public landing and JDA pages, Edit public site, Excel per page                                                    | PR #1, #2 … #37 from `launch` into `main`; live on Vercel                             |
| **Launch 2: Invoice Tracker v1.0** | 8 Dec 2026          | Approvals, CJI3 payments, Invoice history, Payment tables, Sanctioned amounts, Projects & settings                | `launch` → `main` ("Invoice Tracker v1.0 push")                                       |
| **Launch 3: Everything**           | Prepared 9 Dec 2026 | Control Tower dashboard, progress tracker, Update from Excel, Tools menu, Invoice Tracker improvements since v1.0 | `launch` (commit "Going live: the whole app"); live when the owner merges into `main` |

### 16.2 Everything the owner did, in order

Taken from `docs/OWNER_LOG.md` and the git history. Quotes are the owner's words.

**7 Oct.** Version 1 repository started (initial commit).

**8 Oct.** Code structure refactored for readability.

**12 Oct.** Built the CJI3 register and Payment Tables from the owner's rules (three amounts: original currency, MYR,
taxed MYR; payment month from the invoice; only Paid counts as actual; row ID project-partner-YYMM). A five-role
review of the code; safety-net tests and a backup script first; fixes: saves through the server, an access list, real
passkeys, no more silent data loss, robustness and error handling. Platform direction set: move to Microsoft tooling
(SharePoint, Power Automate, AI Builder, Lists); Firebase stays.

**15 Oct.** Long briefs (Round 1 and Round 2) for the overhaul: one sign-in replacing passkeys; cost circle = paid ÷
sanctioned; the Master Page public only; all public editing in Edit public site; top-bar actions in one Tools menu.

**19 Oct.** Everything on the Master Pages may be public. How a CJI3 line is recognised as the same line again agreed.
The old passkey file deleted.

**22 Oct.** The Microsoft List view (pull, tick, generate the email to the Lead) replaces the approvals queue.

**26 Oct.** Sign-up by verified @petronas.com address (replaced on 19 Nov).

**27 Oct.** Approval steps decided: Pending → Approved (by hand) → Paid (only from CJI3); everyone may do everything;
no per-JDA access; CJI3 to the sen; Reject and Restore; Ask AI later. Permanent rule: every change tracked in
`TODO.md`. Future plan for a new stack written.

**28 Oct.** New stack: Next.js and TypeScript on Firebase (version 2 repository).

**14 Nov.** Version 2 steps built: skeleton, rules, schema, core screens, adapters, deploy config, hand-over guide,
List invoices and the approval email.

**15 Nov.** The public site lives in this app, never shows progress or invoices; pictures in Firebase; the old site's
content copied over.

**17 Nov.** "Do not mess with my flow": the previous system's look and flow back, for the whole Control Tower, rebuilt
from the old code; charts and key updates kept off the main progress page (reversed on 8 Dec: "build on to it"). Asked
for faster loading, then "just revert everything back".

**18 Nov.** Weekly uploads decided ("for now we won't pull directly from the List … uploaded weekly in Markdown").
Tested Microsoft sign-in with the PETRONAS account: blocked by the admin. Asked about SharePoint and Power Apps.
Asked for the List to be read directly (IT's app registration) and a Refresh button; Agreement & BRD per JDA; a CJI3
test file of 25 columns and 20 rows (found a bug, fixed); a demo account.

**19 Nov.** Asked for the owner log. Committed onto `weekly-files` without touching `old-ui`. CJI3 "automatch" on
upload and filters. Weekly files: Delete; the List cleared at the end of Sunday. "Be more polite and formal" for
senior management; side menu scrolling. Sign-in decided: email and password, accounts made by the owner; `add-user`.
"Open fast and snappy": `preview` and the warm-up. Public home restored to the previous site's look. CJI3 test files
as CSV.

**20 Nov.** Nightly run at 7 pm on a `nightly` branch. Four questions answered: the List has two amounts (before and
with tax); CJI3 holds only new payments; spend in the invoice's month; invoice numbers keep hyphens, dots, slashes,
ignore spaces. "Too ugly, fix it": steps and audit as a timeline. Paid (CJI3) column; Paid / Not paid yet / All tabs.
Public sidebar spacing fixed. Approval email: totals per currency, formal close. Rule: every field complete before
forwarding to the boss. Stage 3 dropped ("I like the current UI").

**23 Nov.** Resumed Friday's work (nightly run fixed). Payment table rebuilt to the owner's sheet (Phase not needed;
MVP = deliverable). Partners, not codes ("CA is Tridiagonal, CB is IBM … AFED and BF"). FOR3NSIQ as the model for
the public JDA pages (progress snapshot left out; FOR3NSIQ into JDA 3; built in stages). Local data emptied by a test
run (incident, section 22). "I want a direct copy": FOR3NSIQ's 8 project pages, the carousel, every item editable.
"Where is my stuff": JDA 3's text restored; FOR3NSIQ only adds to it.

**24 Nov.** "Use agents … make this usable": dead ends fixed, the landing page's menu on every page. Stage 3 (About
us, Key highlights). **Launch decided**: "launch by Friday on Vercel with Firebase … just the public viewing part";
`launch` branch; free plans (Hobby, Spark, Blob for pictures). Firebase project created; Vercel set up; live (a
"Loading…" fault fixed). Excel import per page with detailed instructions for Copilot. Two editors at once: safe. The
editor: + and ×, one Save. JDA 3's content exported as a template. Excel per tab. JDA 2's workbook imported live; a
file refused because of a sensitivity label (explained).

**25 Nov.** JDA 2 reported issues fixed (menu, spacing). Landing: Partnership model, value matrix. Hide switches;
"Enlarge" on pictures; side-by-side blocks option. Animations made consistent. "Projects under way" count fixed.
JDA 2's workbook reshaped; org chart, journey, separate timelines; logos and photos through the editor.

**26 Nov.** Many public-site rounds: JDA 2 Architecture shelved; org charts in JDA 3's design; top bar order; "Existing
JDAs" → "Joint Development Agreement"; compact timelines; Key highlights from Excel like JDA 3's; roadmap diamonds;
"In progress" / "Awaiting sanction"; the new structure ("NEW STRUCT GO"); High-Level Roadmap; rule: page changes apply
to all JDAs except JDA 3; reverts on JDA 3; two reviewer agents (stakeholder and system) made and run; "start pushing
to site": live; from now on the owner merges; "flag it as planned future phase" corrected; workbook to match JDA 1 and
2; Copilot prompt; add block / section; roadmap markers per part; Read more back; bars end on their last marker; CI
format failure fixed (format check before every push).

**27 Nov.** Roadmap as project rows with MVP nodes; beads on the line; months start at their line; title and link
under the banner; Partnership Model 2 × 2; picture beside Project Overview only when uploaded; See the project
removed; contrast fixes; User Testimonials for GEB and AI.SEEK.

**1 Dec.** Public site on hold ("we already showed it to our stakeholders"). Invoice Tracker worked through on the
working file; "push everything in the invoice tracker, no stuff about project progress".

**7 Dec.** "Cc is optional and do both: I want it automatch and all existing invoices wiped and 2 files for list and
CJI3". "Have you followed every single one of my orders … recheck everything": four gaps found and fixed. Rules
answered: CJI3 includes tax; edited approved invoices re-approved; part payments count; vendor must match;
self-approval allowed.

**8 Dec.** "Why is every invoice in the list incomplete" → Project and Invoice Date added to the List. Route 1
removed. Ready / Incomplete with Verify (the unrequested "Add to the tracker" button removed). Bulk approve / reject,
own currency, link column. Error on an invoice page fixed; Payment tables and Sanctioned by JDA → project → partner;
paid in the month paid. **Invoice Tracker pushed to `launch` (v1.0), merged live.** FOR3NSIQ dashboard evaluated by
nine reviewers; answers on the progress tracker (form and upload, no approval, weekly, Teams, KIV thresholds, the boss
sees everything, one template, cost beside progress, no exports outside, build on the progress page). "Do it": Phase
1a. "Just do Phase 2": Update from Excel.

**9 Dec.** gstack review tools installed; health check; quick review of Phase 2, then "review Phase 1": three wrong
figures fixed; Phase 2 fixes (stale workbooks, percent cells, renames, faster versions, completion dates). "Make test
cases as many as you can … positive and negative": 280 added. Content redundancy (five reviewers): 21 fixes, design
kept. Tools menu rebuilt (five actions). Demo copy (and the data incident it caused, section 22). Notes and Blockers
split. How the progress bar works explained; S-curve ranges built. Options for loading past progress: bulk upload and
a History sheet chosen (paused). The local app made robust: built mode and autosave. **"Prep for push, we're going
live"**: scope "Everything", clean slate, no demo data; release merged and tested on `launch`. This document.

---

## 17. Verification and validation: test strategy

### 17.1 Levels

| Level                            | Tool                                                       | What it proves                                                                                                                                             | Count (release)     |
| -------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| **Unit**                         | Vitest (`npm test`)                                        | Pure rules: money, register, approval moves, CJI3 reading and matching, sheets, progress figures, S-curve, workbook reading                                | 411 tests, 32 files |
| **Integration (database)**       | Vitest on the Firebase emulators (`npm run test:emulator`) | Every save path: validation, transactions, audit lines, limits, concurrency, versions, drafts                                                              | 202 tests, 14 files |
| **System (browser, end to end)** | Playwright on a production build (`npm run test:e2e`)      | Real flows in a browser: sign-in, every page, invoice to Paid, List to email, progress kept, workbook publish and restore, Tools menu, public site, editor | 20 tests            |
| **Static checks**                | TypeScript, ESLint, Prettier (`npm run check`)             | Types, code rules, formatting                                                                                                                              | 0 errors            |
| **Acceptance**                   | The owner, in the browser, with test files                 | That it does what was asked                                                                                                                                | Each sprint         |

### 17.2 Principles

- **Test before push:** all checks and all three levels pass, and screenshots are looked at, before anything is
  pushed to `launch` (standing rule).
- **A failing test first for every bug** (red-green): the Phase 1 and Phase 2 review fixes each have a test that
  failed on the old code.
- **Positive and negative cases** for every input: what must work and what must be refused, with the message, and
  that nothing is saved on refusal.
- **Isolation:** tests run on their own emulator ports and their own project name (`demo-test`), never against the
  owner's data (rules added after the incidents in section 22).
- **Test data:** invented files only (`samples/owner-test/`, `samples/progress-workbook/`, `samples/tests/`); never
  uploaded to the live site.

### 17.3 Test environment

Codespace (Linux, 8 GB), Node 24, Firebase emulators (Firestore, Auth, Storage) on separate ports
(`.firebase-alt.json`), Chromium through Playwright, a production build in `.next-check`.

---

## 18. Test cases

The full catalogue of the 280 positive and negative cases added on 9 December is in `docs/TEST_CASES.md` (IDs
PRG-P/N, PRG-UP/UN, INV-P/N, INV-UP/UN, SYS-P/N). Summary:

| Area                   | Positive          | Negative | Examples                                                                                                                    |
| ---------------------- | ----------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| Progress tracker       | 56                | 87       | PRG-P03 progress from tasks; PRG-N02 19 ways a project can be invalid; PRG-UN07 25 workbook mistakes named by sheet and row |
| Invoice tracker        | 41                | 86       | INV-P13 paid by CJI3; INV-N01 21 ways an invoice can be invalid; INV-N16 one sen off waits                                  |
| Sign-in and every page | 4 (+1 Tools menu) | 6        | SYS-N01 every private page refused signed out; SYS-P05 Tools menu per page                                                  |

Key end-to-end scenarios (browser):

| ID    | Scenario                     | Steps (abridged)                                                                                        | Expected                                                           |
| ----- | ---------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| E2E-1 | Invoice to Paid              | Add projects and an invoice; approve; upload CJI3                                                       | Paid, counted in the Payment table                                 |
| E2E-2 | List to approval email       | Upload the List; complete an incomplete invoice; Verify; write the email                                | Ready list correct; email with totals and formal close             |
| E2E-3 | Progress kept                | Add projects, data date, concern, action, focus, tasks; finish a task                                   | Figures worked out; Control Tower shows them; overdue link filters |
| E2E-4 | Workbook publish and restore | Download blank, fill, upload, preview, publish; a broken workbook stopped; an old copy flagged; restore | Each as specified                                                  |
| E2E-5 | Access                       | Signed out / wrong password / every page / downloads / not-found pages                                  | As SYS-P/N                                                         |
| E2E-6 | Error log                    | A broken record opens                                                                                   | "Something went wrong" with a reference; the error log has it      |
| E2E-7 | Public site and editor       | Public pages open signed out; edits in Edit public site appear                                          | As specified                                                       |

Sample test-case record (format used throughout):

| Field         | Value                                                                                   |
| ------------- | --------------------------------------------------------------------------------------- |
| ID            | INV-N09 (variant "a person marking it Paid")                                            |
| Requirement   | APR-1, BR-1                                                                             |
| Preconditions | An approved invoice                                                                     |
| Steps         | Move the invoice to "paid" by hand                                                      |
| Expected      | Refused: "An invoice that is Approved cannot be moved to Paid by hand." Nothing changes |
| Result        | Pass (9 Dec 2026)                                                                       |

---

## 19. Requirements traceability matrix

| Requirement    | Implemented in                                               | Verified by                                       |
| -------------- | ------------------------------------------------------------ | ------------------------------------------------- |
| AUTH-1, AUTH-3 | `src/app/login`, `src/lib/auth`                              | SYS-N03, SYS-N04                                  |
| AUTH-2         | `requireUser`, `src/proxy.ts`, every route                   | SYS-N01, SYS-N02, SYS-P04                         |
| PUB-1, PUB-2   | `src/app/public`                                             | SYS-P03, SYS-N06, public-site e2e                 |
| EDIT-1–5       | `src/app/(app)/site`, `src/lib/site`                         | site-editor e2e and database tests                |
| CT-1–5         | `src/app/(app)/page.tsx`                                     | SYS-P01, progress e2e (Control Tower step)        |
| PRG-2, PRG-5   | `rules.ts` `projectFigures`, `jdaFigures`                    | PRG-UP06/07, PRG-P03/P04, Phase 1 review tests    |
| PRG-3, PRG-4   | `rules.ts` `plannedPct`, `statusOf`                          | PRG-UP01/02/03                                    |
| PRG-6, PRG-7   | `data/progress.ts` `change`, `setDataDate`                   | PRG-N08, weekly-record tests                      |
| PRG-8          | `rules.ts` `curveRanges`, `curveView`; `scurve.tsx`          | PRG-UP18/19/20, S-curve e2e step                  |
| PRG-9          | `rules.ts` Task; task page                                   | PRG-P07, PRG-P17, PRG-UP17                        |
| PRG-10         | `data/progress.ts` concerns, actions, focus                  | PRG-P10, PRG-P11, PRG-N10, PRG-N11                |
| PRG-11         | Overall and Weekly pages, `tasks-table.tsx`                  | progress e2e (overdue link step)                  |
| XLS-1–6        | `template.ts`, upload page, `publishDraft`, `restoreVersion` | template tests, PRG-UN05–11, workbook e2e         |
| XLS-7          | `template.ts` `fingerprint`, `findProject`; `workbooks.ts`   | review-fix unit tests, stale-workbook e2e step    |
| LIST-1–7       | `data/list.ts`, `finance/list.ts`, `finance/email.ts`        | list database tests, list-email unit tests, E2E-2 |
| INV-1–5        | `data/records.ts`, `finance/core.ts`                         | INV-P01–P08, INV-N01–N08, INV-N12                 |
| APR-1–5        | `finance/workflow.ts`, `data/stages.ts`                      | INV-P09–P12, INV-N09–N11, INV-UN07                |
| CJI3-1–6       | `data/cji3.ts`, `data/payments.ts`, `finance/cji3.ts`        | INV-P13/14, INV-N15–N20, payments database tests  |
| PAY-1–3, SAN-1 | `finance/core.ts` `paymentTable`, `data/payment-table.ts`    | INV-P17, INV-N21, money tests                     |
| AUD-1–3        | `data/audit.ts`, `errors`                                    | PRG-P13, error-log e2e                            |
| TOOL-1         | `components/ct/frame.tsx` Tools; export routes               | SYS-P05, SYS-P02                                  |
| NFR-SEC-1      | `firebase/firestore.rules`                                   | database tests (server only)                      |
| NFR-INT-1      | transactions in `data/*`                                     | PRG-P14, INV duplicate-at-once test               |
| NFR-INT-3      | `MAX_BYTES` check                                            | PRG-N13                                           |

---

## 20. Quality assurance: reviews and audits

| Date   | Review                                                                         | By                                                                                                             | Outcome                                                                    |
| ------ | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 12 Oct | Five-role code review of version 1                                             | Reviewer agents                                                                                                | Silent data loss, passkeys in files, weak errors: fixed                    |
| Oct    | Overhaul review by four agents (developer, designer, team leader, team member) | Agents                                                                                                         | Checklist `OVERHAUL_CHECKLIST.md`                                          |
| 24 Nov | Launch review; usability walk of the public site                               | Agents                                                                                                         | Dead ends fixed; findings fixed and tested                                 |
| 26 Nov | Stakeholder reviewer and system reviewer                                       | Agents made at the owner's request                                                                             | Owner picked items; done                                                   |
| 8 Dec  | FOR3NSIQ dashboard: what to use for all JDAs                                   | Nine reviewers (boss view, updaters, design, architecture, calculations, security, scope, upkeep, feature map) | Proposal; owner's answers → Phase 1a and 2                                 |
| 9 Dec  | `/health` (gstack): types, lint, tests, code read-through                      | gstack + Claude                                                                                                | Clean; six findings (2 fixed with Phase 2 fixes)                           |
| 9 Dec  | Quick CEO / design / engineering review of Phase 2, then Phase 1               | gstack checklists                                                                                              | 3 wrong figures (Phase 1), 5 workbook problems (Phase 2): fixed with tests |
| 9 Dec  | 280 test cases                                                                 | Claude                                                                                                         | 2 unclear messages fixed                                                   |
| 9 Dec  | Content redundancy, five perspectives (map, boss, updater, wording, money)     | Five agents                                                                                                    | 21 fixes, two real faults                                                  |

---

## 21. Risk register

| ID  | Risk                                                      | Likelihood | Impact | Response                                                           | Status         |
| --- | --------------------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------ | -------------- |
| R1  | Real finance data handled by code only an AI has read     | M          | H      | A human developer's review before real finance data                | Open           |
| R2  | Free-tier limits (Spark reads, Vercel 4.5 MB)             | M          | M      | 4 MB cap; watch Firebase usage; budget request in `FUTURE_PLAN.md` | Monitored      |
| R3  | Microsoft integration blocked (sign-in, List, Teams)      | H          | M      | Adapters with "now" versions (file uploads, outbox)                | Accepted       |
| R4  | One progress document per JDA reaches 1 MiB               | L          | H      | Refused above 900 KB; move tasks to their own collection when near | Monitored      |
| R5  | Test or demo runs touching the owner's data               | Was H      | H      | Separate ports and project names (`demo-test`, `demo-showcase`)    | Mitigated      |
| R6  | Template unproven on a real JDA 3 workbook                | M          | M      | Ask for one; template versioned                                    | Open           |
| R7  | Live database holding test invoices at go-live            | M          | M      | Clean-slate check in `docs/LAUNCH.md`                              | Owner to check |
| R8  | Dependency advisories (`npm audit`); ExcelJS unmaintained | M          | M      | Review advisories; replace ExcelJS                                 | Open           |
| R9  | Codespace stops the local app (memory)                    | H          | L      | Built mode, autosave every 5 minutes                               | Mitigated      |
| R10 | Thresholds and weights undecided                          | M          | L      | Defaults, adjustable later (Phase 1b)                              | Open           |

---

## 22. Incidents and post-incident reviews

### INC-1 (23 Nov): the owner's local data emptied by a test run

- **What happened:** browser tests meant for separate emulators ran against the owner's running ones and emptied
  them; the owner's own account and hand-typed data were lost.
- **Cause:** the tests had the usual emulator ports written in.
- **Fix:** tests take their emulator addresses from the run; separate ports (`.firebase-alt.json`).
- **Lesson:** never run destructive tests where real or owner data could be.

### INC-2 (9 Dec): the working copy's data overwritten by the demo copy

- **What happened:** the demo copy ran under the same Firebase project name (`demo-jda`) as the owner's working copy.
  When the working copy stopped, its save-on-exit took the demo copy's data. The owner's test invoices and sign-in
  account were overwritten.
- **Cause:** the Firebase tools find a running emulator set by project name.
- **Recovery:** the invoices restored from a backup taken at 07:09 that day; the account had to be added again.
- **Fix:** the demo copy is `demo-showcase`; later the tests became `demo-test` for the same reason.
- **Lesson:** every extra emulator set gets its own project name; copy data aside before replacing it.

### INC-3 (9 Dec): the local app stopped from outside, repeatedly

- **What happened:** the owner's local app (dev server) was stopped every few minutes; each stop broke its save, so
  data went back to the morning.
- **Cause (likely):** memory pressure in an 8 GB Codespace.
- **Fix:** built mode (`npm run local`, about 200 MB instead of a compiling dev server) and a save every 5 minutes that
  never replaces a good save with a much smaller one.

### INC-4 (24 Nov): live site showed "Loading…"

- **Cause:** a Firebase package fault on Vercel. **Fix:** corrected the same day; the site went live.

### INC-5 (26 Nov): CI failure on formatting

- **Cause:** a document not formatted. **Fix:** the full format check now runs before every push.

---

## 23. Change control and decision log

### 23.1 How change was controlled

Requests come from the owner; each is logged with the date and words (`docs/OWNER_LOG.md`), built on the working
branch, tested, recorded in `TODO.md`, and released through `launch` → `main` by the owner. A request that would
overturn an earlier decision is checked with the owner first; settled decisions are not reopened.

### 23.2 Decisions reversed or corrected

| Date            | Change                                                                                   | Why                                                              |
| --------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 26 Oct → 19 Nov | Verified @petronas.com sign-up → accounts created by the owner                           | The owner controls who has an account; Microsoft sign-in blocked |
| 17 Nov → 8 Dec  | Charts and key updates off the main progress page → "build on to it"                     | The progress tracker redesign                                    |
| 23 Nov          | JDA 3's text had been replaced by FOR3NSIQ's (team error) → restored; FOR3NSIQ only adds | "Clone his and integrate it into mine, not rewrite mine"         |
| 26 Nov          | "Flag it as planned future phase" misread → "Awaiting sanction", MVPs completed count    | Owner clarified                                                  |
| 26 Nov          | Business outcome taken as the Winning aspiration (team error) → corrected                | Owner showed the struck-out section                              |
| 7 Dec → 8 Dec   | "Add to the tracker" button (added without being asked) → removed; Ready / Incomplete    | "Since when did I ask for add to the tracker button"             |
| 8 Dec           | Route 1 removed                                                                          | "We not using that any more"                                     |
| 1 Dec → 9 Dec   | Progress kept off the live site → everything goes live                                   | Progress tracker reviewed and tested                             |

### 23.3 Decisions still open (KIV)

Status thresholds; how a JDA combines projects (weights) and partner shares; Teams channel; the real JDA 3 workbook;
IT's app registration.

---

## 24. Product backlog: what is still open

| ID  | Item                                                                                                      | Owner of the next step |
| --- | --------------------------------------------------------------------------------------------------------- | ---------------------- |
| B1  | Merge `launch` into `main` (Launch 3) and run the checks in `docs/LAUNCH.md`                              | Owner                  |
| B2  | Clean-slate check of the live database (test invoices from v1.0)                                          | Owner                  |
| B3  | Bulk workbook upload and the History sheet (paused, half built)                                           | Team                   |
| B4  | Phase 1b: each JDA's real projects, partners and planned dates; admin settings for thresholds and weights | Owner, then team       |
| B5  | Check the template against a real JDA 3 workbook                                                          | Owner (workbook)       |
| B6  | Phase 3: Teams reminders; SharePoint as the source                                                        | IT, then team          |
| B7  | IT: app registration to read the List; Outlook sending                                                    | IT                     |
| B8  | A human developer's review before real finance data                                                       | Owner                  |
| B9  | Restore a single project (not the whole JDA); Sanctioned amounts export                                   | Team                   |
| B10 | Review `npm audit`; replace ExcelJS; Firestore backups and error alerts                                   | Team                   |
| B11 | Owner content on the public site (testimonials, statuses, header names)                                   | Owner                  |
| B12 | Tell the JDA 3 team their dashboard's database may be open                                                | Owner                  |

---

## 25. Lessons learned

1. **Record decisions in the owner's words, with dates.** The owner log settled many "did I ask for that?" questions
   at once (e.g. the "Add to the tracker" button).
2. **Ask when a choice is the owner's; recommend when it is not.** Multiple-choice questions with a recommended option
   moved decisions fast.
3. **Test where it cannot hurt.** Two of the three data incidents came from sharing ports or project names with the
   owner's data. Isolation is part of the design, not an afterthought.
4. **Reviews from several perspectives find different things.** The boss, the updater, the accountant and the
   wording reviewer each found faults the others missed.
5. **A failing test first.** Every review fix that began with a failing test stayed fixed; one fix (the S-curve's
   planned line) broke something else and the screenshot caught it.
6. **Copy, then integrate.** Merging the release file by file, with the launch's own settings kept, avoided breaking
   the live public site.
7. **Keep the design, change the content.** The owner liked the look; the redundancy review changed words and links
   only.
8. **Free tiers shape the design:** upload limits, read limits and document size limits were designed in, not found
   in production.

---

## 26. Appendix: commands, branches, environments

| Command                              | What it does                                                                      |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| `npm run local`                      | The owner's local app: emulators, seed, autosave, built app on port 3000, warm-up |
| `npm run dev:all`                    | The same with the live-reloading dev server                                       |
| `npm run demo`                       | The demo copy with sample data on port 3001 (its own database, `demo-showcase`)   |
| `npm run add-user -- email password` | Add an account to the local emulators                                             |
| `npm run check`                      | Lint, types, format, unit tests                                                   |
| `npm run test:emulator`              | Database tests (`demo-test`)                                                      |
| `npm run test:e2e`                   | Browser tests on a production build (`demo-test`)                                 |
| `npm run wipe-invoices`              | Empty the local test database of invoices (refuses real projects)                 |

| Document                                                 | Purpose                                        |
| -------------------------------------------------------- | ---------------------------------------------- |
| `docs/OWNER_LOG.md`                                      | Every owner decision, dated                    |
| `TODO.md`                                                | Backlog and change log                         |
| `docs/LAUNCH.md`                                         | Going live: settings, checks, clean slate      |
| `docs/DEPLOY.md`, `docs/HANDOVER.md`                     | Deployment and hand-over for future developers |
| `docs/EXCEL_TEMPLATE.md`, `docs/COPILOT_PROMPT_JDA12.md` | The public-site workbook and how to fill it    |
| `docs/TEST_CASES.md`                                     | The 280 positive and negative test cases       |
| `REQUIREMENTS_ENGINEERING.md`                            | This document                                  |
