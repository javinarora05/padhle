#!/usr/bin/env bash
# Back up a running docker-compose deployment: Postgres + uploaded files/vector index.
#
#   ./scripts/backup.sh                 # writes ./backups/<timestamp>/
#   BACKUP_DIR=/mnt/nas ./scripts/backup.sh
#   KEEP_DAYS=14 ./scripts/backup.sh    # prune backups older than 14 days (default 30)
#
# Restore (stop the backend first: docker compose stop backend):
#   gunzip -c db.sql.gz | docker compose exec -T postgres \
#       sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
#   docker compose run --rm -v "$PWD/<backup>:/backup" --entrypoint sh backend \
#       -c 'cd /app/data && tar -xzf /backup/data.tar.gz'
#
# Schedule it daily, e.g. cron: 15 3 * * * cd /srv/padhle && ./scripts/backup.sh >> backup.log 2>&1
set -euo pipefail

cd "$(dirname "$0")/.."
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ROOT="${BACKUP_DIR:-./backups}"
DEST="$ROOT/$STAMP"
KEEP_DAYS="${KEEP_DAYS:-30}"
mkdir -p "$DEST"

echo "[$STAMP] Dumping Postgres..."
docker compose exec -T postgres \
    sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --clean --if-exists' \
    | gzip -9 > "$DEST/db.sql.gz"

echo "[$STAMP] Archiving uploads and vector index..."
# Read-only snapshot of /app/data (uploads + Chroma) from the backend container.
docker compose exec -T backend sh -c 'cd /app/data && tar -czf - .' > "$DEST/data.tar.gz"

# Integrity checks: fail loudly rather than keep a silently broken backup.
gzip -t "$DEST/db.sql.gz"
tar -tzf "$DEST/data.tar.gz" > /dev/null
if ! gunzip -c "$DEST/db.sql.gz" | grep -q "CREATE TABLE"; then
    echo "Database dump looks empty; check the postgres container." >&2
    exit 1
fi
(cd "$DEST" && sha256sum db.sql.gz data.tar.gz > SHA256SUMS)

echo "[$STAMP] Pruning backups older than $KEEP_DAYS days..."
find "$ROOT" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP_DAYS" -exec rm -rf {} +

du -sh "$DEST"
echo "[$STAMP] Backup complete: $DEST"
