#!/usr/bin/env bash

K8S_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
K8S_NAMESPACE=family-manager
KUBECTL="${KUBECTL:-$K8S_ROOT/.k8s-tools/bin/kubectl}"

k8s_log() { printf 'k8s: %s\n' "$*" >&2; }

kc() {
	"$KUBECTL" --context "${KUBE_CONTEXT:?KUBE_CONTEXT must name the target cluster}" "$@"
}

kn() { kc -n "$K8S_NAMESPACE" "$@"; }

k8s_render() {
	local overlay="$1" part="$2" tag="$3" rendered
	rendered="$("$KUBECTL" kustomize "$K8S_ROOT/infra/k8s/overlays/$overlay/$part")" || return 1
	printf '%s\n' "$rendered" | sed "s/:RELEASE_TAG\$/:$tag/"
}

k8s_apply_config_files() {
	kn create configmap nats-config --from-file=nats.conf="$K8S_ROOT/infra/nats.conf" \
		--dry-run=client -o yaml | kn apply -f -
	kn create configmap caddyfile --from-file=Caddyfile="$K8S_ROOT/infra/Caddyfile" \
		--dry-run=client -o yaml | kn apply -f -
}

k8s_stamp_config() {
	local workload="$1" file="$2" sum
	sum="$(sha256sum "$file" | cut -d' ' -f1)"
	kn patch "$workload" --type merge \
		-p "{\"spec\":{\"template\":{\"metadata\":{\"annotations\":{\"family-manager/config-sha\":\"$sum\"}}}}}"
}

k8s_wait_jobs() {
	local selector=("$@") timeout="${K8S_JOB_TIMEOUT:-600}" deadline states
	deadline=$((SECONDS + timeout))
	while true; do
		states="$(kn get jobs "${selector[@]}" -o jsonpath='{range .items[*]}{.metadata.name}{"="}{.status.conditions[?(@.type=="Complete")].status}{"/"}{.status.conditions[?(@.type=="Failed")].status}{"\n"}{end}')" || return 1
		[[ -n "$states" ]] || { k8s_log "no job matches ${selector[*]}"; return 1; }
		if grep -q '/True$' <<<"$states"; then
			k8s_log "a job failed: $(grep '/True$' <<<"$states" | cut -d= -f1 | tr '\n' ' ')"
			return 1
		fi
		grep -qv '=True/' <<<"$states" || return 0
		((SECONDS < deadline)) || { k8s_log "jobs did not finish: $states"; return 1; }
		sleep 3
	done
}

k8s_apply_data() {
	local overlay="$1" tag="$2"
	k8s_apply_config_files || return 1
	kn delete job postgres-init --ignore-not-found --wait || return 1
	k8s_render "$overlay" data "$tag" | kc apply -f - || return 1
	k8s_stamp_config statefulset/nats "$K8S_ROOT/infra/nats.conf" || return 1
	kn rollout status statefulset/postgres --timeout=300s || return 1
	kn rollout status statefulset/nats --timeout=300s || return 1
	k8s_wait_jobs -l app.kubernetes.io/component=db-init
}

k8s_migrate() {
	local overlay="$1" tag="$2"
	kn delete job -l app.kubernetes.io/component=migrate --ignore-not-found --wait || return 1
	k8s_render "$overlay" migrate "$tag" | kc apply -f - || return 1
	k8s_wait_jobs -l app.kubernetes.io/component=migrate
}

k8s_apply_apps() {
	local overlay="$1" tag="$2"
	k8s_render "$overlay" apps "$tag" | kc apply -f - || return 1
	k8s_stamp_config deployment/caddy "$K8S_ROOT/infra/Caddyfile"
}

k8s_wait_apps() {
	local timeout="${1:-420}" deployment
	for deployment in $(kn get deployments -l 'app.kubernetes.io/component!=monitoring' -o name); do
		kn rollout status "$deployment" --timeout="${timeout}s" || return 1
	done
}
