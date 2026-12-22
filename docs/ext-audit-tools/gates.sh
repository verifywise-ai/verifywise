#!/bin/zsh
# usage: gates.sh <worktree>
WT=$1; set -o pipefail
step(){ echo "== $1"; }
cd $WT/Servers
step "servers build"; npm run build >/tmp/g_build.log 2>&1 && echo OK || { echo FAIL; tail -20 /tmp/g_build.log; }
step "servers format-check"; npm run format-check 2>&1 | tail -2
step "servers i18n:audit:strict"; npm run i18n:audit:strict 2>&1 | tail -3
step "servers i18n:check-en"; npm run i18n:check-en 2>&1 | tail -2
step "swagger+endpoints"; npm run generate:swagger >/dev/null 2>&1; npm run generate:endpoints >/dev/null 2>&1; git -C $WT status --porcelain | grep -v "^??" || echo "no diff"
step "servers jest unit"; npx jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --detectOpenHandles --forceExit --maxWorkers=2 2>&1 | grep -E "^(Tests:|Test Suites:)|●.*›" | head -30
cd $WT/Clients
step "clients typecheck"; npm run typecheck 2>&1 | tail -3
step "clients i18n:audit:strict"; npm run i18n:audit:strict 2>&1 | tail -4
step "clients format-check"; npm run format-check 2>&1 | tail -2
step "clients vitest"; npx vitest run --maxWorkers=2 2>&1 | grep -E "Test Files|Tests |FAIL" | head -30
step "done"
