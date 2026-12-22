#!/bin/zsh
# usage: q.sh "SQL"
eval "$(grep -E '^(DB_HOST|DB_PORT|DB_USER|DB_PASSWORD|DB_NAME)=' /Users/gorkemcetin/verifywise/Servers/.env | sed 's/^/export /')"
PGPASSWORD="$DB_PASSWORD" psql -h "${DB_HOST:-localhost}" -p "${DB_PORT:-5432}" -U "$DB_USER" -d "$DB_NAME" -P pager=off -c "$1"
