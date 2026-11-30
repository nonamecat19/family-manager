#!/usr/bin/env bash

set -euo pipefail


if [[ -t 1 ]] && command -v tput >/dev/null 2>&1 && [[ "$(tput colors 2>/dev/null || echo 0)" -ge 8 ]]; then
  BOLD=$(tput bold); DIM=$(tput dim); RESET=$(tput sgr0)
  BLUE=$(tput setaf 4); GREEN=$(tput setaf 2); YELLOW=$(tput setaf 3)
else
  BOLD=""; DIM=""; RESET=""; BLUE=""; GREEN=""; YELLOW=""
fi

TOTAL_STAGES=9

_STAGE_INDEX=0
ENV_FILE="${ENV_FILE:-}"
WRITTEN_ENV=()
WRITTEN_REMOTE=()
SKIPPED=()

_clear() {
  [[ -t 1 ]] || return 0
  if command -v tput >/dev/null 2>&1; then tput clear; else printf '\033[2J\033[3J\033[H'; fi
}

banner() {
  _clear
  printf '\n%s%s  %s%s\n' "$BOLD" "$BLUE" "$1" "$RESET"
  printf '%s  %s stages%s\n\n' "$DIM" "$TOTAL_STAGES" "$RESET"
  printf '%s  You drive the provider consoles; this wizard tells you exactly what to do\n' "$DIM"
  printf '  and carries the values you copy back to the server. Stop any time with\n'
  printf '  Ctrl-C and re-run later with --from <stage>.%s\n' "$RESET"
  pause "Ready to start?"
}

stage() {
  _clear
  _STAGE_INDEX=$((_STAGE_INDEX + 1))
  printf '\n%s%s▸ Stage %s/%s · %s%s\n' \
    "$BOLD" "$BLUE" "$_STAGE_INDEX" "$TOTAL_STAGES" "$1" "$RESET"
}

say()  { printf '  %s\n' "$1"; }
step() { printf '  %s•%s %s\n' "$BLUE" "$RESET" "$1"; }
note() { printf '  %s%s%s\n' "$DIM" "$1" "$RESET"; }
warn() { printf '  %s⚠ %s%s\n' "$YELLOW" "$1" "$RESET"; }
show() { printf '    %s$ %s%s\n' "$DIM" "$1" "$RESET"; }

open_url() {
  local url="$1"
  printf '  %s↗ opening%s %s\n' "$GREEN" "$RESET" "$url"
  { if   command -v wslview     >/dev/null 2>&1; then wslview "$url"
    elif command -v explorer.exe >/dev/null 2>&1; then explorer.exe "$url"
    elif command -v xdg-open    >/dev/null 2>&1; then xdg-open "$url"
    elif command -v open        >/dev/null 2>&1; then open "$url"
    else warn "couldn't open a browser; visit it manually: $url"; fi
  } >/dev/null 2>&1 || warn "couldn't open a browser, so visit it manually: $url"
}

visit() {
  if [[ "${FM_WIZARD_NO_BROWSER:-0}" == 1 ]]; then
    printf '  %s↗ visit%s %s\n' "$GREEN" "$RESET" "$1"
  else
    open_url "$1"
  fi
}

pause() {
  printf '  %s%s%s ' "$DIM" "${1:-Press Enter to continue}" "$RESET"
  read -r _ || true
}

confirm() {
  local reply=""
  printf '  %s? %s [y/N] ' "$YELLOW" "$1"
  read -r reply || true
  [[ "$reply" =~ ^[Yy] ]]
}

_existing() {
  [[ -f "$ENV_FILE" ]] || return 1
  local line; line=$(grep -E "^${1}=" "$ENV_FILE" | tail -n1) || return 1
  printf '%s' "${line#*=}"
}

ask() {
  local key="$1" prompt="$2" current input
  current=$(_existing "$key" || true)
  if [[ -n "$current" ]]; then
    printf '  %s%s%s %s[Enter keeps %s]%s ' "$BOLD" "$prompt" "$RESET" "$DIM" "$current" "$RESET"
  else
    printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  fi
  read -r input || true
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

ask_hidden() {
  local key="$1" prompt="$2" input=""
  printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  read -rs input || true
  printf '\n'
  printf -v "$key" '%s' "$input"
}

put_env() {
  local key="$1" value="$2" tmp
  if (( DRY_RUN )); then
    printf '  %s[dry-run]%s would record %s=%s in %s\n' "$YELLOW" "$RESET" "$key" "$value" "$ENV_FILE"
    return 0
  fi
  mkdir -p "$(dirname "$ENV_FILE")"
  touch "$ENV_FILE"
  tmp=$(mktemp)
  FM_KEY="$key" FM_VALUE="$value" awk '
    BEGIN { k = ENVIRON["FM_KEY"]; v = ENVIRON["FM_VALUE"]; p = k "=" }
    substr($0, 1, length(p)) == p { if (!done) { print p v; done = 1 } next }
    { print }
    END { if (!done) print p v }
  ' "$ENV_FILE" > "$tmp"
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
  chmod 600 "$ENV_FILE"
  WRITTEN_ENV+=("$key")
}

remember() {
  local key="$1" prompt="$2" default="${3:-}"
  ask "$key" "$prompt"
  [[ -z "${!key}" && -n "$default" ]] && printf -v "$key" '%s' "$default"
  put_env "$key" "${!key}"
}

load() {
  local key="$1" default="${2:-}" v
  v=$(_existing "$key" || true)
  printf -v "$key" '%s' "${v:-$default}"
}

target() { printf '%s@%s' "$VPS_SSH_USER" "$VPS_HOST"; }

as_root() {
  if [[ "$VPS_SSH_USER" == root ]]; then printf '%s' "$1"; else printf 'sudo %s' "$1"; fi
}

on_host() {
  local script="$1" what="$2" wrapped
  say ""
  say "On $(target):"
  while IFS= read -r line; do show "$line"; done <<< "$script"
  if (( DRY_RUN )); then
    note "[dry-run] not run."
    return 0
  fi
  if ! confirm "Run this on $(target) now?"; then
    SKIPPED+=("$what")
    return 0
  fi
  wrapped=$(as_root "bash -euo pipefail -c $(printf '%q' "$script")")
  ssh -t "$(target)" "$wrapped" || { warn "failed: $what"; SKIPPED+=("$what (failed)"); }
}

here() {
  local script="$1" what="$2"
  say ""
  say "On this workstation:"
  while IFS= read -r line; do show "$line"; done <<< "$script"
  if (( DRY_RUN )); then
    note "[dry-run] not run."
    return 0
  fi
  if ! confirm "Run this now?"; then
    SKIPPED+=("$what")
    return 0
  fi
  (cd "$REPO_ROOT" && bash -euo pipefail -c "$script") || { warn "failed: $what"; SKIPPED+=("$what (failed)"); }
}

REMOTE_UPSERT=$(cat <<'UPSERT'
f="$1"; d=$(dirname "$f"); [[ -d "$d" ]] || install -d -m 0700 "$d"; [[ -e "$f" ]] || install -m 0600 /dev/null "$f"; t=$(mktemp "$f.XXXXXX"); cat "$f" > "$t"; while IFS= read -r line; do k=${line%%=*}; awk -v p="$k=" "substr(\$0, 1, length(p)) != p" "$t" > "$t.n"; printf "%s\n" "$line" >> "$t.n"; mv "$t.n" "$t"; done; chmod --reference="$f" "$t"; chown --reference="$f" "$t"; mv "$t" "$f"
UPSERT
)

push_env() {
  local file="$1" what="$2" wrapped key
  shift 2
  local lines=("$@") keys=()
  for line in "${lines[@]}"; do keys+=("${line%%=*}"); done
  say ""
  say "Into ${file} on $(target), replacing any line with the same name:"
  for key in "${keys[@]}"; do step "$key"; done
  note "Values travel over ssh on stdin and are never printed or put in a command line."
  if (( DRY_RUN )); then
    note "[dry-run] nothing written."
    return 0
  fi
  if ! confirm "Write these ${#keys[@]} value(s) to ${file} on $(target)?"; then
    SKIPPED+=("$what")
    return 0
  fi
  wrapped=$(as_root "bash -euo pipefail -c $(printf '%q' "$REMOTE_UPSERT") upsert $(printf '%q' "$file")")
  if printf '%s\n' "${lines[@]}" | ssh -o BatchMode=yes "$(target)" "$wrapped"; then
    for key in "${keys[@]}"; do WRITTEN_REMOTE+=("$key → ${file}"); done
    printf '  %s✓ wrote%s %s value(s) to %s\n' "$GREEN" "$RESET" "${#keys[@]}" "$file"
  else
    warn "failed: $what"
    SKIPPED+=("$what (failed)")
  fi
}

plain_value() {
  [[ -n "$1" ]] || return 1
  case "$1" in
    *[[:space:]\"\'#\\\$\`]*) return 1 ;;
  esac
}

finish() {
  _clear
  printf '\n%s%s  ✓ Monitoring wizard done%s\n' "$BOLD" "$GREEN" "$RESET"
  (( ${#WRITTEN_ENV[@]} )) && note "recorded ${#WRITTEN_ENV[@]} answer(s) in $ENV_FILE: ${WRITTEN_ENV[*]}"
  if (( ${#WRITTEN_REMOTE[@]} )); then
    note "wrote on the server:"
    for s in "${WRITTEN_REMOTE[@]}"; do note "  - $s"; done
  fi
  if (( ${#SKIPPED[@]} )); then
    printf '\n'; warn "still to do by hand:"
    for s in "${SKIPPED[@]}"; do note "  - $s"; done
  fi
  printf '\n'
}

umask 077

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/family-manager"
[[ -z "$ENV_FILE" ]] && ENV_FILE="$STATE_DIR/monitoring-wizard.env"
DRY_RUN="${DRY_RUN:-0}"
FROM_STAGE=1

usage() {
  printf 'usage: %s [--dry-run] [--from <stage>]\n\n' "$(basename "$0")"
  printf '  0009/o20: resize the production VPS and run the monitoring stack on it.\n'
  printf '  0009/o21: an external uptime check with dead-man heartbeats.\n'
  printf '  0009/o22: the off-site restore drill on the server.\n\n'
  printf '  --dry-run       ask everything, show every command, run and write nothing\n'
  printf '  --from <n>      start at stage n (1-%s)\n' "$TOTAL_STAGES"
  printf '  ENV_FILE=<path> where the non-secret answers are kept (default %s)\n' "$STATE_DIR/monitoring-wizard.env"
  printf '  FM_WIZARD_NO_BROWSER=1  print URLs instead of opening them\n'
}

while (( $# )); do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --from) FROM_STAGE="${2:?--from needs a stage number}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'unknown argument: %s\n\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done
if [[ ! "$FROM_STAGE" =~ ^[0-9]+$ ]] || (( FROM_STAGE < 1 || FROM_STAGE > TOTAL_STAGES )); then
  printf -- '--from must be 1-%s\n' "$TOTAL_STAGES" >&2
  exit 2
fi

skip_to() {
  while (( _STAGE_INDEX + 1 < FROM_STAGE )); do _STAGE_INDEX=$((_STAGE_INDEX + 1)); done
}

load VPS_HOST 79.108.160.103
load VPS_SSH_USER root
DEPLOY_DIR=/opt/family-manager
OBS_DIR="$DEPLOY_DIR/observability"
BOX_ENV="$DEPLOY_DIR/.env"
BACKUP_ENV=/etc/family-manager/backup.env
OBS_COMPOSE="docker compose -p fm-observability --project-directory ${OBS_DIR} -f ${OBS_DIR}/docker-compose.observability.yml"

ALERT_LINES=()
BACKUP_LINES=()

mapfile -t PUBLIC_HOSTS < <(sed -n 's/^\([A-Z_]*\)_HOST=\(.*\)$/\1 \2/p' "$REPO_ROOT/infra/.env.example")

banner "Production monitoring: resize the VPS (o20), uptime checks (o21), restore drill (o22)"
(( DRY_RUN )) && warn "DRY RUN: every command is shown, none is run, nothing is written."
say "Every command is shown before it runs and nothing touches the server without a"
say "yes from you. Secrets are read hidden, held only in this shell, and written"
say "only to files on the server. Answers that are not secret are kept in"
say "${ENV_FILE}."
pause

if (( FROM_STAGE <= 1 )); then
stage "o20 · The server and SSH"
say "The application VPS runs the monitoring stack too (E66: same VPS, resized)."
remember VPS_HOST "Server public IPv4:" 79.108.160.103
remember VPS_SSH_USER "SSH user [root]:" root
here "ssh -o BatchMode=yes -o ConnectTimeout=10 $(target) 'nproc; free -m; df -h /; swapon --show'" \
  "o20: read the current size of the server"
pause
fi

skip_to
if (( FROM_STAGE <= 2 )); then
stage "o20 · Resize the VPS"
say "Target: 2 vCPU, 4 GiB RAM, 60 GB disk. The application containers are limited"
say "to about 2.2 GiB and the monitoring stack to about 1.4 GiB; the existing 2 GiB"
say "swapfile stays as the backstop. 20 GB does not hold 14 days of metrics and logs."
step "In your provider's console, take a snapshot of the server first."
step "Pick a plan with at least 2 vCPU, 4 GiB RAM and 60 GB disk and resize."
step "If the provider asks, choose to grow the disk too (not 'CPU and RAM only')."
step "The server reboots. Containers come back by themselves (restart: unless-stopped)."
warn "The public IP must stay the same, or every DNS record has to change."
pause "Press Enter once the resize has finished and the server answers ping"
on_host "nproc
free -m
df -h /
swapon --show
docker compose -p family-manager ps --format '{{.Name}} {{.Status}}'" \
  "o20: check the new size and that the application came back"
step "Check that nproc is 2 or more, free shows about 3.8 GiB, and df shows the new disk."
step "If df still shows the old size, grow the partition and filesystem (growpart, resize2fs)."
step "Then: curl -fsS https://${PUBLIC_HOSTS[0]#* }/healthz from here."
put_env RESIZED_ON "$(date +%F)"
pause
fi

skip_to
if (( FROM_STAGE <= 3 )); then
stage "o21 · External uptime account"
say "Pick any external uptime service that runs outside this VPS and can alert you"
say "by e-mail or push (not through this server). It needs HTTP checks, certificate"
say "expiry checks and two dead-man (heartbeat, cron) checks."
remember UPTIME_SERVICE "Which service did you choose (just the name, for your records)?"
step "Create the account and turn on alerts to a channel that does not need this box."
say ""
say "HTTP checks, every 1 to 5 minutes, alert after 2 failures, expect 200:"
for entry in "${PUBLIC_HOSTS[@]}"; do
  name="${entry%% *}" host="${entry#* }"
  if [[ "$name" == TASKS_WEB ]]; then
    step "https://${host}/"
  else
    step "https://${host}/healthz"
  fi
done
note "These are the defaults from infra/.env.example; use the *_HOST values from the server's .env if they differ."
say ""
say "Certificate expiry on the same hosts, warning 14 days ahead."
say ""
say "Dead-man checks (the service gives you a URL to request):"
step "'alertmanager-watchdog': period 5 minutes, grace 10 minutes."
step "'nightly-backup': period 1 day, grace 3 hours (the backup runs at 03:20)."
pause
say ""
ask_hidden ALERT_HEARTBEAT_URL "Paste the watchdog heartbeat URL (hidden, Enter skips):"
if [[ -n "$ALERT_HEARTBEAT_URL" ]]; then
  if [[ "$ALERT_HEARTBEAT_URL" =~ ^https:// ]] && plain_value "$ALERT_HEARTBEAT_URL"; then
    ALERT_LINES+=("ALERT_HEARTBEAT_URL=${ALERT_HEARTBEAT_URL}")
  else
    warn "expected one https:// URL without spaces or quotes; not kept."
    SKIPPED+=("o21: ALERT_HEARTBEAT_URL")
  fi
else
  SKIPPED+=("o21: ALERT_HEARTBEAT_URL")
fi
ask_hidden BACKUP_HEARTBEAT_URL "Paste the nightly-backup heartbeat URL (hidden, Enter skips):"
if [[ -n "$BACKUP_HEARTBEAT_URL" ]]; then
  if [[ "$BACKUP_HEARTBEAT_URL" =~ ^https:// ]] && plain_value "$BACKUP_HEARTBEAT_URL"; then
    BACKUP_LINES+=("BACKUP_HEARTBEAT_URL=${BACKUP_HEARTBEAT_URL}")
  else
    warn "expected one https:// URL without spaces or quotes; not kept."
    SKIPPED+=("o21: BACKUP_HEARTBEAT_URL")
  fi
else
  SKIPPED+=("o21: BACKUP_HEARTBEAT_URL")
fi
note "The heartbeats stay red until stage 6 has written them and stage 7 has started the stack."
pause
fi

skip_to
if (( FROM_STAGE <= 4 )); then
stage "o20 · Alert bot (Telegram)"
say "Alertmanager has its own bot, not the services' telegram bots, which may be"
say "what is down."
visit "https://t.me/BotFather"
step "Send /newbot, give it a name such as 'Family Manager alerts', and copy the token."
step "Open a chat with the new bot (or add it to a group) and send it any message."
ask_hidden ALERT_TELEGRAM_BOT_TOKEN "Paste the bot token (hidden, Enter skips):"
if [[ -n "$ALERT_TELEGRAM_BOT_TOKEN" && ! "$ALERT_TELEGRAM_BOT_TOKEN" =~ ^[0-9]{5,}:[A-Za-z0-9_-]{30,}$ ]]; then
  warn "that does not look like a bot token (digits:letters); not kept."
  ALERT_TELEGRAM_BOT_TOKEN=""
fi
if [[ -n "$ALERT_TELEGRAM_BOT_TOKEN" ]]; then
  ALERT_LINES+=("ALERT_TELEGRAM_BOT_TOKEN=${ALERT_TELEGRAM_BOT_TOKEN}")
  say "Find the chat id: open https://api.telegram.org/bot<token>/getUpdates in your"
  say "browser (type the token yourself) and copy message.chat.id. Groups are negative."
  ask_hidden ALERT_TELEGRAM_CHAT_ID "Paste the chat id (hidden):"
  if [[ "$ALERT_TELEGRAM_CHAT_ID" =~ ^-?[0-9]+$ ]]; then
    ALERT_LINES+=("ALERT_TELEGRAM_CHAT_ID=${ALERT_TELEGRAM_CHAT_ID}")
  else
    warn "a chat id is a number; not kept."
    SKIPPED+=("o20: ALERT_TELEGRAM_CHAT_ID")
  fi
else
  SKIPPED+=("o20: ALERT_TELEGRAM_BOT_TOKEN and ALERT_TELEGRAM_CHAT_ID")
fi
pause
fi

skip_to
if (( FROM_STAGE <= 5 )); then
stage "o20 · Off-site backups in R2"
say "Nightly backups are encrypted with age and copied to a private R2 bucket of"
say "their own. These values go to ${BACKUP_ENV} on the server, which only root"
say "reads, never to .env. Details: 'Off-site copy' in infra/README.md."
visit "https://dash.cloudflare.com/?to=/:account/r2/overview"
step "Create a bucket used for backups only, e.g. fm-backups. No public URL, no custom domain."
step "Settings → Bucket lock rules: retain all objects for 30 days."
step "Settings → Object lifecycle rules: delete after 90 days, abort uploads after 7 days."
step "Manage API tokens → Create: Object Read & Write, Apply to specific buckets → the backup bucket."
step "Create a second token with Object Read only. Keep it in your password manager, off the server."
warn "Use neither the recipes nor the notes-attachments token here."
ask BACKUP_S3_HOST "Paste the S3 API host (<account id>.r2.cloudflarestorage.com, Enter skips):"
BACKUP_S3_HOST="${BACKUP_S3_HOST#https://}"
BACKUP_S3_HOST="${BACKUP_S3_HOST%%/*}"
if [[ -z "$BACKUP_S3_HOST" ]]; then
  SKIPPED+=("o20: off-site backup values")
elif [[ ! "$BACKUP_S3_HOST" =~ ^[0-9a-f]{32}\.r2\.cloudflarestorage\.com$ ]]; then
  warn "expected <32 hex>.r2.cloudflarestorage.com; nothing kept."
  SKIPPED+=("o20: off-site backup values (bad endpoint)")
else
  put_env BACKUP_S3_HOST "$BACKUP_S3_HOST"
  ask BACKUP_BUCKET "Backup bucket name [fm-backups]:"
  BACKUP_BUCKET="${BACKUP_BUCKET:-fm-backups}"
  put_env BACKUP_BUCKET "$BACKUP_BUCKET"
  ask_hidden BACKUP_KEY_ID "Paste the read-write Access Key ID (hidden):"
  ask_hidden BACKUP_SECRET "Paste the read-write Secret Access Key (hidden):"
  if [[ ! "$BACKUP_BUCKET" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]]; then
    warn "that is not an R2 bucket name; nothing kept."
    SKIPPED+=("o20: off-site backup values (bad bucket)")
  elif [[ ! "$BACKUP_KEY_ID" =~ ^[0-9a-f]{32}$ || ! "$BACKUP_SECRET" =~ ^[0-9a-f]{64}$ ]]; then
    warn "R2 keys are 32 and 64 hex characters; nothing kept."
    SKIPPED+=("o20: off-site backup values (bad key format)")
  else
    BACKUP_LINES+=(
      "BACKUP_OFFSITE=s3"
      "BACKUP_OFFSITE_DEST=${BACKUP_BUCKET}/postgres"
      "BACKUP_S3_ENDPOINT=https://${BACKUP_S3_HOST}"
      "AWS_DEFAULT_REGION=auto"
      "AWS_ACCESS_KEY_ID=${BACKUP_KEY_ID}"
      "AWS_SECRET_ACCESS_KEY=${BACKUP_SECRET}"
    )
  fi
fi
pause
fi

skip_to
if (( FROM_STAGE <= 6 )); then
stage "o20 · Write the values on the server"
if (( ${#ALERT_LINES[@]} == 0 && ${#BACKUP_LINES[@]} == 0 )); then
  note "Nothing collected in this run (secrets are not kept between runs)."
  note "Re-run with --from 3 to collect them, or continue to start the stack."
else
  if (( ${#ALERT_LINES[@]} )); then
    push_env "$BOX_ENV" "o20: alert values into ${BOX_ENV}" "${ALERT_LINES[@]}"
  fi
  if (( ${#BACKUP_LINES[@]} )); then
    push_env "$BACKUP_ENV" "o20: backup values into ${BACKUP_ENV}" "${BACKUP_LINES[@]}"
    say ""
    say "The backup timer reads that file through a systemd drop-in, and needs the aws CLI."
    on_host "install -d -m 0755 /etc/systemd/system/family-manager-backup.service.d
printf '[Service]\\nEnvironmentFile=${BACKUP_ENV}\\n' > /etc/systemd/system/family-manager-backup.service.d/offsite.conf
systemctl daemon-reload
systemctl cat family-manager-backup.service | grep -E 'EnvironmentFile|BACKUP_ENCRYPTION_KEY' || echo 'BACKUP_ENCRYPTION_KEY drop-in missing: see Backups in infra/README.md'
command -v aws || echo 'install the aws CLI: snap install aws-cli --classic'" \
      "o20: load ${BACKUP_ENV} into the backup timer"
  fi
fi
ALERT_LINES=()
BACKUP_LINES=()
unset ALERT_HEARTBEAT_URL BACKUP_HEARTBEAT_URL ALERT_TELEGRAM_BOT_TOKEN ALERT_TELEGRAM_CHAT_ID BACKUP_KEY_ID BACKUP_SECRET
pause
fi

skip_to
if (( FROM_STAGE <= 7 )); then
stage "o20 · Copy the stack and start it"
say "Only the monitoring files are copied, keeping their repository paths under"
say "${OBS_DIR}. Local secrets in infra/observability/secrets never leave this machine."
unpack="install -d -m 0750 ${OBS_DIR} && tar -xzf - -C ${OBS_DIR}"
[[ "$VPS_SSH_USER" == root ]] || unpack="sudo sh -c \"${unpack}\""
here "tar --exclude=infra/observability/secrets -czf - docker-compose.observability.yml infra/observability infra/prometheus/rules |
  ssh $(target) '${unpack}'" \
  "o20: copy the monitoring files"
on_host "for key in ALERT_TELEGRAM_BOT_TOKEN ALERT_TELEGRAM_CHAT_ID ALERT_HEARTBEAT_URL; do grep -q \"^\$key=\" ${BOX_ENV} || echo \"\$key=\" >> ${BOX_ENV}; done
cd ${OBS_DIR}
OBS_ENV_FILE=${BOX_ENV} OBS_OVERLAY=infra/observability/compose.vps.yml bash infra/observability/up.sh
bash infra/observability/monitoring-role.sh family-manager-postgres-1
bash infra/observability/smoke.sh
${OBS_COMPOSE} ps --format '{{.Name}} {{.Status}}'
free -m" \
  "o20: start the monitoring stack and run the smoke check"
step "smoke.sh warns that the alertmanager files are missing: ignore it on the server,"
step "where the values come from .env (compose.vps.yml)."
put_env O14_EARLIEST "$(date -d '+14 days' +%F 2>/dev/null || date -v+14d +%F)"
note "o14 (service objectives) can be picked up after O14_EARLIEST in ${ENV_FILE}."
pause
fi

skip_to
if (( FROM_STAGE <= 8 )); then
stage "o20 · Prove that alerts arrive"
say "A test alert goes through Alertmanager to Telegram; a backup run pings its"
say "heartbeat and copies the archive off-site."
on_host "${OBS_COMPOSE} exec -T alertmanager amtool alert add WizardTest severity=warning --annotation=summary='monitoring wizard test' --end=\$(date -u -d '+5 minutes' +%Y-%m-%dT%H:%M:%SZ) --alertmanager.url=http://localhost:9093
${OBS_COMPOSE} logs --since 2m alertmanager | grep -iE 'error|fail' || echo 'no delivery errors logged'" \
  "o20: send a test alert"
step "Telegram shows 'FIRING WizardTest' within a minute."
step "The external 'alertmanager-watchdog' check turns green within five minutes."
on_host "systemctl start family-manager-backup.service
journalctl -u family-manager-backup.service -n 20 --no-pager" \
  "o20: run one backup now"
step "The log ends with 'Off-site copy complete' and 'Done'; 'nightly-backup' turns green."
pause
fi

skip_to
if (( FROM_STAGE <= 9 )); then
stage "o22 · Off-site restore drill and Grafana"
say "Restore the newest off-site archive into a scratch database and compare row"
say "counts. It needs the age identity and the read-only token from your password"
say "manager, so type these on the server yourself; this wizard never sees them:"
show "ssh $(target)"
step "Paste the age identity from escrow into /root/identity.txt (mode 0600), then:"
show "export BACKUP_AGE_IDENTITY=/root/identity.txt"
show "export BACKUP_OFFSITE_DEST=<bucket>/postgres BACKUP_S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com"
show "export AWS_DEFAULT_REGION=auto AWS_ACCESS_KEY_ID=<read-only id> AWS_SECRET_ACCESS_KEY=<read-only secret>"
show "${DEPLOY_DIR}/restore.sh --drill --allow-drift --offsite recipes"
show "shred -u /root/identity.txt"
step "Record the date and the result in docs/runbooks/failure-drill.md (closes the o22 gap)."
SKIPPED+=("o22: off-site restore drill on the server, then record it")
say ""
say "Grafana listens on 127.0.0.1:3300 on the server only. Open it through a tunnel:"
show "ssh -N -L 3300:127.0.0.1:3300 $(target)"
show "ssh $(target) cat ${OBS_DIR}/infra/observability/secrets/grafana-admin-password"
step "Browse to http://127.0.0.1:3300, user admin. Save the password in your password manager."
pause
fi

finish
(( DRY_RUN )) && note "dry run: nothing was run or written; answers were not recorded."
exit 0
