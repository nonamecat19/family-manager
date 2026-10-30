#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
sops="${SOPS:-$root/.k8s-tools/bin/sops}"
read -ra kubectl <<<"${KUBECTL:-kubectl}"

file="${1:?usage: apply.sh <file.enc.yaml> <namespace>}"
namespace="${2:?usage: apply.sh <file.enc.yaml> <namespace>}"
[[ "$file" == *.enc.yaml && -r "$file" ]] || {
	echo "apply.sh: $file is not a readable .enc.yaml file" >&2
	exit 1
}

"$sops" --decrypt "$file" | "${kubectl[@]}" apply --server-side --force-conflicts -n "$namespace" -f -
