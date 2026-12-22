#!/bin/bash
# usage: it.sh off|on <regex>
cd /Users/gorkemcetin/verifywise-advisor-writes/Servers || exit 1
while IFS='=' read -r k v; do case "$k" in DB_HOST|DB_PORT|DB_USER|DB_PASSWORD) v="${v%\"}"; export "$k=${v#\"}";; esac; done < /Users/gorkemcetin/verifywise/Servers/.env
export DB_NAME=verifywise_it_advisor_writes NODE_ENV=test SUPERADMIN_EMAIL=super@local.dev SUPERADMIN_PASSWORD='Super123!' JWT_SECRET=test-jwt REFRESH_TOKEN_SECRET=test-refresh ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!' DB_APP_PASSWORD=test-app-role-password-for-ci
if [ "$1" = on ]; then export RLS_ENFORCEMENT_ENABLED=true DB_APP_USER=verifywise_app; fi
shift
node --max-old-space-size=8192 node_modules/jest/bin/jest.js --config jest.config.js --globalSetup="<rootDir>/tests/integration/globalSetup.js" --testMatch="**/tests/integration/**/*.test.ts" --runInBand --forceExit "$@"
