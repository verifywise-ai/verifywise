# Demo runbook: a day in the life of an AI governance lead

**Format:** 30-45 min live demo · **Persona:** Selin, AI Governance Lead at a multinational bank (EU + US + Canada) · **Arc:** Morning grind → afternoon special request → evening strategy

**The one rule:** every segment ends with the counterfactual, stated in time. "That was 15 minutes. Before VerifyWise it was a spreadsheet, four email threads, and two days." Say it at the end of every act, not once at the end.

**The thread:** one storyline runs through all three acts. The intake Selin triages in the morning shows up inside the afternoon's customer report and again in the evening's portfolio view. One system, not a module tour.

---

## Timing

| Segment | Minutes | Running total |
|---|---|---|
| Intro + persona setup | 3 | 3 |
| Act 1 — Morning grind | 10 | 13 |
| Act 2a — Customer NIST AI RMF request | 12 | 25 |
| Act 2b — Vendor scare flash | 3 | 28 |
| Act 3 — Evening strategy | 9 | 37 |
| Wrap + job-upgrade close | 2 | 39 |
| Q&A buffer | 5-6 | ~45 |

---

## Intro (3 min)

Set the frame before touching the product:

> "This is Selin. She leads AI governance at a bank operating in the EU, the US, and Canada. Dozens of AI systems in production, and now a wave of GenAI requests from every business unit. Regulators on three continents. I'm going to show you one ordinary day — morning, afternoon, evening — and what her day looks like because she has one system instead of forty spreadsheets."

---

## Act 1 — Morning: the daily grind (10 min · theme: time efficiency)

Story: coffee, open VerifyWise, and in 20 minutes she knows everything that happened to her AI estate overnight.

### Beat 1 — Dashboard (2 min)
- **Screen:** main dashboard (`IntegratedDashboard`): governance score, risk donut, portfolio exposure, trend chart.
- **Talk track:** "This view *is* the status meeting she no longer runs. Use cases by risk level, open risks, compliance progress — current state and trend."

### Beat 2 — Notifications + tasks (2 min)
- **Screen:** notification bell → Tasks page, "My tasks only" toggle, due-date column.
- **Talk track:** "What needs *her* today. Two approvals waiting, one deadline this week — and this task was filed by the Singapore team while she slept. Multinational means the estate changes overnight, every night."

### Beat 3 — Triage a new intake (4 min) — **the thread starts here**
- **Screen:** Use Cases → a newly submitted use case: *"GenAI marketing content assistant"* from the marketing team. Open it, assign an owner, then open **Risk analysis** from the use-case settings and run the EU AI Act classification questionnaire.
- **Talk track:** "Marketing wants a GenAI tool. Selin doesn't say no — she runs the classification. Limited-risk, transparency obligations apply, here's your checklist. Five minutes, documented, auditable."
- ⚠️ Classification runs from use-case settings *after* creation, not inside the creation wizard. Script it as "triage then classify," never "classify during intake."

### Beat 4 — Risk register sweep (2 min)
- **Screen:** Risk Management → filter to recently changed. One new risk from a business unit, one overdue mitigation → nudge the owner from inside the tool.
- **Talk track:** "She's not hunting for what changed. The register tells her. The overdue mitigation gets a nudge, not a meeting."

### Act 1 counterfactual
> "Twenty minutes, coffee still warm. This used to be two hours across Excel, Outlook, and asking people — and things still got missed."

---

## Act 2a — Afternoon: the customer NIST AI RMF request (12 min · the centerpiece)

### The setup (1 min)
Pre-stage a realistic email and read it on screen:

> *From: Enterprise Sales. "Team — [BigCo] procurement is in final vendor review. They need our risk profile against NIST AI RMF before Thursday's committee. Can we turn this around?"*

**Talk track:** "Every one of you has received this email. It arrives with a deadline and it lands on Selin. The old answer was 'give us three weeks.' Watch the new answer."

### The response (9 min)
1. **NIST AI RMF framework view** (3 min): Govern / Map / Measure / Manage functions → categories → subcategories, each with evidence attached. "This isn't a document she writes for the customer — it's the live state of the program. The mapping already exists because it's how she works every day."
2. **Coverage view** (2 min): framework dashboard status breakdown — what's done, in progress, and where evidence is thin. "She sees the two thin spots before the customer does. One she fixes now — drag in an existing evidence file. The other gets a task with an owner." *(Tie the thread: the morning's GenAI intake is already in this inventory — the report covers it automatically.)*
3. **Generate the report** (2 min): Reporting → generate report → pick scope. "One click. The report reflects today's state, not the state of the last time someone updated a slide deck."
4. **Share it** (2 min): create a share link, send to the customer. "No 40MB attachment, no stale PDF. Procurement gets a link, Thursday's committee gets its answer."

### Act 2a counterfactual
> "The email arrived at 1pm. The answer went out at 3. The old version of this story was three weeks, five teams, and a sales deal stalled on compliance. That's not a time saving — that's revenue."

---

## Act 2b — The vendor scare flash (3 min)

### The setup (30 sec)
> *Slack from the CISO: "Our LLM provider just disclosed a security incident. What's our exposure? Need it for the 4pm call."*

### The response (2 min)
- **Screen:** Model Inventory → filter/search by that provider → every model and its linked use cases, owners, risk levels. Then Vendors page → the vendor's assessment status on record.
- **Talk track:** "'What's our exposure' is a filter, not a fire drill. Four systems, three owners, one high-risk. She's in the 4pm call with a list, not a promise to find out."
- ⚠️ There is no vendor *detail* drill-down page — the flow is inventory filtering plus the vendors list. Script it exactly that way.

### Act 2b counterfactual
> "Two minutes. The old version was an all-hands email and a weekend."

---

## Act 3 — Evening: strategy and the job upgrade (9 min)

**The pivot, said out loud:**
> "Everything you saw this morning used to be Selin's entire job. Now it's her morning. Here's what she does with the hours she got back."

### Beat 1 — Portfolio view (3 min)
- **Screen:** dashboard trend chart + portfolio exposure. "Risk posture over time, not a snapshot. And concentration: a big share of our high-risk use cases sit on one provider. That's a board conversation — and *she* found it, not an auditor."

### Beat 2 — The regulatory horizon (3 min)
- **Talk track anchor (no product needed if on develop):** "EU AI Act high-risk obligations apply August 2, 2026 — days away. Several of Selin's use cases are classified Annex III high-risk. Because classification happened at intake, she already knows exactly which systems are in scope and what evidence exists for each." Show the high-risk-filtered use case list + framework coverage as the proof.
- If on the Regulations Tracker build: show the horizon/deadlines view here instead.

### Beat 3 — The certification play (3 min)
- **Screen:** ISO 42001 framework coverage view.
- **Talk track:** "Act 2 was defense — answering a questionnaire. This is offense. She's building the case to leadership for ISO 42001 certification as a *sales asset*: the coverage view shows the gap is small because the evidence already exists. Governance stops being a cost center and starts winning deals."

---

## Wrap — the job-upgrade close (2 min)

> "Count what you saw. The morning grind: two hours to twenty minutes. The customer questionnaire: three weeks to two hours. The exposure fire drill: a weekend to two minutes. But the real change isn't the hours — it's what Selin's job *is*. A year ago she was the spreadsheet janitor chasing signatures. Today she closed a deal blocker before 3pm and spent her evening telling the board which AI bets are governable. Same person. Different job. That's what the software buys."

---

## Pre-demo checklist

**Build decision (do this first):**
- [ ] Decide the checkout: `develop`, or a build including `feat/regulations-tracker` (enables the Act 3 Beat 2 horizon view). The Regulatory Radar page on develop is a stub — never open it live.

**Seed the tenant (stale data kills the "daily life" illusion):**
- [ ] Fresh notifications dated overnight/this morning (incl. one from a non-EU timezone team)
- [ ] One pending use-case intake: "GenAI marketing content assistant" (unclassified, unassigned)
- [ ] 2 pending approvals, 1 task due this week, 1 overdue mitigation with a named owner
- [ ] NIST AI RMF framework populated: most subcategories evidenced, exactly two deliberately thin (one fixable live with an existing evidence file, one to convert to a task)
- [ ] ISO 42001 partially populated (for the Act 3 certification play)
- [ ] Model Inventory: 6-10 models across 2-3 providers; one provider linked to ~4 use cases incl. one high-risk (for the vendor flash)
- [ ] At least 2 use cases classified high-risk / Annex III for the Aug-2026 hook
- [ ] Enough history for the dashboard trend chart to show movement

**Stage the artifacts:**
- [ ] The sales email (Act 2a) ready in a mail client or slide
- [ ] The CISO Slack message (Act 2b) ready to show
- [ ] Pre-create one share link as backup in case live creation hiccups

**Rehearsal verifications (features confirmed to exist; exact wording of these three needs a dry run):**
- [ ] Report generation: confirm output format (PDF/DOCX) and which report type ("Organization report" vs "Use case report") best fits the NIST story — don't name a file format on stage until checked
- [ ] Share link: confirm exactly which entity types are shareable and what the external view shows
- [ ] AI Trust Index: only include if the Browse view demos well in rehearsal; the evening works without it

**Known truthful-copy constraints (do not claim on stage):**
- No EU AI Act classification *inside* the creation wizard — it's a risk-analysis questionnaire from use-case settings
- No vendor detail drill-down page — exposure = inventory filter + vendors list
- No regulations tracker on develop builds

---

## Fallback plan

If anything breaks live: every act's counterfactual line works over a screenshot. Keep full-screen captures of the dashboard, the NIST view, the coverage breakdown, and the filtered model inventory in a backup deck, in demo order.
