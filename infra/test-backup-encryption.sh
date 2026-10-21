#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/.." && pwd)

fail() { printf '\033[1;31m[FAIL]\033[0m %s\n' "$*" >&2; exit 1; }
pass() { printf '\033[1;32m[ ok ]\033[0m %s\n' "$*"; }

for tool in age age-keygen tar openssl go; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is required to run this test (age and age-keygen: https://github.com/FiloSottile/age)"
done

T=$(mktemp -d)
trap 'rm -rf -- "$T"' EXIT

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
  pg_dumpall)
    cat "$FAKE_DUMP"
    ;;
  psql)
    query="${*: -1}"
    case "$query" in
      *pg_database*) printf 'capture\nfinance\n' ;;
      *pg_tables*) echo notifications ;;
      *"count(*)"*) echo 3 ;;
    esac
    ;;
  pg_dump)
    if [[ "${FAKE_FAIL:-}" == "pg_dump" ]]; then exit 1; fi
    for d in "$BACKUP_STAGING_DIR"/fm-backup.*; do
      [[ -d "$d" ]] && stat -c '%a' "$d" > "$FAKE_RECORD/stage-mode"
    done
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

run_backup() { "$REPO/infra/backup.sh" >"$T/backup.out" 2>&1; }

unset BACKUP_ENCRYPTION_KEY
if BACKUP_ENCRYPTION_KEY="" run_backup; then fail "backup succeeded with an empty BACKUP_ENCRYPTION_KEY"; fi
[[ -z "$(find "$ROOT" -mindepth 1 -type f)" ]] || fail "an empty key left files in the backup directory"
[[ -z "$(ls -A "$STAGING")" ]] || fail "an empty key left a staging directory"
pass "empty BACKUP_ENCRYPTION_KEY aborts without writing anything"

if BACKUP_ENCRYPTION_KEY="$IDENTITY_SECRET" run_backup; then fail "backup accepted a private identity as the recipient"; fi
pass "a private age identity is refused as the encryption key"

export BACKUP_ENCRYPTION_KEY="$RECIPIENT"
for i in $(seq 1 16); do
  printf 'old-run-%s\n' "$i" > "$ROOT/2000-01-$(printf '%02d' "$i")T00-00-00Z.tar.gz.age"
done

run_backup || { cat "$T/backup.out" >&2; fail "backup failed"; }

mapfile -t archives < <(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort)
(( ${#archives[@]} == 14 )) || fail "expected 14 retained archives, found ${#archives[@]}"
[[ ! -e "$ROOT/2000-01-01T00-00-00Z.tar.gz.age" && ! -e "$ROOT/2000-01-02T00-00-00Z.tar.gz.age" ]] || fail "retention kept the oldest runs"
pass "retention keeps 14 encrypted runs"

NEW=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort | tail -n 1)
[[ -n "$NEW" ]] || fail "no new encrypted archive"
[[ "$(readlink "$ROOT/latest")" == "$NEW" ]] || fail "latest does not point at the new archive"
[[ -z "$(find "$ROOT" -mindepth 1 -not -name '*.tar.gz.age' -not -name latest)" ]] || fail "unexpected files in the backup directory"
[[ -z "$(ls -A "$STAGING")" ]] || fail "plaintext staging directory left behind after success"
[[ "$(cat "$T/stage-mode")" == "700" ]] || fail "staging directory mode was $(cat "$T/stage-mode"), want 700"
[[ "$(cat "$T/umask")" == "0077" ]] || fail "umask was $(cat "$T/umask"), want 0077"
pass "only encrypted files remain; staging was 0700 under umask 077 and is gone"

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
[[ -z "$(ls -A "$STAGING")" ]] || fail "restore left plaintext in the staging directory"
if BACKUP_AGE_IDENTITY="$WRONG_IDENTITY" run_restore; then fail "restore succeeded with the wrong identity"; fi
if BACKUP_AGE_IDENTITY="" run_restore; then fail "restore ran without an identity"; fi
pass "restore.sh decrypts with the held identity and cleans up; fails without it"

BEFORE=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort | md5sum)
if FAKE_FAIL=pg_dump run_backup; then fail "backup succeeded although pg_dump failed"; fi
AFTER=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type f -name '*.tar.gz.age' | sort | md5sum)
[[ "$BEFORE" == "$AFTER" ]] || fail "a failed run changed the set of archives"
[[ -z "$(ls -A "$STAGING")" ]] || fail "a failed run left a plaintext staging directory"
[[ -z "$(find "$ROOT" -name '*.partial')" ]] || fail "a failed run left a partial archive"
pass "failed run removes plaintext staging and partial archives"

printf '\nAll backup encryption checks passed.\n'
