# ISO 27001:2022 gap analysis: VerifyWise vs SCF

> Generated 2026-04-16

## Methodology

VerifyWise (VW) ISO 27001 structures were read from `Servers/structures/ISO-27001/`. SCF coverage was extracted from the `general-iso-27001-2022` crosswalk (clauses 4-10) and `general-iso-27002-2022` crosswalk (Annex A controls, since ISO 27001 Annex A references ISO 27002 control numbers). ISO 27001:2022 has 7 requirement clauses (4-10) and 93 Annex A controls across 4 themes.

---

## 1. Clause coverage (clauses 4-10)

ISO 27001:2022 clauses 4-10 contain the mandatory ISMS requirements. Both VW and SCF cover these but at different levels of granularity.

| Clause | Title | VW | SCF | Notes |
|--------|-------|:--:|:---:|-------|
| 4.1 | Understanding the organization and its context | YES | YES | |
| 4.2 | Understanding the needs and expectations of interested parties | YES | YES | |
| 4.3 | Determining the scope of the ISMS | YES | YES | |
| 4.4 | Information security management system | YES | YES | |
| 5.1 | Leadership and commitment | YES | YES | |
| 5.2 | Policy | YES | YES | |
| 5.3 | Organizational roles, responsibilities and authorities | YES | YES | |
| 6.1.1 | General (actions to address risks and opportunities) | NO | YES | GAP: VW skips 6.1.1, jumps to 6.1.2 |
| 6.1.2 | Information security risk assessment | YES | YES | |
| 6.1.3 | Information security risk treatment | YES | YES | |
| 6.2 | Information security objectives and planning | YES | YES | |
| 6.3 | Planning of changes | NO | YES | GAP: VW missing clause 6.3 entirely |
| 7.1 | Resources | YES | YES | |
| 7.2 | Competence | YES | YES | |
| 7.3 | Awareness | YES | YES | |
| 7.4 | Communication | YES | YES | |
| 7.5.1 | Documented information - general | YES | YES | VW combines 7.5 sub-clauses into one item |
| 7.5.2 | Creating and updating | YES* | YES | *VW covers under umbrella 7.5 |
| 7.5.3 | Control of documented information | YES* | YES | *VW covers under umbrella 7.5 |
| 8.1 | Operational planning and control | YES | YES | |
| 8.2 | Information security risk assessment | YES | YES | |
| 8.3 | Information security risk treatment | YES | YES | |
| 9.1 | Monitoring, measurement, analysis and evaluation | YES | YES | |
| 9.2.1 | Internal audit - general | YES | YES | VW combines 9.2 sub-clauses |
| 9.2.2 | Internal audit programme | YES* | YES | *VW covers under umbrella 9.2 |
| 9.3.1 | Management review - general | YES | YES | VW combines 9.3 sub-clauses |
| 9.3.2 | Management review inputs | YES* | YES | *VW covers under umbrella 9.3 |
| 9.3.3 | Management review results | YES* | YES | *VW covers under umbrella 9.3 |
| 10.1 | Continual improvement | YES | YES | VW maps as 10.2 |
| 10.2 | Nonconformity and corrective action | YES | YES | VW maps as 10.1 |

**Clause gap summary:** VW is missing 2 clauses outright (6.1.1 general risk planning, 6.3 planning of changes). VW also groups some sub-clauses (7.5, 9.2, 9.3) into single items rather than tracking them separately. SCF covers all 31 distinct clause references at sub-paragraph level (148 total with lettered sub-items).

---

## 2. Annex A control coverage

ISO 27001:2022 Annex A has 93 controls. VW has 93 control entries. SCF covers 86 controls via its ISO 27002:2022 crosswalk (missing 7 controls whose numbers end in zero due to a data format issue: 5.10, 5.20, 5.30, 7.10, 8.10, 8.20, 8.30).

### A.5 Organizational controls (37 in ISO 27001:2022, 36 in VW)

| # | ISO 27001:2022 title | VW title | VW | SCF | Notes |
|---|---------------------|----------|:--:|:---:|-------|
| A.5.1 | Policies for information security | Policies for information security | YES | YES | |
| A.5.2 | Information security roles and responsibilities | Information security roles and responsibilities | YES | YES | |
| A.5.3 | Segregation of duties | Segregation of duties | YES | YES | |
| A.5.4 | Management responsibilities | Management responsibilities | YES | YES | |
| A.5.5 | Contact with authorities | Contact with authorities | YES | YES | |
| A.5.6 | Contact with special interest groups | Contact with special interest groups | YES | YES | |
| A.5.7 | Threat intelligence | Threat intelligence | YES | YES | |
| A.5.8 | Information security in project management | Information security in project management | YES | YES | |
| A.5.9 | Inventory of information and other associated assets | Inventory of information and assets | YES | YES | |
| A.5.10 | Acceptable use of information and other associated assets | Acceptable use of information and assets | YES | NO* | *SCF data gap (x.10 format issue) |
| A.5.11 | Return of assets | Return of assets | YES | YES | |
| A.5.12 | Classification of information | Classification of information | YES | YES | |
| A.5.13 | Labelling of information | Labelling of information | YES | YES | |
| A.5.14 | Information transfer | Handling of information | YES | YES | VW uses older title |
| A.5.15 | Access control | Access control policy | YES | YES | VW uses 2013-era title |
| A.5.16 | Identity management | Access to networks and network services | YES | YES | VW title is from 2013 A.9.1.2 |
| A.5.17 | Authentication information | User registration and de-registration | YES | YES | VW title is from 2013 A.9.2.1 |
| A.5.18 | Access rights | Management of privileged access rights | YES | YES | VW title is from 2013 A.9.2.3 |
| A.5.19 | Information security in supplier relationships | Management of secret authentication info | YES | YES | Title mismatch with 2022 |
| A.5.20 | Addressing information security within supplier agreements | Review of user access rights | YES | NO* | *SCF data gap; VW title is 2013 era |
| A.5.21 | Managing information security in the ICT supply chain | Removal or adjustment of access rights | YES | YES | VW title is 2013 A.9.2.6 |
| A.5.22 | Monitoring, review and change management of supplier services | Use of secret authentication info | YES | YES | Title mismatch |
| A.5.23 | Information security for use of cloud services | Info security in supplier relationships | YES | YES | Title mismatch |
| A.5.24 | Information security incident management planning and preparation | Addressing info security in supplier agreements | YES | YES | Title mismatch |
| A.5.25 | Assessment and decision on information security events | ICT supply chain security | YES | YES | Title mismatch |
| A.5.26 | Response to information security incidents | Monitoring/review of supplier services | YES | YES | |
| A.5.27 | Learning from information security incidents | Incident management responsibilities | YES | YES | Title mismatch |
| A.5.28 | Collection of evidence | Reporting information security events | YES | YES | |
| A.5.29 | Information security during disruption | Reporting info security weaknesses | YES | YES | Title mismatch |
| A.5.30 | ICT readiness for business continuity | Assessment and decision on events | YES | NO* | *SCF data gap |
| A.5.31 | Legal, statutory, regulatory and contractual requirements | Response to info security incidents | YES | YES | Title mismatch |
| A.5.32 | Intellectual property rights | Learning from incidents | YES | YES | |
| A.5.33 | Protection of records | Collection of evidence | YES | YES | |
| A.5.34 | Privacy and protection of personal information | Business continuity planning | YES | YES | Title mismatch |
| A.5.35 | Independent review of information security | Redundancy of info processing facilities | YES | YES | Title mismatch |
| A.5.36 | Compliance with policies, rules and standards | Documented operating procedures | YES | YES | Title mismatch |
| A.5.37 | Documented operating procedures | -- | NO | YES | GAP: VW missing A.5.37 |

**A.5 finding:** VW has 36 controls (missing A.5.37). From A.5.14 onward, VW titles diverge significantly from ISO 27001:2022. VW appears to use a hybrid of 2013 control names mapped sequentially into the 2022 A.5 numbering slots, causing title mismatches on 20+ controls.

### A.6 People controls (8 in ISO 27001:2022, 8 in VW)

| # | ISO 27001:2022 title | VW | SCF |
|---|---------------------|:--:|:---:|
| A.6.1 | Screening | YES | YES |
| A.6.2 | Terms and conditions of employment | YES | YES |
| A.6.3 | Information security awareness, education and training | YES | YES |
| A.6.4 | Disciplinary process | YES | YES |
| A.6.5 | Responsibilities after termination or change of employment | YES | YES |
| A.6.6 | Confidentiality or non-disclosure agreements | YES | YES |
| A.6.7 | Remote working | YES | YES |
| A.6.8 | Information security event reporting | YES | YES |

**A.6 finding:** Full coverage in both. VW titles closely match 2022 standard. Some minor wording differences (VW A.6.5 = "Termination or change of employment responsibilities", VW A.6.8 = "User responsibilities" instead of "Information security event reporting").

### A.7 Physical controls (14 in ISO 27001:2022, 14 in VW)

| # | ISO 27001:2022 title | VW | SCF |
|---|---------------------|:--:|:---:|
| A.7.1 | Physical security perimeters | YES | YES |
| A.7.2 | Physical entry | YES | YES |
| A.7.3 | Securing offices, rooms and facilities | YES | YES |
| A.7.4 | Physical security monitoring | YES | YES |
| A.7.5 | Protecting against physical and environmental threats | YES | YES |
| A.7.6 | Working in secure areas | YES | YES |
| A.7.7 | Clear desk and clear screen | YES | YES |
| A.7.8 | Equipment siting and protection | YES | YES |
| A.7.9 | Security of assets off-premises | YES | YES |
| A.7.10 | Storage media | YES | NO* |
| A.7.11 | Supporting utilities | YES | YES |
| A.7.12 | Cabling security | YES | YES |
| A.7.13 | Equipment maintenance | YES | YES |
| A.7.14 | Secure disposal or re-use of equipment | YES | YES |

**A.7 finding:** Full coverage in both. VW preserves some 2013-era titles (e.g., "Visitor access records" instead of "Clear desk and clear screen" at A.7.7). Same sequential offset issue as A.5 -- titles shift from the 2022 standard names.

*SCF missing A.7.10 is a data format artifact, not a genuine gap.

### A.8 Technological controls (34 in ISO 27001:2022, 35 in VW)

| # | ISO 27001:2022 title | VW | SCF | Notes |
|---|---------------------|:--:|:---:|-------|
| A.8.1-A.8.34 | (all standard controls) | YES | YES** | VW titles diverge from 2022 names |
| A.8.35 | (no ISO equivalent) | YES | NO | GAP: VW has phantom control |

**A.8 finding:** VW has 35 entries (1 extra). The extra controls at A.8.31-A.8.35 ("Network service security audit/compliance/reporting/improvement") do not exist in ISO 27001:2022. These appear to be VW-invented controls or carried over from a non-standard source. Many VW A.8 titles use 2013-era names (e.g., "Cryptographic controls policy" instead of "Use of cryptography", "Fault logging" instead of "Logging").

**SCF missing A.8.10, A.8.20, A.8.30 is a JSON key truncation artifact.

---

## 3. Key findings

### VW gaps (items SCF has that VW lacks)

| Item | Description | Severity |
|------|-------------|----------|
| Clause 6.1.1 | General requirements for actions to address risks and opportunities | Medium |
| Clause 6.3 | Planning of changes (new in 2022) | High -- this is a new 2022 requirement |
| A.5.37 | Documented operating procedures | Medium -- VW has this content at A.5.36 but numbering is off by one |

### SCF gaps (items VW has that SCF lacks)

| Item | Description | Cause |
|------|-------------|-------|
| A.5.10, A.5.20, A.5.30, A.7.10, A.8.10, A.8.20, A.8.30 | 7 controls with numbers ending in zero | JSON key format bug in SCF dataset (likely `5.10` parsed as `5.1`) |

### Numbering and title accuracy issues in VW

This is the most significant finding. VW's Annex A structure uses **hybrid 2013/2022 numbering**:

1. **A.5.1 through A.5.13**: Titles match ISO 27001:2022 accurately.
2. **A.5.14 through A.5.36**: Titles are from ISO 27001:2013 controls mapped sequentially into 2022 slots. For example, VW's A.5.15 is titled "Access control policy" (from 2013's A.9.1.1), but ISO 27001:2022 A.5.15 is "Access control" with different scope.
3. **A.6**: Mostly accurate with minor wording variations.
4. **A.7**: Similar offset pattern -- titles shift from 2022 standard from A.7.7 onward.
5. **A.8**: Significant divergence. VW includes 35 controls instead of 34, with titles from 2013 control categories. The last 4-5 controls (network service security audit/compliance/reporting/improvement) have no ISO 27001:2022 equivalent.

### Impact

The hybrid numbering means organizations using VW to track ISO 27001:2022 compliance would see **correct control numbers but incorrect control titles and descriptions** from A.5.14 onward. An auditor comparing VW output against the 2022 standard would flag these mismatches. The actual security domains are mostly covered -- it is a naming and mapping problem, not a missing-content problem.

---

## 4. Recommendations

1. **Fix Annex A titles**: Remap all 93 controls to match ISO 27001:2022 Annex A titles exactly. The 2013-to-2022 mapping is well documented in ISO 27002:2022 Annex B.
2. **Add clause 6.3**: "Planning of changes" is a new mandatory clause in ISO 27001:2022.
3. **Add clause 6.1.1**: General risk/opportunity planning requirement.
4. **Remove phantom A.8 controls**: Drop the 35th A.8 entry or remap it to a valid control.
5. **Report SCF x.10 bug**: The 7 missing controls in SCF's ISO 27002 crosswalk should be reported to the SCF maintainers as a data quality issue.
