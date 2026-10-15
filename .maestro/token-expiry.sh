#!/usr/bin/env bash
set -euo pipefail

lang=${1:-en}
adb=${ANDROID_HOME:-$HOME/Android/Sdk}/platform-tools/adb
auth=${AUTH_URL:-http://localhost:8081}
tasks=${TASKS_URL:-http://localhost:8088}
wait_s=${TOKEN_EXPIRY_WAIT:-100}
here=$(cd "$(dirname "$0")" && pwd)
email="e2e-expiry-$(date +%s)@example.test"
password=testpass123
maestro_args=(${ANDROID_SERIAL:+--device "$ANDROID_SERIAL"} test -e APP_LANG="$lang" -e TEST_EMAIL="$email")

call() {
  local headers=(-H "Content-Type: application/json" -H "Connect-Protocol-Version: 1")
  [ -z "${3:-}" ] || headers+=(-H "Authorization: Bearer $3")
  curl -fsS "${headers[@]}" -d "$2" "$1"
}

lifetime() {
  local payload
  payload=$(cut -d. -f2 <<<"$1" | tr '_-' '/+')
  while [ $(( ${#payload} % 4 )) -ne 0 ]; do payload="$payload="; done
  base64 -d <<<"$payload" | jq '.exp - .iat'
}

restore_clock() {
  "$adb" shell date -u "$(date -u +%m%d%H%M%Y.%S)" >/dev/null || true
  "$adb" shell settings put global auto_time "$auto_time" >/dev/null || true
}

"$adb" root >/dev/null
"$adb" wait-for-device
bash "$here/device-language.sh" "$lang"
for port in 8081 8082 8083 8084 8085 8086 8087 8088 8089; do
  "$adb" reverse tcp:$port tcp:$(( port + ${HOST_PORT_OFFSET:-0} )) >/dev/null
done
maestro "${maestro_args[@]}" "$here/flows/tasks/auth-register.yaml"

token=$(call "$auth/auth.v1.AuthService/Login" "{\"email\":\"$email\",\"password\":\"$password\"}" | jq -r .accessToken)
ttl=$(lifetime "$token" || true)
if ! [[ "$ttl" =~ ^[0-9]+$ ]] || [ "$ttl" -le 60 ] || [ "$ttl" -ge "$wait_s" ]; then
  echo "access tokens live '${ttl}'s; start auth with AUTH_ACCESS_TTL above 60s and below ${wait_s}s for this flow" >&2
  exit 2
fi
task_id=$(call "$tasks/tasks.v1.TasksService/CreateTask" '{"title":"Unassigned expiry task"}' "$token" | jq -r .task.id)

maestro "${maestro_args[@]}" -e TASK_ID="$task_id" "$here/flows/token-expiry/open.yaml"

auto_time=$("$adb" shell settings get global auto_time | tr -d '\r')
[[ "$auto_time" =~ ^[01]$ ]] || auto_time=1
trap restore_clock EXIT
"$adb" shell settings put global auto_time 0
"$adb" shell date -u "$(date -u -d '-10 minutes' +%m%d%H%M%Y.%S)" >/dev/null
sleep "$wait_s"
maestro "${maestro_args[@]}" -e TASK_ID="$task_id" "$here/flows/token-expiry/write.yaml"
