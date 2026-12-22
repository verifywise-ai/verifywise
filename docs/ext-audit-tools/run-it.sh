#!/bin/zsh
# usage: run-it.sh <worktree> <dbname> <regex> [rls]
WT=$1; DBN=$2; PAT=$3; RLS=$4
eval "$(grep -E '^(DB_HOST|DB_PORT|DB_USER|DB_PASSWORD)=' /Users/gorkemcetin/verifywise/Servers/.env | sed 's/^/export /')"
export DB_NAME=$DBN NODE_ENV=test SUPERADMIN_EMAIL=super@local.dev 'SUPERADMIN_PASSWORD=Super123!' \
  JWT_SECRET=test-jwt-secret-key-for-testing-only REFRESH_TOKEN_SECRET=test-refresh-secret-key-for-testing-only \
  'ENCRYPTION_KEY=default-key-change-this-in-production-32chars!!' DB_APP_PASSWORD=test-app-role-password-for-ci
[ "$RLS" = "rls" ] && export RLS_ENFORCEMENT_ENABLED=true
cd $WT/Servers && npm run test:integration -- --testPathPatterns="$PAT" 2>&1 | grep -vE "^\s*$" | tail -40
