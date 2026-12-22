# GRC unified controls / common controls framework research

> Last updated: 2026-04-16

## 1. How major platforms implement unified controls

### Drata — "Drata Control Framework" (DCF)

Proprietary master control library. Each DCF control is framework-agnostic and maps to requirements across 30+ frameworks (SOC 2, ISO 27001/42001, HIPAA, PCI DSS, GDPR, NIST 800-53, DORA, CMMC, SOX ITGC, etc.). A single DCF control can satisfy requirements in multiple frameworks; conversely, a complex requirement can be covered by multiple DCF controls working together. Pre-built mappings ship with each framework; custom frameworks can reuse the same DCF controls and evidence. Evidence Library is shared: upload once, reuse everywhere. Status filters by framework, owner, source. Export: CSV of all controls across frameworks.

### Vanta — "Vanta Control Framework" (VCF)

Recently launched (early access, Professional plans+). Pre-built common control set authored by Vanta's GRC team and AI agents. Build controls once, map to any framework. Custom controls can also be mapped to multiple frameworks. Open-source machine-readable control set on GitHub (`VantaInc/vanta-control-set`) — JSON files with `standard` and `controlDetail` keys per framework, enabling programmatic consumption. Evidence is shared across mapped frameworks. API available (`developer.vanta.com/docs/manage-controls`) for external control management.

### Anecdotes — "Unified Control Sets"

Positions itself as a compliance OS. Controls are mapped across frameworks with shared evidence tasks. Emphasizes data-driven compliance — pulls evidence from integrated tools automatically rather than manual uploads. Framework library covers SOC 2, ISO 27001, GDPR, HIPAA, PCI DSS, and others. Less documentation publicly available on the exact control model architecture compared to Drata/Vanta.

### AuditBoard (now Optro) — "CrossComply" + SCF

Uses the Secure Controls Framework (SCF) as its backbone for cross-framework mapping. CrossComply module automatically imports, maps, and updates controls across 30+ frameworks. Leverages the Unified Compliance Framework (UCF) common control set for automated mapping of new frameworks to existing controls. Strong audit workflow integration (originally an internal audit tool). Document once, test once, comply many. Control libraries can be pre-built from SCF or custom-built.

### ServiceNow GRC — "Policy and Compliance Management"

Enterprise-grade, deeply integrated with ITSM/ITOM. Data model: Authority Documents (external regs) contain Citations (specific requirements). Policies (internal) contain Control Objectives. Control Objectives map to Citations — this is the cross-framework bridge. Entity Scoping defines where controls apply (business unit, geography, system). ML engine auto-classifies policy text to control types using NLP. "Measure once, satisfy many" — a single control objective linked to multiple citations across authority documents. Most complex/configurable model of all platforms reviewed.

### Hyperproof — "Crosswalks" + SCF

Built on the Secure Controls Framework (SCF) — a comprehensive catalog of 1000+ controls. Crosswalks feature maps requirements across 142 supported frameworks at a granular level. Define control once, assign owner, attach evidence, schedule effectiveness tests. Evidence reuse is automatic: upload for one framework requirement, it propagates to all frameworks sharing that control. Proof management is a core differentiator — structured evidence collection with scheduling and freshness tracking.

### OneTrust (including Tugboat Logic)

Tugboat Logic's proprietary evidence framework (50+ frameworks) was absorbed into OneTrust Compliance Automation. Cross-mapped controls and evidence tasks are centrally managed. Framework scoping survey auto-generates required controls and evidence tasks. Stronger on privacy frameworks (GDPR, CCPA, LGPD) given OneTrust's privacy heritage. AI-powered questionnaire response automation uses control mappings to auto-populate vendor/customer questionnaires.

### Sprinto — "Infinite Framework Mapping"

AI-powered approach. Instead of static mapping tables, uses contextual pattern recognition to auto-detect control overlaps across frameworks. When a new framework is added, AI scans existing controls and auto-maps them, producing gap assessments in days. Change propagation: when a control or framework requirement changes, all related mappings update automatically. Claims 80% reduction in new framework onboarding time. 200+ integrations for automated evidence collection.

### LogicGate — "Risk Cloud"

No-code, highly configurable platform. Does not ship a pre-built control library — instead provides a flexible graph-based data model where organizations define their own controls, risks, and framework mappings. Strengths: custom workflows, routing, approvals, and reporting. Weakness: requires more setup effort since there is no opinionated common control set out of the box. Appeals to organizations with unique or complex control structures.

### ZenGRC (Reciprocity)

Visual relationship maps connecting controls across frameworks. Centralized evidence management and audit workflows. Configurable compliance objects. Focuses on showing how a single control in one framework (e.g., SOC 2) satisfies requirements in another (e.g., ISO 27001, GDPR). Integrated risk scoring and vendor management in the same platform.

### Enzai — AI-specific GRC

Purpose-built for AI governance (EU AI Act, ISO 42001, NIST AI RMF, Colorado AI Act, Singapore AI Verify). Controls feature maps AI-specific governance activities to regulatory requirements. Not a general-purpose GRC platform — focused exclusively on AI systems, models, datasets. Control framework authored by lawyers and data scientists. Pilot partners report efficiency gains but the platform is younger and less mature on cross-framework mapping compared to general GRC tools.

## 2. Common architectural patterns

### Data model

All platforms use a many-to-many relationship between controls and framework requirements. The canonical schema:

```
Control (1) ←→ (M) ControlRequirementMapping (M) ←→ (1) FrameworkRequirement
FrameworkRequirement (M) ←→ (1) Framework
Control (1) ←→ (M) Evidence
Evidence can be shared (linked to Control) or per-requirement (linked to ControlRequirementMapping)
```

ServiceNow adds an extra layer: Authority Document > Citation > Control Objective > Policy, with Entity Scoping as a cross-cutting dimension.

### Control libraries: pre-built vs custom

| Approach | Platforms | Trade-off |
|----------|-----------|-----------|
| Pre-built proprietary library | Drata (DCF), Vanta (VCF), Sprinto, OneTrust | Fast onboarding, opinionated |
| External standard (SCF/UCF) | Hyperproof, AuditBoard/Optro | Vendor-neutral, community-maintained |
| Bring your own | LogicGate, ServiceNow | Maximum flexibility, higher setup cost |
| Hybrid (pre-built + custom) | Most platforms allow adding custom controls alongside pre-built ones |

### Status propagation

- **Drata, Vanta, Hyperproof**: Control status (passing/failing) automatically reflects across all mapped framework requirements. If automated evidence collection detects a failure, every framework requirement linked to that control shows the failure.
- **Sprinto**: Change propagation is AI-driven and real-time across all mappings.
- **ServiceNow**: Status rolls up through Entity Scoping — a control can be passing for one business unit and failing for another, with framework-level status computed per entity.

### Evidence management

- **Shared evidence** (majority pattern): Evidence attaches to the control. All framework requirements mapped to that control inherit the evidence. Drata, Vanta, Hyperproof, OneTrust, Sprinto all use this.
- **Per-requirement evidence**: Some platforms (ServiceNow, LogicGate) allow evidence to be scoped to specific requirement mappings for cases where the same control needs different proof for different frameworks.
- **Automated collection**: Most platforms integrate with cloud providers, identity providers, HRIS, ticketing systems to pull evidence automatically on a schedule.

### Bulk operations and export

- CSV/Excel export of controls with all framework mappings is universal.
- Bulk status updates, bulk owner assignment, and bulk framework mapping are common in Drata, Hyperproof, AuditBoard.
- Vanta offers API-based control management for programmatic bulk operations.

### Audit trail

All platforms maintain change history on controls (who changed what, when). ServiceNow and AuditBoard have the most mature audit trail given their enterprise/audit heritage.

## 3. Terminology differences

| Concept | Drata | Vanta | Hyperproof | AuditBoard | ServiceNow | Sprinto |
|---------|-------|-------|------------|------------|------------|---------|
| Master control catalog | DCF | VCF | SCF-based library | CrossComply library | Control Objectives | Common controls |
| Cross-framework link | Requirement mapping | Cross-mapping | Crosswalk | Framework mapping | Citation mapping | Infinite framework mapping |
| Regulatory source | Framework | Framework/Standard | Framework | Framework | Authority Document | Framework |
| Specific requirement | Requirement | Requirement | Requirement | Requirement | Citation | Criteria |
| Proof artifact | Evidence | Evidence | Proof | Evidence | Attestation | Evidence |
| Reuse mechanism | Shared controls | Common controls | Common controls | Common control set | Measure once satisfy many | Shared controls |

## 4. Table stakes vs differentiating

### Table stakes (expected by every buyer)

- Many-to-many control-to-requirement mapping
- Pre-built mappings for SOC 2, ISO 27001, HIPAA, GDPR, PCI DSS
- Shared evidence across frameworks
- Control owner assignment
- Basic status dashboard per framework
- CSV export
- Audit trail on control changes

### Differentiating features

- **AI-powered auto-mapping** of new/custom frameworks (Sprinto, Vanta) — reduces manual mapping work from weeks to hours
- **Open-source control set** in machine-readable format (Vanta's GitHub repo) — enables ecosystem integrations
- **Entity scoping** — different control status per business unit/geography (ServiceNow)
- **Automated evidence freshness tracking** with scheduled re-collection (Hyperproof)
- **ML-based policy-to-control classification** (ServiceNow)
- **No-code custom control workflow builder** (LogicGate)
- **API-first control management** (Vanta)
- **Visual cross-framework relationship maps** (ZenGRC)
- **AI-specific framework coverage** (Enzai — EU AI Act, ISO 42001, NIST AI RMF mapped natively)

## 5. Common criticisms and gaps

**From G2/Gartner reviews and practitioner forums:**

1. **Mapping rigidity**: Pre-built mappings are often "close but not quite right." Organizations spend significant time adjusting default mappings. Several Drata and Vanta users report that the out-of-box mappings need manual tuning for their specific interpretation of requirements.

2. **Custom framework pain**: Adding a proprietary or emerging framework (like EU AI Act before platforms support it natively) requires manual control-by-control mapping. No platform handles truly arbitrary frameworks well without significant effort.

3. **Granularity mismatch**: A control in one framework may map to a broad requirement in another but only partially satisfy it. Most platforms treat mappings as binary (mapped or not) rather than supporting partial satisfaction or coverage percentages.

4. **Evidence sprawl**: Shared evidence sounds good in theory, but auditors for different frameworks often want evidence formatted or scoped differently. The "collect once, use everywhere" promise breaks down when auditors have different expectations.

5. **Status propagation oversimplification**: A control marked "passing" propagates green across all frameworks, but the control might satisfy Framework A fully and Framework B only partially. Few platforms model this nuance.

6. **Setup cost**: ServiceNow and LogicGate require significant configuration before they are useful. Hyperproof and AuditBoard require moderate setup. Drata, Vanta, Sprinto optimize for fast time-to-value but sacrifice flexibility.

7. **Lock-in to proprietary control IDs**: Drata's DCF and Vanta's VCF use proprietary identifiers. Migrating away means losing all mapping work. Hyperproof and AuditBoard using SCF/UCF are more portable.

8. **Weak risk-to-control linkage**: Most platforms focus on compliance-to-control mapping but underinvest in connecting controls to risk registers. The control satisfies a requirement, but does it actually mitigate the risk? This gap is especially notable in Drata and Sprinto.

9. **No version control on mappings**: When a framework updates (e.g., ISO 27001:2013 to 2022), platforms handle the migration differently. Some force a re-mapping from scratch. Best-in-class (Hyperproof, AuditBoard) provide migration crosswalks.

10. **Reporting limitations**: Most platforms offer basic dashboards but lack the ability to generate auditor-ready reports without manual export and formatting. AuditBoard is the strongest here given its audit heritage.
