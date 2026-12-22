# PR #4460 — fix for the 47 failing Semgrep OSS `avoid-sqlalchemy-text` alerts

> Diagnosis and concrete fix for the one blocking CI failure. All 47 new alerts are the same rule
> (`python.sqlalchemy.security.audit.avoid-sqlalchemy-text`). The code is not newly unsafe; the
> `# nosemgrep` suppressions were placed on the wrong physical line and never applied.

## Root cause (verified)

Semgrep anchors a `nosemgrep` suppression to the **exact physical line the finding reports**. For
this rule the finding anchors to the line where the **argument expression to `text(` begins**, not
the line containing the `text(` keyword.

When a call is written multi-line:

```python
result = await db.execute(
    text(  # nosemgrep: ...avoid-sqlalchemy-text   ← annotation sits here
    ("""                                            ← finding anchors HERE → NOT suppressed
        UPDATE ai_gateway_api_keys ...
```

the comment is one line above the anchor, so it does nothing. Commit `9496946f2` ("move nosemgrep
annotations above text() calls") moved them the wrong direction for the multi-line shape.

**Proof it is placement, not unsafe code:** in these same files, **25** `text(...)` calls written on a
single line with a trailing `# nosemgrep` are correctly suppressed and do **not** appear in the 47.
The 47 are exactly the calls whose argument starts on a different line from the annotation.

The 47 anchor lines are scattered — `("""`/`('''` continuations, `params,` argument lines, closing
`)))`, interior `+`-concatenation lines, and in one case a `# comment` line
(`e20260319200000...py:49`). Because the anchor is not always a line you can safely append a comment
to, do **not** try to "move the comment up/down one line." Use the uniform collapse recipe below.

## The fix (uniform, matches the 25 that already pass)

Rewrite each flagged `text(...)` call so the **argument begins on the same physical line as `text(`**,
and end that line with the nosemgrep comment. Semgrep then anchors to that line and the suppression
applies.

### Recipe A — SQL held in a constant (preferred; also improves readability)

Pull the SQL string into a module or local constant, then the executed line is short and single-line:

```python
_UPDATE_API_KEY_SQL = """
    UPDATE ai_gateway_api_keys
    SET ...
    WHERE id = :id
"""

result = await db.execute(text(_UPDATE_API_KEY_SQL), params)  # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
```

### Recipe B — keep the inline string, put `text(` and the opening quote on one line

If you would rather not extract a constant, collapse only the opener so `text(` and the string start
share a line, and annotate that line:

```python
result = await db.execute(
    text("""                                          # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
        UPDATE ai_gateway_api_keys
        SET ...
    """),
    params,
)
```

For the `text((sql)), {params}` / `text((query)), params,` two-arg shapes (mcp_approvals, bias_audits,
deepeval_*), put the whole `text(...)` first argument on one line and annotate it:

```python
result = await db.execute(text(sql), {"org_id": org_id, ...})  # nosemgrep: python.sqlalchemy.security.audit.avoid-sqlalchemy-text.avoid-sqlalchemy-text
```

## IMPORTANT — do not suppress the genuinely dynamic ones without fixing them first

Some flagged calls are **not** parameterized; they concatenate identifiers into the SQL string. These
should be corrected (or explicitly allow-listed) before suppressing, and the PR summary should stop
describing them as "parameterized":

- `EvalServer/src/scripts/migrate_to_shared_schema.py` — `table_name`, `column_list`, `schema_name`
  concatenated into `SELECT/INSERT` (lines ~161, 166, 267, 439, 449). Bound params cannot carry
  identifiers, so validate each against an allow-list of known table/column names (or quote via
  `sqlalchemy.sql.quoted_name`) before building the string, THEN suppress with a justification.
- `EvalServer/src/app.py:99` — `'UPDATE "' + safe_schema + '"...'`. Confirm `safe_schema` is
  validated upstream; the name suggests it is, but state that in the justification comment.
- `AIGateway/src/crud/spend.py:464` — `"... WHERE " + where_sql`. Confirm `where_sql` is built only
  from static fragments with bound values, not user strings.
- `e20260319200000_fix_fk_references_to_verifywise_schema.py` — `table`/`constraint`/`ref_table`
  concatenated into `ALTER TABLE`. Migration-time, controlled inputs, so a justified suppression is
  acceptable, but say so.

A bare `nosemgrep` on a genuinely dynamic identifier query hides a real (if low, internal-only) risk.
Prefer a one-line justification on each: `# nosemgrep: ... — identifiers validated against allow-list, values bound`.

## The 47 sites (file : anchor line → owning `text(` line)

Apply Recipe A or B at each owning `text(` call so the argument and annotation share the anchor line.

| File | anchor line(s) | owning `text(` line(s) |
|---|---|---|
| AIGateway/src/crud/api_keys.py | 136 | 135 |
| AIGateway/src/crud/budget.py | 146 | 145 |
| AIGateway/src/crud/endpoints.py | 15, 218 | 14, 217 |
| AIGateway/src/crud/guardrails.py | 153 | 152 |
| AIGateway/src/crud/mcp_approvals.py | 163, 205, 251 | 162, 203, 248 |
| AIGateway/src/crud/mcp_servers.py | 245 | 244 |
| AIGateway/src/crud/mcp_tools.py | 213 | 212 |
| AIGateway/src/crud/prompts.py | 159, 570 | 158, 568 |
| AIGateway/src/crud/risk.py | 109 | 108 |
| AIGateway/src/crud/spend.py | 465, 472 | 464, 470 |
| AIGateway/src/utils/batch_delete.py | 30 | 29 |
| EvalServer/src/app.py | 100 | 99 (dynamic — validate `safe_schema`) |
| EvalServer/src/crud/bias_audits.py | 124, 196 | 123, 194 |
| EvalServer/src/crud/deepeval_arena.py | 183 | 182 |
| EvalServer/src/crud/deepeval_datasets.py | 110 | 109 |
| EvalServer/src/crud/deepeval_models.py | 159 | 158 |
| EvalServer/src/crud/deepeval_projects.py | 207 | 206 |
| EvalServer/src/crud/deepeval_scorers.py | 227 | 226 |
| EvalServer/src/crud/evaluation_logs.py | 137, 194, 279, 435, 484, 523, 572 | 136, 193, 277, 433, 482, 520, 569 |
| EvalServer/src/crud/reports.py | 42, 300 | 41, 298 |
| EvalServer/src/database/migrations/versions/c20260303115117_create_shared_schema_tables.py | 431 | 430 |
| EvalServer/src/database/migrations/versions/e20260319200000_fix_fk_references_to_verifywise_schema.py | 49, 52, 67, 69 | 48, 50, 65, 65 (dynamic — controlled, justify) |
| EvalServer/src/scripts/migrate_to_shared_schema.py | 162, 168, 270, 370, 443, 454, 547, 734, 790 | 161, 166, 267, 366, 439, 449, ~544, ~731, ~787 (several dynamic — allow-list identifiers) |

## Verify before re-requesting review

```bash
# From repo root, run the same rule locally over the changed Python:
semgrep --config "p/python" --include "*.py" AIGateway EvalServer \
  | grep -c avoid-sqlalchemy-text        # expect 0 findings after the fix

# or target the exact rule:
semgrep --config "r/python.sqlalchemy.security.audit.avoid-sqlalchemy-text" AIGateway EvalServer
```

Expected result: 0 `avoid-sqlalchemy-text` findings, Semgrep OSS check green.

## Also in scope for this PR before merge (from the review, not this rule)

1. Remove repo-root scratch files: `fetch_code_scanning.py`, `analyze_code_scanning.py`,
   `code_scanning_web_pages.json`, `MULTI_AGENT_PLAN.md` (move to `docs/security/` if they must stay).
2. Revert the `agent.md` overwrite — it replaces a 505-line security validation guide from branch
   `mo-382`; the real report already exists at `docs/security/code-scanning-remediation-2026-08-13.md`.
3. De-duplicate the doubled `nosemgrep` justification block in `Servers/controllers/shareLink.ctrl.ts`
   (lines 782-784 and 805-807).
4. Correct the PR summary: several SQLAlchemy calls were suppressed, not "replaced with parameterized
   queries."
