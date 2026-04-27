#!/usr/bin/env bash
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/family-manager}"
COMPOSE_FILE="${COMPOSE_FILE:-$DEPLOY_DIR/docker-compose.prod.yml}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/family-manager}"
KEEP_RUNS="${KEEP_RUNS:-14}"
MIN_FREE_MB="${MIN_FREE_MB:-2048}"

# Off-host storage (optional but recommended for production)
# BACKUP_OFFSITE="s3|gs|azure|scp"
# BACKUP_OFFSITE_DEST="bucket/path" or "user@host:/path"
BACKUP_OFFSITE="${BACKUP_OFFSITE:-}"
BACKUP_OFFSITE_DEST="${BACKUP_OFFSITE_DEST:-}"
# Encryption key (age public key). Keep private key OFF-HOST.
BACKUP_ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[fail]\033[0m %s\n' "$*" >&2; exit 1; }

[[ ${EUID} -eq 0 ]] || die "run this as root"
[[ -r "$COMPOSE_FILE" ]] || die "no compose file at $COMPOSE_FILE"

cd "$DEPLOY_DIR"
PG=$(docker compose -f "$COMPOSE_FILE" ps -q postgres) || true
[[ -n "$PG" ]] || die "the postgres container is not running — nothing to back up"

PGUSER=$(docker exec "$PG" printenv POSTGRES_USER)
[[ -n "$PGUSER" ]] || die "could not read POSTGRES_USER from the container"

free_mb=$(df -Pm "$BACKUP_ROOT" 2>/dev/null | awk 'NR==2 {print $4}' || df -Pm / | awk 'NR==2 {print $4}')
(( free_mb >= MIN_FREE_MB )) || die "only ${free_mb} MB free, need ${MIN_FREE_MB} MB — refusing to run"

STAMP=$(date -u +%Y-%m-%dT%H-%M-%SZ)
RUN_DIR="$BACKUP_ROOT/$STAMP"
mkdir -p "$RUN_DIR"
chmod 0700 "$BACKUP_ROOT" "$RUN_DIR"

cleanup_failed() {
  local code=$?
  if (( code != 0 )); then
    warn "run failed — removing the incomplete $RUN_DIR"
    rm -rf "$RUN_DIR"
  fi
}
trap cleanup_failed EXIT

log "Dumping globals (roles, grants)"
docker exec "$PG" pg_dumpall -U "$PGUSER" --globals-only > "$RUN_DIR/globals.sql"
[[ -s "$RUN_DIR/globals.sql" ]] || die "globals dump is empty"

mapfile -t DATABASES < <(docker exec "$PG" psql -U "$PGUSER" -d postgres -tAc \
  "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' ORDER BY datname")
(( ${#DATABASES[@]} > 0 )) || die "no databases found — that is not a healthy cluster"

for db in "${DATABASES[@]}"; do
  out="$RUN_DIR/$db.dump"
  log "Dumping $db"
  docker exec "$PG" pg_dump -U "$PGUSER" -Fc --no-owner --no-acl "$db" > "$out"
  docker exec -i "$PG" pg_restore --list < "$out" > "$RUN_DIR/$db.toc" \
    || die "$db dumped but could not be read back — treating the run as failed"
  printf '  %s  %s\n' "$(du -h "$out" | cut -f1)" "$out"
done

if [[ -r "$DEPLOY_DIR/.env" ]]; then
  log "Copying deployment config"
  tar -C "$DEPLOY_DIR" -czf "$RUN_DIR/config.tar.gz" .env secrets 2>/dev/null \
    || warn "config archive incomplete (secrets/ may not exist yet)"
  chmod 0600 "$RUN_DIR/config.tar.gz" 2>/dev/null || true
fi

chmod 0600 "$RUN_DIR"/*.dump "$RUN_DIR/globals.sql" 2>/dev/null || true

# Encrypt the entire run directory if encryption key is provided
if [[ -n "$BACKUP_ENCRYPTION_KEY" ]]; then
  log "Encrypting backup with age"
  command -v age >/dev/null 2>&1 || die "age not installed — cannot encrypt"
  tar -C "$BACKUP_ROOT" -czf - "$STAMP" | age -r "$BACKUP_ENCRYPTION_KEY" > "$BACKUP_ROOT/$STAMP.tar.gz.age"
  # Verify decryption works
  age -d -i /dev/null < "$BACKUP_ROOT/$STAMP.tar.gz.age" | tar -tzf - >/dev/null \
    || die "encryption verification failed — backup corrupted"
  # Remove unencrypted run directory after successful encryption
  rm -rf "$RUN_DIR"
  RUN_DIR="$BACKUP_ROOT/$STAMP.tar.gz.age"
  log "Encrypted backup written to $RUN_DIR"
fi

ln -sfn "$RUN_DIR" "$BACKUP_ROOT/latest"

# Off-host copy
if [[ -n "$BACKUP_OFFSITE" && -n "$BACKUP_OFFSITE_DEST" ]]; then
  log "Copying backup off-site to $BACKUP_OFFSITE:$BACKUP_OFFSITE_DEST"
  case "$BACKUP_OFFSITE" in
    s3)
      command -v aws >/dev/null 2>&1 || die "aws CLI not installed"
      aws s3 cp "$RUN_DIR" "$BACKUP_OFFSITE_DEST/" --storage-class STANDARD_IA \
        || die "S3 upload failed"
      ;;
    gs)
      command -v gsutil >/dev/null 2>&1 || die "gsutil not installed"
      gsutil cp "$RUN_DIR" "$BACKUP_OFFSITE_DEST/" \
        || die "GCS upload failed"
      ;;
    azure)
      command -v az >/dev/null 2>&1 || die "az CLI not installed"
      az storage blob upload -f "$RUN_DIR" -c "$BACKUP_OFFSITE_DEST" \
        || die "Azure upload failed"
      ;;
    scp)
      scp "$RUN_DIR" "$BACKUP_OFFSITE_DEST" \
        || die "SCP upload failed"
      ;;
    *)
      die "unknown BACKUP_OFFSITE: $BACKUP_OFFSITE"
      ;;
  esac
  log "Off-site copy complete"
fi

trap - EXIT

mapfile -t runs < <(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort)
if (( ${#runs[@]} > KEEP_RUNS )); then
  for old in "${runs[@]:0:${#runs[@]}-KEEP_RUNS}"; do
    log "Pruning $old"
    rm -rf "${BACKUP_ROOT:?}/$old"
  done
fi

log "Done: ${#DATABASES[@]} database(s) in $RUN_DIR"
printf '    total %s, %s run(s) retained, %s MB free\n' \
  "$(du -sh "$RUN_DIR" | cut -f1)" \
  "$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d | wc -l)" \
  "$(df -Pm "$BACKUP_ROOT" | awk 'NR==2 {print $4}')"
