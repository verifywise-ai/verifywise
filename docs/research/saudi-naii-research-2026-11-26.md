# Saudi National AI Index (NAII) research, 2026-11-26

## Source
- SDAIA, "National AI Index (NAII)", document SDAIA-P123, version 1, May 2025, classification Public.
- English: https://sdaia.gov.sa/en/SDAIA/about/Files/NAII.pdf (22 pages)
- Arabic: https://sdaia.gov.sa/ar/SDAIA/about/Files/NAII.pdf (21 pages)
- Launched July 2025, first assessment cycle with 30 government entities (SDAIA news 2025-07-22; SDAIA State of AI report).
- Not the Saudi PDPL (framework 18). NAII is a maturity index for government entities; PDPL is a data protection law. NAII's Privacy and security domain refers to the PDPL.

## Structure (verified 1:1 in both editions)
3 pillars, 7 sub-pillars, 23 domains:
- Directions / Strategy: Planning and performance, Initiatives, Budget
- Directions / Governance: Frameworks and policies, Regulatory enablement, Reliability and safety, Regulatory compliance
- Enablers / Data: Availability and accessibility, Quality and integration, Reliability
- Enablers / Infrastructure: Technical standards, Availability and monitoring, Operational resilience
- Enablers / Human capabilities: Headcount and diversity, Professional development, Academic collaboration, Job stability
- Outputs / Applications: Development and deployment, Privacy and security, Operation and management
- Outputs / Impact: Operational efficiency, Employee productivity, Service quality and improvement

The English figure 2 text extraction drops "Privacy and security" and Data "Reliability" and repeats "Operational efficiency"; the body text of both editions lists all 23.

## Adoption levels
0 Absence of capabilities 0-4.9%, 1 Establishing 5-24.9%, 2 Activated 25-49.9%, 3 Managed 50-79.9%, 4 Excellence 80-94.9%, 5 Pioneer 95-100%. Score = weighted aggregate of domain results; weights not published.

## Not public
- The questionnaire: a consultancy (kaizen.sa) reports 26 questions and 480+ evidence indicators. SDAIA shares them with participating entities only.
- Domain weights.

## Source quirks
- "Employee productivity" text (both languages) describes beneficiary behaviour analysis and service personalization; "Operational efficiency" text includes the jobs and productivity targets.
- Stated targets: downtime under 30 minutes a year; AI supports at least 25% of jobs; productivity gains above 15%; time-related KPIs improve above 20%; AI powers over 25% of services; response time, satisfaction and personalization improve above 20%.
- Referenced SDAIA instruments: Generative AI Guidelines, Deepfake Guidelines, PDPL, National Occupational Standard Framework for Data and AI.

## Decisions (user, 2026-11-26)
- Organization-wide, name "Saudi National AI Index (NAII)", id 30 (29 is EU AI Act (organization)).
- Two levels: 7 sub-pillars titled "<pillar>: <sub-pillar>", 23 domains.
- Maturity levels explained only (description + user guide), not calculated.
- No extra assessment-cycle group; strict 1:1 with SDAIA's 23 domains.
- Questions and evidence examples are VerifyWise guidance, labelled as such.

Implementation: branch `feature/saudi-naii-framework`, worktree `~/verifywise-naii`.
