#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

password_file=infra/observability/secrets/grafana-admin-password
grafana="http://127.0.0.1:${GRAFANA_PORT:-3300}"
otlp="http://127.0.0.1:${OTLP_HTTP_PORT:-4318}"
timeout="${OBS_SMOKE_TIMEOUT:-120}"

fail() {
	printf 'obs-smoke: %s\n' "$*" >&2
	exit 1
}

[[ -s "$password_file" ]] || fail "$password_file is missing; run just obs-up first"

grafana_get() {
	curl -fsS --max-time 10 -K <(printf 'user = "admin:%s"\n' "$(cat "$password_file")") "$@"
}

wait_for() {
	local what="$1" deadline=$((SECONDS + timeout))
	shift
	until "$@" >/dev/null 2>&1; do
		((SECONDS < deadline)) || fail "timed out waiting for $what"
		sleep 2
	done
	printf 'ok: %s\n' "$what"
}

send() {
	curl -fsS --max-time 10 -H 'Content-Type: application/json' --data "$2" "$otlp/v1/$1"
}

run="$(openssl rand -hex 8)"
trace_id="$(openssl rand -hex 16)"
span_id="$(openssl rand -hex 8)"
now="$(date +%s)000000000"
started="$(($(date +%s) - 1))000000000"
resource='"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"obs-smoke"}}]}'

metric_payload() {
	printf '%s' "{\"resourceMetrics\":[{$resource,\"scopeMetrics\":[{\"metrics\":[{\"name\":\"obs_smoke\",\"gauge\":{\"dataPoints\":[{\"timeUnixNano\":\"$(date +%s)000000000\",\"asDouble\":1,\"attributes\":[{\"key\":\"run\",\"value\":{\"stringValue\":\"$run\"}}]}]}}]}]}]}"
}
log="{\"resourceLogs\":[{$resource,\"scopeLogs\":[{\"logRecords\":[{\"timeUnixNano\":\"$now\",\"severityText\":\"INFO\",\"body\":{\"stringValue\":\"obs-smoke $run\"},\"traceId\":\"$trace_id\",\"spanId\":\"$span_id\"}]}]}]}"
trace="{\"resourceSpans\":[{$resource,\"scopeSpans\":[{\"spans\":[{\"traceId\":\"$trace_id\",\"spanId\":\"$span_id\",\"name\":\"obs-smoke\",\"kind\":1,\"startTimeUnixNano\":\"$started\",\"endTimeUnixNano\":\"$now\"}]}]}]}"

wait_for "grafana is up" grafana_get "$grafana/api/datasources"
wait_for "loki is ready" grafana_get "$grafana/api/datasources/proxy/uid/loki/loki/api/v1/labels"
wait_for "tempo is ready" grafana_get "$grafana/api/datasources/proxy/uid/tempo/ready"
wait_for "metric sent" send metrics "$(metric_payload)"
wait_for "log sent" send logs "$log"
wait_for "trace sent" send traces "$trace"

metric_stored() {
	send metrics "$(metric_payload)" &&
	grafana_get -G "$grafana/api/datasources/proxy/uid/prometheus/api/v1/query" \
		--data-urlencode "query=obs_smoke{run=\"$run\"}" | grep -q "$run"
}

log_stored() {
	grafana_get -G "$grafana/api/datasources/proxy/uid/loki/loki/api/v1/query_range" \
		--data-urlencode "query={service_name=\"obs-smoke\"} |= \"$run\"" | grep -q "obs-smoke $run"
}

trace_stored() {
	grafana_get "$grafana/api/datasources/proxy/uid/tempo/api/traces/$trace_id" | grep -q 'obs-smoke'
}

wait_for "metric read back from Prometheus" metric_stored
wait_for "log read back from Loki" log_stored
wait_for "trace read back from Tempo" trace_stored

container_logs_stored() {
	grafana_get -G "$grafana/api/datasources/proxy/uid/loki/loki/api/v1/query_range" \
		--data-urlencode 'query={service="nats"}' | grep -q '"stream"'
}

series_present() {
	grafana_get -G "$grafana/api/datasources/proxy/uid/prometheus/api/v1/query" \
		--data-urlencode "query=$1" | grep -q '"metric"'
}

wait_for "alertmanager loaded its configuration" series_present 'alertmanager_config_last_reload_successful == 1'
wait_for "prometheus can reach alertmanager" series_present 'prometheus_notifications_alertmanagers_discovered >= 1'
for file in telegram-bot-token telegram-chat-id; do
	[[ -s "infra/observability/secrets/alertmanager/$file" ]] ||
		printf 'warning: %s is missing, so alerts are not delivered\n' "$file"
done

if docker network inspect "${OBS_APP_NETWORK:-family-manager_default}" >/dev/null 2>&1; then
	wait_for "host metrics" series_present 'node_filesystem_avail_bytes'
	wait_for "container metrics" series_present 'container_memory_working_set_bytes{service!=""}'
	wait_for "postgres metrics (run monitoring-role.sh once if this fails)" series_present 'pg_up == 1'
	wait_for "nats metrics" series_present 'up{job="nats"} == 1'
	wait_for "container logs" container_logs_stored
else
	printf 'skipped: no application network, so no collection checks\n'
fi

dashboards_loaded() {
	local file uid
	for file in infra/observability/grafana/dashboards/*.json; do
		uid="$(basename "$file" .json)"
		grafana_get "$grafana/api/dashboards/uid/$uid" >/dev/null || return 1
	done
}

wait_for "dashboards provisioned" dashboards_loaded

names="$(mktemp)"
trap 'rm -f "$names"' EXIT
grafana_get "$grafana/api/datasources/proxy/uid/prometheus/api/v1/label/__name__/values" >"$names"
python3 infra/observability/check_metrics.py "$names" || fail "a dashboard or rule queries a metric that does not exist"

printf 'obs-smoke: ok\n'
