#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"
bash infra/k8s/tools.sh >/dev/null
bin="$root/.k8s-tools/bin"
version="${K8S_SCHEMA_VERSION:-1.37.0}"

for overlay in local prod; do
	for part in data migrate apps; do
		printf 'k8s-check: %s/%s\n' "$overlay" "$part"
		rendered="$("$bin/kubectl" kustomize "infra/k8s/overlays/$overlay/$part")"
		printf '%s\n' "$rendered" | "$bin/kubeconform" -strict -summary -kubernetes-version "$version"
		if printf '%s\n' "$rendered" | grep -qE '^kind: Secret$'; then
			printf 'k8s-check: %s/%s renders a Secret\n' "$overlay" "$part" >&2
			exit 1
		fi
	done
done
printf 'k8s-check: observability\n'
rendered="$("$bin/kubectl" kustomize infra/k8s/observability)"
printf '%s\n' "$rendered" | "$bin/kubeconform" -strict -summary -kubernetes-version "$version"
if printf '%s\n' "$rendered" | grep -qE '^kind: Secret$'; then
	printf 'k8s-check: observability renders a Secret\n' >&2
	exit 1
fi
printf 'k8s-check: prod/cluster\n'
"$bin/kubectl" kustomize infra/k8s/overlays/prod/cluster | "$bin/kubeconform" -strict -summary -kubernetes-version "$version"
printf 'k8s-check: ok\n'
