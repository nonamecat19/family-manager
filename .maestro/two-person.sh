#!/usr/bin/env bash
set -euo pipefail

lang=${1:-en}
adb=${ANDROID_HOME:-$HOME/Android/Sdk}/platform-tools/adb
auth=${AUTH_URL:-http://localhost:8081}
family=${FAMILY_URL:-http://localhost:8082}
notes=${NOTES_URL:-http://localhost:8085}
here=$(cd "$(dirname "$0")" && pwd)
flows="$here/flows/notes/two-person"
app=dev.familymanager.notes
stamp=$(date +%s)
email="e2e-pair-$stamp@example.test"
partner="e2e-pair-$stamp+partner@example.test"
password=testpass123
title="Pair $stamp"
maestro_args=(${ANDROID_SERIAL:+--device "$ANDROID_SERIAL"} test -e APP_LANG="$lang" -e TEST_EMAIL="$email" -e TITLE="$title")
[ -z "${MAESTRO_OUT:-}" ] || maestro_args+=(--debug-output "$MAESTRO_OUT/pair-$lang-$stamp")

forward() {
  for port in 8081 8082 8083 8084 8085 8086 8087 8088 8089; do
    "$adb" reverse tcp:$port tcp:$(( port + ${HOST_PORT_OFFSET:-0} )) >/dev/null
  done
}

offline() {
  "$adb" shell cmd connectivity airplane-mode enable >/dev/null
  "$adb" reverse --remove-all >/dev/null
  "$adb" reconnect >/dev/null
  "$adb" wait-for-device
  sleep 3
}

online() {
  "$adb" shell cmd connectivity airplane-mode disable >/dev/null
  forward
}

cleanup() {
  online >/dev/null 2>&1 || true
}
trap cleanup EXIT

call() {
  local headers=(-H "Content-Type: application/json" -H "Connect-Protocol-Version: 1")
  [ -z "${3:-}" ] || headers+=(-H "Authorization: Bearer $3")
  curl -fsS "${headers[@]}" -d "$2" "$1"
}

token_for() {
  call "$auth/auth.v1.AuthService/Login" "{\"email\":\"$1\",\"password\":\"$password\"}" | jq -r .accessToken
}

claim() {
  cut -d. -f2 <<<"$1" | tr '_-' '/+' | base64 -d 2>/dev/null | jq -r ".$2" 2>/dev/null || true
}

flow() {
  local file=$1
  shift
  local extra=()
  for pair in "$@"; do extra+=(-e "$pair"); done
  maestro "${maestro_args[@]}" "${extra[@]}" "$flows/$file.yaml"
}

wait_for() {
  local tries=$1
  shift
  for _ in $(seq 1 "$tries"); do
    if "$@"; then return 0; fi
    sleep 2
  done
  return 1
}

note() {
  call "$notes/notes.v1.NotesService/GetNote" "{\"noteId\":\"$note_id\"}" "$(token_for "$partner")"
}

note_has() {
  note | jq -e --arg text "$1" '[.note.blocks[]?.text | select(contains($text))] | length >= 1' >/dev/null
}

note_lacks() {
  note | jq -e --arg text "$1" '[.note.blocks[]?.text | select(contains($text))] | length == 0' >/dev/null
}

device_denied() {
  local code
  code=$(curl -sS -o /dev/null -w '%{http_code}' -H "Content-Type: application/json" -H "Connect-Protocol-Version: 1" \
    -H "Authorization: Bearer $(token_for "$email")" -d "{\"noteId\":\"$note_id\"}" "$notes/notes.v1.NotesService/GetNote")
  [ "$code" = 404 ] || [ "$code" = 403 ]
}

partner_edit() {
  local block revision
  block=$(note | jq -r '.note.blocks[1].id')
  revision=$(note | jq -r '.note.blocks[1].revision // 0')
  call "$notes/notes.v1.NotesService/ApplyNoteOps" \
    "{\"noteId\":\"$note_id\",\"ops\":[{\"opId\":\"pair-$stamp-$RANDOM\",\"updateBlock\":{\"block\":{\"id\":\"$block\",\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"$1\"},\"baseRevision\":$revision}}]}" \
    "$(token_for "$partner")" >/dev/null
}

"$adb" wait-for-device
bash "$here/device-language.sh" "$lang"
forward
"$adb" logcat -c
maestro "${maestro_args[@]}" "$here/flows/notes/auth-register.yaml"

owner=$(token_for "$email")
family_id=$(claim "$owner" family_id)
[ -n "$family_id" ] && [ "$family_id" != null ]
invite=$(call "$family/family.v1.FamilyService/InviteMember" \
  "{\"familyId\":\"$family_id\",\"email\":\"$partner\",\"role\":\"ROLE_MEMBER\"}" "$owner" | jq -r .token)
call "$auth/auth.v1.AuthService/Register" "{\"email\":\"$partner\",\"password\":\"$password\",\"name\":\"Partner\"}" >/dev/null
call "$family/family.v1.FamilyService/AcceptInvitation" "{\"token\":\"$invite\"}" "$(token_for "$partner")" >/dev/null
device_user=$(claim "$owner" sub)

note_id=$(call "$notes/notes.v1.NotesService/CreateNote" \
  "{\"title\":\"$title\",\"blocks\":[{\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"device line\"},{\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"partner line\"}]}" \
  "$(token_for "$partner")" | jq -r .note.id)
share_id=$(call "$notes/notes.v1.NotesService/ShareNote" \
  "{\"noteId\":\"$note_id\",\"subject\":\"SHARE_SUBJECT_MEMBER\",\"memberUserId\":\"$device_user\",\"permission\":\"SHARE_PERMISSION_EDIT\"}" \
  "$(token_for "$partner")" | jq -r .share.id)

echo "== both edit the shared note ($lang)"
flow open
flow edit BLOCK="device line" TEXT=" seen $stamp"
wait_for 20 note_has "seen $stamp"
partner_edit "partner wrote $stamp"
flow refresh TEXT="partner wrote $stamp"
note_has "seen $stamp"

echo "== unshared while the device is offline ($lang)"
offline
flow edit BLOCK="device line" TEXT=" offline $stamp" SAVED=note.savedOnDevice
call "$notes/notes.v1.NotesService/Unshare" "{\"noteId\":\"$note_id\",\"shareId\":\"$share_id\"}" "$(token_for "$partner")" >/dev/null
device_denied
note_lacks "offline $stamp"
online
flow gone
sleep 10
note_lacks "offline $stamp"
note_has "partner wrote $stamp"

if "$adb" logcat -d | grep -E "FATAL EXCEPTION|AndroidRuntime: Process: $app"; then
  echo "the notes app crashed" >&2
  exit 1
fi
echo "PASS two-person ($lang)"
