#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/.." && pwd)

fail() { printf '\033[1;31m[FAIL]\033[0m %s\n' "$*" >&2; exit 1; }
pass() { printf '\033[1;32m[ ok ]\033[0m %s\n' "$*"; }

for tool in age age-keygen tar openssl go docker aws; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is required to run this test (age and age-keygen: https://github.com/FiloSottile/age)"
done

REAL_DOCKER=$(command -v docker)
S3_IMAGE=chrislusf/seaweedfs:4.56@sha256:01e431db4f26c46be5c9a038e52931e7a067066b4d1fa3cbf08f720481f8466d
S3_CONTAINER="fm-backup-test-s3-$$"

T=$(mktemp -d)
trap '"$REAL_DOCKER" rm -f -v "$S3_CONTAINER" >/dev/null 2>&1 || true; rm -rf -- "$T"' EXIT

FAKEBIN="$T/bin"
DEPLOY="$T/deploy"
ROOT="$T/backups"
STAGING="$T/staging"
IDENTITY="$T/held-off-host/identity.txt"
WRONG_IDENTITY="$T/held-off-host/wrong-identity.txt"
mkdir -p "$FAKEBIN" "$DEPLOY/secrets" "$ROOT" "$STAGING" "$T/held-off-host"

age-keygen -o "$IDENTITY" 2>/dev/null
age-keygen -o "$WRONG_IDENTITY" 2>/dev/null
RECIPIENT=$(age-keygen -y "$IDENTITY")
IDENTITY_SECRET=$(grep '^AGE-SECRET-KEY-' "$IDENTITY")

SEAL_KEY=$(openssl rand -base64 32)
OTHER_SEAL_KEY=$(openssl rand -base64 32)
MARKER="PLAINTEXT-MARKER-$(openssl rand -hex 12)"
SIGNING_KEY_MARKER="SIGNING-KEY-$(openssl rand -hex 12)"

printf 'CAPTURE_SEAL_KEY=%s\nPOSTGRES_PASSWORD=%s\n' "$SEAL_KEY" "$SIGNING_KEY_MARKER" > "$DEPLOY/.env"
printf '%s\n' "$SIGNING_KEY_MARKER" > "$DEPLOY/secrets/auth-signing-key.pem"
printf 'services: {}\n' > "$DEPLOY/docker-compose.prod.yml"

SEALED_FILE="$T/sealed.hex"
(cd "$REPO/services/capture" && GOWORK=off BACKUP_TEST_SEALED_OUT="$SEALED_FILE" BACKUP_TEST_SEAL_KEY="$SEAL_KEY" \
  go test -count=1 -run '^TestBackupFixtureSeal$' ./internal/crypto/ >/dev/null) || fail "could not seal the raw-notification fixture"
[[ -s "$SEALED_FILE" ]] || fail "sealed fixture is empty"

FAKE_DUMP="$T/fake.dump"
{ printf '%s\n' "$MARKER"; printf 'sealed_text=%s\n' "$(cat "$SEALED_FILE")"; } > "$FAKE_DUMP"

cat > "$FAKEBIN/docker" <<'EOF'
#!/usr/bin/env bash
set -u
case "${1:-}" in
  compose) echo fakepg; exit 0 ;;
  exec) shift ;;
  *) exit 1 ;;
esac
[[ "${1:-}" == "-i" ]] && shift
shift
cmd="${1:-}"
shift || true
case "$cmd" in
  printenv) echo admin ;;
  pg_isready)
    [[ " $* " == *" -h 127.0.0.1 "* ]] || exit 0
    echo x >> "$FAKE_RECORD/isready"
    (( $(wc -l < "$FAKE_RECORD/isready") > ${FAKE_NOT_READY:-0} ))
    ;;
  pg_dumpall)
    cat "$FAKE_DUMP"
    ;;
  psql)
    query="${*: -1}"
    case "$query" in
      *pg_database*) printf 'capture\nfinance\n' ;;
      *pg_tables*) echo notifications ;;
      *"count(*)"*)
        if [[ "$*" == *_restore_drill* ]]; then echo "${FAKE_RESTORED_ROWS:-3}"; else echo 3; fi
        ;;
    esac
    ;;
  pg_dump)
    if [[ "${FAKE_FAIL:-}" == "pg_dump" ]]; then exit 1; fi
    for d in "$BACKUP_STAGING_DIR"/fm-backup.*; do
      [[ -d "$d" ]] && stat -c '%a' "$d" > "$FAKE_RECORD/stage-mode"
      for r in "$d"/*/; do
        [[ -d "$r" ]] && stat -c '%a' "$r" > "$FAKE_RECORD/rundir-mode"
        [[ -f "${r}globals.sql" ]] && stat -c '%a' "${r}globals.sql" > "$FAKE_RECORD/globals-mode"
      done
    done
    if [[ -n "${FAKE_SLEEP:-}" ]]; then
      sleep 30 &
      echo "$!" > "$FAKE_RECORD/sleep-pid"
      : > "$FAKE_RECORD/in-dump"
      wait
    fi
    umask > "$FAKE_RECORD/umask"
    cat "$FAKE_DUMP"
    ;;
  pg_restore)
    if [[ "${1:-}" == "--list" ]]; then
      cat >/dev/null
      echo "; toc"
    else
      cat > "$FAKE_RESTORE_OUT"
    fi
    ;;
esac
EOF
chmod 0755 "$FAKEBIN/docker"

export PATH="$FAKEBIN:$PATH"
export FAKE_DUMP FAKE_RECORD="$T" FAKE_RESTORE_OUT="$T/restored.dump"
export BACKUP_SKIP_ROOT_CHECK=1 DEPLOY_DIR="$DEPLOY" COMPOSE_FILE="$DEPLOY/docker-compose.prod.yml"
export BACKUP_ROOT="$ROOT" BACKUP_STAGING_DIR="$STAGING" MIN_FREE_MB=0
export METRICS_DIR="$T/metrics"
unset BACKUP_OFFSITE BACKUP_OFFSITE_DEST BACKUP_S3_ENDPOINT BACKUP_S3_STORAGE_CLASS

run_backup() { ( umask 022; "$REPO/infra/backup.sh" >"$T/backup.out" 2>&1 ); }

unset BACKUP_ENCRYPTION_KEY
if BACKUP_ENCRYPTION_KEY="" run_backup; then fail "backup succeeded with an empty BACKUP_ENCRYPTION_KEY"; fi
grep -q 'BACKUP_ENCRYPTION_KEY is empty' "$T/backup.out" || fail "empty key was not refused by the explicit guard"
[[ -z "$(find "$ROOT" -mindepth 1 -type f)" ]] || fail "an empty key left files in the backup directory"
[[ -z "$(find "$STAGING" -mindepth 1 -not -name fm-backup.lock)" ]] || fail "an empty key left a staging directory"
pass "empty BACKUP_ENCRYPTION_KEY aborts without writing anything"

if BACKUP_ENCRYPTION_KEY="$IDENTITY_SECRET" run_backup; then fail "backup accepted a private identity as the recipient"; fi
grep -q 'private age identity' "$T/backup.out" || fail "private identity was not refused by the explicit guard"
pass "a private age identity is refused as the encryption key"

export BACKUP_ENCRYPTION_KEY="$RECIPIENT"
mkdir -p "$STAGING/fm-backup.stale/leftover"
printf 'stale plaintext\n' > "$STAGING/fm-backup.stale/leftover/old.dump"
for i in $(seq 1 16); do
  printf 'old-run-%s\n' "$i" > "$ROOT/2000-01-$(printf '%02d' "$i")T00-00-00Z.tar.gz.age"
done

run_backup || { cat "$T/backup.out" >&2; fail "backup failed"; }

mapfile -t archives < <(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort)
(( ${#archives[@]} == 14 )) || fail "expected 14 retained archives, found ${#archives[@]}"
[[ ! -e "$ROOT/2000-01-01T00-00-00Z.tar.gz.age" && ! -e "$ROOT/2000-01-02T00-00-00Z.tar.gz.age" ]] || fail "retention kept the oldest runs"
pass "retention keeps 14 encrypted runs"

NEWEST=$(readlink "$ROOT/latest")
grep -qx "family_manager_backup_last_size_bytes $(stat -c %s "$NEWEST")" "$METRICS_DIR/backup.prom" || fail "backup size was not exported"
stamp=$(awk '$1 == "family_manager_backup_last_success_timestamp_seconds" {print $2}' "$METRICS_DIR/backup.prom")
(( $(date +%s) - stamp < 120 )) || fail "last success time was not exported"
[[ "$(stat -c '%a' "$METRICS_DIR/backup.prom")" == "644" ]] || fail "the metrics file is not readable by the collector"
[[ "$(stat -c '%a' "$METRICS_DIR")" == "755" ]] || fail "the metrics directory was created unreadable"
grep -qx 'family_manager_backup_offsite_enabled 0' "$METRICS_DIR/backup.prom" || fail "a local-only run was not reported as such"
pass "last success time and size are exported for monitoring"

NEW=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort | tail -n 1)
[[ -n "$NEW" ]] || fail "no new encrypted archive"
[[ "$(readlink "$ROOT/latest")" == "$NEW" ]] || fail "latest does not point at the new archive"
[[ -z "$(find "$ROOT" -mindepth 1 -not -name '*.tar.gz.age' -not -name latest)" ]] || fail "unexpected files in the backup directory"
[[ -z "$(find "$STAGING" -mindepth 1 -not -name fm-backup.lock)" ]] || fail "plaintext staging directory left behind after success"
[[ ! -e "$STAGING/fm-backup.stale" ]] || fail "stale plaintext staging from a killed run was not removed"
[[ "$(cat "$T/rundir-mode")" == "700" ]] || fail "run directory mode was $(cat "$T/rundir-mode"), want 700"
[[ "$(cat "$T/globals-mode")" == "600" ]] || fail "dump file mode was $(cat "$T/globals-mode"), want 600"
[[ "$(cat "$T/stage-mode")" == "700" ]] || fail "staging directory mode was $(cat "$T/stage-mode"), want 700"
[[ "$(cat "$T/umask")" == "0077" ]] || fail "umask was $(cat "$T/umask"), want 0077"
pass "only encrypted files remain; staging was 0700 under umask 077 and is gone"

f=$NEW
[[ "$(head -c 21 "$f")" == "age-encryption.org/v1" ]] || fail "$f is not an age file"
if gzip -t "$f" 2>/dev/null; then fail "$f is readable as gzip"; fi
if tar -tzf "$f" >/dev/null 2>&1; then fail "$f is readable as a tar archive"; fi
pass "every stored backup is an age file, not a gzip or tar"

if grep -rqa -- "$MARKER" "$ROOT"; then fail "plaintext marker found in the backup directory"; fi
if grep -rqa -- "$SEAL_KEY" "$ROOT"; then fail "seal key found in the backup directory"; fi
if grep -rqa -- "$IDENTITY_SECRET" "$ROOT"; then fail "age identity found in the backup directory"; fi
pass "plaintext marker, seal key and age identity are absent from the stored backups"

if age -d -i "$WRONG_IDENTITY" "$NEW" >/dev/null 2>&1; then fail "archive opened with the wrong identity"; fi
pass "archive does not open with a different identity"

OPENED="$T/opened"
mkdir -p "$OPENED"
age -d -i "$IDENTITY" "$NEW" | tar -xzf - -C "$OPENED" || fail "archive did not decrypt with the separately held identity"
if find "$OPENED" -name '.env' -o -name 'secrets' -o -name 'config.tar.gz' | grep -q .; then fail "archive contains .env, secrets or a config archive"; fi
if grep -rqa -- "$SEAL_KEY" "$OPENED"; then fail "seal key inside the archive"; fi
if grep -rqa -- "$IDENTITY_SECRET" "$OPENED"; then fail "age identity inside the archive"; fi
if grep -rqa -- "$SIGNING_KEY_MARKER" "$OPENED"; then fail "deployment secret inside the archive"; fi
DUMP=$(find "$OPENED" -name 'capture.dump' -type f | head -n 1)
[[ -n "$DUMP" ]] || fail "capture dump missing from the archive"
grep -qa -- "$MARKER" "$DUMP" || fail "decrypted dump lost its content"
pass "decrypts with the held identity; no .env, secrets, seal key or identity inside"

SEALED_IN="$T/sealed-in.hex"
sed -n 's/^sealed_text=//p' "$DUMP" > "$SEALED_IN"
(cd "$REPO/services/capture" && GOWORK=off BACKUP_TEST_SEALED_IN="$SEALED_IN" BACKUP_TEST_SEAL_KEY="$SEAL_KEY" BACKUP_TEST_EXPECT=open \
  go test -count=1 -run '^TestBackupFixtureOpen$' ./internal/crypto/ >/dev/null) || fail "raw fixture did not open with its seal key"
if (cd "$REPO/services/capture" && GOWORK=off BACKUP_TEST_SEALED_IN="$SEALED_IN" BACKUP_TEST_SEAL_KEY="$OTHER_SEAL_KEY" BACKUP_TEST_EXPECT=fail \
  go test -count=1 -run '^TestBackupFixtureOpen$' ./internal/crypto/ >/dev/null); then :; else fail "raw fixture opened with a different seal key"; fi
pass "restored raw notification opens only with its separately held seal key"

run_restore() { "$REPO/infra/restore.sh" --drill capture latest >"$T/restore.out" 2>&1; }
rm -f "$FAKE_RESTORE_OUT"
BACKUP_AGE_IDENTITY="$IDENTITY" run_restore || { cat "$T/restore.out" >&2; fail "restore drill failed"; }
grep -qa -- "$MARKER" "$FAKE_RESTORE_OUT" || fail "restore.sh did not feed the decrypted dump to pg_restore"
grep -q "from $(basename "$NEW") into" "$T/restore.out" || fail "restore.sh did not name the archive that 'latest' resolved to"
[[ -z "$(find "$STAGING" -mindepth 1 -not -name fm-backup.lock)" ]] || fail "restore left plaintext in the staging directory"
if BACKUP_AGE_IDENTITY="$WRONG_IDENTITY" run_restore; then fail "restore succeeded with the wrong identity"; fi
if BACKUP_AGE_IDENTITY="" run_restore; then fail "restore ran without an identity"; fi
pass "restore.sh decrypts with the held identity and cleans up; fails without it"

export BACKUP_AGE_IDENTITY="$IDENTITY"
rm -f "$T/isready"
FAKE_NOT_READY=2 run_restore || { cat "$T/restore.out" >&2; fail "restore did not wait for a starting postgres"; }
[[ -f "$T/isready" ]] && (( $(wc -l < "$T/isready") > 2 )) || fail "restore did not wait until postgres accepted TCP connections"
pass "restore.sh waits for postgres to accept TCP connections, not only its init socket"
if FAKE_RESTORED_ROWS=2 run_restore; then fail "a drill with differing row counts succeeded"; fi
grep -q 'drill failed: row counts differ' "$T/restore.out" || fail "a count difference was not reported as the failure"
FAKE_RESTORED_ROWS=2 "$REPO/infra/restore.sh" --drill --allow-drift capture latest >"$T/restore.out" 2>&1 \
  || { cat "$T/restore.out" >&2; fail "--allow-drift did not accept a difference"; }
if FAKE_RESTORED_ROWS=0 "$REPO/infra/restore.sh" --drill --allow-drift capture latest >"$T/restore.out" 2>&1; then
  fail "--allow-drift accepted a table that restored empty"
fi
unset BACKUP_AGE_IDENTITY
pass "a drill fails on differing counts; --allow-drift never excuses an empty restore"

BEFORE=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort | md5sum)
if FAKE_FAIL=pg_dump run_backup; then fail "backup succeeded although pg_dump failed"; fi
AFTER=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort | md5sum)
[[ "$BEFORE" == "$AFTER" ]] || fail "a failed run changed the set of archives"
[[ -z "$(find "$STAGING" -mindepth 1 -not -name fm-backup.lock)" ]] || fail "a failed run left a plaintext staging directory"
[[ -z "$(find "$ROOT" -name '*.partial')" ]] || fail "a failed run left a partial archive"
pass "failed run removes plaintext staging and partial archives"

printf '#!/usr/bin/env bash\ncat >/dev/null\nexit 1\n' > "$FAKEBIN/age"
chmod 0755 "$FAKEBIN/age"
if run_backup; then fail "backup succeeded although age failed"; fi
rm -f "$FAKEBIN/age"
[[ -z "$(find "$STAGING" -mindepth 1 -not -name fm-backup.lock)" ]] || fail "an age failure left plaintext staging"
[[ -z "$(find "$ROOT" -name '*.partial')" ]] || fail "an age failure left a partial archive"
AFTER=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort | md5sum)
[[ "$BEFORE" == "$AFTER" ]] || fail "an age failure changed the set of archives"
pass "encryption failure leaves no plaintext and no partial archive"

printf '#!/usr/bin/env bash\nexit 1\n' > "$FAKEBIN/scp"
chmod 0755 "$FAKEBIN/scp"
METRICS_BEFORE=$(md5sum "$METRICS_DIR/backup.prom")
sleep 1.2
if BACKUP_OFFSITE=scp BACKUP_OFFSITE_DEST=nowhere:/x run_backup; then fail "backup succeeded although the off-site copy failed"; fi
rm -f "$FAKEBIN/scp"
[[ -z "$(find "$STAGING" -mindepth 1 -not -name fm-backup.lock)" ]] || fail "an off-site failure left plaintext staging"
[[ -z "$(find "$ROOT" -name '*.partial')" ]] || fail "an off-site failure left a partial archive"
LAST=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort | tail -n 1)
[[ "$(head -c 21 "$LAST")" == "age-encryption.org/v1" ]] || fail "off-site failure damaged the local encrypted archive"
[[ "$(md5sum "$METRICS_DIR/backup.prom")" == "$METRICS_BEFORE" ]] || fail "a failed off-site copy was reported as a success"
pass "off-site failure keeps the local encrypted archive and leaves no plaintext"

if BACKUP_OFFSITE=s3 run_backup; then fail "backup succeeded with an off-site type and no destination"; fi
pass "an off-site type without a destination is refused"

cat > "$T/s3.json" <<'EOF'
{"identities":[
  {"name":"writer","credentials":[{"accessKey":"writer","secretKey":"writer-local-test"}],"actions":["Write:fm-backups"]},
  {"name":"reader","credentials":[{"accessKey":"reader","secretKey":"reader-local-test"}],"actions":["Read:fm-backups","List:fm-backups"]},
  {"name":"admin","credentials":[{"accessKey":"admin","secretKey":"admin-local-test"}],"actions":["Admin","Read","Write","List"]}
]}
EOF
chmod 0644 "$T/s3.json"
"$REAL_DOCKER" create --name "$S3_CONTAINER" -p 127.0.0.1::8333 "$S3_IMAGE" \
  server -dir=/data -s3 -s3.config=/tmp/s3.json >/dev/null || fail "could not create the local S3 server"
"$REAL_DOCKER" cp "$T/s3.json" "$S3_CONTAINER:/tmp/s3.json"
"$REAL_DOCKER" start "$S3_CONTAINER" >/dev/null || fail "could not start the local S3 server"
S3_ADDRESS=$("$REAL_DOCKER" port "$S3_CONTAINER" 8333/tcp | head -n 1)
export BACKUP_S3_ENDPOINT="http://$S3_ADDRESS"
export AWS_DEFAULT_REGION=us-east-1 AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null
unset AWS_PROFILE AWS_SESSION_TOKEN
as() { AWS_ACCESS_KEY_ID="$1" AWS_SECRET_ACCESS_KEY="$1-local-test" "${@:2}"; }
ready=0
for _ in $(seq 1 60); do
  if as admin aws s3 mb s3://fm-backups --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
(( ready )) || fail "the local S3 server did not become ready"

sleep 1.2
export BACKUP_OFFSITE=s3 BACKUP_OFFSITE_DEST=fm-backups/postgres
as writer run_backup || { cat "$T/backup.out" >&2; fail "backup to the S3 endpoint failed"; }
UPLOADED=$(basename "$(readlink "$ROOT/latest")")
grep -qx 'family_manager_backup_offsite_enabled 1' "$METRICS_DIR/backup.prom" || fail "an off-site run was not reported as such"
as admin aws s3 cp "$ROOT/$UPLOADED" s3://fm-backups/postgres/zzz-stray.tar.gz.age --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null || fail "could not plant a stray object"
as reader aws s3 cp "s3://fm-backups/postgres/$UPLOADED" "$T/downloaded" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null || fail "the archive is not in the bucket"
cmp -s "$T/downloaded" "$ROOT/$UPLOADED" || fail "the uploaded archive differs from the local one"
pass "uploads to a custom S3 endpoint with a write-only identity"

if as writer aws s3 cp "s3://fm-backups/postgres/$UPLOADED" "$T/stolen" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null 2>&1; then
  fail "the write-only identity could read the archive back"
fi
pass "the write-only identity cannot read archives"

mv "$ROOT" "$ROOT.lost"
mkdir -p "$ROOT"
rm -f "$FAKE_RESTORE_OUT"
BACKUP_AGE_IDENTITY="$IDENTITY" as reader "$REPO/infra/restore.sh" --drill --offsite capture >"$T/restore.out" 2>&1 \
  || { cat "$T/restore.out" >&2; fail "restore from off-site failed"; }
grep -q "Fetched $UPLOADED from off-site" "$T/restore.out" || fail "restore did not pick the newest off-site archive"
grep -qa -- "$MARKER" "$FAKE_RESTORE_OUT" || fail "the off-site dump did not reach pg_restore"
[[ -z "$(find "$STAGING" -mindepth 1 -not -name fm-backup.lock)" ]] || fail "off-site restore left files in the staging directory"
rmdir "$ROOT"
mv "$ROOT.lost" "$ROOT"
pass "restore.sh fetches the newest archive from off-site when the local ones are gone"

if BACKUP_AGE_IDENTITY="$IDENTITY" as reader "$REPO/infra/restore.sh" --drill --offsite capture ../escape.tar.gz.age >"$T/restore.out" 2>&1; then
  fail "restore accepted a name that is not a backup archive"
fi
grep -q 'not a backup archive name' "$T/restore.out" || fail "a bad archive name was not refused by the explicit guard"
pass "restore.sh ignores stray objects and refuses names that are not backup archives"

sleep 1.2
METRICS_BEFORE=$(md5sum "$METRICS_DIR/backup.prom")
if BACKUP_OFFSITE_DEST=no-such-bucket/postgres as writer run_backup; then fail "backup succeeded although the bucket refused the upload"; fi
[[ "$(md5sum "$METRICS_DIR/backup.prom")" == "$METRICS_BEFORE" ]] || fail "a refused upload was reported as a success"
pass "a refused upload fails the run and is not reported as a success"
unset BACKUP_OFFSITE BACKUP_OFFSITE_DEST BACKUP_S3_ENDPOINT

sleep 1.2
: > "$T/in-dump" && rm -f "$T/in-dump"
( umask 022; FAKE_SLEEP=1 exec "$REPO/infra/backup.sh" >"$T/backup.out" 2>&1 ) &
BG=$!
for _ in $(seq 1 100); do [[ -e "$T/in-dump" ]] && break; sleep 0.1; done
[[ -e "$T/in-dump" ]] || fail "backup never reached pg_dump"
kill -TERM "$BG" || fail "could not signal the running backup"
wait "$BG" 2>/dev/null || true
kill "$(cat "$T/sleep-pid")" 2>/dev/null || true
[[ -z "$(find "$STAGING" -mindepth 1 -type d)" ]] || fail "SIGTERM left plaintext staging"
pass "SIGTERM during a dump removes plaintext staging"

sleep 1.2
rm -f "$T/in-age"
printf '#!/usr/bin/env bash\nwhile [[ $# -gt 0 ]]; do [[ "$1" == "-o" ]] && out="$2"; shift; done\nprintf partial > "$out"\necho "$$" > "%s/sleep-pid"\n: > "%s/in-age"\nexec sleep 31\n' "$T" "$T" > "$FAKEBIN/age"
chmod 0755 "$FAKEBIN/age"
( umask 022; exec "$REPO/infra/backup.sh" >"$T/backup.out" 2>&1 ) &
BG=$!
for _ in $(seq 1 100); do [[ -e "$T/in-age" ]] && break; sleep 0.1; done
[[ -e "$T/in-age" ]] || fail "backup never reached age"
[[ -n "$(find "$ROOT" -name '*.partial')" ]] || fail "no partial archive existed to be cleaned"
kill -TERM "$BG" || fail "could not signal the running backup"
wait "$BG" 2>/dev/null || true
kill "$(cat "$T/sleep-pid")" 2>/dev/null || true
rm -f "$FAKEBIN/age"
[[ -z "$(find "$ROOT" -name '*.partial')" ]] || fail "SIGTERM during encryption left a partial archive"
[[ -z "$(find "$STAGING" -mindepth 1 -type d)" ]] || fail "SIGTERM during encryption left plaintext staging"
pass "SIGTERM during encryption removes the partial archive and plaintext staging"

mkdir -p "$ROOT/staging"
if BACKUP_STAGING_DIR="$ROOT/staging" run_backup; then fail "a staging directory inside BACKUP_ROOT was accepted"; fi
grep -q 'must not be inside BACKUP_ROOT' "$T/backup.out" || fail "staging inside the backup directory was not refused by the explicit guard"
pass "staging inside the backup directory is refused"

printf '\nAll backup encryption checks passed.\n'
