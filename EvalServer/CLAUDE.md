# EvalServer — Python LLM Evaluation Service

> **Last Updated:** 2026-12-25

---

## Multi-Tenancy

Uses `search_path` for queries (unqualified `llm_evals_*` table names). Alembic runs with `search_path` set to `verifywise` (`src/database/migrations/env.py`), so an unqualified `organizations(id)` / `users(id)` in DDL resolves to `verifywise.*`. Migration `e20260319200000` re-pointed the original `public.*` FKs to `verifywise.*`; new tables follow that (e.g. `llm_evals_reports`, `llm_evals_org_settings`).

**Per-organization settings:** `llm_evals_org_settings` (one row per org). `arena_enabled` NULL means never set; the effective value is then "org has Arena comparisons", and the first read that finds it on saves `true`. Every `/deepeval/arena/*` route returns 403 while it is off (`controllers/org_settings.py`). `PUT /deepeval/settings/arena` needs `x-can-manage-org-settings: true`, which only the Node proxy sets, from the caller's `organization.admin` permission.

**Dataset paths:** a dataset path that comes from a client is opened only through `resolve_dataset_path(path, organization_id)` (`src/utils/dataset_paths.py`): built-in datasets and the caller's own uploads (`data/uploads/{organization_id}/...`, or the organization's old tenant hash folder). Anything else raises `ValueError`. An edited dataset is saved with `PUT /deepeval/datasets/user` (`evals.edit` in the Node proxy), never delete then upload.

**Secrets and links:** scorer responses never carry a judge API key (`hasApiKey` says one is saved; an update without `apiKey` keeps it only for the same provider and endpoint URL, `""` removes it). A client-supplied `model_inventory_id` is checked with `crud/model_links.py`. `tests/test_sql_on_postgres.py` runs only with `EVAL_TEST_DATABASE_URL` set to a throwaway migrated database.

---

## Migrations (Alembic)

EvalServer uses Alembic (not Sequelize) for migrations. All `llm_evals_*` tables are defined in a single consolidated migration.

```bash
cd src
alembic upgrade head                    # Run migrations
alembic downgrade -1                    # Rollback last
```

### Key Files

| Purpose | Path |
|---------|------|
| Alembic config | `src/alembic.ini` |
| Migration environment | `src/database/migrations/env.py` |
| DDL migration (all 14 tables) | `src/database/migrations/versions/c20260303115117_create_shared_schema_tables.py` |
| Data migration script | `src/scripts/migrate_to_shared_schema.py` |
| Migration config | `src/scripts/migration_config.py` |

### Version Tracking

`verifywise.alembic_version` (NOT `public.alembic_version`). The `env.py` drops `public.alembic_version` on startup for backward compatibility with older EvalServer versions.

### Startup Order (Docker & local)

```bash
alembic upgrade head && uvicorn app:app --host 0.0.0.0 --port 8000 --workers 4
```

Alembic runs ONCE before uvicorn spawns workers. Data migration (`run_data_migration()`) runs per-worker in the startup event but is protected by `pg_advisory_lock(8675309)` so only one worker executes it.

**Always run `alembic upgrade head` before starting the app**, including local/manual setups (`python app.py`, bare `uvicorn`). Docker's `start.sh` already does this.

### Data Migration

`src/scripts/migrate_to_shared_schema.py` migrates `llm_evals_*` data from old tenant schemas. Config in `src/scripts/migration_config.py`. Handles JSONB serialization (`json.dumps` for asyncpg), NOT NULL safety checks, and FK remapping with `IdMapping`.

Both entry points (startup `check_and_run_migration()` and the CLI `migrate_to_shared_schema()`) go through `plan_migration()`:

1. **Status first.** If `evalserver_migration_status` says `completed` and no org is stranded (see 3), return `already_completed` without further checks.
2. **`schema_not_ready`.** If any shared `verifywise.llm_evals_*` table is missing, return `schema_not_ready` and do NOT write the status row, so the migration runs on the next start after `alembic upgrade head`. `migrate_table()` also raises if a target table is missing while the source has rows, so a run can never be recorded `completed` with data left behind.
3. **Stranded-data auto-recovery.** Older builds could record `completed` after copying 0 rows (shared tables missing at the time). When status is `completed` but an org has rows in its legacy tenant schema and **zero rows in every shared `llm_evals_*` table**, the migration is re-run for those orgs only, with a log line naming them. The "shared side empty" condition is what makes the rerun safe: `SERIAL_ID_TABLES` (api_keys, datasets, bias_audit_results) are inserted without `ON CONFLICT` and would duplicate. An org that already has any shared rows is never re-migrated automatically.

---

## Environment

`.env` is at `EvalServer/.env` (NOT `EvalServer/src/.env`). The `database/config.py` loads it via `Path(__file__).parent.parent.parent / ".env"`.

Key variables: `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `LLM_EVALS_PORT`, `ENCRYPTION_KEY`

**AI Gateway (LiteLLM) — cloud LLM calls:** Set `AI_GATEWAY_URL` (default `http://127.0.0.1:8100`) and `AI_GATEWAY_INTERNAL_KEY` to match the Node backend. The key is required: EvalServer refuses to start without it, and every cloud model call (tested model, DeepEval judges, custom scorers, Arena, report summaries) goes through the gateway’s `/internal/v1/chat/completions`. There are no direct vendor SDKs (`anthropic`, `google-genai`, `mistralai` were removed). Only self-hosted/Ollama judges and scorers, `custom_api` tested models (`ModelRunner` provider `custom_api`, endpoint passed in, never the environment) and local HuggingFace/Ollama models call their endpoint directly. A self-hosted judge's endpoint travels in `G_EVAL_BASE_URL`/`G_EVAL_API_KEY`, cleared at the start of each run. The gateway reports sampling settings a model dropped (`dropped_params`); a run stores them in `results.dropped_params`. `top_p` is sent only when below 1, and alone for Anthropic. Provider secrets are read from `verifywise.ai_gateway_api_keys` (same table as AI Gateway Settings).

The one gateway client is `EvaluationModule/src/deepeval_engine/gateway_litellm_client.py`; `src/utils/gateway_litellm_client.py` re-exports it. `gateway_completion_sync/async` return a `GatewayCompletion` (text, prompt/completion/total tokens, LiteLLM `cost_usd`), the tested model's calls store in each log's `token_count` and `cost` (0.0 from the gateway means LiteLLM could not price the model and is kept as unknown); custom scorer results carry their judge call's tokens and cost, returned by the scorer test endpoint. A provider failure comes back as HTTP 502 with `{"error": {"type", "status_code", "message"}}` (LiteLLM's exception class, the provider's status, a redacted message); the client raises `GatewayProviderError`, whose text `"<Type> (<status>): <message>"` `utils/error_detection.py` reads before its text patterns.

**Custom scorer verdicts** (`src/utils/run_custom_scorer.py`): `with_verdict_format` ends the judge's messages with a request for `{"verdict", "reason"}` and the configured labels, unless the scorer's own prompt already shows that JSON with one of its labels (labels it leaves out are then named; a PASS/FAIL scorer on the default prompt is sent unchanged). `read_json_verdict` reads it. `extract_label` guesses the verdict from free text and is only the fallback for judges that ignore the request; don't extend it for rare phrasings.

**Note:** EvalServer may use a different database/port than the main server (e.g., port `5433` vs `5432`).

---

## Key Files

| Purpose | Path |
|---------|------|
| FastAPI entry point | `src/app.py` |
| API routes | `src/routers/` |
| DB config | `src/database/config.py` |
| Tenant middleware | `src/middlewares/` |

---

## References

| When working on... | Read this file |
|---------------------|---------------|
| EvalServer entry & routes | `src/app.py` |
| Database & migrations | `src/database/` |

> All `src/` paths are relative to `EvalServer/`. All `docs/` paths are relative to the repository root.
