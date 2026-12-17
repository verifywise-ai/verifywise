# Plan — #4619 item 7: Authoring-time jsx-a11y lint

- **Branch:** `feature/4619-jsx-a11y-lint` (off `develop`)
- **Size:** Small
- **Gate mode:** Interactive — stop for review after every task. Do not auto-advance.
- **Status:** Tasks 1–3 done.

Config only. Add `eslint-plugin-jsx-a11y` and turn on its recommended rules at `warn`. No product component edits. No rule is set to `error`. Harsh’s `no-explicit-any` ratchet ([#4618](https://github.com/verifywise-ai/verifywise/issues/4618) item 11) also edits `Clients/eslint.config.js`; leave that rule as it is.

`docs/agent/plan-template.md`, `docs/agent/ci-local-parity.md`, and `docs/agent/repo-map.md` are not in this repo. CI below is taken from `.github/workflows/frontend-checks.yml`. No org-scoped table and no route, so tenant isolation and swagger regeneration do not apply.

## Decision

Install `eslint-plugin-jsx-a11y@^6.10.2` in `Clients/package.json` **devDependencies**, next to `eslint`. The issue asks for a dev dependency. The audit gate (`scripts/security/npm-audit-gate.js`) runs `npm audit --omit=dev`, so a devDependency stays out of that gate. Do not move `eslint-plugin-react-hooks` or `eslint-plugin-react-refresh`; they already live in `dependencies`.

The published plugin (6.10.2) is the latest. Its peer range is ESLint `^3` through `^9`. Clients is on ESLint `^10.16.0`. `Clients/.npmrc` sets `legacy-peer-deps=true`, and frontend CI installs with `npm ci --legacy-peer-deps`, so the install is allowed. Do not downgrade ESLint. If the plugin fails to load under ESLint 10, stop and report that; do not switch the config to `error` or skip the plugin.

`flatConfigs.recommended` sets its rules to `error` (with a few already `off`, and several as `['error', options]`). Spreading that object in as its own config entry would fail `npm run lint -- --quiet` on the existing backlog. Register the plugin on the existing `**/*.{ts,tsx}` block and copy `flatConfigs.recommended.rules` with severity rewritten:

- `'error'` or `2` → `'warn'`
- `['error', ...options]` → `['warn', ...options]` (keep the recommended options)
- `'off'` stays `'off'` (`anchor-ambiguous-text`, `label-has-for`, `control-has-associated-label`)

Do not enable `strict`. Do not add a `files` override that turns any jsx-a11y rule off for tests, Style Guide, or palette. The same warn set applies everywhere the current config already lints `*.ts` / `*.tsx`.

## Acceptance criteria

| # | Criterion | Task |
| --- | --- | --- |
| 1 | `eslint-plugin-jsx-a11y` is a Clients devDependency and `Clients/eslint.config.js` enables its recommended rules | 1, 2 |
| 2 | Those findings are `warn`. Rules the recommended set leaves `off` stay `off`. Nothing is `error` | 2 |
| 3 | New `*.ts` / `*.tsx` is linted by those rules (same files the current config already lints) | 2 |
| 4 | `npm run lint -- --quiet` exits 0, so frontend CI and the pre-commit hook stay green | 3 |
| 5 | No file under `Clients/src/` is edited | 3 |

## Wave 1 — Dependency

### Task 1 — Add the devDependency ☒

Done. No deviation. `eslint-plugin-jsx-a11y@6.10.2` is a devDependency. The lockfile adds that package and its transitive tree only (95 new entries, no version bumps of existing packages). Overrides and the TypeScript alias were left as they were.

From `Clients/`:

```bash
npm install -D eslint-plugin-jsx-a11y@^6.10.2
```

**Files**

- `Clients/package.json` — `devDependencies` only
- `Clients/package-lock.json`

Do not edit `overrides`, the `typescript` alias, or `@typescript/native`.

**Verify** (from `Clients/`)

```bash
npm ls eslint-plugin-jsx-a11y
node -e "const p=require('./package.json'); if(!p.devDependencies['eslint-plugin-jsx-a11y']) process.exit(1)"
```

`git diff --name-only` is only those two files.

## Wave 2 — Config

### Task 2 — Enable recommended rules at warn ☒

Done. No deviation. Default import exposes `flatConfigs`. All 34 recommended rules resolve to warn or off. `alt-text` is warn. `label-has-for`, `anchor-ambiguous-text`, and `control-has-associated-label` stay off (the last one is `['off', options]`, so the rewrite keeps an off array as off). `npm run lint -- --quiet` exits 0. `@typescript-eslint/no-explicit-any` and the React Compiler warn list were not changed.

**File:** `Clients/eslint.config.js`

The config is ESM (`"type": "module"`). The plugin is CommonJS (`lib/index.js`, `module.exports` includes `rules`, `configs`, and `flatConfigs`).

```js
import jsxA11y from "eslint-plugin-jsx-a11y";
```

If that default import does not expose `flatConfigs`, use `createRequire` from `node:module` instead of changing the package. Then, inside the existing `files: ["**/*.{ts,tsx}"]` block:

- add `"jsx-a11y": jsxA11y` to `plugins`
- spread the rewritten recommended rules into `rules`, above the React Compiler warn list

Keep a short comment: recommended severities are rewritten to `warn` so the existing backlog does not fail CI (`--quiet`) or pre-commit; raise a rule to `error` only after its findings are fixed. Do not change `@typescript-eslint/no-explicit-any` or the React Compiler warn list.

**Verify** (from `Clients/`)

```bash
npx eslint --print-config src/main.tsx | node -e '
let raw = "";
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  const rules = JSON.parse(raw).rules;
  const keys = Object.keys(rules).filter((name) => name.startsWith("jsx-a11y/"));
  if (keys.length < 30) {
    console.error("expected the recommended set, got", keys.length);
    process.exit(1);
  }
  const severity = (value) => Array.isArray(value) ? value[0] : value;
  const rank = { off: 0, warn: 1, error: 2, 0: 0, 1: 1, 2: 2 };
  for (const name of keys) {
    const level = rank[severity(rules[name])];
    if (level === undefined || level > 1) {
      console.error(name, rules[name]);
      process.exit(1);
    }
  }
  if (rank[severity(rules["jsx-a11y/alt-text"])] !== 1) process.exit(1);
  if (rank[severity(rules["jsx-a11y/label-has-for"])] !== 0) process.exit(1);
  if (rank[severity(rules["jsx-a11y/anchor-ambiguous-text"])] !== 0) process.exit(1);
  console.log("ok", keys.length);
});
'
npm run lint -- --quiet
```

`npm run lint` without `--quiet` may print a large warn backlog and must still exit 0. Use `--quiet` here; that is the CI command. Do not pass `--fix`. Do not edit files the warnings point at.

## Wave 3 — Docs and review

### Task 3 — Record the warn backlog and check the criteria ☒

Done. No deviation. `Clients/CLAUDE.md` Last Updated is 2026-12-17, and the lint paragraph records the jsx-a11y warn backlog. `npm run format-check`, `npm run typecheck`, and `npm run lint -- --quiet` all exit 0.

## Review record

| # | Criterion | Result |
| --- | --- | --- |
| 1 | DevDependency and recommended rules enabled | Pass. `eslint-plugin-jsx-a11y@^6.10.2` in `devDependencies`. `eslint.config.js` spreads `flatConfigs.recommended.rules` after the warn rewrite. Resolved config: 34 `jsx-a11y/*` rules, `alt-text` warn. |
| 2 | Warn, off stays off, nothing is error | Pass. Print-config ranks every `jsx-a11y/*` rule at warn or off. `label-has-for` and `anchor-ambiguous-text` are off. `control-has-associated-label` stays `['off', options]`. |
| 3 | New `*.ts` / `*.tsx` is linted | Pass. Rules sit on the existing `files: ["**/*.{ts,tsx}"]` block. |
| 4 | Quiet lint exits 0 | Pass. `npm run lint -- --quiet` exits 0 after the config change and again in this task. |
| 5 | No `Clients/src/` edits | Pass. Branch diff is `Clients/package.json`, `Clients/package-lock.json`, `Clients/eslint.config.js`, `Clients/CLAUDE.md`, and this plan. |

**File:** `Clients/CLAUDE.md`

Bump **Last Updated** to the day of the edit. In the lint paragraph that already describes the React Compiler warn backlog, add that `eslint-plugin-jsx-a11y` recommended rules are `warn` for the same reason, and that a rule moves to `error` only after its findings are fixed.

**Verify** (from `Clients/`)

```bash
npm run format-check
npm run typecheck
npm run lint -- --quiet
```

From the repo root, `git diff --name-only` is only:

- `Clients/package.json`
- `Clients/package-lock.json`
- `Clients/eslint.config.js`
- `Clients/CLAUDE.md`
- `docs/plans/PLAN-issue-4619-jsx-a11y-lint.md`

No path under `Clients/src/`. Prettier on the four Clients files is clean (`npm run format-check`). This plan does not open a PR.

`npm run test` is Vitest watch and must not be used. Unit tests and Playwright are unchanged. CI will still run them because the path filter is `Clients/**`.

## CI checks that apply

| Check | Workflow | Local command |
| --- | --- | --- |
| Format, types, lint, i18n | `frontend-checks.yml` → Lint, Types & i18n | `npm run format-check`, `npm run typecheck`, `npm run lint -- --quiet`, `npm run i18n:audit:strict` in `Clients/` |
| Unit and component tests | `frontend-checks.yml` → sharded Vitest, then Coverage | Not part of the task loop. No `Clients/src/` change. |
| Bundle size | `frontend-checks.yml` → Bundle Size Budget | Not part of the task loop. DevDependency only. |
| npm audit gate | same lint job, `npm-audit-gate.js` with `--omit=dev` | Not expected to see this package while it stays a devDependency. |
| Playwright e2e | `e2e-tests.yml` (paths include `Clients/**`; draft PRs skip it) | Not part of the task loop. |

Backend, EvalServer, AI Gateway, and GRS workflows do not apply.

## Risks

- ESLint 10 is outside the plugin’s peer range. Install is allowed by `legacy-peer-deps`. A crash at load time stops the work; ESLint stays on 10.
- `anchor-is-valid`, `label-has-associated-control`, `click-events-have-key-events`, and `no-static-element-interactions` will warn on existing MUI and router markup. They stay warnings. This PR does not fix them.
- A merge with Harsh’s `no-explicit-any` edit will conflict in `Clients/eslint.config.js`. Do not change that rule’s severity in this branch.
- Putting the plugin in `dependencies` would pull `axe-core` and `minimatch@3` into the production audit. Keep it a devDependency.
