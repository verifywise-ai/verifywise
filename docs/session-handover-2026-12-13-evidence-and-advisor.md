# Handover 2026-12-13: advisor and File Manager PRs open

Replaces every earlier 2026-12-13 evidence handover.

## Status

#5710 and #5711 are MERGED. #5729 and #5730 are open; check CI with `gh pr checks 5729` and `gh pr checks 5730`. The user merges them, in any order.

- #5729 `fix/advisor-evidence-dataset-writes`: advisor evidence, dataset and model file changes follow the screens' rules.
- #5730 `fix/file-manager-list-access` (`35e225b232`, CI 26 pass, 2 skipped): file lists, versions, folder lists and counts show only files the person can open; deleting a folder that holds other files is refused.

## Decisions

- A folder holding files the person cannot open cannot be deleted by them (403, ask an Admin): chosen in #5730 because such a folder can look empty.
- Content search is unchanged: it covers only files outside use cases.

## Traps and hard-won facts

- **Intermittent integration failures here are timeouts of the test cleanup, not app locks.** `cleanupDatabase` truncates with CASCADE and took over 60 s at load 70 with no blocker in `pg_stat_activity`; suites with a 60 s limit then fail in a chain, untouched ones included. The new test file uses 120 s. Check `uptime` first; don't run these above about load 30. Closing the laptop lid also freezes a run.
- `gateB.sh` prints only failure names; rerun with full output to see a cause.
- `evidence_hub_single_mapping_check`: a row links to models or training or risks, never more than one kind.
- Earlier claim corrected: a partial advisor update did not clear links, it failed ("Named replacement has no entry"); only an update with all three fields cleared them.
- The wrapper is in its own file because `modelWriteScope.ts` is imported by the approval code that `createWriteTool` loads (import cycle).
- Never plain `npx jest` in Servers (can wipe the dev DB). `/code-review` can reset a worktree: don't edit or test there while it runs.

- Run `npm run i18n:check-en` in Servers for any new message, advisor tools included (missed on #5729).

## Open items (waiting for the user, never in public PR text)

See memory `file-organization-check-5708.md`.
