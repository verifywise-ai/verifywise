# Handoff: expose `watchUrl` / `watchability` in the app (Regulations Tracker)

**Status:** website-side schema landed; app-side is OPTIONAL and not started.
**Date:** 2026-06-29
**Other repo:** `/Users/gorkemcetin/website/verifywise` (the feed publisher)

## What already exists (website repo — done)

The `Regulation` model now carries two new fields (`lib/regulations-data.ts`):

```ts
watchability?: "watchable" | "homepage-only" | "no-reliable-source";
watchUrl?: string; // present only when the watch page differs from sourceUrl
```

Meaning:
- `sourceUrl` = the **citation** (where we link the source).
- `watchUrl` = the page we'd actually **monitor for changes** — often different
  (e.g. cite UK AISI's GOV.UK org page, but watch its `.atom` feed).
- `watchability` tier: `watchable` (a real change-surfacing page exists),
  `homepage-only` (best we have is an agency homepage), `no-reliable-source`.
  Absent ⇒ not yet assessed; treat as `homepage-only`.

The refresh agent (`regulations-pipeline/refresh-regulations.js`) is already steered
to prefer `watchUrl` when researching.

## ⚠️ Critical: these fields are NOT in the feed yet

By design, `watchUrl`/`watchability` were **deliberately left out of the feed
serializer** (`lib/regulations-feed.ts` → `toFeedRegulation`). Reason: the change
hash is `countryHash()` = `hashRecord(toFeedCountry(...))`, which hashes the **feed
shape**. Anything added to the feed serializer enters the hash, so editing a
`watchUrl` would fire a **phantom "regulation changed" alert** to every org tracking
that country.

## To expose in the app (this repo), do this — in order

1. **Website repo first** — add the fields to `FeedRegulation` and `toFeedRegulation`
   in `lib/regulations-feed.ts`, BUT keep them out of the hash. Two safe options:
   - (a) Compute `countryHash` over a hash-specific projection that omits the two
     fields, OR
   - (b) strip them in `toFeedCountry` before `hashRecord` and re-attach after.
   Whichever you pick, add a test in `lib/regulations-feed.test.ts` asserting that
   changing only `watchUrl` does NOT change `countryHash`. This is the load-bearing
   guarantee — do not skip the test.

2. **App repo (here)** — the consumer is `regulationsTrackerFeed.ts` (parses
   `verifywise.ai/api/regulations`). Add `watchUrl?`/`watchability?` to the parsed
   regulation type. The feed addition is additive, so old app builds keep working.

3. **App UI** — surface on the tracker detail page (`/regulations-tracker/<slug>`):
   a "What we monitor" line linking `watchUrl` (fall back to `sourceUrl` when absent),
   optionally a small badge for the `watchability` tier.

## Not done anywhere yet: populating the actual watch URLs

The 2026-06-29 audit found 44 regs whose watch page differs from their citation, but
**that per-URL data was never persisted to a file** — it lived in a session that's
gone. Do NOT hand-type the 44 URLs from memory (fabrication risk on a compliance
product). Re-derive them by re-running the audit research method (deferred follow-up
#2 in the website repo's `project_regulations_source_audit` memory) and land the
values via the normal proposal pipeline.
