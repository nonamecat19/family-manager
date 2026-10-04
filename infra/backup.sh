#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

DEPLOY_DIR="${DEPLOY_DIR:-/opt/family-manager}"
COMPOSE_FILE="${COMPOSE_FILE:-$DEPLOY_DIR/docker-compose.prod.yml}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/family-manager}"
STAGING_BASE="${BACKUP_STAGING_DIR:-${TMPDIR:-/tmp}}"
KEEP_RUNS="${KEEP_RUNS:-14}"
MIN_FREE_MB="${MIN_FREE_MB:-2048}"

# Off-site storage (optional but recommended for production)
# BACKUP_OFFSITE="s3|gs|azure|scp"
# BACKUP_OFFSITE_DEST="bucket/path" or "user@host:/path"
BACKUP_OFFSITE="${BACKUP_OFFSITE:-}"
BACKUP_OFFSITE_DEST="${BACKUP_OFFSITE_DEST:-}"
# Encryption key (age public key). Keep private key OFF-HOST.
BACKUP_ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"
BACKUP_S3_ENDPOINT="${BACKUP_S3_ENDPOINT:-}"
BACKUP_S3_STORAGE_CLASS="${BACKUP_S3_STORAGE_CLASS-}"
METRICS_DIR="${METRICS_DIR:-/var/lib/family-manager/metrics}"
BACKUP_HEARTBEAT_URL="${BACKUP_HEARTBEAT_URL:-}"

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
  case "$PG_ACCESS" in
    docker)
      cd "$DEPLOY_DIR"
      PG=$(docker compose -f "$COMPOSE_FILE" ps -q postgres) || true
      [[ -n "$PG" ]] || die "the postgres container is not running"
      PGUSER=$(docker exec "$PG" printenv POSTGRES_USER)
      ;;
    direct)
      [[ -n "${PGHOST:-}" ]] || die "PG_ACCESS=direct needs PGHOST"
      export PGPASSWORD="${PGPASSWORD:-${POSTGRES_PASSWORD:-}}"
      PGUSER="${PGUSER:-${POSTGRES_USER:-}}"
      local attempt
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

[[ ${EUID} -eq 0 || -n ${BACKUP_SKIP_ROOT_CHECK:-} ]] || die "run this as root"
[[ -n "$BACKUP_ENCRYPTION_KEY" ]] || die "BACKUP_ENCRYPTION_KEY is empty — backups are always encrypted, refusing to write a clear dump"
[[ "$BACKUP_ENCRYPTION_KEY" != AGE-SECRET-KEY-* ]] || die "BACKUP_ENCRYPTION_KEY holds a private age identity — set the public recipient (age1...) and keep the identity off this host"
command -v age >/dev/null 2>&1 || die "age not installed — cannot encrypt"
[[ "$PG_ACCESS" == direct || -r "$COMPOSE_FILE" ]] || die "no compose file at $COMPOSE_FILE"
[[ "${BACKUP_REQUIRE_OFFSITE:-0}" != 1 || -n "$BACKUP_OFFSITE" ]] || die "BACKUP_REQUIRE_OFFSITE is set but BACKUP_OFFSITE is empty"
[[ -z "$BACKUP_OFFSITE" || -n "$BACKUP_OFFSITE_DEST" ]] || die "BACKUP_OFFSITE is set but BACKUP_OFFSITE_DEST is empty"

pg_connect

mkdir -p "$BACKUP_ROOT"
chmod 0700 "$BACKUP_ROOT"
free_mb=$(df -Pm "$BACKUP_ROOT" 2>/dev/null | awk 'NR==2 {print $4}' || df -Pm / | awk 'NR==2 {print $4}')
(( free_mb >= MIN_FREE_MB )) || die "only ${free_mb} MB free, need ${MIN_FREE_MB} MB — refusing to run"

STAMP=$(date -u +%Y-%m-%dT%H-%M-%SZ)
OUT="$BACKUP_ROOT/$STAMP.tar.gz.age"
PARTIAL="$OUT.partial"
STAGE=""

[[ ! -e "$OUT" ]] || die "$OUT already exists — refusing to overwrite a backup"

case "$(cd "$STAGING_BASE" 2>/dev/null && pwd -P)/" in
  "$(cd "$BACKUP_ROOT" && pwd -P)"/*) die "BACKUP_STAGING_DIR must not be inside BACKUP_ROOT" ;;
esac
exec 9>"$STAGING_BASE/fm-backup.lock"
flock -n 9 || die "another backup is running"
find "$STAGING_BASE" -mindepth 1 -maxdepth 1 -type d -name 'fm-backup.*' -exec rm -rf -- {} +

cleanup() {
  local code=$?
  trap - EXIT ERR
  if [[ -n "$STAGE" && -d "$STAGE" ]]; then
    rm -rf -- "$STAGE"
  fi
  rm -f -- "$PARTIAL"
  if (( code != 0 )); then
    warn "run failed — removed the plaintext staging directory and any incomplete archive"
  fi
  exit "$code"
}
trap cleanup EXIT
trap 'exit 1' ERR

STAGE=$(mktemp -d "$STAGING_BASE/fm-backup.XXXXXXXX")
chmod 0700 "$STAGE"
RUN_DIR="$STAGE/$STAMP"
mkdir -m 0700 "$RUN_DIR"

log "Dumping globals (roles, grants)"
pg_run pg_dumpall -U "$PGUSER" --globals-only > "$RUN_DIR/globals.sql"
[[ -s "$RUN_DIR/globals.sql" ]] || die "globals dump is empty"

mapfile -t DATABASES < <(pg_run psql -U "$PGUSER" -d postgres -tAc \
  "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' ORDER BY datname")
(( ${#DATABASES[@]} > 0 )) || die "no databases found — that is not a healthy cluster"

for db in "${DATABASES[@]}"; do
  out="$RUN_DIR/$db.dump"
  log "Dumping $db"
  pg_run pg_dump -U "$PGUSER" -Fc --no-owner --no-acl "$db" > "$out"
  pg_feed pg_restore --list < "$out" > "$RUN_DIR/$db.toc" \
    || die "$db dumped but could not be read back — treating the run as failed"
  printf '  %s  %s\n' "$(du -h "$out" | cut -f1)" "$out"
done

chmod 0600 "$RUN_DIR"/*.dump "$RUN_DIR/globals.sql" 2>/dev/null || true

log "Encrypting backup with age"
tar -C "$STAGE" -czf - "$STAMP" | age -r "$BACKUP_ENCRYPTION_KEY" -o "$PARTIAL"
[[ -s "$PARTIAL" ]] || die "encrypted archive is empty"
head -c 21 "$PARTIAL" | grep -q '^age-encryption.org/v1' || die "archive is not an age file"
mv -- "$PARTIAL" "$OUT"
chmod 0600 "$OUT"
rm -rf -- "$STAGE"
STAGE=""
log "Encrypted backup written to $OUT"

ln -sfn "$OUT" "$BACKUP_ROOT/latest"

# Off-host copy
if [[ -n "$BACKUP_OFFSITE" ]]; then
  log "Copying backup off-site to $BACKUP_OFFSITE:$BACKUP_OFFSITE_DEST"
  case "$BACKUP_OFFSITE" in
    s3)
      command -v aws >/dev/null 2>&1 || die "aws CLI not installed"
      s3_options=()
      if [[ -n "$BACKUP_S3_ENDPOINT" ]]; then
        s3_options+=(--endpoint-url "$BACKUP_S3_ENDPOINT")
        export AWS_REQUEST_CHECKSUM_CALCULATION="${AWS_REQUEST_CHECKSUM_CALCULATION:-when_required}"
        export AWS_RESPONSE_CHECKSUM_VALIDATION="${AWS_RESPONSE_CHECKSUM_VALIDATION:-when_required}"
      else
        BACKUP_S3_STORAGE_CLASS="${BACKUP_S3_STORAGE_CLASS:-STANDARD_IA}"
      fi
      if [[ -n "$BACKUP_S3_STORAGE_CLASS" ]]; then
        s3_options+=(--storage-class "$BACKUP_S3_STORAGE_CLASS")
      fi
      s3_dest="s3://${BACKUP_OFFSITE_DEST#s3://}"
      aws s3 cp "$OUT" "${s3_dest%/}/$STAMP.tar.gz.age" "${s3_options[@]}" \
        || die "S3 upload failed"
      ;;
    gs)
      command -v gsutil >/dev/null 2>&1 || die "gsutil not installed"
      gsutil cp "$OUT" "$BACKUP_OFFSITE_DEST/" \
        || die "GCS upload failed"
      ;;
    azure)
      command -v az >/dev/null 2>&1 || die "az CLI not installed"
      az storage blob upload -f "$OUT" -c "$BACKUP_OFFSITE_DEST" \
        || die "Azure upload failed"
      ;;
    scp)
      scp "$OUT" "$BACKUP_OFFSITE_DEST" \
        || die "SCP upload failed"
      ;;
    *)
      die "unknown BACKUP_OFFSITE: $BACKUP_OFFSITE"
      ;;
  esac
  log "Off-site copy complete"
fi

write_metrics() {
  local file="$METRICS_DIR/backup.prom"
  ( umask 022 && mkdir -p "$METRICS_DIR" ) &&
    rm -f -- "$file.tmp" &&
    ( umask 022 && set -C &&
      printf 'family_manager_backup_last_success_timestamp_seconds %s\nfamily_manager_backup_last_size_bytes %s\nfamily_manager_backup_offsite_enabled %s\n' \
        "$(date +%s)" "$(stat -c %s "$OUT")" "$([[ -n "$BACKUP_OFFSITE" ]] && echo 1 || echo 0)" >"$file.tmp" ) &&
    mv -T -- "$file.tmp" "$file"
}
write_metrics 2>/dev/null || warn "could not write $METRICS_DIR/backup.prom — the backup is good but monitoring will report it as old"

mapfile -t runs < <(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' -printf '%f\n' | sort)
if (( ${#runs[@]} > KEEP_RUNS )); then
  for old in "${runs[@]:0:${#runs[@]}-KEEP_RUNS}"; do
    log "Pruning $old"
    rm -f -- "${BACKUP_ROOT:?}/$old"
  done
fi

mapfile -t legacy < <(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort)
if (( ${#legacy[@]} > 0 )); then
  warn "clear-text run directories from before encryption still exist in $BACKUP_ROOT: ${legacy[*]}"
  warn "restore from them if needed, then delete them by hand — this script never touches them"
fi

trap - EXIT ERR
if [[ -n "$BACKUP_HEARTBEAT_URL" ]]; then
  printf 'url = "%s"\n' "$BACKUP_HEARTBEAT_URL" |
    curl -fsS --max-time 15 --retry 3 -o /dev/null -K - ||
    warn "the backup is good but the heartbeat ping failed, so the external check will report it as missed"
fi
log "Done: ${#DATABASES[@]} database(s) in $OUT"
printf '    total %s, %s encrypted run(s) retained, %s MB free\n' \
  "$(du -h "$OUT" | cut -f1)" \
  "$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | wc -l)" \
  "$(df -Pm "$BACKUP_ROOT" | awk 'NR==2 {print $4}')"
