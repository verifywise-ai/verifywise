# Session handover — 2026-08-22

## Status
Safe to stop. Everything this session touched is merged, applied live, or saved to disk. No uncommitted tracked work, nothing half-applied. There is **no single blocking next action** — the session completed a series of discrete, independent tasks. Pick up whichever thread you want (see *What is next*).

## Verified state
| Item | Value |
|---|---|
| Branch | `develop` |
| HEAD | `653e52237` |
| Unpushed commits | **0** (`@{u}..HEAD` empty) |
| Tracked tree changes | **none** |
| Untracked files | 68 (session artifacts: screenshots + `docs/research/*.md` + blog draft; none staged, intentional) |
| Gates | **Not run this session** — no source code was changed on `develop` (only GitHub release bodies + local untracked docs). The one code change (litellm bump) shipped via PR #4514 whose CI was 7/7 green before merge. |
| Running processes | none started by me that need to persist |
| DB / external state | not mutated |
| Releases v2.4.1 / v2.5 | both now begin with `## What's new` (verified live via `gh release view`) |
| PRs #4443 / #4460 / #4514 | all **MERGED** (verified) |
| Gauntlet skills | count-loc=green, humanizer=green, civicone-data-import=yellow, verifywise-pdf=red |
| Installed skills | count-loc SKILL.md 2517b (minimal-D), humanizer SKILL.md 7343b (minimal-D; see Traps re size) |

## What is done (this session)
- **litellm bump** — `AIGateway/requirements.txt` `1.89.3 → 1.97.0`, commit `9ac962737` on branch `chore/bump-litellm-1.97.0`, shipped as **PR #4514 (MERGED)**. CI 7/7 green incl. AIGateway pytest.
- **PR #4460 deep review** — posted 2 comments (`gorkem-bwl`): main review (47 mis-placed `nosemgrep` diagnosis + fix recipe + 4 cleanup items) and the full 47-site anchor→owner table. Fix guide saved at `docs/research/pr4460-nosemgrep-placement-fix.md` (untracked). PR since MERGED by others.
- **PR #4450** — reviewed (Dependabot uvicorn bump), advised safe-to-merge; no action taken. (Different PR from #4460 despite my earlier phrasing.)
- **DORA analysis** — SEO + strategy assessment via openseo. Verdict: build as FS deal-enablement (stacks with MRM), NOT an SEO play; real opportunity = operational-resilience/TPRM cluster. Saved: `docs/research/dora-module-seo-opportunity-2026-08-11.md` + memory `dora-module-seo-research.md` + MEMORY.md line.
- **DORA blog post** — contrarian "Stop shopping for DORA compliance software", full content-pipeline (research→draft→independent fact-check→SEO review→apply→humanizer) + inline SVG. Draft: `docs/research/drafts/stop-shopping-for-dora-compliance-software.mdx` (untracked, NOT published; website repo is user's to touch).
- **Release notes v2.4.1 + v2.5** — prepended a `## What's new` section (summary paragraph + plain bullets) matching v2.4's format, above the existing auto-generated `## What's Changed`. Applied live via `gh release edit`. Humanized (score → 11 Human) before applying. Truthful-copy verified against actual merged PRs + repo tree.
- **Skill Gauntlet** — count-loc and humanizer both completed → **green, minimal-D installed** (reversible; originals backed up at `~/.claude/skill-gauntlet/originals/`). Full results in `~/.claude/skill-gauntlet/work/<skill>/*RESULT.json`.

## What is next (independent threads — pick one)
- **Gauntlet, next skill:** `civicone-data-import` is `yellow` (queued), `verifywise-pdf` is `red`. Resume phrase below. State: `~/.claude/skill-gauntlet/state/gauntlet.json`. Runners: `run_trials_prose.sh` (prose) / `run_trials2.sh` (one-line), judge builders `build_*_judging.py`.
- **DORA blog:** draft is publish-ready at `docs/research/drafts/stop-shopping-for-dora-compliance-software.mdx`. Next action if resuming = user moves it to the website repo (`~/website/verifywise/content/blog/`) and publishes; assistant must NOT commit to website repo.
- **DORA module build:** if greenlit, lead with a Register-of-Information generator off the Vendors module; see `docs/research/dora-module-seo-opportunity-2026-08-11.md`.
- **Nothing forced.** All PRs merged, both releases fixed.

## Decisions already made — do not relitigate
- **Release notes format = v2.4's:** prepend `## What's new` (summary + plain bullets), keep the auto-generated `## What's Changed` and `Full Changelog` footer untouched. User confirmed by pointing at v2.4 as the model.
- **Truthful copy is mandatory in release notes/blog:** every feature claim verified against merged PRs and the repo tree; removals framed as removals ("regulations detached from use cases"), no invented EU AI Act/ISO/SOC2/"certified" claims. (Memory: `feedback_truthful_copy`.)
- **litellm → 1.97.0 (not latest-floating):** exact pin; deep-checked — zero in-window CVEs (1.89.3 already above the highest-patched advisory 1.84.0), the 1.95.0 fallbacks key-exposure hardening touches our code path, no breaking change to our SDK surface. User approved the bump, push, and PR explicitly.
- **DORA = EU Digital Operational Resilience Act** (not DevOps DORA metrics); build for deal-enablement, blog targets "operational resilience" cluster not saturated "what is DORA". User chose contrarian angle + sharp voice.
- **Gauntlet thesis validated both directions:** count-loc (procedure model already knows → retire procedure, keep repo facts) and humanizer (knowledge model lacks → keep catalog, cut worked examples). Both → install minimal-D. Blind Sonnet-5 judging, held-out confirmed.
- **PR review comments post as plain comments, not formal "Request changes" reviews**, and never mention how the analysis was produced.
- **Never commit to the website repo** (`~/website/verifywise`) — user handles publishing. (Memory.)

## Traps and hard-won facts
- **`gh api ... --job <check-run-id>` 404s for check-runs** (e.g. Semgrep OSS). Use `gh api repos/.../check-runs/<id>` and `.../check-runs/<id>/annotations` instead. Job *names* mislead; the real failing step is often nested.
- **Semgrep `nosemgrep` anchors to the line the finding reports, not the `text(` keyword line.** For multi-line `text(` calls the finding lands on the argument line below, so a comment on the `text(` line never suppresses. Fix = collapse so the argument starts on the same physical line as `text(`, annotate that line. This was the root cause of #4460's 47 failures.
- **f-strings can't contain backslashes** — several inline `python3 -c` calls died on `\"` inside f-strings. Write the script to a file (heredoc) and pass vars via `sys.argv`, don't rely on shell var expansion inside the heredoc body.
- **`bash -c "...$BIGVAR..."` with 30KB+ inlined content silently dies** (shell quoting on backticks/`$`/quotes in the payload). Pass big payloads via a file + `$(cat file)`, or write to a file and read it in the script. This killed the first humanizer benchmark-audit launch.
- **`run_trials2.sh` collapses newlines** (`" ".join(prompt.split())`) — fine for count-loc's one-line prompts, DESTROYS prose. Wrote `run_trials_prose.sh` (temp-file per prompt, byte-exact) for humanizer. Use the prose runner for any prose skill.
- **LLM-generated JSON with long text payloads breaks `json.loads`** (unescaped quotes/newlines in string values). For the humanizer benchmark, had the model emit a Python script that builds the dict with triple-quoted strings, then executed it — sidesteps escaping entirely.
- **The model sometimes writes its output to a file in the repo root instead of returning it inline** (the benchmark generator wrote `humanizer_bench.py` to repo root). Check for and relocate stray files after such calls.
- **openseo `research_keywords` returns 50-250KB** → exceeds tool token cap, auto-saved to a file; parse with a script, don't read raw. Broad seeds ("DORA compliance software") bleed into unrelated clusters ("accounting software") — use precise seeds.
- **humanizer live SKILL.md is 7343b, not the 5556b I installed.** Header + tell-catalog confirm it's still minimal-D; the delta is almost certainly a git-backed-skill pull (the skill dir is a git repo). Not a revert — but if behaviour seems off, diff against `~/.claude/skill-gauntlet/work/humanizer/candidates/SKILL-minimal-D.md`.
- **#4460's scratch files DID merge into develop** (`analyze_code_scanning.py`, `fetch_code_scanning.py`, `code_scanning_web_pages.json` now in repo root). I flagged them as should-remove in review; they landed anyway. Not my call to revert.

## Open items
- **[not blocking] DORA blog unpublished** — draft ready; user publishes to website repo.
- **[not blocking] Gauntlet incomplete** — civicone-data-import (yellow) + verifywise-pdf (red) not started.
- **[not blocking] Repo-root scratch files from #4460** — `analyze_code_scanning.py`, `fetch_code_scanning.py`, `code_scanning_web_pages.json` now tracked in develop; cleanup is a maintainer decision.
- **[not blocking] openseo credits** — ~8,000 remaining; DORA follow-ups (operational-resilience content map, onetrust authority gap, EU-local volumes) noted in the research file if revisited.
- **[verified, no action] PR #4443** — MERGED (was the parked blocker from the prior handover; resolved by others).

---
It is safe to `/clear`.

Resume phrases:
- **Gauntlet:** *"Resume the Skill Gauntlet — start civicone-data-import (next after count-loc + humanizer, both green/installed); state in ~/.claude/skill-gauntlet/state/gauntlet.json, see docs/session-handover-2026-08-22.md"*
- **DORA blog:** *"The DORA blog draft is at docs/research/drafts/stop-shopping-for-dora-compliance-software.mdx — help me publish it to the website repo; see docs/session-handover-2026-08-22.md"*
