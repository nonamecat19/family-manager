#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"

sha="${1:?usage: deploy.sh <40-character commit sha>}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { k8s_log "$sha is not a full commit sha"; exit 2; }
overlay="${K8S_OVERLAY:-prod}"
rollout_timeout="${K8S_ROLLOUT_TIMEOUT:-420}"
smoke_timeout="${K8S_SMOKE_TIMEOUT:-120}"
read -ra smoke_curl_args <<<"${K8S_SMOKE_CURL_ARGS:-}"
: "${KUBE_CONTEXT:?KUBE_CONTEXT must name the target cluster}"

backup() {
	local database
	database="$(kn get statefulset postgres --ignore-not-found -o name)" || return 1
	if [[ -z "$database" ]]; then
		k8s_log "no database yet, so there is nothing to back up"
		return 0
	fi
	local job
	job="backup-predeploy-$(date -u +%Y%m%d%H%M%S)"
	k8s_log "backup before the release: $job"
	kn create job "$job" --from=cronjob/backup || return 1
	k8s_wait_jobs --field-selector "metadata.name=$job"
}

revisions() {
	kn get deployments -l 'app.kubernetes.io/component!=monitoring' -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.metadata.annotations.deployment\.kubernetes\.io/revision}{"\n"}{end}'
}

rollback() {
	local before="$1" name revision current status=0
	local -a restored=()
	while read -r name revision; do
		[[ -n "$name" && -n "$revision" ]] || continue
		current="$(kn get deployment "$name" -o jsonpath='{.metadata.annotations.deployment\.kubernetes\.io/revision}')" || { status=1; continue; }
		[[ "$current" != "$revision" ]] || continue
		k8s_log "rolling $name back to revision $revision"
		kn rollout undo "deployment/$name" --to-revision="$revision" || status=1
		restored+=("$name")
	done <<<"$before"
	for name in "${restored[@]}"; do
		kn rollout status "deployment/$name" --timeout="${rollout_timeout}s" || status=1
	done
	return "$status"
}

public_hosts() {
	k8s_render "$overlay" apps "$sha" | sed -n 's/^  [A-Z]*_HOST: //p'
}

smoke() {
	local host path deadline hosts
	hosts="$(public_hosts)"
	[[ -n "$hosts" ]] || { k8s_log "the overlay names no public host"; return 1; }
	deadline=$((SECONDS + smoke_timeout))
	for host in $hosts; do
		path=/readyz
		[[ "$host" != notes.* ]] || path=/actuator/health/readiness
		until curl -fsS -o /dev/null --max-time 10 "${smoke_curl_args[@]}" "https://$host$path"; do
			((SECONDS < deadline)) || { k8s_log "$host$path does not answer"; return 1; }
			sleep 3
		done
	done
}

backup || { k8s_log "backup failed; nothing was changed"; exit 1; }

previous="$(revisions)"
previous_backup="$(kn get cronjob backup --ignore-not-found -o jsonpath='{.spec.jobTemplate.spec.template.spec.containers[0].image}')"

restore_backup_image() {
	[[ -z "$previous_backup" ]] ||
		kn set image cronjob/backup "backup=$previous_backup" || k8s_log "could not restore the backup image"
}

abort() {
	restore_backup_image
	k8s_log "$1; services were not changed"
	exit 1
}

k8s_apply_data "$overlay" "$sha" || abort "the data layer did not apply"
k8s_migrate "$overlay" "$sha" || abort "migrations failed"

if k8s_apply_apps "$overlay" "$sha" && k8s_wait_apps "$rollout_timeout" && smoke; then
	k8s_log "released $sha"
	exit 0
fi

k8s_log "release $sha failed, rolling back"
restore_backup_image
if rollback "$previous"; then
	k8s_log "rolled back; migrations stay applied and the previous images run against them"
else
	k8s_log "ROLLBACK INCOMPLETE: inspect the deployments by hand"
fi
exit 1
