#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

SHELLCHECK_IMAGE=koalaman/shellcheck:v0.11.0@sha256:61862eba1fcf09a484ebcc6feea46f1782532571a34ed51fedf90dd25f925a8d

problems=0
step() { printf '==> %s\n' "$*"; }
problem() { printf 'infra-check: %s\n' "$*" >&2; problems=$((problems + 1)); }

pinned_image() {
	local ref
	ref="$(grep -E "^[[:space:]]*image: $2:" "$1" | head -n 1 | awk '{print $2}')"
	[[ "$ref" == *@sha256:* ]] || { printf 'infra-check: no pinned %s image in %s\n' "$2" "$1" >&2; exit 1; }
	printf '%s' "$ref"
}

ALLOY_IMAGE="$(pinned_image docker-compose.observability.yml grafana/alloy)"
ALERTMANAGER_IMAGE="$(pinned_image docker-compose.observability.yml prom/alertmanager)"
CADDY_IMAGE="$(pinned_image infra/docker-compose.prod.yml caddy)"
PROMETHEUS_IMAGE="$(pinned_image docker-compose.yml prom/prometheus)"

step "compose config"
export CAPTURE_SEAL_KEY="${CAPTURE_SEAL_KEY:-config-check-only}"
docker compose -f docker-compose.yml -f docker-compose.services.yml config -q || problem "development compose files are invalid"
docker compose -f docker-compose.yml -f docker-compose.services.yml -f docker-compose.tgemu.yml config -q || problem "telegram emulator overlay is invalid"
docker compose --env-file infra/.env.example -f infra/docker-compose.prod.yml config -q || problem "production compose file is invalid"

docker compose -f docker-compose.observability.yml config -q || problem "observability compose file is invalid"
docker compose --project-directory . -f docker-compose.observability.yml -f infra/observability/compose.apps.yml config -q ||
	problem "observability collection overlay is invalid"
obs_vps=(docker compose --project-directory . -f docker-compose.observability.yml -f infra/observability/compose.apps.yml
	-f infra/observability/compose.vps.yml)
"${obs_vps[@]}" config -q || problem "observability VPS overlay is invalid"
"${obs_vps[@]}" config --format json | python3 -c '
import json, sys
bad = sorted({name for name, svc in json.load(sys.stdin)["services"].items()
              for port in svc.get("ports", []) if port.get("host_ip") != "127.0.0.1"})
sys.exit("published beyond loopback: " + ", ".join(bad) if bad else 0)
' || problem "the observability VPS overlay publishes a port beyond 127.0.0.1"

docker compose -f docker-compose.yml -f docker-compose.services.yml -f infra/observability/compose.traces.yml config -q ||
	problem "trace overlay is invalid for the development stack"
docker compose --env-file infra/.env.example -f infra/docker-compose.prod.yml -f infra/observability/compose.traces.yml config -q ||
	problem "trace overlay is invalid for the production stack"

step "caddy validate"
docker run --rm --env-file infra/.env.example -v "$PWD/infra/Caddyfile:/etc/caddy/Caddyfile:ro" \
	"$CADDY_IMAGE" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 ||
	problem "Caddyfile is invalid"
grep -qE "^[[:space:]]*- TASKS_WEB_HOST=" infra/k8s/caddy/kustomization.yaml ||
	problem "TASKS_WEB_HOST is missing from the k8s caddy-env, so the cluster Caddy cannot parse the Caddyfile"

step "promtool"
docker run --rm -v "$PWD/infra/prometheus:/etc/prometheus:ro" --entrypoint promtool \
	"$PROMETHEUS_IMAGE" check config /etc/prometheus/prometheus.yml || problem "prometheus.yml is invalid"

docker run --rm -v "$PWD/infra/observability/prometheus.yml:/etc/prometheus/prometheus.yml:ro" \
	-v "$PWD/infra/prometheus/rules:/etc/prometheus/rules:ro" --entrypoint promtool \
	"$PROMETHEUS_IMAGE" check config /etc/prometheus/prometheus.yml || problem "observability prometheus.yml is invalid"

step "alert rules"
docker run --rm -v "$PWD/infra/prometheus:/etc/alerting:ro" -w /etc/alerting/tests --entrypoint promtool \
	"$PROMETHEUS_IMAGE" test rules alerts_test.yml || problem "alert rule tests fail"
while read -r name; do
	grep -qxF "## $name" docs/runbooks/alerts.md || problem "alert $name has no runbook"
	(($(grep -cF "alertname: $name" infra/prometheus/tests/alerts_test.yml) >= 2)) ||
		problem "alert $name needs a firing and a quiet test"
done < <(sed -n 's/^[[:space:]]*- alert: //p' infra/prometheus/rules/alerts.yml)

step "alloy and alertmanager"
docker run --rm -e LOKI_URL=http://loki:3100 -e TEMPO_OTLP_ENDPOINT=tempo:4317 \
	-e PROMETHEUS_REMOTE_WRITE_URL=http://prometheus:9090/api/v1/write \
	-e OBS_APP_PROJECT=family-manager \
	-v "$PWD/infra/observability/alloy/otlp.alloy:/etc/fm-alloy/otlp.alloy:ro" \
	-v "$PWD/infra/observability/alloy/logs.alloy:/etc/fm-alloy/logs.alloy:ro" \
	-v "$PWD/infra/observability/collect/collect.alloy:/etc/fm-alloy/collect.alloy:ro" \
	"$ALLOY_IMAGE" validate /etc/fm-alloy || problem "alloy configuration is invalid"
docker run --rm -e LOKI_URL=http://loki:3100 -e TEMPO_OTLP_ENDPOINT=tempo:4317 \
	-e PROMETHEUS_REMOTE_WRITE_URL=http://prometheus:9090/api/v1/write \
	-v "$PWD/infra/observability/alloy/otlp.alloy:/etc/fm-alloy/otlp.alloy:ro" \
	-v "$PWD/infra/observability/alloy/logs.alloy:/etc/fm-alloy/logs.alloy:ro" \
	-v "$PWD/infra/k8s/observability/collect.alloy:/etc/fm-alloy/collect.alloy:ro" \
	-v "$PWD/infra/k8s/observability/postgres.alloy:/etc/fm-alloy/postgres.alloy:ro" \
	"$ALLOY_IMAGE" validate /etc/fm-alloy || problem "cluster alloy configuration is invalid"
docker run --rm -v "$PWD/infra/observability:/etc/observability:ro" --entrypoint amtool \
	"$ALERTMANAGER_IMAGE" check-config /etc/observability/alertmanager.yml >/dev/null || problem "alertmanager.yml is invalid"
for route in telegram:severity=warning telegram:severity=critical none:alertname=DeployInProgress \
	heartbeat:alertname=Watchdog,severity=none; do
	docker run --rm -v "$PWD/infra/observability:/etc/observability:ro" --entrypoint amtool \
		"$ALERTMANAGER_IMAGE" config routes test --config.file=/etc/observability/alertmanager.yml \
		--verify.receivers="${route%%:*}" "${route#*:}" >/dev/null || problem "alertmanager route ${route#*:} is wrong"
done

step "shellcheck"
mapfile -t scripts < <(find infra -type f -name '*.sh' | sort)
docker run --rm -v "$PWD:/mnt:ro" -w /mnt "$SHELLCHECK_IMAGE" --severity=warning "${scripts[@]}" ||
	problem "shellcheck found problems"

step "deploy script"
bash infra/test-deploy.sh >/dev/null || problem "infra/test-deploy.sh fails"
bash infra/test-deploy-gate.sh >/dev/null || problem "infra/test-deploy-gate.sh fails"

step "queried metrics"
python3 infra/observability/check_metrics.py || problem "a dashboard or rule queries an unknown metric"

step "service coverage"
declare -A exempt=(
	[telegram:caddy]=1
	[capture:deploy-matrix]=1
	[capture:deploy.sh]=1
)

listed() { grep -qxF -- "$1" <<<"$2"; }

require() {
	local service="$1" place="$2"
	shift 2
	[[ -n "${exempt[$service:$place]:-}" ]] && return 0
	"$@" || problem "$service is missing from $place"
}

dev_services="$(docker compose -f docker-compose.yml -f docker-compose.services.yml config --services)"
prod_services="$(docker compose --env-file infra/.env.example -f infra/docker-compose.prod.yml config --services)"
matrix="$(sed -n 's/^[[:space:]]*service: \[\(.*\)\]$/\1/p' .github/workflows/deploy.yml | tr ',' '\n' | tr -d ' ')"
deployed="$(sed -n 's/^SERVICES=(\(.*\))$/\1/p' infra/deploy.sh | tr ' ' '\n')"

for server in services/*/cmd/server; do
	service="${server#services/}"
	service="${service%%/*}"
	upper="${service^^}"
	require "$service" docker-compose.services.yml listed "$service" "$dev_services"
	require "$service" docker-compose.prod.yml listed "$service" "$prod_services"
	require "$service" deploy-matrix listed "$service" "$matrix"
	require "$service" deploy.sh listed "$service" "$deployed"
	require "$service" caddy grep -qE "^[[:space:]]*import api $service:" infra/Caddyfile
	require "$service" .env.example grep -qE "^${upper}_DB_PASSWORD=" infra/.env.example
	require "$service" caddy grep -qE "^${upper}_HOST=" infra/.env.example
	require "$service" postgres-init grep -qE "^$service:$service:${upper}_DB_PASSWORD\$" infra/postgres/init/init-services.sh
	require "$service" alloy-scrape grep -qF "\"job\" = \"$service\"" infra/observability/collect/collect.alloy
	require "$service" k8s-alloy-scrape grep -qF "\"job\" = \"$service\"" infra/k8s/observability/collect.alloy
	require "$service" prometheus grep -qE "^[[:space:]]*- job_name: $service\$" infra/prometheus/prometheus.yml
	require "$service" k8s-base grep -qxF "  - $service.yaml" infra/k8s/base/kustomization.yaml
	require "$service" k8s-config grep -qxF "  - name: $service-config" infra/k8s/base/config/kustomization.yaml
	require "$service" k8s-secrets grep -qxF "  name: $service-secret" infra/k8s/secrets/prod.template.yaml
	require "$service" k8s-policies grep -qxF "  name: $service" infra/k8s/policies/workloads.yaml
	require "$service" k8s-images grep -qxF "  - name: ghcr.io/nonamecat19/family-manager/$service" infra/k8s/overlays/prod/apps/kustomization.yaml
	require "$service" caddy grep -qE "^[[:space:]]*- ${upper}_HOST=" infra/k8s/caddy/kustomization.yaml
done

if ((problems)); then
	printf 'infra-check: %s problem(s)\n' "$problems" >&2
	exit 1
fi
printf 'infra-check: ok\n'
