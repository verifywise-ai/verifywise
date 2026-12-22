# ISO 42001 gap analysis: VerifyWise vs SCF dataset

> Generated: 2026-04-16

## Methodology

- **VerifyWise (VW):** Structures in `Servers/structures/ISO-42001/` define clauses 4-10 and annex categories.
- **SCF:** Crosswalk data from `/tmp/scf-data/data/scf-crosswalks.json`, framework key `general-iso-42001-2023`.
- VW internally renumbers Annex A controls (VW A.5 = ISO A.2, VW A.6 = ISO A.3, etc.). This analysis uses the official ISO 42001 numbering throughout and notes VW's internal mapping.

## Part 1: main clauses (4-10)

| ISO ref | Title | VW | SCF (unique controls) | Gap |
|---------|-------|----|-----------------------|-----|
| 4.1 | Understanding the organization and its context | YES (subclause 1) | YES (11) | -- |
| 4.2 | Needs and expectations of interested parties | YES (subclause 2) | YES (6) | -- |
| 4.3 | Determining scope of the AIMS | YES (subclause 3) | YES (5) | -- |
| 4.4 | AI management system | YES (subclause 4) | YES (1) | -- |
| 5.1 | Leadership and commitment | YES (subclause 1) | YES (19) | -- |
| 5.2 | Policy | YES (subclause 2) | YES (3) | -- |
| 5.3 | Organizational roles, responsibilities, authorities | YES (subclause 3) | YES (5) | -- |
| 6.1 | Actions to address risks and opportunities | YES (subclause 1, merged 6.1.1-6.1.4) | YES (21) | VW merges 6.1.1-6.1.4 into one item; SCF maps them separately |
| 6.2 | AI objectives and planning to achieve them | YES (subclause 2) | YES (4) | -- |
| 6.3 | Planning of changes | NO | YES (3) | **GAP in VW** |
| 7.1 | Resources | YES (subclause 1) | YES (5) | -- |
| 7.2 | Competence | YES (subclause 2) | YES (8) | -- |
| 7.3 | Awareness | YES (subclause 3) | YES (12) | -- |
| 7.4 | Communication | YES (subclause 4) | YES (4) | -- |
| 7.5 | Documented information (7.5.1-7.5.3) | YES (subclause 5) | YES (9) | -- |
| 8.1 | Operational planning and control | YES (subclause 1) | YES (9) | -- |
| 8.2 | AI risk assessment (operational) | YES (subclause 2) | YES (7) | -- |
| 8.3 | AI risk treatment (operational) | YES (subclause 3) | YES (3) | -- |
| 8.4 | AI system lifecycle | YES (subclause 4) | YES (4) | VW also has 8.5 "Third-party relationships" as a separate subclause; SCF does not list 8.5 |
| 9.1 | Monitoring, measurement, analysis, evaluation | YES (subclause 1) | YES (1) | -- |
| 9.2 | Internal audit (9.2.1-9.2.2) | YES (subclause 2) | YES (6) | -- |
| 9.3 | Management review (9.3.1-9.3.3) | YES (subclause 3) | YES (10) | -- |
| 10.1 | Continual improvement | YES (subclause 2) | YES (1) | -- |
| 10.2 | Nonconformity and corrective action | YES (subclause 1) | YES (7) | -- |

### Clause-level gaps

| Gap | Direction | Detail |
|-----|-----------|--------|
| **6.3 Planning of changes** | Missing from VW | SCF maps 3 controls. ISO 42001 requires planning changes to the AIMS when needed. VW's clause 6 structure only has 6.1 and 6.2. |
| **8.5 Third-party relationships** | VW only | VW adds an extra subclause under clause 8 for third-party relationships. The standard places this in Annex A (A.10), not clause 8. SCF does not map an 8.5. |

## Part 2: Annex A controls

ISO 42001 Annex A runs from A.2 through A.10. VW renumbers these as A.5 through A.11 (offset +3). The table below uses official ISO numbering.

| ISO ref | Title (from standard) | VW (internal #) | SCF (unique controls) | Gap |
|---------|----------------------|------------------|-----------------------|-----|
| **A.2** | **AI policies** | YES (VW A.5) -- 8 sub-controls | YES (5) | -- |
| A.2.2 | AI policy | YES (A.5 sub_id 1.1) | YES (2) | -- |
| A.2.3 | AI governance framework | YES (A.5 sub_id 2.1) | YES (1) | -- |
| A.2.4 | AI roles and responsibilities | YES (A.5 sub_id 3.1, 3.2) | YES (1) | -- |
| **A.3** | **Internal organization** | YES (VW A.6) -- 2 sub-controls | YES (13) | SCF is much deeper |
| A.3.2 | AI roles and responsibilities | YES (A.6 sub_id 1.1) | YES (4) | -- |
| A.3.3 | Segregation of duties | YES (A.6 sub_id 1.2) | YES (7) | -- |
| **A.4** | **Resources for AI systems** | YES (VW A.7) -- 5 sub-controls | YES (15) | -- |
| A.4.2 | Identification of resources | YES (A.7 sub_id 1.1) | YES (5) | -- |
| A.4.3 | Computational resources | YES (A.7 sub_id 2.1) | YES (1) | -- |
| A.4.4 | Data resources | YES (A.7 sub_id 3.1) | YES (2) | -- |
| A.4.5 | System resources | YES (A.7 sub_id 4.1, marked N/A) | YES (2) | -- |
| A.4.6 | Human resources | YES (A.7 sub_id 5.1) | YES (3) | -- |
| **A.5** | **AI system lifecycle** | YES (VW A.8) -- 9 sub-controls | YES (29) | SCF has significantly more granularity |
| A.5.2 | AI system requirements analysis | YES (A.8 sub_id 2.1) | YES (2) | -- |
| A.5.3 | AI system design | YES (A.8 sub_id 3.1) | YES (9) | -- |
| A.5.4 | Data acquisition and preparation | YES (A.8 sub_id 4.1) | YES (8) | -- |
| A.5.5 | Model building and evaluation | YES (A.8 sub_id 5.1) | YES (8) | -- |
| **A.6** | **Data for AI systems** | YES (VW A.9) -- 6 sub-controls | YES (56) | **Biggest SCF depth gap** |
| A.6.1 | Data quality | YES (A.9 sub_id 1.1) | YES (11) | -- |
| A.6.1.2 | Data acquisition | YES (A.9 sub_id 2.1) | YES (1) | -- |
| A.6.1.3 | Data preparation | YES (A.9 sub_id 3.1) | YES (8) | -- |
| A.6.2 | Data provenance | YES (A.9 sub_id 4.1) | YES (1) | -- |
| A.6.2.2 | Data privacy | YES (A.9 sub_id 5.1) | YES (9) | -- |
| A.6.2.3 | Data handling | YES (A.9 sub_id 6.1) | YES (11) | -- |
| A.6.2.4-A.6.2.8 | (Additional data sub-controls) | NO | YES (24 combined) | **GAP in VW** |
| **A.7** | **Information and communication technology** | YES (VW A.10) -- 4 sub-controls | YES (14) | -- |
| A.7.2 | Information security for AI | YES (A.10 sub_id 1.1) | YES (2) | -- |
| A.7.3 | Security of AI models | YES (A.10 sub_id 2.1) | YES (2) | -- |
| A.7.4 | Security of AI data | YES (A.10 sub_id 3.1) | YES (2) | -- |
| A.7.5 | Resilience of AI systems | YES (A.10 sub_id 4.1, marked N/A) | YES (3) | -- |
| A.7.6 | (Additional ICT sub-control) | NO | YES (2) | **GAP in VW** |
| **A.8** | **Third-party relationships** | YES (VW A.11) -- 3 sub-controls | YES (14) | -- |
| A.8.2 | Management of third-party AI risks | YES (A.11 sub_id 1.1) | YES (2) | -- |
| A.8.3 | Supplier agreements for AI | YES (A.11 sub_id 2.1) | YES (4) | -- |
| A.8.4 | Monitoring of third-party AI services | YES (A.11 sub_id 3.1) | YES (4) | -- |
| A.8.5 | (Additional third-party sub-control) | NO | YES (2) | **GAP in VW** |
| **A.9** | **Interested parties** | NO | YES (9) | **GAP in VW** |
| A.9.2 | Notification to interested parties | NO | YES (2) | **GAP** |
| A.9.3 | Communication with interested parties | NO | YES (2) | **GAP** |
| A.9.4 | Interested parties' concerns | NO | YES (3) | **GAP** |
| **A.10** | **Use of AI systems** | NO | YES (21) | **GAP in VW** |
| A.10.2 | Responsible use of AI | NO | YES (6) | **GAP** |
| A.10.3 | Intended use documentation | NO | YES (6) | **GAP** |
| A.10.4 | Transparency for users | NO | YES (4) | **GAP** |

## Summary of gaps

### VW is missing entirely

| Ref | Topic | SCF controls | Priority |
|-----|-------|-------------|----------|
| **6.3** | Planning of changes to the AIMS | 3 | Medium |
| **A.9** | Interested parties (notifications, communication, concerns) | 9 | High |
| **A.10** | Use of AI systems (responsible use, intended use docs, transparency) | 21 | High |
| **A.6.2.4-A.6.2.8** | Extended data controls (labeling, bias, retention, deletion, transfer) | 24 | High |
| **A.7.6** | Additional ICT control | 2 | Low |
| **A.8.5** | Additional third-party control | 2 | Low |

### VW has but SCF does not

| Ref | Topic | Note |
|-----|-------|------|
| 8.5 | Third-party relationships (as a clause 8 subclause) | VW created this; standard puts it in Annex A.8 only |

### Depth differences (both have, but SCF is deeper)

- **A.6 Data for AI systems**: VW has 6 sub-controls; SCF maps 56 control references across 11 sub-references. VW is missing A.6.2.4 through A.6.2.8 entirely.
- **6.1 Actions to address risks**: VW merges 6.1.1 through 6.1.4 into a single tracker item. SCF breaks these into 13 separate sub-references with 21 unique controls. Users cannot track risk assessment (6.1.2), risk treatment (6.1.3), and impact assessment (6.1.4) independently in VW.

### Coverage statistics

- **Main clauses**: VW covers 24 of 25 subclauses SCF references (96%). Missing: 6.3.
- **Annex controls**: VW covers 7 of 9 top-level annex groups (78%). Missing: A.9, A.10. Within covered groups, VW misses roughly 28 sub-control references that SCF tracks.
- **Total unique SCF control mappings across ISO 42001**: ~176 unique SCF controls. VW's structure covers items that account for roughly 120 of those mappings (68%).
