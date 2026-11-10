#!/usr/bin/env bash
set -Eeuo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/family-manager}"
COMPOSE_FILE="${COMPOSE_FILE:-$DEPLOY_DIR/docker-compose.prod.yml}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/family-manager}"

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[fail]\033[0m %s\n' "$*" >&2; exit 1; }

PG_ACCESS="${PG_ACCESS:-docker}"
PG=""

pg_run() {
  if [[ "$PG_ACCESS" == direct ]]; then "$@"; else docker exec "$PG" "$@"; fi
}
pg_feed() {
  if [[ "$PG_ACCESS" == direct ]]; then "$@"; else docker exec -i "$PG" "$@"; fi
}
pg_connect() {
  local attempt
  case "$PG_ACCESS" in
    docker)
      cd "$DEPLOY_DIR"
      PG=$(docker compose -f "$COMPOSE_FILE" ps -q postgres) || true
      [[ -n "$PG" ]] || die "the postgres container is not running"
      PGUSER=$(docker exec "$PG" printenv POSTGRES_USER)
      for attempt in {1..90}; do
        ! docker exec "$PG" pg_isready -q -h 127.0.0.1 || break
        (( attempt == 90 )) || sleep 2
      done
      docker exec "$PG" pg_isready -q -h 127.0.0.1 || die "postgres does not accept connections"
      ;;
    direct)
      [[ -n "${PGHOST:-}" ]] || die "PG_ACCESS=direct needs PGHOST"
      export PGPASSWORD="${PGPASSWORD:-${POSTGRES_PASSWORD:-}}"
      PGUSER="${PGUSER:-${POSTGRES_USER:-}}"
      for attempt in {1..30}; do
        ! pg_isready -q || break
        (( attempt == 30 )) || sleep 2
      done
      pg_isready -q || die "postgres at $PGHOST does not accept connections"
      ;;
    *) die "PG_ACCESS must be docker or direct, got $PG_ACCESS" ;;
  esac
  [[ -n "$PGUSER" ]] || die "could not determine the postgres superuser"
}

BACKUP_OFFSITE="${BACKUP_OFFSITE:-s3}"
BACKUP_OFFSITE_DEST="${BACKUP_OFFSITE_DEST:-}"
BACKUP_S3_ENDPOINT="${BACKUP_S3_ENDPOINT:-}"

DRILL=0
OFFSITE=0
DRIFT=0
while [[ ${1:-} == --* ]]; do
  case "$1" in
    --drill) DRILL=1 ;;
    --offsite) OFFSITE=1 ;;
    --allow-drift) DRIFT=1 ;;
    *) die "unknown option $1" ;;
  esac
  shift
done

DB="${1:-}"
RUN="${2:-latest}"
[[ -n "$DB" ]] || die "usage: $0 [--drill [--allow-drift]] [--offsite] <database> [backup-run]"
[[ ${EUID} -eq 0 || -n ${BACKUP_SKIP_ROOT_CHECK:-} ]] || die "run this as root"

BACKUP_AGE_IDENTITY="${BACKUP_AGE_IDENTITY:-}"
if (( ! OFFSITE )); then
  ARCHIVE="$BACKUP_ROOT/$RUN"
  [[ -L "$ARCHIVE" ]] && ARCHIVE=$(readlink -f "$ARCHIVE")
  [[ "$ARCHIVE" == *.tar.gz.age && -r "$ARCHIVE" ]] || die "no encrypted backup at $ARCHIVE (available: $(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -name '*.tar.gz.age' -printf '%f ' | sort))"
  RUN=$(basename "$ARCHIVE")
else
  [[ -n "$BACKUP_OFFSITE_DEST" ]] || die "set BACKUP_OFFSITE_DEST to fetch from off-site"
fi
[[ -n "$BACKUP_AGE_IDENTITY" && -r "$BACKUP_AGE_IDENTITY" ]] || die "set BACKUP_AGE_IDENTITY to the readable age identity file held off this host"
command -v age >/dev/null 2>&1 || die "age not installed"

umask 077
STAGE=$(mktemp -d "${BACKUP_STAGING_DIR:-${TMPDIR:-/tmp}}/fm-restore.XXXXXXXX")
chmod 0700 "$STAGE"
cleanup_stage() { rm -rf -- "$STAGE"; }
trap cleanup_stage EXIT
trap 'exit 1' ERR

ARCHIVE_NAME='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z[.]tar[.]gz[.]age$'

fetch_s3() {
  command -v aws >/dev/null 2>&1 || die "aws CLI not installed"
  local dest="s3://${BACKUP_OFFSITE_DEST#s3://}"
  local options=()
  if [[ -n "$BACKUP_S3_ENDPOINT" ]]; then
    options+=(--endpoint-url "$BACKUP_S3_ENDPOINT")
    export AWS_REQUEST_CHECKSUM_CALCULATION="${AWS_REQUEST_CHECKSUM_CALCULATION:-when_required}"
    export AWS_RESPONSE_CHECKSUM_VALIDATION="${AWS_RESPONSE_CHECKSUM_VALIDATION:-when_required}"
  fi
  if [[ "$RUN" == latest ]]; then
    RUN=$(aws s3 ls "${dest%/}/" "${options[@]}" | awk -v name="$ARCHIVE_NAME" '$NF ~ name {print $NF}' | sort | tail -n 1) \
      || die "could not list $dest, or it is empty"
    [[ -n "$RUN" ]] || die "no encrypted backup under $dest"
  fi
  [[ "$RUN" =~ $ARCHIVE_NAME ]] || die "$RUN is not a backup archive name"
  aws s3 cp "${dest%/}/$RUN" "$STAGE/$RUN" "${options[@]}" || die "could not download $RUN"
}

if (( OFFSITE )); then
  case "$BACKUP_OFFSITE" in
    s3) fetch_s3 ;;
    scp)
      [[ "$RUN" =~ $ARCHIVE_NAME ]] || die "name the backup archive to fetch over scp"
      scp "${BACKUP_OFFSITE_DEST%/}/$RUN" "$STAGE/$RUN" || die "could not download $RUN"
      ;;
    *) die "restore.sh cannot fetch from $BACKUP_OFFSITE — download the archive into BACKUP_ROOT by hand" ;;
  esac
  ARCHIVE="$STAGE/$RUN"
  log "Fetched $RUN from off-site"
fi

age -d -i "$BACKUP_AGE_IDENTITY" "$ARCHIVE" | tar -xzf - -C "$STAGE" --wildcards "*/$DB.dump" \
  || die "could not decrypt $ARCHIVE or it holds no $DB dump"
DUMP=$(find "$STAGE" -name "$DB.dump" -type f | head -n 1)
[[ -n "$DUMP" && -r "$DUMP" ]] || die "no $DB dump inside $ARCHIVE"

pg_connect

psql_q() { pg_run psql -U "$PGUSER" -d "$1" -tAc "$2"; }

if (( DRILL )); then
  TARGET="${DB}_restore_drill"
  log "Drill: restoring $DB from $RUN into $TARGET"
  psql_q postgres "DROP DATABASE IF EXISTS \"$TARGET\"" >/dev/null
  psql_q postgres "CREATE DATABASE \"$TARGET\"" >/dev/null
  trap 'pg_feed psql -U "$PGUSER" -d postgres -tAc "DROP DATABASE IF EXISTS \"'"$TARGET"'\"" >/dev/null 2>&1 || true; cleanup_stage' EXIT

  pg_feed pg_restore -U "$PGUSER" -d "$TARGET" --no-owner --no-acl < "$DUMP" \
    || die "restore failed — this backup would not have worked"

  log "Comparing $TARGET against the live $DB"
  fail=0
  lost=0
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
      if [[ "$restored" == 0 ]]; then
        lost=1
      fi
    fi
  done

  if (( fail )); then
    if (( DRIFT && ! lost )); then
      warn "row counts differ; accepted because --allow-drift was given"
      exit 0
    fi
    warn "counts are compared with the live database as it is now, not as it was at the dump."
    warn "If $DB was written since, stop its service, run backup.sh and drill that run, or pass"
    warn "--allow-drift. A table that restored empty while live has rows fails either way."
    die "drill failed: row counts differ"
  fi
  log "Drill passed: ${#tables[@]} table(s) restored with the same row count."
  exit 0
fi


warn "This REPLACES the contents of the live '$DB' database with the copy from $RUN."
warn "Stop the services that write to it first, or they will write into a half-restored database:"
if [[ "$PG_ACCESS" == direct ]]; then
  warn "  kubectl -n family-manager scale deployment/$DB --replicas=0"
else
  warn "  docker compose -f $COMPOSE_FILE stop $DB"
fi
printf '  Type the database name to confirm: '
read -r confirm
[[ "$confirm" == "$DB" ]] || die "aborted"

log "Restoring $DB from $RUN"
pg_feed pg_restore -U "$PGUSER" -d "$DB" \
  --clean --if-exists --no-acl --single-transaction < "$DUMP" \
  || die "restore failed — the database was rolled back to its previous contents"

log "Restored. Start the services again and check the data before trusting it."
