#!/usr/bin/env bash
set -euo pipefail

usage() {
	printf 'usage: drill.sh <compose project> [family|nats|postgres ...]\n\n'
	printf '  Breaks a throwaway application stack one failure at a time and measures how long the\n'
	printf '  alert takes to reach Alertmanager. Set up as in docs/runbooks/failure-drill.md first.\n\n'
	printf '  OBS_PROJECT=<name>     monitoring project (default fm-observability)\n'
	printf '  DRILL_TIMEOUT=<secs>   wait per alert (default 900)\n'
}

project="${1:-}"
case "$project" in
"") usage >&2; exit 2 ;;
-h | --help) usage; exit 0 ;;
esac
shift
failures=("$@")
((${#failures[@]})) || failures=(family nats postgres)

obs="${OBS_PROJECT:-fm-observability}"
timeout="${DRILL_TIMEOUT:-900}"

fail() {
	printf 'drill: %s\n' "$*" >&2
	exit 1
}

[[ "$project" != family-manager ]] || fail "refusing the production project name; use a throwaway project"
[[ "$timeout" =~ ^[0-9]+$ ]] || fail "DRILL_TIMEOUT must be a number of seconds"

alertmanager="$obs-alertmanager-1"
docker inspect "$alertmanager" >/dev/null 2>&1 || fail "$alertmanager is not running; start monitoring with just obs-up"

container() {
	local name="$project-$1-1"
	docker inspect "$name" >/dev/null 2>&1 || fail "$name does not exist"
	printf '%s' "$name"
}

firing() {
	local alerts
	alerts="$(docker exec "$alertmanager" amtool --alertmanager.url=http://localhost:9093 -o json alert query "$@")" ||
		fail "could not query Alertmanager"
	[[ "$alerts" == *'"labels"'* ]]
}

wait_alert() {
	local started="$1" deadline=$((SECONDS + timeout))
	shift
	until firing "$@"; do
		((SECONDS < deadline)) || return 1
		sleep 5
	done
	printf '%s' $((SECONDS - started))
}

wait_clear() {
	local deadline=$((SECONDS + timeout))
	while firing "$@"; do
		((SECONDS < deadline)) || return 1
		sleep 5
	done
}

results=()
status=0

for failure in "${failures[@]}"; do
	case "$failure" in
	family) service=family matchers=(alertname=ServiceDown job=family) ;;
	nats) service=nats matchers=(alertname=NATSDown) ;;
	postgres) service=postgres matchers=(alertname=PostgresDown) ;;
	*) fail "unknown failure $failure; want family, nats or postgres" ;;
	esac
	name="$(container "$service")"
	if firing "${matchers[@]}"; then
		fail "${matchers[*]} is already firing before the drill"
	fi

	printf '==> stopping %s, waiting for %s\n' "$name" "${matchers[*]}"
	start=$SECONDS
	trap 'docker start "$name" >/dev/null' EXIT
	docker stop "$name" >/dev/null
	if elapsed="$(wait_alert "$start" "${matchers[@]}")"; then
		results+=("$failure: ${matchers[0]#alertname=} after ${elapsed}s")
	else
		results+=("$failure: ${matchers[0]#alertname=} did not fire within ${timeout}s")
		status=1
	fi

	printf '==> starting %s again\n' "$name"
	docker start "$name" >/dev/null
	trap - EXIT
	wait_clear "${matchers[@]}" || {
		results+=("$failure: ${matchers[0]#alertname=} still firing ${timeout}s after the undo")
		status=1
	}
done

printf '\nfailure drill on %s:\n' "$project"
printf '  %s\n' "${results[@]}"
exit "$status"
