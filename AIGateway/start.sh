#!/bin/sh
set -e

echo "Waiting for main server to create required tables..."

DELAY=2
MAX_DELAY=30
ATTEMPT=1

until python -c "
import asyncio, asyncpg, os, sys
from database.db_ssl import database_ssl

async def check():
    conn = await asyncpg.connect(
        host=os.environ['DB_HOST'],
        port=int(os.environ.get('DB_PORT', 5432)),
        user=os.environ['DB_USER'],
        password=os.environ['DB_PASSWORD'],
        database=os.environ['DB_NAME'],
        **database_ssl()
    )
    exists = await conn.fetchval(
        \"SELECT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema='verifywise' AND table_name='organizations')\"
    )
    await conn.close()
    if not exists:
        raise SystemExit(1)

try:
    asyncio.run(check())
except Exception as error:
    print(f'Could not read the database: {type(error).__name__}: {error}')
    sys.exit(1)
" 2>/dev/null; do
  echo "Attempt $ATTEMPT: organizations table not ready, retrying in ${DELAY}s..."
  sleep $DELAY
  ATTEMPT=$((ATTEMPT + 1))
  DELAY=$((DELAY * 2))
  if [ $DELAY -gt $MAX_DELAY ]; then
    DELAY=$MAX_DELAY
  fi
done

echo "Tables ready! Running AI Gateway migrations..."
alembic upgrade head

# One process uses one CPU core. AI_GATEWAY_WORKERS starts more of them in
# this container; each loads its own PII engine and opens its own database
# pool. Anything that is not a whole number above 0 falls back to 1.
WORKERS="${AI_GATEWAY_WORKERS:-1}"
case "$WORKERS" in
  ''|*[!0-9]*|0*)
    echo "AI_GATEWAY_WORKERS=\"$WORKERS\" is not a whole number above 0; using 1"
    WORKERS=1
    ;;
esac

echo "Starting AI Gateway with $WORKERS worker(s)..."
exec uvicorn app:app --host 0.0.0.0 --port 8100 --workers "$WORKERS"
