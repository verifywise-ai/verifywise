# EU AI Act gap analysis: VerifyWise vs SCF

> Generated 2026-04-16. Sources: VW compliance tracker structures (`Servers/structures/EU-AI-Act/compliance-tracker/`), SCF 2026.1 crosswalks (`scf-crosswalks.json`, framework key `emea-eu-ai-act-2024`).

## Methodology

**VerifyWise (VW)** organizes EU AI Act compliance into 13 control categories, each containing multiple controls (174 total). Categories map to specific articles by topic name alignment. **SCF** maps 279 sub-article references across 47 unique articles to its domain-agnostic control framework. This analysis compares article-level coverage.

## Coverage comparison table

| Article | Topic | VW | SCF | Gap |
|---------|-------|:---:|:---:|:---:|
| **Art 3** | Definitions | NO | YES (1 ref) | SCF only |
| **Art 4** | AI literacy | YES (Cat 1, 7 controls) | YES (1 ref) | -- |
| **Art 5** | Prohibited AI practices | NO | YES (10 refs, 9 SCF controls) | **SCF only** |
| **Art 6** | Classification rules for high-risk AI | NO | YES (3 refs) | **SCF only** |
| **Art 7** | Amendments to Annex III | NO | NO | Neither |
| **Art 8** | Compliance of high-risk AI systems | NO | YES (2 refs, 3 SCF controls) | **SCF only** |
| **Art 9** | Risk management system | NO | YES (15 refs, 20 SCF controls) | **SCF only** |
| **Art 10** | Data and data governance | NO | YES (20 refs, 13 SCF controls) | **SCF only** |
| **Art 11** | Technical documentation | NO | YES (2 refs, 6 SCF controls) | **SCF only** |
| **Art 12** | Record-keeping / logging | NO | YES (9 refs, 5 SCF controls) | **SCF only** |
| **Art 13** | Transparency and provision of info to deployers | YES (Cat 2, 15 controls) | YES (14 refs, 5 SCF controls) | -- |
| **Art 14** | Human oversight | YES (Cat 3, 10 controls) | YES (12 refs, 14 SCF controls) | -- |
| **Art 15** | Accuracy, robustness, cybersecurity | NO | YES (4 refs) | **SCF only** |
| **Art 16** | Obligations of providers of high-risk AI | NO | YES (10 refs, 11 SCF controls) | **SCF only** |
| **Art 17** | Quality management system | NO | YES (15 refs, 30 SCF controls) | **SCF only** |
| **Art 18** | Documentation keeping | NO | YES (7 refs) | **SCF only** |
| **Art 19** | Conformity assessment | NO | YES (2 refs) | **SCF only** |
| **Art 20** | Corrective actions and duty of info | YES (Cat 4, 10 controls) | YES (2 refs, 4 SCF controls) | -- |
| **Art 21** | Cooperation with competent authorities | NO | YES (3 refs) | **SCF only** |
| **Art 22** | Authorized representatives | NO | YES (7 refs) | **SCF only** |
| **Art 23** | Obligations of importers | NO | YES (11 refs) | **SCF only** |
| **Art 24** | Obligations of distributors | NO | YES (6 refs) | **SCF only** |
| **Art 25** | Responsibilities along the AI value chain | YES (Cat 5, 18 controls) | YES (6 refs) | -- |
| **Art 26** | Obligations of deployers | YES (Cat 6, 25 controls) | YES (9 refs, 9 SCF controls) | -- |
| **Art 27** | Fundamental rights impact assessment | YES (Cat 7, 21 controls) | YES (10 refs, 3 SCF controls) | -- |
| **Art 28-39** | Notified bodies, standards | NO | NO | Neither |
| **Art 40** | Harmonised standards | NO | YES (1 ref) | SCF only |
| **Art 41** | Common specifications | NO | YES (1 ref) | SCF only |
| **Art 42-46** | Conformity assessment bodies | NO | NO | Neither |
| **Art 43** | Conformity assessment for high-risk AI | NO | YES (9 refs) | **SCF only** |
| **Art 47** | EU declaration of conformity | NO | YES (4 refs) | **SCF only** |
| **Art 48** | CE marking | NO | YES (5 refs) | **SCF only** |
| **Art 49** | Registration | YES (Cat 9, 15 controls) | YES (3 refs) | -- |
| **Art 50** | Transparency obligations (certain AI) | YES (Cat 8, 9 controls) | YES (5 refs) | -- |
| **Art 51** | Classification of GPAI models | YES (Cat 13, partial) | YES (3 refs) | -- |
| **Art 52** | GPAI model obligations | YES (Cat 13, partial) | YES (2 refs) | -- |
| **Art 53** | Obligations for GPAI model providers | YES (Cat 13, partial) | YES (6 refs, 5 SCF controls) | -- |
| **Art 54** | Authorised representatives of GPAI providers | NO | YES (9 refs) | **SCF only** |
| **Art 55** | Obligations of GPAI systemic risk providers | YES (Cat 13, partial) | YES (5 refs, 3 SCF controls) | -- |
| **Art 56-59** | AI Office, advisory forum | NO | NO | Neither (governance) |
| **Art 60** | AI regulatory sandboxes | NO | YES (16 refs, 3 SCF controls) | **SCF only** |
| **Art 61** | Testing in real-world conditions | NO | YES (7 refs) | **SCF only** |
| **Art 62-70** | Governance, penalties structure | NO | NO | Neither |
| **Art 71** | EU database for high-risk AI | YES (Cat 10, 9 controls) | NO | **VW only** |
| **Art 72** | Post-market monitoring | YES (Cat 11, 13 controls) | YES (4 refs) | -- |
| **Art 73** | Reporting of serious incidents | YES (Cat 12, 11 controls) | YES (6 refs, 2 SCF controls) | -- |
| **Art 74-78** | Market surveillance | NO | NO | Neither |
| **Art 79-80** | Procedure for dealing with risk / non-compliance | NO | YES (3 refs) | SCF only |
| **Art 82** | Formal non-compliance | NO | YES (1 ref) | SCF only |
| **Art 85-90** | Penalties | NO | NO | Neither |
| **Art 91-93** | Fines and administrative penalties | NO | YES (7 refs) | SCF only |

## Summary statistics

| Metric | VW | SCF |
|--------|---:|----:|
| Unique articles covered | 15 | 47 |
| Total controls / references | 174 controls | 279 sub-article refs mapped to ~90 unique SCF controls |
| Articles covered by both | 13 | 13 |
| Articles exclusive to source | 2 (Art 71 EU DB mapping) | 34 |

## Key gaps in VerifyWise

### Tier 1 -- Provider obligations (high priority, 8 articles missing)

These are core obligations for providers of high-risk AI systems. SCF covers all of them.

- **Art 8** -- Compliance of high-risk AI systems (general requirements)
- **Art 9** -- Risk management system (20 SCF controls -- the most heavily mapped article)
- **Art 10** -- Data and data governance (13 SCF controls)
- **Art 11** -- Technical documentation
- **Art 12** -- Record-keeping / automatic logging
- **Art 15** -- Accuracy, robustness, and cybersecurity
- **Art 16** -- Provider obligations (umbrella article)
- **Art 17** -- Quality management system (30 SCF controls -- deepest mapping in SCF)

VW handles deployer obligations well (Art 26) but lacks the mirror provider obligations. Organizations that both build and deploy AI need both sides.

### Tier 2 -- Prohibited practices and classification (high priority, 3 articles missing)

- **Art 5** -- Prohibited AI practices (9 SCF controls). Critical for any compliance program.
- **Art 6** -- Classification rules for high-risk AI. Determines whether the rest applies.
- **Art 43** -- Conformity assessment procedures (9 SCF sub-references).

### Tier 3 -- Supply chain and market access (medium priority, 8 articles missing)

- **Art 18** -- Documentation keeping
- **Art 19, 21** -- Conformity assessment and authority cooperation
- **Art 22-24** -- Authorized representatives, importers, distributors
- **Art 47-48** -- EU declaration of conformity and CE marking
- **Art 54** -- Authorized representatives for GPAI providers

### Tier 4 -- Regulatory sandbox and enforcement (lower priority, 5 articles missing)

- **Art 40-41** -- Harmonised standards and common specifications
- **Art 60-61** -- AI regulatory sandboxes and real-world testing
- **Art 79-80, 82, 91-93** -- Non-compliance procedures and penalties

## What VW does better

- **Art 71 (EU database)** -- VW has 9 dedicated controls; SCF has no mapping.
- **Depth on deployer obligations** -- Art 26 has 25 VW controls vs 9 SCF references. Art 27 (FRIA) has 21 VW controls vs 3 SCF references. VW provides significantly more operational granularity for deployer-side compliance.
- **Operational controls** -- VW's controls include implementation details, evidence questions, and assessable hints. SCF maps articles to abstract control domains without implementation guidance.

## Recommendations

1. **Add Art 9 (risk management) and Art 10 (data governance) first.** These have the deepest SCF mappings and are referenced by almost every other provider obligation.
2. **Add Art 5 (prohibited practices) as a checklist.** Even deployers must verify they are not using prohibited AI.
3. **Add Art 17 (QMS) and Art 16 (provider obligations).** These are umbrella articles that tie together Art 8-15.
4. **Consider Art 43 (conformity assessment) and Art 47-48 (declaration/CE marking)** for organizations going through formal assessment.
5. **Art 60-61 (sandboxes, real-world testing)** can wait until regulatory sandboxes are operational in member states.
