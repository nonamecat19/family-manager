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

docker compose -f docker-compose.observability.yml up -d --remove-orphans
printf 'Grafana: http://127.0.0.1:%s (user admin)\n' "${GRAFANA_PORT:-3300}"
