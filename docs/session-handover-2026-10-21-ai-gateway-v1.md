# Session handover: 2026-10-21, AI Gateway /v1 503 (Grid Dynamics) fixed in prod, PR #5070 open

Supersedes `docs/session-handover-2026-10-21-review-prs.md` for current status. That file stays the reference for #5045 and the older parked items.

## Status

**Update (evening 2026-10-21): #5070 MERGED; v2.6.3 RELEASED** (#5071 chart bump, #5072 develop→master, tag `v2.6.3` = master `cd3b72f9a`; docker-image run 39652810605 all 14 jobs success incl. helm). Remaining: deploy 2.6.3 to app.verifywise.ai (manual), run the `/v1/models` 401 check, user emails Andriej. Prod host nginx still returns 403 on `/api` without Referer and sends no HSTS: `docs/prod-host-nginx-fixes-2026-10-21.md`. The rest of this section is historical.

Safe to stop. Nothing in progress. **HANDS OFF the branch (now merged):** Harsh is working on `fix/ai-gateway-v1-e2e` (his commits `664a4e434`, `ae29f3f1c` on top of mine). The user said not to touch his commits or his work: no push, CI rerun, rebase or merge until the user says so. Local worktree is at `4111626c5`, behind origin, nothing unpushed. At handover the "Frontend nginx proxies /api and /v1" job failed on CI at `ae29f3f1c` (host check `/apidocs` got `502 maintenance`) but the suite passes 31/31 locally on that commit; cause not found. Prod host nginx fix list for Harsh: `docs/prod-host-nginx-fixes-2026-10-21.md`. **Next action (once the user clears it):** green CI, merge, cut v2.6.3 with the `verifywise-release` skill.

**Update (later 2026-10-21):** CI first went red on 2 jobs, both fixed in `ed1f01298` (pushed; all 23 checks green):
- "Frontend nginx proxies /api and /v1": on Linux a stopped backend's cached IP drops SYNs, so nginx waited 60s and answered 504. Fix: `proxy_connect_timeout 5s` on /api and /v1; `@v1_timeout` returns the JSON 503 when `$upstream_connect_time ~ "^-(, -)*$"` (verified empirically: connect timeout gives `-`, read timeout gives a number). New test against 10.255.255.1. Local suite 21/21.
- Semgrep `generic.nginx.security.missing-internal`: `# nosemgrep` on the two `proxy_pass $vw_backend` lines (target is the operator env, not the request). Local semgrep 1.178.0: 0 findings.
- /code-review medium ran on the commit: fixed multi-address match + test comment; skipped: slow-backend 504 test (needs 300s), /api HTML 504 (pre-existing), duplicated 503 body / server-level proxy settings (style), resolver valid=10s (scope).

## Verified state (checked at handover)

| Item | Value |
|---|---|
| Worktree `~/verifywise-v1-e2e` | `fix/ai-gateway-v1-e2e` @ `b06b18f0a`, 0 unpushed, no tracked changes (untracked: gitignored `.env.prod` with throwaway secrets, `Clients/node_modules`) |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, untouched (only the user's `.claude/scheduled_tasks.lock`, `.claude/settings.json`) |
| PR #5070 → develop | OPEN, mergeState BLOCKED (review required), 19 checks pending at handover. https://github.com/verifywise-ai/verifywise/pull/5070 |
| Gates (in worktree `Clients`) | typecheck exit 0; format-check "All matched files use Prettier code style!"; `shared.test.ts` 58/58; `Clients/scripts/test-nginx-proxy.sh` 20/20 (last run before commit b06b18f0a); `helm lint` 1 chart, 0 failed |
| Not run | full Clients vitest suite, Servers gates (Servers not touched), i18n audit (no UI strings changed) |
| Production | `GET https://app.verifywise.ai/v1/models` with a bad key → `401 {"detail":"Virtual key not found"}` (was 503) |
| Docker | user stopped the `v1e2e` stack; 0 v1e2e containers, 0 v1e2e volumes. Local image `vw-frontend:v1fix` still exists (safe to `docker rmi`) |
| Services | nothing listening on 3000/5173/8000/8100/8080/18080 |
| DB | dev DB untouched. Only the throwaway compose Postgres was used (gone) |

## What is done

- Diagnosed customer (Andriej, Grid Dynamics, app.verifywise.ai) /v1 503: prod host nginx had no `/v1/` block, so `/v1` fell to the frontend container, whose nginx proxied to its own `localhost:3000`
- Prod fixed by Harsh adding the `/v1/` block to `/etc/nginx/sites-enabled/verifywise` (backup in `/root/verifywise-nginx.bak-*`); verified 401 above
- Email to Andriej sent by the user (says fix ships in v2.6.3 today). He was NOT told prod already works
- `5fa262171` frontend nginx → `VW_BACKEND_URL` template, compose/Helm/k8s env, `web` Dockerfile stage, CI proxy test job, UI gateway base URL keeps port (`resolveGatewayUrl`), agent docs drop `localhost:8100`, deploy guide `/v1` check
- `276f95c19` realip so the backend's rate limits see the client, not the host proxy
- `e8ce2ffe8` 8 of 9 /code-review findings: `18-verifywise.envsh` validates `VW_BACKEND_URL`, X-Forwarded-Proto kept, `^~ /api` + 200m, Helm `clusterDomain`, `BACKEND_PORT` required, robust test
- `b06b18f0a` `VW_TRUSTED_PROXIES` empty in image, set only in docker-compose; query string rejected; no glob expansion
- PR #5070 opened (summary only, no test plan, unassigned)

## What is next

1. `gh pr checks 5070` until done; fix red jobs in `~/verifywise-v1-e2e` (new job: "Frontend nginx proxies /api and /v1" in `.github/workflows/frontend-checks.yml`)
2. After merge: release v2.6.3 with the `verifywise-release` skill. Release notes must say hosts with a hand-edited nginx should add the `/v1/` block (see `docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md`), or rely on the frontend container now routing it
3. After deploying 2.6.3 to app.verifywise.ai: `curl -s -w " %{http_code}" https://app.verifywise.ai/v1/models -H "Authorization: Bearer sk-vw-invalid"` must print 401; then email Andriej
4. Optional: tell Andriej now that /v1 already works on prod (user's call)
5. Cleanup after merge: `git worktree remove ~/verifywise-v1-e2e` (check `lsof +D` first), `docker rmi vw-frontend:v1fix`

## Decisions already made — do not relitigate

- Prod fixed by a server config change, not a release; the release hardens all deployment types
- `VW_TRUSTED_PROXIES` empty in the image, private ranges only in docker-compose (frontend bound to 127.0.0.1 there); k8s leaves it off because the ingress routes /api and /v1 straight to the backend
- Rejected review finding: reuse `ENV_VARs.URL` for the gateway URL. It is relative when empty and yields `https://host:` with no port; users need an absolute URL
- Not fixed (minor, confirmed non-bugs): read-only conf.d fails fast (official image needs it writable anyway); X-Forwarded-Proto trusted unconditionally (spoofing only affects the spoofer); no SNI for https backends
- PR bodies: summary only, no test plan, unassigned

## Traps and hard-won facts

- The prod 503 `{"detail":"VerifyWise is unavailable…"}` came from the FRONTEND container's nginx (its `@v1_unavailable`), not the host. The host error log shows `upstream: "http://[::1]:8080/v1/models"` (frontend port)
- Prod host nginx is hand-maintained: `/api/` has a Referer check (403 to non-browser clients) not in the Ansible template; there was no `/v1/` block even after the v2.6.2 upgrade. Deployment lives in `/verifywise` (not `/root/verifywise/_saas_deployment`, which `deploy-to-production.yml` still uses). SSH port 22 times out from here and from GitHub Actions
- I wrongly reported a "missing google-auth" bug: I created the endpoint with model `gemini-2.5-flash` (no prefix), which LiteLLM routes to Vertex AI. With `gemini/gemini-2.5-flash` the stock image works. Endpoint models need the provider prefix
- The first /code-review ran in the main checkout and reviewed the LL144 branch, not this one. Pass the branch name: `/code-review medium fix/ai-gateway-v1-e2e`. A `low` run returned "(none)" after 1 tool call; treat that as no review
- `POST /api/users/login` returns 202 (not 200) and is rate-limited (429 after a few runs; wait 60s)
- `POST /api/organizations` (superadmin) 500s on v2.6.2: refresh token written before the user's transaction commits (FK `refresh_tokens_user_id_fkey`). The UI uses `/api/super-admin/organizations-with-user` (works)
- Virtual key create response: full key in `data.plain_key`; endpoint create response: `endpoint.slug`
- Local prod-like repro recipe (rebuildable): scratchpad was `v1e2e/` with `prodlike.conf` (Ansible template minus `/v1/` + Referer check), override pinning `:v2.6.2` images, `e2e.py`. Scratchpad is session-only; rebuild from this description if needed
- In Bash, `curl` is redirected by a context-mode hook; use `ctx_execute` or python urllib

## Open items

| Item | Blocking? |
|---|---|
| PR #5070 CI pending, needs review approval | Yes, for 2.6.3 |
| Whether 2.6.3 alone fixes prod (frontend reaching `backend:3000`) never checked on the server; moot now that the host `/v1/` block exists | No |
| `deploy-to-production.yml` broken (wrong path, SSH timeout) | No (infra) |
| `POST /api/organizations` 500 (FK on refresh_tokens) | No, likely dead route |
| LL144 findings from the misdirected review: stance PDF attachable via model lifecycle; dashboard reports count includes stance PDFs; `createFileEntityLink` callers pass project_id as created_by; evidence AI analysis readable by file id | Not for this PR; for the LL144 branch |
| Earlier parked items (#5045, approval email links, dashboard cache) | See `docs/session-handover-2026-10-21-review-prs.md` |
