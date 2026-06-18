#!/usr/bin/env bash
set -euo pipefail

lang=${1:-en}
only=${2:-}
adb=${ANDROID_HOME:-$HOME/Android/Sdk}/platform-tools/adb
auth=${AUTH_URL:-http://localhost:8081}
family=${FAMILY_URL:-http://localhost:8082}
notes=${NOTES_URL:-http://localhost:8085}
here=$(cd "$(dirname "$0")" && pwd)
flows="$here/flows/notes/share"
app=dev.familymanager.notes
activity="$app/.MainActivity"
stamp=$(date +%s)
email="e2e-share-$stamp@example.test"
password=testpass123
work=$(mktemp -d)
remote=/sdcard/Pictures
results=()
failed=0
maestro_args=(${ANDROID_SERIAL:+--device "$ANDROID_SERIAL"} test -e APP_LANG="$lang" -e TEST_EMAIL="$email" -e EMAIL="$email")
[ -z "${MAESTRO_OUT:-}" ] || maestro_args+=(--debug-output "$MAESTRO_OUT/$lang-$stamp")

cleanup() {
  rm -rf "$work"
  "$adb" shell "rm -f $remote/n28-$stamp-*" >/dev/null 2>&1 || true
  "$adb" shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || true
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

note_json() {
  call "$notes/notes.v1.NotesService/ListNotes" '{"pageSize":200}' "$(token_for "$1")" |
    jq -c --arg title "$2" '[.notes[]? | select(.title == $title)]'
}

flow() {
  local file=$1
  shift
  local extra=()
  for pair in "$@"; do extra+=(-e "$pair"); done
  maestro "${maestro_args[@]}" "${extra[@]}" "$flows/$file.yaml"
}

send_text() {
  "$adb" shell am start -W -a android.intent.action.SEND -t text/plain \
    --es android.intent.extra.TEXT "'$1'" ${2:+-f "$2"} -n "$activity" >/dev/null
}

send_stream() {
  "$adb" shell am start -W -a android.intent.action.SEND -t "$2" \
    --eu android.intent.extra.STREAM "'$1'" -n "$activity" >/dev/null
}

send_photo() {
  local start="am start -W -a android.intent.action.SEND -t $2 -d $1 --grant-read-uri-permission --eu android.intent.extra.STREAM $1 -n $activity"
  if [ "$("$adb" shell whoami | tr -d '\r')" = root ]; then
    "$adb" shell "su 2000 $start" >/dev/null
  else
    "$adb" shell "$start" >/dev/null
  fi
}

media_uri() {
  local name="n28-$stamp-$1"
  cp "$work/$1" "$work/$name"
  "$adb" push "$work/$name" "$remote/$name" >/dev/null
  "$adb" shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file://$remote/$name" >/dev/null
  for _ in $(seq 1 30); do
    local id
    id=$("$adb" shell content query --uri content://media/external/images/media --projection _id \
      --where "\"_display_name='$name'\"" | sed -n 's/.*_id=\([0-9]*\).*/\1/p' | head -1)
    if [ -n "$id" ]; then
      echo "content://media/external/images/media/$id"
      return 0
    fi
    sleep 1
  done
  echo "the media scanner did not index $name" >&2
  return 1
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

has_note() {
  [ "$(note_json "$1" "$2" | jq 'length')" -ge 1 ]
}

has_no_note() {
  [ "$(note_json "$1" "$2" | jq 'length')" -eq 0 ]
}

in_notebook() {
  [ "$(note_json "$1" "$2" | jq -r --arg nb "$3" '.[0].notebookId == $nb')" = true ]
}

has_photo() {
  local id
  id=$(note_json "$1" "$2" | jq -r '.[0].id // empty')
  [ -n "$id" ] || return 1
  call "$notes/notes.v1.NotesService/GetNote" "{\"noteId\":\"$id\"}" "$(token_for "$1")" |
    jq -e '[.note.blocks[]? | select(.imageUrl | startswith("attachment:"))] | length >= 1' >/dev/null
}

check() {
  local name=$1
  shift
  if [ -n "$only" ] && [[ ",$only," != *",$name,"* ]]; then return 0; fi
  echo "== $name ($lang)"
  local status=0
  set +e
  ( set -e; flow clear; "$@" )
  status=$?
  set -e
  if [ "$status" -eq 0 ]; then
    results+=("PASS $name")
  else
    results+=("FAIL $name")
    failed=1
    "$adb" shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || true
    "$adb" shell am force-stop "$app" >/dev/null || true
    "$adb" shell am start -W -n "$activity" >/dev/null || true
  fi
}

case_text_inbox() {
  local text="n28 milk $stamp"
  send_text "$text"
  flow save
  flow listed TEXT="$text"
  wait_for 15 has_note "$email" "$text"
  in_notebook "$email" "$text" ""
}

case_link() {
  send_text "https://www.example.org/n28/$stamp"
  flow expect-title TEXT=example.org
  flow save TITLE="n28 link $stamp"
  wait_for 15 has_note "$email" "n28 link $stamp"
  note_json "$email" "n28 link $stamp" | jq -e '.[0].blocks[0].text | startswith("https://www.example.org/n28/")' >/dev/null
}

case_notebook() {
  local name="Trips $stamp" text="n28 trip $stamp" id
  id=$(call "$notes/notes.v1.NotesService/CreateNotebook" "{\"name\":\"$name\"}" "$(token_for "$email")" | jq -r .notebook.id)
  send_text "$text"
  flow save NOTEBOOK="$name"
  wait_for 15 has_note "$email" "$text"
  in_notebook "$email" "$text" "$id"
}

case_photo() {
  magick -size 1200x900 gradient:skyblue-navy "$work/n28-photo.jpg"
  send_photo "$(media_uri n28-photo.jpg)" image/jpeg
  flow photo LAST=0
  flow save TITLE="n28 photo $stamp"
  wait_for 45 has_photo "$email" "n28 photo $stamp"
}

case_offline() {
  local text="n28 offline $stamp"
  "$adb" shell cmd connectivity airplane-mode enable >/dev/null
  sleep 3
  send_text "$text"
  flow save
  sleep 5
  has_no_note "$email" "$text"
  "$adb" shell cmd connectivity airplane-mode disable >/dev/null
  wait_for 45 has_note "$email" "$text"
}

case_signed_out() {
  local text="n28 signed out $stamp"
  flow sign-out
  send_text "$text"
  flow sign-in
  flow save
  wait_for 15 has_note "$email" "$text"
}

case_other_account() {
  local text="n28 for A $stamp" other="e2e-share-b-$stamp@example.test" token
  send_text "$text"
  flow expect-title TEXT="$text"
  "$adb" shell input keyevent KEYCODE_BACK
  flow sign-out
  call "$auth/auth.v1.AuthService/Register" "{\"email\":\"$other\",\"password\":\"$password\",\"name\":\"Other\"}" >/dev/null
  token=$(token_for "$other")
  call "$family/family.v1.FamilyService/CreateFamily" '{"name":"Other house"}' "$token" >/dev/null
  flow sign-in EMAIL="$other"
  flow empty
  sleep 16
  flow still-empty
  has_no_note "$other" "$text"
  flow sign-out
  flow sign-in EMAIL="$email"
  flow empty
  has_no_note "$email" "$text"
}

copied_cleanly() {
  local log
  log=$("$adb" logcat -d)
  [ -n "$log" ]
  ! grep -q "a shared file could not be copied" <<<"$log"
}

case_too_large() {
  "$adb" logcat -c
  magick -size 2600x2600 xc: +noise Random -quality 100 "$work/n28-large.png"
  send_photo "$(media_uri n28-large.png)" image/png
  flow refused
  copied_cleanly
}

case_too_many_pixels() {
  "$adb" logcat -c
  magick -size 9000x6000 xc:white "$work/n28-wide.png"
  send_photo "$(media_uri n28-wide.png)" image/png
  flow refused
  copied_cleanly
}

case_not_an_image() {
  printf 'not an image' > "$work/n28-fake.jpg"
  send_photo "$(media_uri n28-fake.jpg || echo content://media/external/images/media/999999999)" image/jpeg
  flow refused
}

case_file_uri() {
  send_stream "file:///data/data/$app/files/share-inbox/held.json" image/jpeg
  flow refused
}

case_own_provider() {
  send_stream "content://0@$app.FileSystemFileProvider/expo_files/share-inbox/held.json" image/jpeg
  flow refused
}

case_long_text() {
  send_text "$(head -c 30000 /dev/zero | tr '\0' 'a')"
  flow shortened
  flow discard
}

case_bad_parcel() {
  "$adb" shell am start -W -a android.intent.action.SEND -t 'image/*' \
    --es android.intent.extra.STREAM "'not-a-uri'" -n "$activity" >/dev/null
  flow alive
  "$adb" shell am start -W -a android.intent.action.SEND_MULTIPLE -t 'image/*' \
    --eu android.intent.extra.STREAM "'content://media/external/images/media/1'" -n "$activity" >/dev/null
  flow alive
  "$adb" shell am start -W -a android.intent.action.SEND -t text/plain \
    --ei android.intent.extra.TEXT 42 -n "$activity" >/dev/null
  flow alive
}

case_replay() {
  send_text "n28 replay $stamp" 0x00100000
  flow empty
  sleep 16
  flow still-empty
  has_no_note "$email" "n28 replay $stamp"
}

case_discard() {
  send_text "n28 discard $stamp"
  flow discard
  flow empty
  has_no_note "$email" "n28 discard $stamp"
}

case_spam() {
  for i in $(seq 1 25); do send_text "n28 spam $i $stamp"; done
  flow alive
}

"$adb" wait-for-device
bash "$here/device-language.sh" "$lang"
for port in 8081 8082 8083 8084 8085 8086 8087 8088 8089; do
  "$adb" reverse tcp:$port tcp:$(( port + ${HOST_PORT_OFFSET:-0} )) >/dev/null
done
[ -z "${OBJECT_STORE_PORT:-}" ] || "$adb" reverse tcp:"$OBJECT_STORE_PORT" tcp:"$OBJECT_STORE_PORT" >/dev/null
maestro "${maestro_args[@]}" "$here/flows/notes/auth-register.yaml"

check text-inbox case_text_inbox
check link case_link
check notebook case_notebook
check photo case_photo
check offline case_offline
check signed-out case_signed_out
check other-account case_other_account
check too-large case_too_large
check too-many-pixels case_too_many_pixels
check not-an-image case_not_an_image
check file-uri case_file_uri
check own-provider case_own_provider
check long-text case_long_text
check bad-parcel case_bad_parcel
check replay case_replay
check discard case_discard
check spam case_spam

printf '%s\n' "${results[@]}"
exit "$failed"
