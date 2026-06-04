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
list_title="List $stamp"
trash_title="Trash $stamp"
maestro_args=(${ANDROID_SERIAL:+--device "$ANDROID_SERIAL"} test -e APP_LANG="$lang" -e TEST_EMAIL="$email" -e TITLE="$title")
[ -z "${MAESTRO_OUT:-}" ] || maestro_args+=(--debug-output "$MAESTRO_OUT/pair-$lang-$stamp")

if [ "$lang" = uk ]; then
  more="Ще" trash="Смітник" restore="Відновити" restore_version="Відновити цю версію" undo="Скасувати"
  photo="Фото" photo_loading="Фото завантажується" photo_unavailable="Фото зараз не вдається показати"
else
  more="More" trash="Trash" restore="Restore" restore_version="Restore this version" undo="Undo"
  photo="Photo" photo_loading="Loading the photo" photo_unavailable="The photo cannot be shown right now"
fi

forward() {
  for port in 8081 8082 8083 8084 8085 8086 8087 8088 8089; do
    "$adb" reverse tcp:$port tcp:$(( port + ${HOST_PORT_OFFSET:-0} )) >/dev/null
  done
  [ -z "${OBJECT_STORE_PORT:-}" ] || "$adb" reverse tcp:"$OBJECT_STORE_PORT" tcp:"$OBJECT_STORE_PORT" >/dev/null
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

status_of() {
  curl -sS -o /dev/null -w '%{http_code}' -H "Content-Type: application/json" -H "Connect-Protocol-Version: 1" \
    -H "Authorization: Bearer $2" -d "$3" "$notes/notes.v1.NotesService/$1"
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

as_partner() {
  call "$notes/notes.v1.NotesService/$1" "$2" "$(token_for "$partner")"
}

as_device() {
  call "$notes/notes.v1.NotesService/$1" "$2" "$(token_for "$email")"
}

note() {
  as_partner GetNote "{\"noteId\":\"$note_id\"}"
}

note_has() {
  note | jq -e --arg text "$1" '[.note.blocks[]?.text | select(contains($text))] | length >= 1' >/dev/null
}

note_lacks() {
  note | jq -e --arg text "$1" '[.note.blocks[]?.text | select(contains($text))] | length == 0' >/dev/null
}

device_denied() {
  local code
  code=$(status_of GetNote "$(token_for "$email")" "{\"noteId\":\"$note_id\"}")
  [ "$code" = 404 ] || [ "$code" = 403 ]
}

partner_edit() {
  local block revision
  block=$(note | jq -r '.note.blocks[1].id')
  revision=$(note | jq -r '.note.blocks[1].revision // 0')
  as_partner ApplyNoteOps \
    "{\"noteId\":\"$note_id\",\"ops\":[{\"opId\":\"pair-$stamp-$RANDOM\",\"updateBlock\":{\"block\":{\"id\":\"$block\",\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"$1\"},\"baseRevision\":$revision}}]}" >/dev/null
}

item_checked() {
  as_partner GetNote "{\"noteId\":\"$list_id\"}" | jq -e --arg text "$1" '[.note.blocks[] | select(.text == $text and .checked == true)] | length == 1' >/dev/null
}

version_count() {
  as_partner ListNoteVersions "{\"noteId\":\"$list_id\"}" | jq '.versions | length'
}

list_titled() {
  as_partner GetNote "{\"noteId\":\"$list_id\"}" | jq -e --arg title "$1" '.note.title == $title' >/dev/null
}

kept_apart() {
  note | jq -e --arg mine "$1" --arg theirs "$2" '
    ([.note.blocks[] | select((.conflictOfBlockId // "") != "")] | length) == 1
      and ([.note.blocks[] | select((.text | contains($mine)) and (.text | contains($theirs)))] | length) == 0' >/dev/null
}

more_versions() {
  [ "$(version_count)" -gt "$1" ]
}

device_note_live() {
  as_device ListNotes '{}' | jq -e --arg title "$trash_title" '[.notes[]? | select(.title == $title)] | length == 1' >/dev/null
}

device_note_trashed() {
  as_device ListNotes '{"trashedOnly":true}' | jq -e --arg title "$trash_title" '[.notes[]? | select(.title == $title)] | length == 1' >/dev/null
}

"$adb" wait-for-device
bash "$here/device-language.sh" "$lang"
forward
"$adb" logcat -c
maestro "${maestro_args[@]}" "$here/flows/notes/auth-register.yaml"

owner=$(token_for "$email")
family_id=$(claim "$owner" family_id)
[ -n "$family_id" ]
[ "$family_id" != null ]
invite=$(call "$family/family.v1.FamilyService/InviteMember" \
  "{\"familyId\":\"$family_id\",\"email\":\"$partner\",\"role\":\"ROLE_MEMBER\"}" "$owner" | jq -r .token)
call "$auth/auth.v1.AuthService/Register" "{\"email\":\"$partner\",\"password\":\"$password\",\"name\":\"Partner\"}" >/dev/null
call "$family/family.v1.FamilyService/AcceptInvitation" "{\"token\":\"$invite\"}" "$(token_for "$partner")" >/dev/null
device_user=$(claim "$owner" sub)

share_with_device() {
  as_partner ShareNote \
    "{\"noteId\":\"$1\",\"subject\":\"SHARE_SUBJECT_MEMBER\",\"memberUserId\":\"$device_user\",\"permission\":\"SHARE_PERMISSION_EDIT\"}" | jq -r .share.id
}

echo "== a checklist ticked by both members ($lang)"
list_id=$(as_partner CreateNote \
  "{\"title\":\"$list_title\",\"blocks\":[{\"id\":\"milk\",\"type\":\"BLOCK_TYPE_TODO\",\"text\":\"milk\"},{\"id\":\"bread\",\"type\":\"BLOCK_TYPE_TODO\",\"text\":\"bread\"}]}" | jq -r .note.id)
share_with_device "$list_id" >/dev/null
flow open TITLE="$list_title" LINE=milk
flow ticked ITEM=milk NOTES_URL="$notes" PARTNER_TOKEN="$(token_for "$partner")" NOTE_ID="$list_id" BLOCK_ID=milk OP_ID="tick-$stamp"
flow tick ITEM=bread
wait_for 10 item_checked bread
item_checked milk
as_partner GetNote "{\"noteId\":\"$list_id\"}" | jq -e '(.note.blocks | length) == 2 and ([.note.blocks[] | select((.conflictOfBlockId // "") != "")] | length) == 0' >/dev/null

echo "== an earlier version is restored from the device ($lang)"
revision=$(as_partner GetNote "{\"noteId\":\"$list_id\"}" | jq -r '.note.titleRevision // 0')
as_partner ApplyNoteOps "{\"noteId\":\"$list_id\",\"ops\":[{\"opId\":\"rename-$stamp\",\"setTitle\":{\"title\":\"$list_title, done\",\"baseRevision\":$revision}}]}" >/dev/null
before=$(version_count)
[ "$before" -ge 1 ]
flow history MORE="$more" RESTORE="$restore_version"
wait_for 15 more_versions "$before"
wait_for 15 list_titled "$list_title"

note_id=$(as_partner CreateNote \
  "{\"title\":\"$title\",\"blocks\":[{\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"device line\"},{\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"partner line\"}]}" | jq -r .note.id)
share_id=$(share_with_device "$note_id")

echo "== both edit the shared note ($lang)"
flow open
flow edit BLOCK="device line" TEXT=" seen $stamp"
wait_for 20 note_has "seen $stamp"
partner_edit "partner wrote $stamp"
flow refresh TEXT="partner wrote $stamp"
note_has "seen $stamp"

echo "== both change one block while the device is offline ($lang)"
offline
flow edit BLOCK="partner wrote $stamp" TEXT=" mine $stamp" SAVED=note.savedOnDevice
partner_edit "theirs $stamp"
online
flow both MINE="mine $stamp" THEIRS="theirs $stamp"
wait_for 20 note_has "mine $stamp"
note_has "theirs $stamp"
kept_apart "mine $stamp" "theirs $stamp"

echo "== a photo shared on the note shows and its link expires ($lang)"
image="$(mktemp -d)/photo.png"
magick -size 96x96 xc:orange "$image"
size=$(stat -c %s "$image")
upload=$(as_partner CreateAttachmentUpload \
  "{\"noteId\":\"$note_id\",\"fileName\":\"photo.png\",\"contentType\":\"image/png\",\"sizeBytes\":$size}")
attachment=$(jq -r .attachment.id <<<"$upload")
curl -fsS -X PUT -H "Content-Type: image/png" --data-binary @"$image" "$(jq -r .uploadUrl <<<"$upload")" >/dev/null
as_partner ConfirmAttachmentUpload "{\"attachmentId\":\"$attachment\"}" >/dev/null
as_partner ApplyNoteOps \
  "{\"noteId\":\"$note_id\",\"ops\":[{\"opId\":\"photo-$stamp\",\"insertBlock\":{\"block\":{\"id\":\"img$stamp\",\"type\":\"BLOCK_TYPE_IMAGE\",\"imageUrl\":\"attachment:$attachment\"},\"afterBlockId\":\"\"}}]}" >/dev/null
flow photo PHOTO="$photo" LOADING="$photo_loading" UNAVAILABLE="$photo_unavailable"
link=$(as_device GetAttachmentUrl "{\"attachmentId\":\"$attachment\"}")
photo_url=$(jq -r .url <<<"$link")
expires=$(date -d "$(jq -r .expiresAt <<<"$link")" +%s)
lifetime=$(( expires - $(date +%s) ))
echo "the device's photo link lives $lifetime s"
[ "$lifetime" -gt 0 ]
[ "$lifetime" -le 330 ]
[ "$(curl -s -o /dev/null -w '%{http_code}' "$photo_url")" = 200 ]

echo "== unshared while the device is offline ($lang)"
offline
flow edit BLOCK="theirs $stamp" TEXT=" offline $stamp" SAVED=note.savedOnDevice
as_partner Unshare "{\"noteId\":\"$note_id\",\"shareId\":\"$share_id\"}" >/dev/null
device_denied
note_lacks "offline $stamp"
online
flow gone
sleep 10
note_lacks "offline $stamp"
note_has "theirs $stamp"
code=$(status_of GetAttachmentUrl "$(token_for "$email")" "{\"attachmentId\":\"$attachment\"}")
[ "$code" = 404 ] || [ "$code" = 403 ]

echo "== a captured note goes to the trash and comes back ($lang)"
flow capture TEXT="$trash_title" UNDO="$undo"
wait_for 15 device_note_live
flow trash MORE="$more" TRASH="$trash" RESTORE="$restore" TITLE="$trash_title"
wait_for 15 device_note_live
if device_note_trashed; then
  echo "the restored note is still in the trash" >&2
  exit 1
fi
note_lacks "offline $stamp"

if [ "${PHOTO_EXPIRY_WAIT:-1}" = 1 ]; then
  echo "== the old photo link stops working once it expires ($lang)"
  left=$(( expires - $(date +%s) + 5 ))
  [ "$left" -le 0 ] || sleep "$left"
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$photo_url")" = 403 ]
fi

if "$adb" logcat -d | grep -E "FATAL EXCEPTION|AndroidRuntime: Process: $app"; then
  echo "the notes app crashed" >&2
  exit 1
fi
echo "PASS two-person ($lang)"
