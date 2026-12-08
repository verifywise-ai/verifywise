# ADR 0002: Retire the Backend Repository Pattern

- **Status:** Accepted
- **Date:** 2026-12-07
- **Branch:** `chore/4618-retire-repository-pattern`

## Context

`Servers/repositories/` was introduced as the start of a repository pattern
(commit `f9bfacee79`) but was never adopted: at the time of this decision it
contains exactly one implementation file (`file.repository.ts`, ~1,500 lines)
plus an `index.ts` barrel that nothing imports. The de-facto data layer of the
backend is `utils/*.utils.ts` raw SQL (225+ files), and the documented
architecture in `Servers/CLAUDE.md` (Route -> Controller -> Utils -> Model)
has no repository layer at all.

Three coexisting data-access homes with three naming schemes
(`*.repository.ts` + barrel, `*.utils.ts`, mixed `*.service.ts` /
`*Service.ts`) force every contributor to guess where new data access belongs,
and the single repository file already drifted from its utils-layer
counterpart (`utils/fileUpload.utils.ts` duplicates part of its surface with
different transaction, cleanup, and validation behavior, and
`utils/files/evidenceFiles.utils.ts` carries a third copy of the entity-link
functions).

Issue verifywise-ai/verifywise#4618 item 5 asks for an explicit decision:
establish the pattern or formally retire it.

## Decision

### 1. The repository pattern is retired

`Servers/repositories/` is removed. There is no repository layer; data access
lives in `utils/` and business logic in `services/`, exactly as documented in
`Servers/CLAUDE.md`.

### 2. `file.repository.ts` moves into the utils layer, renamed to convention

The file's functionality (org/project file CRUD, content search, access logs,
metadata, previews/versions, entity links) is the file-domain data layer and
is kept intact - behavior, SQL, function names, and exports are unchanged.
It moves to `Servers/utils/files/file.utils.ts` (matching the `*.utils.ts`
naming convention and the existing `utils/files/` domain folder), and its
tests move to `Servers/utils/files/__tests__/`. This preserves the unique
test coverage the repository tests hold (org_id projection regression guard,
storage-provider routing, external-object cleanup), and all 10 importer files
change only their import paths.

### 3. Layer contract going forward

- **`Servers/utils/`** - all data access: raw SQL via `sequelize.query()` with
  `:replacements`, one `*.utils.ts` per domain (subfolders like `utils/files/`
  for large domains). No HTTP types, no request/response objects.
- **`Servers/services/`** - business logic that composes data access
  (`utils/`), external APIs, and domain rules. Controllers stay thin:
  request parse -> service/util call -> `STATUS_CODE[...]` response.

Merging the pre-existing functional drift between `utils/files/file.utils.ts`,
`utils/fileUpload.utils.ts`, and `utils/files/evidenceFiles.utils.ts` is
explicitly out of scope here and is tracked in
[#5683](https://github.com/verifywise-ai/verifywise/issues/5683).

## Consequences

- Contributors have one obvious home for new data access; code review no
  longer needs to arbitrate repository-vs-utils placement.
- The 10 importer files and 2 test files change import paths only; no API
  contract, SQL, or runtime behavior changes.
- History is preserved via `git mv` (follow with `git log --follow`).
- Future services should prefer `*.service.ts` naming; the legacy
  `*Service.ts` files are grandfathered until individually touched.