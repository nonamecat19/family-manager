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

mkdir -p "$secrets/alertmanager"
chmod 0755 "$secrets/alertmanager"
for file in telegram-bot-token telegram-chat-id heartbeat-url; do
	if [[ -s "$secrets/alertmanager/$file" ]]; then
		chmod 0644 "$secrets/alertmanager/$file"
	else
		printf 'alerts will not be delivered until %s exists\n' "$secrets/alertmanager/$file"
	fi
done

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

docker compose --project-directory . "${files[@]}" up -d --remove-orphans
printf 'Grafana: http://127.0.0.1:%s (user admin)\n' "${GRAFANA_PORT:-3300}"
