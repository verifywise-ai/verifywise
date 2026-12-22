# Session handover — 2026-12-07 (late)

## Status

Safe to stop. Every PR the user asked for is merged into `develop`. **Next action: get the user's decision on the unzipper advisory** (below). The backend npm audit gate fails on `develop` and on every backend PR until it is fixed.

## Verified state (checked 2026-12-07 ~23:05 UTC)

| Item | State |
|---|---|
| `origin/develop` HEAD | `c9cf092b91` (Merge #5671) |
| Main checkout `~/verifywise` | branch `develop` at `bb0cfe36a0`, **113 behind origin/develop** (not pulled: it runs the demo; after pulling follow `memory/local-setup-after-develop-pull.md`). Only `.claude/scheduled_tasks.lock` (deleted) and `.claude/settings.json` (modified) are dirty; both were dirty at session start and are not mine. |
| Unpushed commits | none. Every branch I touched was pushed and merged. |
| develop CI at `42e7730521` (#5675 merge) | Backend Checks **FAILED**: npm audit gate, unzipper GHSA-2756-j7rr-9464. Frontend Checks and Semgrep passed. |
| develop CI at `c9cf092b91` (#5671 merge) | **Not verified**: Frontend Checks, Semgrep, CodeQL were `in_progress` at handover time. Backend Checks will fail for the same audit reason. |
| Servers 3110 / Clients 5190 | **Up**: the combined test stack (worktree `~/vw-merge-tmp`, branch `test/combined-5672-5675`, local only, never pushed). These are background tasks of this session: they **stop when the session ends**. |
| Demo 3000 / 5173 | Down. It was already down when first checked this session; not stopped by me. |
| Test DB | `verifywise_combined_local` (copy of dev DB `verifywise` + migrations `20261207083301`, `20261207120000`, `20261208090000`). Contains test-only edits: user 38 `gorkem.cetin@gmail.com` made Admin of Acme Dev (org 1); 2 `model_risks` on model 43 and 2 `vendorrisks` on vendors 26 and 31 (`is_demo=true`). Dev DB `verifywise` untouched. |
| Redis db 5 | 94 keys from the test stack (BullMQ). |
| Subagents | One listed (`a4834c044033dc15a`, Task 6 of the OIDC plan), **completed** 9 h ago. Nothing running. |

## What is done (all merged into develop on 2026-12-07)

- #5670 frontend coverage floors 65/58/60/66 → `e4af3a6092`
- #5669 consolidated Dependabot updates + glob alerts → `f46a043064`
- #5676 OpenID Connect / Okta SSO → `6ca50145d8` (includes Okta Basic-auth fix `6c2ac7b913`)
- #5651 glob override floor `^14.0.6` (lockfile left at develop's 14.0.8) → `8ea312478f`
- #5650 AI Gateway lookup cache + batched spend writer, `SPEND_LOG_ASYNC` default **true** → `03dd21c74e`
- #5673 vendor reads name only visible use cases → `0e3a7ddf52`
- #5668 Home queue reason line + named next step → `0915767795`
- #5672 linked model/vendor risks on the use case risks tab (+ level wording fix `29a035177c`) → `49029a6947`
- #5674 framework evidence suggestions (setting off by default) → `fbc80d4fb4`
- #5675 use case templates → `42e7730521`
- #5671 bundle diet + bundle size budget gate (budgets re-baselined `18b7d5a558`) → `c9cf092b91`

## What is next

1. **Unzipper advisory (blocking backend CI).** GHSA-2756-j7rr-9464, published 2026-12-07 22:12 UTC: unzipper ≤ 0.12.3, patched in 0.12.4 (latest 0.12.5). Only path: `exceljs@4.4.0 → unzipper@0.10.14` in `Servers`. Two options, **user's call**:
   - Override: add `"unzipper": "^0.12.4"` to `overrides` in `Servers/package.json`, `npm install`, then test every xlsx import/export (risk import, AI Apps bulk import, dataset bulk upload, reports). Risk: 0.10 → 0.12 API change under exceljs.
   - Allowlist: add an entry to `scripts/security/audit-allowlist.json` (read by `scripts/security/npm-audit-gate.js`) with a justification, if exceljs only uses streaming `Parse` and never `Extract` to disk (Zip Slip needs a disk extract). Verify that claim in exceljs's source before writing it.
   Branch `fix/…`, the usual gates, Semgrep, `/code-review`, PR.
2. When the user is done with the test stack: stop 3110 and 5190, `dropdb verifywise_combined_local`, `redis-cli -n 5 flushdb`, `git worktree remove --force ~/vw-merge-tmp`, delete local branch `test/combined-5672-5675`.
3. Confirm develop CI at `c9cf092b91` (Frontend Checks with the new Bundle Size Budget job, Semgrep, CodeQL) finished green apart from the known audit failure.

## Decisions already made — do not relitigate

- `SPEND_LOG_ASYNC` defaults to **true**. The user went with my recommendation: budget-deciding calls stay synchronous, a graceful stop flushes, and only a hard kill loses unbudgeted rows.
- OIDC follow-ups approved but **not built**: per-user unlink; allowed email domains (needed before a shared multi-org hosted setup).
- Linked-risk level wording: vendor levels drop the trailing " risk"; "No risk" stays.
- The user authorized me to merge this session's PRs ("merge them according to your suggestions"; "do any fixes you should, then merge" for #5671). That approval was for these PRs only. The standing memory rule still applies: the user merges.
- #5669's one-shot `close-superseded-dependabot-prs.yml` workflow was merged as is. I suggested removing it; the user didn't ask for that.

## Traps and hard-won facts

- **Okta refuses RFC 6749 form-encoded Basic credentials.** oauth4webapi encodes `_` as `%5F`, so Okta returns 401 for client secrets containing `_`. Fixed in `Servers/services/oidc.service.ts` (`clientSecretBasic`). `oidc-provider` in tests decodes correctly, which is why tests passed.
- **`swagger.yaml` conflicts are interleaved, not appends.** Stripping conflict markers produced invalid YAML once. What worked: a three-way merge from the git stages (`git show :1:/:2:/:3:`), applying both sides' edits to the base, then a YAML parse with a duplicate-key check. Scripts are in the session scratchpad and may be gone; the approach is what matters.
- `de.json` and `fr.json` in `Servers/locales` on develop already contain **7 duplicate keys** (Slack and share-link strings). They're harmless (last value wins) but trip a strict duplicate check.
- **Bundle budget gate (#5671):** any chunk ≥ 100 kB may grow ≤ 5%. A PR that grows one must run `cd Clients && npx vite build && npm run bundle:update` and commit `Clients/scripts/bundle-budgets.json`. Parallel PRs will conflict in that file.
- **Coverage floors (#5670)** sit ~1.5–2 points under actual coverage; a large untested frontend PR will fail the Coverage Gate.
- The Chrome extension redacts secrets in screenshots and typing. To move a secret between apps, use the source app's copy button.
- I may not type passwords into Okta (third-party production sign-in) or create accounts there. The user did both.
- `npm audit` gate failures can appear on develop with no code change, because new advisories are published. Compare against the advisory's publish time before blaming a PR.

## Open items

| Item | Blocking? |
|---|---|
| unzipper GHSA-2756-j7rr-9464 fails backend audit gate | **Yes** for every backend PR |
| develop CI at `c9cf092b91` not yet confirmed | No (verify) |
| OIDC per-user unlink, allowed email domains | No (needed before shared hosted OIDC) |
| OIDC group-to-role mapping not tried against real Okta (only the test provider) | No |
| Okta trial org still has app "VerifyWise local" and person "Gorkem Test" | No (user may delete) |
| Leftover scratch DBs from integration runs: `verifywise_it_oidc`, `verifywise_it_oidc_t`, `verifywise_it_inherited_risks` (plus older `verifywise_it_*`) | No (drop when convenient) |
| Bundle budget ratchet / coverage ratchet docs promise +5 points a month | No (flag to Muhammad) |
| Release still on hold; Gemini/xAI live smoke owed | No (pre-release) |
