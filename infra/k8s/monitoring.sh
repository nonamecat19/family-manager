#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"
: "${KUBE_CONTEXT:?KUBE_CONTEXT must name the target cluster}"

SERVICES=(auth capture family finance notes notifications recipes tasks telegram)
rollout_timeout="${K8S_ROLLOUT_TIMEOUT:-420}"

restart_services() {
	local service
	for service in "${SERVICES[@]}"; do
		kn rollout restart "deployment/$service" || return 1
	done
	for service in "${SERVICES[@]}"; do
		kn rollout status "deployment/$service" --timeout="${rollout_timeout}s" || return 1
	done
}

config_files() {
	printf '%s\n' \
		"$K8S_ROOT/infra/observability/alloy/otlp.alloy" \
		"$K8S_ROOT/infra/observability/alloy/logs.alloy" \
		"$here/observability/collect.alloy"
	[[ -z "$1" ]] || printf '%s\n' "$here/observability/postgres.alloy"
}

up() {
	: "${PROMETHEUS_REMOTE_WRITE_URL:?set the Prometheus remote write address of the monitoring host}"
	: "${LOKI_URL:?set the Loki address of the monitoring host}"
	: "${TEMPO_OTLP_ENDPOINT:?set the Tempo OTLP address of the monitoring host}"
	local database
	database="$(kn get secret monitoring-secret --ignore-not-found -o name)"
	[[ -n "$database" ]] ||
		k8s_log "no secret monitoring-secret, so Postgres metrics and alerts are off; see infra/README.md"
	kn create configmap monitoring-endpoints \
		--from-literal=PROMETHEUS_REMOTE_WRITE_URL="$PROMETHEUS_REMOTE_WRITE_URL" \
		--from-literal=LOKI_URL="$LOKI_URL" \
		--from-literal=TEMPO_OTLP_ENDPOINT="$TEMPO_OTLP_ENDPOINT" \
		--dry-run=client -o yaml | kn apply -f -
	local args=() file
	while read -r file; do args+=(--from-file="$file"); done < <(config_files "$database")
	kn create configmap alloy-config "${args[@]}" --dry-run=client -o yaml | kn apply -f -
	kc apply -k "$here/observability"
	local sum
	sum="$( (config_files "$database" | xargs cat; printf '%s\n' "$PROMETHEUS_REMOTE_WRITE_URL" "$LOKI_URL" "$TEMPO_OTLP_ENDPOINT") | sha256sum | cut -d' ' -f1)"
	kn patch deployment/alloy --type merge \
		-p "{\"spec\":{\"template\":{\"metadata\":{\"annotations\":{\"family-manager/config-sha\":\"$sum\"}}}}}"
	local workload
	for workload in alloy kube-state-metrics nats-exporter; do
		kn rollout status "deployment/$workload" --timeout="${rollout_timeout}s"
	done
	restart_services
	k8s_log "monitoring is on"
}

down() {
	kc delete -k "$here/observability" --ignore-not-found
	kn delete configmap alloy-config monitoring-endpoints --ignore-not-found
	restart_services
	k8s_log "monitoring is off; secret monitoring-secret was left in place"
}

case "${1:-}" in
up) up ;;
down) down ;;
*)
	echo "usage: monitoring.sh up|down" >&2
	exit 2
	;;
esac
