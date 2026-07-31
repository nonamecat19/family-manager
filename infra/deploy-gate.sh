#!/usr/bin/env bash
set -euo pipefail

DEPLOY_SCRIPT="${DEPLOY_SCRIPT:-/opt/family-manager/deploy.sh}"
REGISTRY=ghcr.io

fail() { printf 'deploy-gate: %s\n' "$*" >&2; exit 1; }

command_line="${SSH_ORIGINAL_COMMAND:-}"
[[ "$command_line" =~ ^deploy\ ([0-9a-f]{40})$ ]] ||
	fail "this key may only run: deploy <40 hex commit SHA>"
tag="${BASH_REMATCH[1]}"

user=""
token=""
if [[ ! -t 0 ]]; then
	IFS= read -r -t 30 -n 100 user || true
	IFS= read -r -t 30 -n 4096 token || true
fi

DOCKER_CONFIG="$(mktemp -d)"
export DOCKER_CONFIG
trap 'rm -rf -- "$DOCKER_CONFIG"' EXIT

if [[ -n "$token" ]]; then
	[[ "$user" =~ ^[A-Za-z0-9_.-]+(\[bot\])?$ ]] || fail "the first input line is not a registry user name"
	printf '%s' "$token" | docker login "$REGISTRY" -u "$user" --password-stdin >/dev/null ||
		fail "registry login failed"
fi

env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
	HOME="${HOME:-/nonexistent}" DOCKER_CONFIG="$DOCKER_CONFIG" \
	bash "$DEPLOY_SCRIPT" "$tag" </dev/null
