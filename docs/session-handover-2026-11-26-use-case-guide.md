# Handover 2026-11-26: use case demo guide for Mohammad

## Status
UPDATE 2026-11-26 (later): local develop pulled to dd0a4029e0 (3 migrations applied on watch restart, no npm changes), #5556 MERGED, shots 33/34 recaptured with the readiness delete icon, "newer builds" bullet removed, caption explains who can delete, single file rebuilt and render-checked. Only user review left. The two deliverables (VerifyWise-use-case-demo-guide.html, kimi-setup-prompt.md) were MOVED to ~/Desktop; source index.html + img/ stay in docs/demos. uc-inline.py rebuilds the single file back into docs/demos, not the Desktop.

Safe to stop. The guide is built. Next action: the user reviews `docs/demos/2026-12-use-case-demo/VerifyWise-use-case-demo-guide.html` and sends it plus `kimi-setup-prompt.md` to Mohammad, or asks for changes.

## Verified state
| Item | State |
|---|---|
| Main checkout `~/verifywise` | `develop` at d955a660d7, 0 ahead of origin/develop. Tracked changes are not mine (`.claude/scheduled_tasks.lock` deleted, `.claude/settings.json` modified); leave them. Local develop is BEHIND origin: #5559 (readiness delete), #5555 and #5557 are merged on GitHub but not pulled. |
| Guide files (untracked by design, `docs/demos/` is never committed) | `docs/demos/2026-12-use-case-demo/index.html` (source, 55 KB), `img/` (40 PNGs at 2x), `VerifyWise-use-case-demo-guide.html` (single file, 5.2 MB, 38 images inlined as WebP q90), `kimi-setup-prompt.md` (6.4 KB). |
| Guide checks | Rendered with Playwright: 0 page errors, 0 missing images, no horizontal overflow at 390px. "Broken images 1" is the empty lightbox `<img>`, expected. Humanizer pass done; remaining "still" hits are the product's own "Still-live check" / "Confirm still live" labels. |
| Gates | None run: no product code changed this session. |
| Services | :3000 /health/live 200, :5173, :8000, :8100 up (background shells from /run-verifywise in this session, running develop d955a660d7; they end with the session). |
| DB | No writes this session. Screenshot runs only opened dialogs (Attach workflow, New risk, Review submission, Approval requests) and cancelled. Org 2 Meridian state as in `docs/session-handover-2026-11-25-demo-prep.md` (UC-93 pending approval with workflow 5; intake submission 1 pending, AI-scored; readiness score 23 on UC-91). |
| PRs | #5559, #5555, #5557 MERGED. #5556 (Shadow AI rule actions) OPEN. |
| Subagents / background tasks | None running (ListAgents shows only peer sessions). |

## What is done
- PR #5559 merged (readiness visibility/delete, heat map, intake text); CI was all pass.
- Use case demo guide for Mohammad: sections running order, before the demo (setup for any instance), big picture diagram, use case register and creation, use case page tabs, frameworks (requirements, control drawer, assessments, AI readiness, manage frameworks, org frameworks ISO 42001), CE marking and FRIA, risks (tab, register, new risk form, mitigation, inheritance), intake (builder, public form, review + suggested risks, submissions, oversight), approvals and lifecycle (workflows, attach, approval requests, live/retire, still-live check, monitoring, roles, risks by stage), Q&A.
- Kimi prompt: browser steps to recreate the demo state on any instance, rules (no deletes, do not approve), final check list.

## What is next
1. User review. To change a screenshot: edit `SHOTS` in `.playwright-mcp/uc-shots.mjs`, run `node .playwright-mcp/uc-shots.mjs <name-filter>` (logs in as demo-admin@verifywise.local / DemoAdmin#1 against localhost:5173, 1440x900 at deviceScaleFactor 2, crops sidebar).
2. After any edit to `index.html` or `img/`: `python3 .playwright-mcp/uc-inline.py` (rebuilds the single file), then `node .playwright-mcp/uc-guide-shot.mjs` (renders review shots into the scratchpad, prints errors/broken/overflow).
3. Optional: pull develop (+ `npm install` in Servers) so local has #5559; then recapture `33-fw-readiness`/`34` to show the delete icon and drop the "Differences you may see" readiness bullet. Ask first: it changes the user's demo environment.

## Decisions already made — do not relitigate
- Separate guide for Mohammad, use-case scope only (no Shadow AI, AI Detection, model/AI app deep dives). Reused wording from the 2026-11-26 guide (`docs/demos/2026-11-26-ai-lifecycle-demo/index.html`).
- The setup goes inside the guide ("Before the demo") AND as a separate Kimi prompt file (user's request). The LLM key is given in chat, never written to a file.
- Screenshots come from local Meridian org 2 on d955a660d7; the guide notes that newer builds show a readiness delete icon and tooltips.
- Sharper shots = 2x device scale, sidebar and right rail cropped, dialogs captured as elements, bottom whitespace trimmed, WebP q90 inlined.

## Traps and hard-won facts
- The fact-sheet subagent read the local checkout (pre-#5559), so it reported "no readiness delete" and "heat map cells clickable". Both are wrong on current develop.
- Facts that look obvious but are not: risk level = likelihood + 3 x severity (not a product); the Monitoring tab is post-market monitoring (the still-live check is on Overview + Settings › Organization); the use case risks tab has no add button (add in AI risks › Add new risk); the org-wide readiness dashboard is behind a false flag; FRIA has no export; intake has no "request more info"; the approving reviewer becomes the use case owner.
- ISO 42001 / ISO 27001 / NIST AI RMF are organization-level: UC-92's Frameworks tab shows "Framework not found" for them. Use `/framework` instead.
- The floating bubble in dev screenshots is the TanStack Query devtools button (dev builds only); `uc-shots.mjs` hides `.tsqd-open-btn-container`.
- Scrolling inside an MUI dialog needs scrolling its inner scroll container; `scrollIntoViewIfNeeded` did nothing.
- The Playwright MCP browser was logged into another org; log in fresh as demo-admin for org 2.

## Open items
- Not blocking: guide not yet reviewed by the user.
- Not blocking: local develop is behind origin (#5559 not pulled); readiness screenshots lack the delete icon.
- Not blocking: #5556 open, user merges.
- Unverified: whether Mohammad presents from a hosted instance or a local install. The guide and Kimi prompt cover both.
- Unverified: the exact cron time of the still-live sweep (guide only says "every 30, 90 or 180 days").
