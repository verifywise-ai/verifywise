# Session handover, 2026-12-01: release v2.7.1 + MCP follow-up

## Status
Safe to stop. Next action: when #5616 (develop -> master, "Merge develop into master (v2.7.1)") is green and the user has merged it, publish the GitHub release v2.7.1 (step 6 of the `verifywise-release` skill).

## Verified state (2026-12-01, ~16:10 Toronto)
| Item | State |
|---|---|
| Release PR | #5616 open, base master, head develop. CI at handover: 2 pass, 35 pending, 6 skipping. Not yet verified green. |
| Chart | `origin/develop` Chart.yaml `appVersion: "v2.7.1"` (#5615 merged) |
| Tag | `v2.7.1` does not exist on origin (`git ls-remote --tags origin v2.7.1` empty) |
| Release notes head | `docs/release-notes-v2.7.1-head.md` (untracked, humanized, 0 em/en dashes) |
| Image pre-check | Trivy on hourly `:test` images: backend/eval-server/ai-gateway 0; frontend 2 HIGH (CVE-2026-124709, libssl3/libcrypto3 3.5.9-r1). `apk upgrade` in Clients/Dockerfile:51 now installs 3.5.9-r2 (checked with docker), so the release build is expected to pass Trivy. |
| Follow-up branch | `feature/mcp-oauth-registration-limits` @ `36c9696549`, pushed, 0 unpushed, tree clean, one commit on top of develop `2105a90af5`. Worktree `~/verifywise-pr-mcp-connect` (Clients node_modules installed; Servers node_modules is a symlink to the main repo). No PR. |
| Follow-up gates | Servers `tsc --noEmit` 0 errors; 90/90 tests across mcpOAuth.cleanup, mcpOAuthCleanup, oauth, automationProducer.spec, producer, mcpOAuth.route; `format-check` clean. Full suite on the pre-rebase version: 35,244 passed, only `logoDataUri` failed (passes alone, 29/29). Semgrep NOT re-run after the rebuild onto develop (the same commit content was scanned clean before). |
| Website | `~/website/verifywise/content/user-guide/content/settings/organization-settings.ts` mirrored from develop (#5567 MCP sign-in steps), uncommitted, not deployed. |
| Background | Monitor watching #5616 CI only; it stops with the session and loses nothing. |

## What is done
- #5609, #5610, #5611 reviewed, fixed, merged (by user).
- #5567 MCP Connect: develop merge, security fixes (grant revocation on password reset/org removal, refresh gated by canUseMcp), website-redirect warning (`Servers/mcp/oauthRedirect.ts`, fail closed), consent page translated de/fr/es, i18n audit now scans `t("...")`/`pluralKey`. Squash-merged as `2105a90af5`.
- #5612, #5613 (cross-spawn), #5614 (glob) merged.
- #5615 chart bump v2.7.1 + What's new entry + Start here blog list, merged.
- #5616 release PR opened.
- Follow-up `36c9696549`: client registration caps (10 redirect URIs, 200-char name, 8 KB metadata) and daily `mcp_oauth_cleanup` job at 3:45 (`Servers/services/automations/actions/mcpOAuthCleanup.ts`, `pruneMcpOAuthDataQuery` in `Servers/utils/mcpOAuth.utils.ts`). SQL checked against scratch Postgres (dropped).

## What is next
1. Wait for #5616 green: `gh pr checks 5616 | awk -F'\t' '{print $2}' | sort | uniq -c`. User merges it.
2. Publish (skill step 6). Regenerate the list first so late PRs show:
   ```
   gh api -X POST repos/verifywise-ai/verifywise/releases/generate-notes -f tag_name=v2.7.1 -f target_commitish=master -f previous_tag_name=v2.7.0 --jq .body > generated.md
   cat docs/release-notes-v2.7.1-head.md generated.md > release-notes.md
   gh release create v2.7.1 --repo verifywise-ai/verifywise --target master --title v2.7.1 --notes-file release-notes.md --latest
   ```
   Auto mode has blocked `gh release create` before: hand the user the command with `! `.
3. Watch `docker-image.yml` (skill step 7) and report the real result.
4. Ask the user whether to open the follow-up PR for `feature/mcp-oauth-registration-limits` against develop (project rule: never open a PR without permission). Run the Semgrep gate on it first.
5. Delete the stale remote branch `feature/mcp-oauth-cleanup` (superseded; force-push to it was blocked) once the user agrees.

## Decisions already made, do not relitigate
- Version is v2.7.1 (house pattern of feature point releases). User did not object.
- MCP consent: website clients are warned, never blocked (user: "shouldnt block at all those clients").
- Registration caps + cleanup are a separate follow-up PR, not part of #5567 (user: "prepare for a followup").
- What's new entries: features only; title gets de/fr/es.
- The `ChangePassword` "trusts body id" report from a side agent is false: `selfOnly` checks body and URL ids against the JWT (`Servers/middleware/selfOnly.middleware.ts:52-58`).

## Traps and hard-won facts
- PR CI re-runs reuse the original merge commit. After a base fix (e.g. #5612) merges, a re-run still fails; the head branch needs develop merged in. Dependabot ignored `@dependabot rebase` here; `gh api -X PUT repos/.../pulls/N/update-branch` worked.
- "Merge conflicts" on #5567 was only the Rebase-and-merge button (`rebaseable=false`, `mergeable=true`) because of develop merge commits. Squash or merge commit works.
- Coverage Gate runs the full Servers suite: run the route tests of any response-shape change (`routes/v1/__tests__/mcpOAuth.route.test.ts` broke on a new field).
- E2E shard failures with "Installation process exited with code 100 / Connection failed" are runner network flakes.
- Force-push is blocked by the auto-mode classifier: push a rebuilt branch under a new name.
- Website guide layout is `content/user-guide/content/<area>/<file>.ts`, not `content/user-guide/<area>`.
- Trivy `:test` images can lag the lockfile; a frontend Alpine finding may already be fixed by `apk upgrade` at build time. Check with `docker run nginx:<ver>-alpine sh -c "apk upgrade; apk list --installed | grep libssl"`.

## Open items
- Not blocking: other website guide files differ from develop (ai-detection/settings, ai-governance/use-cases, risk-management/quantitative-risk-assessment, risk-management/risk-assessment, settings/super-admin). Some differences are deliberate website-only lines; never copy blindly. Website deploy needs the user's go and runs `vercel --prod` from a clean worktree.
- Not blocking: #5567 product items left open by the user: no absolute connection lifetime; reusing an authorization code doesn't revoke tokens issued from it; CORS blocks browser-based MCP clients. Keep out of public PR text.
- Not blocking: OSFI E-23 LinkedIn post awaits the user's headline choice (options in the previous session's summary).
