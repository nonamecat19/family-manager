#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

sha=1111111111111111111111111111111111111111

failures=0
check() {
	local what="$1"
	shift
	if "$@"; then
		printf 'ok: %s\n' "$what"
	else
		printf 'FAIL: %s\n' "$what" >&2
		failures=$((failures + 1))
	fi
}

mkdir -p "$work/bin"
cat >"$work/bin/docker" <<FAKE
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$work/docker-calls"
cat >"$work/docker-stdin"
FAKE
chmod 0755 "$work/bin/docker"

cat >"$work/deploy.sh" <<FAKE
printf '%s\n' "\$*" >"$work/deployed"
env >"$work/deploy-env"
printf '%s\n' "\$DOCKER_CONFIG" >"$work/docker-config"
FAKE

gate() {
	local command_line="$1"
	rm -f "$work/deployed" "$work/docker-calls" "$work/docker-stdin" "$work/deploy-env"
	env PATH="$work/bin:$PATH" SSH_ORIGINAL_COMMAND="$command_line" DEPLOY_SCRIPT="$work/deploy.sh" \
		INJECTED=1 bash "$here/deploy-gate.sh" >"$work/output" 2>&1
}

rejects() {
	! printf '%s\n%s\n' bot token | gate "$1" && [[ ! -e "$work/deployed" && ! -e "$work/docker-calls" ]]
}

check "an empty command is refused" rejects ""
check "a shell is refused" rejects "bash"
check "another command is refused" rejects "cat /opt/family-manager/.env"
check "a moving tag is refused" rejects "deploy latest"
check "a short SHA is refused" rejects "deploy 1111111"
check "an extra argument is refused" rejects "deploy $sha extra"
check "a chained command is refused" rejects "deploy $sha; id"
check "a command on a second line is refused" rejects "deploy $sha
id"
check "a substitution is refused" rejects "deploy \$(id)"

accepted() { gate "deploy $sha" <<<$'github-actions[bot]\nsecret-token'; }
check "a full SHA deploys" accepted
check "the SHA is the only argument" test "$(cat "$work/deployed")" = "$sha"
check "the token reaches the registry on stdin" grep -qx secret-token "$work/docker-stdin"
check "the token is not an argument" test -z "$(grep secret-token "$work/docker-calls" || true)"
check "the token is not in the deploy environment" test -z "$(grep secret-token "$work/deploy-env" || true)"
check "the caller's environment is not inherited" test -z "$(grep '^INJECTED=' "$work/deploy-env" || true)"
check "the registry credentials are removed" test ! -e "$(cat "$work/docker-config")"

bad_user() { ! gate "deploy $sha" <<<$'-x --evil\ntoken' && [[ ! -e "$work/deployed" ]]; }
check "a malformed user name is refused" bad_user

without_token() { gate "deploy $sha" </dev/null && [[ ! -e "$work/docker-calls" ]]; }
check "no credential means no login" without_token

if ((failures)); then
	printf 'test-deploy-gate: %s failure(s)\n' "$failures" >&2
	cat "$work/output" >&2
	exit 1
fi
printf 'test-deploy-gate: ok\n'
