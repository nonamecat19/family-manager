#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

secrets=infra/observability/secrets
password="$secrets/grafana-admin-password"

mkdir -p "$secrets"
chmod 0700 "$secrets"
if [[ ! -s "$password" ]]; then
	openssl rand -hex 24 >"$password"
	printf 'generated the Grafana admin password in %s\n' "$password"
fi
chmod 0644 "$password"

overlay="${OBS_OVERLAY:-}"
env_file="${OBS_ENV_FILE:-}"
compose=(docker compose --project-directory .)
if [[ -n "$env_file" ]]; then
	[[ -r "$env_file" ]] || { printf 'OBS_ENV_FILE %s is not readable\n' "$env_file" >&2; exit 1; }
	compose+=(--env-file "$env_file")
fi

mkdir -p "$secrets/alertmanager"
chmod 0755 "$secrets/alertmanager"
if [[ -z "$overlay" ]]; then
	for file in telegram-bot-token telegram-chat-id heartbeat-url; do
		if [[ -s "$secrets/alertmanager/$file" ]]; then
			chmod 0644 "$secrets/alertmanager/$file"
		else
			printf 'alerts will not be delivered until %s exists\n' "$secrets/alertmanager/$file"
		fi
	done
fi

files=(-f docker-compose.observability.yml)
network="${OBS_APP_NETWORK:-family-manager_default}"
if docker network inspect "$network" >/dev/null 2>&1; then
	monitor_password="$secrets/postgres-monitoring-password"
	if [[ ! -s "$monitor_password" ]]; then
		openssl rand -hex 24 >"$monitor_password"
	fi
	printf 'postgresql://fm_monitor:%s@postgres:5432/postgres?sslmode=disable\n' "$(cat "$monitor_password")" |
		tr -d '\n' >"$secrets/postgres-monitoring-dsn"
	chmod 0600 "$monitor_password" "$secrets/postgres-monitoring-dsn"
	files+=(-f infra/observability/compose.apps.yml)
	printf 'collecting from the application network %s\n' "$network"
fi

if [[ -n "$overlay" ]]; then
	[[ -r "$overlay" ]] || { printf 'OBS_OVERLAY %s is not readable\n' "$overlay" >&2; exit 1; }
	files+=(-f "$overlay")
	mapfile -t keys < <(sed -n 's/^[[:space:]]*environment: \([A-Z_]*\)$/\1/p' "$overlay")
	for key in "${keys[@]}"; do
		[[ -n "${!key+set}" ]] && continue
		[[ -n "$env_file" ]] && grep -q "^$key=" "$env_file" && continue
		printf '%s needs %s, empty if unused; add %s= to %s\n' "$overlay" "$key" "$key" "${env_file:-.env}" >&2
		exit 1
	done
fi

"${compose[@]}" "${files[@]}" up -d --remove-orphans
printf 'Grafana: http://127.0.0.1:%s (user admin)\n' "${GRAFANA_PORT:-3300}"
