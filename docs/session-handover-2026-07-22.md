# Session handover — 2026-07-22

> Written before /clear. Two threads ran this session: (A) the **PR #4304 security-branch
> CI rescue** and (B) **demo prep** (seed script, dashboard fixes). "Resume here" at the
> bottom is the exact next action.

---

## Thread A — PR #4304 "RLS, Auth, HTTPS & DAST/CI Scanning" rescue

PR #4304 (author: MuhammadKhalilzadeh, branch `mo-374-jul-20-advanced-security-scanning`,
base `develop`) is a large security PR that landed with **11 failing CI checks**. We
triaged them into: (A) config/own-goal failures we could fix, and (B) real findings the
author must remediate. We fixed all of category A via small PRs targeting the security
branch.

### PRs opened this session (all target the security branch unless noted)

| PR | What | Status |
|----|------|--------|
| **#4311** | dashboard residual-risk-level sync fix — base **develop** (NOT security) | **MERGED** |
| #4312 | CI scanners actually run (gitleaks binary, semgrep CLI, ZAP `DB_APP_PASSWORD`) | MERGED |
| #4313 | OpenAPI spec regeneration (api-drift) | MERGED |
| #4314 | tenant-isolation registry: defer `refresh_tokens` | **OPEN — user merging** |
| #4315 | backend-checks `DB_APP_PASSWORD` (3 steps) + `.gitleaks.toml` allowlist | **MERGED** (user, 2026-07-22) |
| #4316 | Python dep vulns (EvalServer/AIGateway/GRSModule) | **OPEN, CONFLICTING — SEE BELOW, likely CLOSE** |

### ⚠️ #4316 is SUPERSEDED — read before touching it
After #4315 merged, the security branch **already contains its own comprehensive
Python-deps fix** (pushed by the author or another PR). The security branch's
`EvalServer/requirements.txt` now has: `click==8.3.3`, `deepeval==4.1.3`, `fastapi==0.139.2`,
`starlette==1.3.1`, `transformers==5.5.0`, `cryptography==48.0.1` — and the
`evalserver-checks.yml` audit **dropped** any `--ignore-vuln`.

Key difference from our #4316: **they took the aggressive path on click** — bumped
`click 8.2.1→8.3.3` AND `deepeval 3.7.0→4.1.3` (a MAJOR version of the core eval library),
which we deliberately avoided in favor of a documented `--ignore-vuln` for the low-severity
click CVE (PYSEC-2026-2132, CVSS AV:L/AC:H/PR:H/UI:R).

**Recommended action on resume:** **close #4316 as superseded.** Their fix covers the same
vulns. BUT flag one risk to the author: **was the deepeval 3.7→4.1 major bump tested?** We
verified (181 EvalServer tests pass) only on the deepeval-3.7-compatible path; deepeval 4.x
is a major API change we did NOT validate. If they haven't run the EvalServer suite against
deepeval 4.1.3, that's a gap. (Our verification harness: fresh venv, `pip install -r
requirements-test.txt -r requirements.txt`, `pip_audit`, `pytest tests/` — 181 passed on
starlette 1.x once `httpx2` was added to test deps.)

### Still-RED on #4304 after #4312–#4316 land — REAL findings, author's job (do NOT "fix" by suppressing)
- **npm audit** (37 vulns, 7 high) — blocks backend Lint-and-Build + frontend Lint/Types. Node dep bumps. Note the gate is `npm audit --audit-level=high --omit=dev`.
- **Trivy IaC** — genuine HIGH/CRITICAL misconfigs in k8s/compose/Dockerfiles.
- **Semgrep** — 2 real code findings (now surfacing because #4312 made the scanner run).
- **CodeQL** — couldn't fetch logs remotely (`gh api .../jobs/<id>/logs` works for actions jobs but CodeQL is a check-run); author should inspect in the GitHub UI.

### How we fetched CI failure logs (gh quirks)
`gh run view --log-failed` returned empty. What worked:
`gh api "repos/verifywise-ai/verifywise/actions/jobs/<JOB_ID>/logs"` (JOB_ID from the
`gh pr checks 4304 --json name,link` URL's `/job/<id>` segment). Best verification path was
**reproducing failures locally** (typecheck, api-drift, pip-audit, gitleaks binary).

---

## Thread B — Demo prep (local VerifyWise)

### Local stack state
- **Backend** running on **:3000**. It had CRASHED because the security-branch RLS migration
  (`rls-app-role.js`) fails closed without `DB_APP_PASSWORD`. **FIX APPLIED:** added
  `DB_APP_PASSWORD=local-dev-app-role-password` to `Servers/.env` (gitignored, NOT committed)
  and restarted. Login returns 202. **If the server errors again after a branch switch,
  this env var is why.**
- **Frontend** on **:5173** (Vite). `npm run dev` also tries nginx via sudo which fails
  harmlessly — Vite itself is fine.
- Login: `demo-admin@verifywise.local` / `DemoAdmin#1`. Demo org id **2**
  ("Meridian Financial Group (demo)").

### Seed script — `Servers/scripts/seedDemoData.ts` (UNTRACKED local tool, never committed)
- Run: `cd Servers && npx ts-node --files scripts/seedDemoData.ts [--reset]`.
  **The `--files` flag is REQUIRED** — without it ts-node fails to load `types/express.d.ts`
  and errors on `req.organizationId` in the security branch's `rls.middleware.ts`.
- **Idempotency FIXED this session.** Four steps (models, dated tasks, trend snapshots,
  notifications) were stacking duplicates on every reseed (had 46 models / 6 distinct, 92
  trend rows / 46 dates, etc.). Each now self-deletes its own demo-org data before
  inserting. Verified: running twice leaves counts unchanged (6 models, 11 tasks, 46 trend,
  4 notifications, 1 pending intake).
- **Demo org is currently clean and fully seeded.** NIST 68/70 (2 thin), ISO 42001 25/27
  subclauses + 44/46 annex (2 thin each), 6 models across 4 providers, 2 risks (both High
  after reset — see below), 1 pending intake ("GenAI marketing content assistant"), 4
  overnight notifications, 46-day trend.

### Demo runbook + collateral
- Runbook markdown: `docs/demos/ai-governance-day-in-the-life-demo.md`.
- Runbook PDF: `~/Desktop/VerifyWise-demo-runbook.pdf` (Inter SemiBold body — user rejected
  thinner Nunito). Anonymized case study PDF: `~/Desktop/VerifyWise-public-sector-case-study.pdf`.
- PDF templates live in `verifywise/pdf-templates/*.tsx` via the `verifywise-pdf` skill.
- **Org-level project (id 15, "AI Governance Program") is NOT in the Use Cases list by
  design** — org projects are filtered out (Home page `!p.is_organizational`) and reached via
  the **Frameworks/Governance sidebar**. NIST/ISO coverage views live there.
- Project ids shift on every `--reset` (Postgres sequence). Don't bookmark project-view URLs;
  navigate via UI.

### Dashboard bugs fixed this session (both real product fixes, MERGED via #4311 + earlier)
1. **Stale dashboard counts** — `useDashboardMetrics` cached in localStorage with no
   revalidation. Fixed: force-refresh on mount + focus/visibility listener + in-flight guard.
2. **Residual-risk-level divergence** (#4311, MERGED) — the mitigation tab's "Current risk
   level" field didn't sync to the computed residual, so mitigating a risk never lowered the
   dashboard. Fixed: `current_risk_level` now derives from the computed residual, field made
   read-only. File: `Clients/.../AddNewRiskForm/MitigationSection/index.tsx`.
   NOTE the two demo risks reset to BOTH High on every `--reset` (by design, so you can demo
   the live mitigation-drop). If the dashboard should show 1 high at rest, mitigate one in the
   UI or `UPDATE risks SET current_risk_level='Low risk' WHERE organization_id=2 AND id=<lower>`.

---

## Resume here (exact next steps)
1. **Close #4316 as superseded** (the security branch already fixed the same Python deps; see
   ⚠️ section). When closing, comment asking the author whether the **deepeval 3.7→4.1 major
   bump was tested** against the EvalServer suite — that's the one unverified risk.
2. **#4314** (tenant-isolation registry) — user said they're merging it. Verify it landed.
3. After #4314 merges, #4304's remaining reds are all **real findings** (npm audit, Trivy IaC,
   Semgrep, CodeQL) — those are the author's to remediate, NOT ours to suppress. Our rescue
   scope (CI config + own-goals) is complete.
4. Demo is ready; nothing pending there unless the user wants more seeding/runbook work.

## Conventions / gotchas (this repo)
- **NO PR without explicit ask.** Admin merge is the normal path (`gh pr merge N --merge --admin`).
- Branch off the security branch (not develop) for security-branch CI fixes — 4 of its
  workflows don't exist on develop.
- Frontend gates: `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npm run build`. New user-facing strings need de/fr/es in `i18n/translations.ts`.
- Backend: `cd Servers && npm run build && npm run check:api-drift`. New org-scoped tables MUST be registered in the tenant-isolation lists or the schema-drift audit fails.
- GitHub Actions edits trigger a security-guidance hook — keep `run:` steps free of untrusted `${{ github.event.* }}` interpolation (all our edits used static values).
- Untracked repo-root noise (~44 files incl. PNGs, this handover's siblings, the seed script): never commit.
