#!/usr/bin/env bash

set -euo pipefail


if [[ -t 1 ]] && command -v tput >/dev/null 2>&1 && [[ "$(tput colors 2>/dev/null || echo 0)" -ge 8 ]]; then
  BOLD=$(tput bold); DIM=$(tput dim); RESET=$(tput sgr0)
  BLUE=$(tput setaf 4); GREEN=$(tput setaf 2); YELLOW=$(tput setaf 3)
else
  BOLD=""; DIM=""; RESET=""; BLUE=""; GREEN=""; YELLOW=""
fi

TOTAL_STAGES=0

_STAGE_INDEX=0
ENV_FILE="${ENV_FILE:-.env}"
WRITTEN_ENV=()
WRITTEN_SECRET=()
SKIPPED=()

_clear() {
  [[ -t 1 ]] || return 0
  if command -v tput >/dev/null 2>&1; then tput clear; else printf '\033[2J\033[3J\033[H'; fi
}

banner() {
  _clear
  printf '\n%s%s  %s%s\n' "$BOLD" "$BLUE" "$1" "$RESET"
  printf '%s  %s stages%s\n\n' "$DIM" "$TOTAL_STAGES" "$RESET"
  printf '%s  You drive the browser; this wizard tells you exactly what to do and\n' "$DIM"
  printf '  captures the values you copy back. Stop any time with Ctrl-C and re-run\n'
  printf '  later, since it remembers values already saved.%s\n' "$RESET"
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
    printf '  %s%s%s %s[Enter keeps current]%s ' "$BOLD" "$prompt" "$RESET" "$DIM" "$RESET"
  else
    printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  fi
  read -r input || true
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

ask_secret() {
  local key="$1" prompt="$2" current input
  current=$(_existing "$key" || true)
  if [[ -n "$current" ]]; then
    printf '  %s%s%s %s[Enter keeps current]%s ' "$BOLD" "$prompt" "$RESET" "$DIM" "$RESET"
  else
    printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  fi
  read -rs input || true
  printf '\n'
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

write_env() {
  local key="$1" value="$2" tmp
  touch "$ENV_FILE"
  tmp=$(mktemp)
  grep -vE "^${key}=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  mv "$tmp" "$ENV_FILE"
  WRITTEN_ENV+=("$key")
  printf '  %s✓ wrote%s %s → %s\n' "$GREEN" "$RESET" "$key" "$ENV_FILE"
}

set_secret() {
  local name="$1" value="$2"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if printf '%s' "$value" | gh secret set "$name" >/dev/null 2>&1; then
      WRITTEN_SECRET+=("$name")
      printf '  %s✓ set%s GitHub secret %s\n' "$GREEN" "$RESET" "$name"
      return
    fi
  fi
  SKIPPED+=("GitHub secret $name (set it manually: gh secret set $name)")
  warn "skipped GitHub secret $name: gh not ready; set it later"
}

set_var() {
  local name="$1" value="$2"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if gh variable set "$name" --body "$value" >/dev/null 2>&1; then
      printf '  %s✓ set%s GitHub variable %s\n' "$GREEN" "$RESET" "$name"
      return
    fi
  fi
  SKIPPED+=("GitHub variable $name")
  warn "skipped GitHub variable $name, gh not ready; set it later"
}

finish() {
  _clear
  printf '\n%s%s  ✓ Setup complete%s\n' "$BOLD" "$GREEN" "$RESET"
  (( ${#WRITTEN_ENV[@]} ))    && note "wrote ${#WRITTEN_ENV[@]} value(s) to $ENV_FILE: ${WRITTEN_ENV[*]}"
  (( ${#WRITTEN_SECRET[@]} )) && note "set ${#WRITTEN_SECRET[@]} GitHub secret(s): ${WRITTEN_SECRET[*]}"
  if (( ${#SKIPPED[@]} )); then
    printf '\n'; warn "still to do by hand:"
    for s in "${SKIPPED[@]}"; do note "  - $s"; done
  fi
  printf '\n'
}

TOTAL_STAGES=7

umask 077

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
[[ "$ENV_FILE" == ".env" ]] && ENV_FILE="$REPO_ROOT/.env"
DRY_RUN="${DRY_RUN:-0}"

usage() {
  printf 'usage: %s [--dry-run]\n\n' "$(basename "$0")"
  printf '  Walks the owner through the credentials E66 left to them (0003 h1, h2;\n'
  printf '  0005 hk; 0013 n14) and writes each value into the repo-root .env.\n\n'
  printf '  --dry-run         ask everything, write nothing, call nothing remote\n'
  printf '  ENV_FILE=<path>   write somewhere other than %s\n' "$REPO_ROOT/.env"
  printf '  FM_WIZARD_NO_BROWSER=1  print URLs instead of opening them\n'
}

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'unknown argument: %s\n\n' "$arg" >&2; usage >&2; exit 2 ;;
  esac
done

visit() {
  if [[ "${FM_WIZARD_NO_BROWSER:-0}" == 1 ]]; then
    printf '  %s↗ visit%s %s\n' "$GREEN" "$RESET" "$1"
  else
    open_url "$1"
  fi
}

want() {
  if confirm "Do this step now? (no skips it; re-run the wizard later)"; then
    return 0
  fi
  SKIPPED+=("$1")
  note "skipped."
  pause
  return 1
}

put_env() {
  local key="$1" value="$2" tmp
  if [[ "$value" == *$'\n'* ]]; then
    warn "$key contains a newline; not written."
    return 1
  fi
  if (( DRY_RUN )); then
    printf '  %s[dry-run]%s would write %s → %s\n' "$YELLOW" "$RESET" "$key" "$ENV_FILE"
    return 0
  fi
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
  printf '  %s✓ wrote%s %s → %s\n' "$GREEN" "$RESET" "$key" "$ENV_FILE"
}

drop_env() {
  local key="$1" tmp
  [[ -f "$ENV_FILE" ]] && grep -qE "^${key}=" "$ENV_FILE" || return 0
  if (( DRY_RUN )); then
    printf '  %s[dry-run]%s would remove %s from %s\n' "$YELLOW" "$RESET" "$key" "$ENV_FILE"
    return 0
  fi
  tmp=$(mktemp)
  grep -vE "^${key}=" "$ENV_FILE" > "$tmp" || true
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
  printf '  %s✓ removed%s %s from %s\n' "$GREEN" "$RESET" "$key" "$ENV_FILE"
}

save() {
  local item names=()
  for item in "$@"; do names+=("${item%%=*}"); done
  say ""
  say "Ready to write to ${ENV_FILE}:"
  for item in "${names[@]}"; do note "  $item"; done
  if ! confirm "Write these now?"; then
    SKIPPED+=("write ${names[*]} to .env")
    note "nothing written."
    return 1
  fi
  for item in "$@"; do
    if [[ "$item" == *=* ]]; then
      put_env "${item%%=*}" "${item#*=}"
    else
      put_env "$item" "${!item}"
    fi
  done
}

is_key32() {
  local n
  n=$(printf '%s' "$1" | base64 -d 2>/dev/null | wc -c) || return 1
  [[ "$n" -eq 32 && "$1" =~ ^[A-Za-z0-9+/]{43}=$ ]]
}

_sha256_hex() { openssl dgst -sha256 -r "$1" | cut -d' ' -f1; }

_hmac_hex() { printf '%s' "$2" | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$1" -r | cut -d' ' -f1; }

_sigv4_curl() {
  local method="$1" path="$2" body="$3"
  local host="$S3_HOST" region="auto" service="s3"
  local amzdate datestamp payload_hash
  amzdate=$(date -u +%Y%m%dT%H%M%SZ)
  datestamp=${amzdate%%T*}
  payload_hash=$(_sha256_hex "$body")
  local canonical_headers="host:${host}
x-amz-content-sha256:${payload_hash}
x-amz-date:${amzdate}
"
  local signed_headers="host;x-amz-content-sha256;x-amz-date"
  local canonical_request="${method}
${path}

${canonical_headers}
${signed_headers}
${payload_hash}"
  local creq_hash scope string_to_sign k signature
  creq_hash=$(printf '%s' "$canonical_request" | _sha256_hex -)
  scope="${datestamp}/${region}/${service}/aws4_request"
  string_to_sign="AWS4-HMAC-SHA256
${amzdate}
${scope}
${creq_hash}"
  k=$(printf 'AWS4%s' "$S3_SECRET" | od -An -v -tx1 | tr -d ' \n')
  k=$(_hmac_hex "$k" "$datestamp")
  k=$(_hmac_hex "$k" "$region")
  k=$(_hmac_hex "$k" "$service")
  k=$(_hmac_hex "$k" "aws4_request")
  signature=$(_hmac_hex "$k" "$string_to_sign")
  local args=(-sS -o /dev/null -w '%{http_code}' -X "$method"
    -H "Host: ${host}" -H "x-amz-content-sha256: ${payload_hash}"
    -H "x-amz-date: ${amzdate}"
    -H "Authorization: AWS4-HMAC-SHA256 Credential=${S3_ACCESS}/${scope}, SignedHeaders=${signed_headers}, Signature=${signature}")
  [[ "$method" == "PUT" ]] && args+=(--data-binary "@${body}")
  curl "${args[@]}" "https://${host}${path}"
}

banner "Owner credentials: Google OAuth, tasks bot, capture seal key, notes bucket"
(( DRY_RUN )) && warn "DRY RUN: nothing is written to ${ENV_FILE} and nothing remote is called."
say "Values land in ${ENV_FILE}. Every step can be skipped and re-run later;"
say "existing lines are updated in place, never duplicated."
pause

stage "Google Cloud: project, Calendar API, consent screen (0003/h1)"
if want "h1: Google Cloud project, Calendar API and consent screen"; then
  say "The tasks service syncs to Google Calendar. Google needs a project with"
  say "the Calendar API on and a consent screen before it will issue any client."
  visit "https://console.cloud.google.com/projectcreate"
  step "Create a project (e.g. family-manager-tasks) or pick the existing one."
  visit "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com"
  step "Google Calendar API → Enable."
  visit "https://console.cloud.google.com/auth/overview"
  step "Google Auth Platform → Get started: app name, support email, Audience: External."
  step "Audience → Test users: add every family member's Google address."
  step "Data access → Add or remove scopes: openid, .../auth/userinfo.email and"
  step "  https://www.googleapis.com/auth/calendar. Save."
  note "While the app is in Testing, refresh tokens expire after 7 days; publish it"
  note "(Audience → Publish app) once the clients below work."
  pause
fi

stage "Google OAuth Web client for the tasks service (0003/h1)"
if want "h1: Google OAuth Web client → TASKS_GOOGLE_* in .env"; then
  say "Decision E4, option 1: the phone signs in natively with an Android client"
  say "and hands the service a serverAuthCode; the service exchanges it with this"
  say "Web client's id and secret. Google rejects custom-scheme redirects on Web"
  say "clients, so the app's fmtasks:// scheme is NOT registered here: it is only"
  say "the app's own deep-link scheme (fmtasks://...), set in apps/tasks/app.config.js."
  visit "https://console.cloud.google.com/auth/clients/create"
  step "Application type: Web application. Name: family-manager tasks server."
  step "Authorized redirect URIs → Add URI: https://tasks.nonamecat.pp.ua/oauth/google"
  step "Create. The dialog shows the Client ID and the Client secret."
  ask TASKS_GOOGLE_CLIENT_ID "Paste the Client ID:"
  if [[ ! "$TASKS_GOOGLE_CLIENT_ID" =~ ^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$ ]]; then
    warn "that does not look like <number>-<id>.apps.googleusercontent.com."
  fi
  step "Copy the Client secret. Input is hidden and never echoed."
  ask_secret TASKS_GOOGLE_CLIENT_SECRET "Paste the Client secret:"
  [[ "$TASKS_GOOGLE_CLIENT_SECRET" == GOCSPX-* ]] || warn "Web client secrets usually start with GOCSPX-."
  TASKS_GOOGLE_REDIRECT_URL=$(_existing TASKS_GOOGLE_REDIRECT_URL || true)
  TASKS_GOOGLE_REDIRECT_URL="${TASKS_GOOGLE_REDIRECT_URL:-https://tasks.nonamecat.pp.ua/oauth/google}"
  note "TASKS_GOOGLE_REDIRECT_URL=${TASKS_GOOGLE_REDIRECT_URL} (the service refuses to start"
  note "with only some of the four Google settings set)."
  TASKS_TOKEN_KEY=$(_existing TASKS_TOKEN_KEY || true)
  if is_key32 "$TASKS_TOKEN_KEY"; then
    note "TASKS_TOKEN_KEY already set: kept. It encrypts stored Google refresh tokens;"
    note "changing it disconnects every calendar."
  else
    TASKS_TOKEN_KEY=$(openssl rand -base64 32)
    note "TASKS_TOKEN_KEY generated locally (openssl rand -base64 32); not shown."
  fi
  if [[ -z "$TASKS_GOOGLE_CLIENT_ID" || -z "$TASKS_GOOGLE_CLIENT_SECRET" ]]; then
    warn "client id and secret are both required; nothing written."
    SKIPPED+=("h1: TASKS_GOOGLE_CLIENT_ID / TASKS_GOOGLE_CLIENT_SECRET")
  else
    save TASKS_GOOGLE_CLIENT_ID TASKS_GOOGLE_CLIENT_SECRET TASKS_GOOGLE_REDIRECT_URL \
      TASKS_TOKEN_KEY "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=$TASKS_GOOGLE_CLIENT_ID" || true
    note "The app also falls back to the client id the service reports, so"
    note "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID only matters for builds made from this .env."
  fi
  pause
fi

stage "Google OAuth Android client for the tasks app (0003/h1)"
if want "h1: Google OAuth Android client (package + SHA-1)"; then
  say "Google matches the native sign-in by package name and the SHA-1 of the key"
  say "that signed the APK. Nothing from this client goes into .env."
  say ""
  say "Get the SHA-1 of the key that signs the build you install:"
  note "  debug / dev-client build (after expo prebuild):"
  note "    keytool -list -v -keystore apps/tasks/android/app/debug.keystore \\"
  note "      -alias androiddebugkey -storepass android -keypass android | grep 'SHA1:'"
  note "  any Gradle build, every variant at once:"
  note "    (cd apps/tasks/android && ./gradlew signingReport)"
  note "  your own release keystore:"
  note "    keytool -list -v -keystore <release.keystore> -alias <alias> | grep 'SHA1:'"
  note "  EAS-managed credentials:"
  note "    (cd apps/tasks && npx eas-cli credentials -p android)"
  note "  Google Play App Signing: Play Console → Test and release → App integrity → App"
  note "    signing key certificate → SHA-1. Register this one too, or Play installs fail."
  visit "https://console.cloud.google.com/auth/clients/create"
  step "Application type: Android. Name: family-manager tasks android."
  step "Package name: dev.familymanager.tasks"
  step "SHA-1 certificate fingerprint: paste it. Create."
  step "Repeat with another Android client for each further signing key."
  note "The SHA-1 is public, so it is fine to paste; this wizard does not store it."
  pause
fi

stage "Telegram: BotFather token for the tasks bot (0003/h2)"
if want "h2: TELEGRAM_TASKS_TOKEN"; then
  visit "https://t.me/BotFather"
  step "Send /newbot. Display name: e.g. Family Tasks."
  step "Username: must end in 'bot', e.g. fm_family_tasks_bot."
  step "BotFather replies with 'Use this token to access the HTTP API': copy it."
  note "Already have the bot? Send /mybots → pick it → API Token."
  ask_secret TELEGRAM_TASKS_TOKEN "Paste the bot token (hidden):"
  if [[ ! "$TELEGRAM_TASKS_TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]]; then
    warn "that does not look like <digits>:<secret>; nothing written."
    SKIPPED+=("h2: TELEGRAM_TASKS_TOKEN (bad format)")
  else
    if (( ! DRY_RUN )) && command -v curl >/dev/null 2>&1 \
       && confirm "Check it with Telegram's getMe (one HTTPS call to api.telegram.org)?"; then
      if printf 'url = "https://api.telegram.org/bot%s/getMe"\n' "$TELEGRAM_TASKS_TOKEN" \
           | curl -fsS -o /dev/null -K - 2>/dev/null; then
        printf '  %s✓%s Telegram accepted the token\n' "$GREEN" "$RESET"
      else
        warn "Telegram rejected the token (or the call failed). Check it in /mybots."
      fi
    fi
    save TELEGRAM_TASKS_TOKEN || true
  fi
  pause
fi

stage "Capture seal key (0005/hk)"
if want "hk: CAPTURE_SEAL_KEY"; then
  say "capture seals the raw bank-notification text with this key (ADR 0018)."
  warn "LOSING THIS KEY MAKES EVERY STORED RAW TEXT UNREADABLE. There is no recovery."
  warn "Changing it has the same effect on everything sealed with the old key."
  CAPTURE_SEAL_KEY=$(_existing CAPTURE_SEAL_KEY || true)
  generate=1
  if [[ -n "$CAPTURE_SEAL_KEY" ]]; then
    if is_key32 "$CAPTURE_SEAL_KEY"; then
      note "A valid CAPTURE_SEAL_KEY is already in ${ENV_FILE}."
    else
      warn "The CAPTURE_SEAL_KEY in ${ENV_FILE} is not 32 bytes of base64."
    fi
    generate=0
    confirm "Replace it with a new key (stored texts sealed with the old one are lost)?" && generate=1
  fi
  if (( generate )); then
    CAPTURE_SEAL_KEY=$(openssl rand -base64 32)
    note "Generated locally with openssl rand -base64 32; not shown."
    save CAPTURE_SEAL_KEY || true
  else
    note "kept the existing key."
  fi
  say ""
  say "Back it up now, outside this machine (password manager), e.g.:"
  note "  grep '^CAPTURE_SEAL_KEY=' ${ENV_FILE} | cut -d= -f2- | wl-copy   (or xclip, pbcopy)"
  note "Production reads its own key from /opt/family-manager/secrets/capture-seal-key"
  note "(infra/README.md, 'Before the first capture deploy'). Never replace that one."
  pause
fi

stage "Private R2 bucket for notes attachments (0013/n14)"
NOTES_DONE=0
if want "n14: private notes-attachments bucket and NOTES_STORAGE_* in .env"; then
  say "Notes attachments are private: clients reach them only through short-lived"
  say "signed links. They get their own bucket and their own token, never the"
  say "public recipes bucket or its token."
  visit "https://dash.cloudflare.com/?to=/:account/r2/overview"
  step "R2 Object Storage → Account details → copy the S3 API host:"
  step "  <ACCOUNT_ID>.r2.cloudflarestorage.com (host only, no https://, no bucket)."
  ask NOTES_STORAGE_ENDPOINT "Paste the S3 API host:"
  NOTES_STORAGE_ENDPOINT="${NOTES_STORAGE_ENDPOINT#https://}"
  NOTES_STORAGE_ENDPOINT="${NOTES_STORAGE_ENDPOINT%%/*}"
  [[ "$NOTES_STORAGE_ENDPOINT" =~ ^[0-9a-f]{32}\.r2\.cloudflarestorage\.com$ ]] \
    || warn "expected <32 hex>.r2.cloudflarestorage.com."
  say ""
  visit "https://dash.cloudflare.com/?to=/:account/r2/new"
  step "Create bucket. Name: notes-attachments. Location: Automatic. Standard class."
  warn "Leave Public access OFF: no r2.dev URL, no custom domain. The service cannot"
  warn "check this, and a public bucket exposes every attachment."
  ask NOTES_ATTACHMENTS_BUCKET "Bucket name [notes-attachments]:"
  NOTES_ATTACHMENTS_BUCKET="${NOTES_ATTACHMENTS_BUCKET:-notes-attachments}"
  recipes_bucket=$(_existing R2_BUCKET || true)
  if [[ "$NOTES_ATTACHMENTS_BUCKET" == "${recipes_bucket:-recipes}" ]]; then
    warn "that is the public recipes bucket. Use a separate private bucket; nothing written."
    SKIPPED+=("n14: choose a bucket other than ${recipes_bucket:-recipes}")
  else
    say ""
    visit "https://dash.cloudflare.com/?to=/:account/r2/api-tokens"
    step "Manage API tokens → Create API token (a new one, not the recipes token)."
    step "Permissions: Object Read & Write."
    step "Specify bucket(s): Apply to specific buckets only → ${NOTES_ATTACHMENTS_BUCKET}."
    step "Create. The secret is shown once."
    ask NOTES_STORAGE_ACCESS_KEY "Paste the Access Key ID:"
    ask_secret NOTES_STORAGE_SECRET_KEY "Paste the Secret Access Key (hidden):"
    recipes_key=$(_existing R2_ACCESS_KEY_ID || true)
    if [[ -n "$recipes_key" && "$NOTES_STORAGE_ACCESS_KEY" == "$recipes_key" ]]; then
      warn "that is the recipes token. Create a token scoped to ${NOTES_ATTACHMENTS_BUCKET}; nothing written."
      SKIPPED+=("n14: a token of its own for ${NOTES_ATTACHMENTS_BUCKET}")
    elif [[ ! "$NOTES_STORAGE_ACCESS_KEY" =~ ^[0-9a-f]{32}$ || ! "$NOTES_STORAGE_SECRET_KEY" =~ ^[0-9a-f]{64}$ ]]; then
      warn "R2 keys are 32 and 64 lowercase hex characters; nothing written."
      SKIPPED+=("n14: NOTES_STORAGE_ACCESS_KEY / NOTES_STORAGE_SECRET_KEY (bad format)")
    else
      if save NOTES_STORAGE_PROVIDER=r2 NOTES_STORAGE_ENDPOINT NOTES_STORAGE_USE_SSL=true \
           NOTES_ATTACHMENTS_BUCKET NOTES_STORAGE_ACCESS_KEY NOTES_STORAGE_SECRET_KEY; then
        NOTES_DONE=1
        if _existing NOTES_STORAGE_PUBLIC_URL >/dev/null; then
          warn "NOTES_STORAGE_PUBLIC_URL is set; with r2 the service refuses to start."
          confirm "Remove NOTES_STORAGE_PUBLIC_URL from ${ENV_FILE}?" && drop_env NOTES_STORAGE_PUBLIC_URL
        fi
      fi
      note "infra/docker-compose.prod.yml does not pass NOTES_STORAGE_* to notes yet;"
      note "wiring them is the n14 code change. These lines are its inputs."
    fi
  fi
  pause
fi

stage "Notes bucket: CORS, backups, live check (0013/n14)"
if want "n14: CORS policy and backup plan for the notes bucket"; then
  bucket="${NOTES_ATTACHMENTS_BUCKET:-$(_existing NOTES_ATTACHMENTS_BUCKET || echo notes-attachments)}"
  web_origins=$(_existing CORS_ALLOWED_ORIGINS || true)
  say "Web and desktop clients PUT and GET the signed links straight from R2, so the"
  say "bucket needs a CORS policy naming their origins. The desktop app sends"
  say "tauri://localhost (Linux, macOS) and http://tauri.localhost (Windows)."
  ask WEB_ORIGIN "Web app origin(s), comma-separated (e.g. https://app.nonamecat.pp.ua):"
  [[ -z "$WEB_ORIGIN" && -n "$web_origins" ]] && WEB_ORIGIN="$web_origins"
  origins=""
  seen=" "
  IFS=',' read -ra parts <<< "${WEB_ORIGIN},tauri://localhost,http://tauri.localhost"
  for o in "${parts[@]}"; do
    o="${o// /}"
    [[ -z "$o" || "$seen" == *" $o "* ]] && continue
    seen="$seen$o "
    origins="${origins:+$origins, }\"$o\""
  done
  visit "https://dash.cloudflare.com/?to=/:account/r2/default/buckets/${bucket}/settings"
  step "Bucket ${bucket} → Settings → CORS Policy → Add CORS policy → JSON tab → paste:"
  printf '\n    [\n      {\n        "AllowedOrigins": [%s],\n' "$origins"
  printf '        "AllowedMethods": ["GET", "PUT", "HEAD"],\n'
  printf '        "AllowedHeaders": ["content-type"],\n'
  printf '        "ExposeHeaders": ["ETag"],\n'
  printf '        "MaxAgeSeconds": 3600\n      }\n    ]\n\n'
  step "Save. Add the web origin to CORS_ALLOWED_ORIGINS too, so the API accepts it."
  say ""
  say "Versioning and backups:"
  note "  Check the bucket's Settings page for object versioning. At the time of"
  note "  writing R2 has none, and the nightly pg_dump does not include attachments."
  note "  Plan: a scheduled off-site copy, e.g. with a read-only token of its own:"
  note "    rclone sync r2:${bucket} <offsite>:fm-notes-attachments --backup-dir <offsite>:fm-notes-attachments-old/\$(date +%F)"
  note "  and a restore drill. Do not add a bucket lock: the app deletes attachments."
  SKIPPED+=("n14: schedule an off-site copy of ${bucket} and drill a restore")
  say ""
  host=$(_existing NOTES_STORAGE_ENDPOINT || true)
  host="${NOTES_STORAGE_ENDPOINT:-$host}"
  if (( DRY_RUN )); then
    note "[dry-run] skipping the live upload check."
  elif [[ -n "$host" ]] && command -v curl >/dev/null 2>&1 && command -v openssl >/dev/null 2>&1 \
       && confirm "Run a live check now: upload, then delete, one small object in ${bucket}?"; then
    S3_HOST="$host"
    S3_ACCESS="${NOTES_STORAGE_ACCESS_KEY:-$(_existing NOTES_STORAGE_ACCESS_KEY || true)}"
    S3_SECRET="${NOTES_STORAGE_SECRET_KEY:-$(_existing NOTES_STORAGE_SECRET_KEY || true)}"
    probe_key="/${bucket}/_wizard-check/$(date -u +%Y%m%dT%H%M%SZ)-$$.txt"
    probe=$(mktemp)
    printf 'family-manager notes bucket check\n' > "$probe"
    code=$(_sigv4_curl PUT "$probe_key" "$probe" || echo 000)
    if [[ "$code" == 200 ]]; then
      printf '  %s✓%s upload succeeded\n' "$GREEN" "$RESET"
      code=$(_sigv4_curl DELETE "$probe_key" /dev/null || echo 000)
      if [[ "$code" == 204 || "$code" == 200 ]]; then
        note "probe object deleted"
      else
        warn "delete returned HTTP ${code}; remove ${probe_key} by hand."
      fi
    else
      warn "upload returned HTTP ${code}: 403 = wrong token scope, 404 = no such bucket."
      SKIPPED+=("n14: the live upload check failed (HTTP ${code})")
    fi
    rm -f "$probe"
  elif (( ! NOTES_DONE )); then
    note "no notes credentials captured this run; live check skipped."
  fi
  pause
fi

SKIPPED+=("copy the production values into /opt/family-manager/.env on the server (or the cluster secrets) yourself")
finish
(( DRY_RUN )) && note "dry run: ${ENV_FILE} was not changed."
exit 0
