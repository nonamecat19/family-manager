#!/usr/bin/env bash
set -euo pipefail

jobs="${CHECK_GO_JOBS:-4}"
[[ "$jobs" =~ ^[1-9][0-9]*$ ]] || { echo "CHECK_GO_JOBS must be a positive integer, got '$jobs'" >&2; exit 1; }

if [ "$#" -gt 0 ]; then
  dirs=()
  for dir in "$@"; do
    [ -f "$dir/go.mod" ] || { echo "not a Go module: $dir" >&2; exit 1; }
    dirs+=("$(cd "$dir" && pwd)")
  done
else
  list="$(go list -m -f '{{.Dir}}')"
  [ -n "$list" ] || { echo "go list found no modules" >&2; exit 1; }
  mapfile -t dirs <<<"$list"
fi

logs="$(mktemp -d)"
trap 'rm -rf "$logs"' EXIT
trap 'trap - INT TERM; kill 0' INT TERM

check_module() {
  if (cd "$1" && go build ./... && go vet ./... && go test -race -shuffle=on ./...) >"$2" 2>&1; then
    : >"$2.passed"
    echo "passed $1"
  else
    echo "FAILED $1"
  fi
}

for i in "${!dirs[@]}"; do
  while [ "$(jobs -rp | wc -l)" -ge "$jobs" ]; do
    wait -n
  done
  check_module "${dirs[$i]}" "$logs/$i" &
done
wait

failed=()
for i in "${!dirs[@]}"; do
  echo "--- ${dirs[$i]}"
  cat "$logs/$i"
  [ -e "$logs/$i.passed" ] || failed+=("${dirs[$i]}")
done

echo "check-go: modules=${#dirs[@]} failed=${#failed[@]}"
if [ "${#failed[@]}" -ne 0 ]; then
  printf 'FAIL %s\n' "${failed[@]}" >&2
  exit 1
fi
