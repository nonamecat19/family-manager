#!/usr/bin/env bash
set -Eeuo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/family-manager}"
COMPOSE_FILE="${COMPOSE_FILE:-$DEPLOY_DIR/docker-compose.prod.yml}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/family-manager}"

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[fail]\033[0m %s\n' "$*" >&2; exit 1; }

DRILL=0
if [[ ${1:-} == "--drill" ]]; then DRILL=1; shift; fi

DB="${1:-}"
RUN="${2:-latest}"
[[ -n "$DB" ]] || die "usage: $0 [--drill] <database> [backup-run]"
[[ ${EUID} -eq 0 || -n ${BACKUP_SKIP_ROOT_CHECK:-} ]] || die "run this as root"

BACKUP_AGE_IDENTITY="${BACKUP_AGE_IDENTITY:-}"
ARCHIVE="$BACKUP_ROOT/$RUN"
[[ -L "$ARCHIVE" ]] && ARCHIVE=$(readlink -f "$ARCHIVE")
[[ "$ARCHIVE" == *.tar.gz.age && -r "$ARCHIVE" ]] || die "no encrypted backup at $ARCHIVE (available: $(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -name '*.tar.gz.age' -printf '%f ' | sort))"
[[ -n "$BACKUP_AGE_IDENTITY" && -r "$BACKUP_AGE_IDENTITY" ]] || die "set BACKUP_AGE_IDENTITY to the readable age identity file held off this host"
command -v age >/dev/null 2>&1 || die "age not installed"

umask 077
STAGE=$(mktemp -d "${BACKUP_STAGING_DIR:-${TMPDIR:-/tmp}}/fm-restore.XXXXXXXX")
chmod 0700 "$STAGE"
cleanup_stage() { rm -rf -- "$STAGE"; }
trap cleanup_stage EXIT
trap 'exit 1' ERR

age -d -i "$BACKUP_AGE_IDENTITY" "$ARCHIVE" | tar -xzf - -C "$STAGE" --wildcards "*/$DB.dump" \
  || die "could not decrypt $ARCHIVE or it holds no $DB dump"
DUMP=$(find "$STAGE" -name "$DB.dump" -type f | head -n 1)
[[ -n "$DUMP" && -r "$DUMP" ]] || die "no $DB dump inside $ARCHIVE"

cd "$DEPLOY_DIR"
PG=$(docker compose -f "$COMPOSE_FILE" ps -q postgres) || true
[[ -n "$PG" ]] || die "the postgres container is not running"
PGUSER=$(docker exec "$PG" printenv POSTGRES_USER)

psql_q() { docker exec "$PG" psql -U "$PGUSER" -d "$1" -tAc "$2"; }

if (( DRILL )); then
  TARGET="${DB}_restore_drill"
  log "Drill: restoring $DB from $RUN into $TARGET"
  psql_q postgres "DROP DATABASE IF EXISTS \"$TARGET\"" >/dev/null
  psql_q postgres "CREATE DATABASE \"$TARGET\"" >/dev/null
  trap 'docker exec -i "$PG" psql -U "$PGUSER" -d postgres -tAc "DROP DATABASE IF EXISTS \"'"$TARGET"'\"" >/dev/null 2>&1 || true; cleanup_stage' EXIT

  docker exec -i "$PG" pg_restore -U "$PGUSER" -d "$TARGET" --no-owner --no-acl < "$DUMP" \
    || die "restore failed — this backup would not have worked"

  log "Comparing $TARGET against the live $DB"
  fail=0
  mapfile -t tables < <(psql_q "$DB" "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")
  (( ${#tables[@]} > 0 )) || die "the live $DB has no tables to compare against"
  for table in "${tables[@]}"; do
    [[ -n "$table" ]] || continue
    live=$(psql_q "$DB" "SELECT count(*) FROM \"$table\"")
    restored=$(psql_q "$TARGET" "SELECT count(*) FROM \"$table\"")
    if [[ "$live" == "$restored" ]]; then
      printf '    %-24s %8s rows  ok\n' "$table" "$restored"
    else
      printf '    %-24s live %s / restored %s  \033[1;33mDIFFERS\033[0m\n' "$table" "$live" "$restored"
      fail=1
    fi
  done

  if (( fail )); then
    warn "some counts differ. Expected if the database has been written to since the dump;"
    warn "investigate if it has not."
  else
    log "Drill passed: ${#tables[@]} table(s) restored with the same row count."
  fi
  exit 0
fi


warn "This REPLACES the contents of the live '$DB' database with the copy from $RUN."
warn "Stop the services that write to it first, or they will write into a half-restored database:"
warn "  docker compose -f $COMPOSE_FILE stop $DB"
printf '  Type the database name to confirm: '
read -r confirm
[[ "$confirm" == "$DB" ]] || die "aborted"

log "Restoring $DB from $RUN"
docker exec -i "$PG" pg_restore -U "$PGUSER" -d "$DB" \
  --clean --if-exists --no-owner --no-acl --single-transaction < "$DUMP" \
  || die "restore failed — the database was rolled back to its previous contents"

log "Restored. Start the services again and check the data before trusting it."
