#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"

CLUSTER="${K8S_CLUSTER:-fm-local}"
HTTPS_PORT="${K8S_HTTPS_PORT:-18443}"
REGISTRY=ghcr.io/nonamecat19/family-manager
k3d="$K8S_ROOT/.k8s-tools/bin/k3d"
admin="$K8S_ROOT/.k8s-tools/kubeconfig-$CLUSTER"
export KUBE_CONTEXT="k3d-$CLUSTER"

fail() { printf 'k8s-deploy-test: %s\n' "$*" >&2; exit 1; }

bash "$here/tools.sh" >/dev/null
"$k3d" cluster list --no-headers 2>/dev/null | awk '{print $1}' | grep -qx "$CLUSTER" || bash "$here/local.sh" up
export KUBECONFIG="$admin"

image_of() { kn get deployment "$1" -o jsonpath='{.spec.template.spec.containers[0].image}'; }

good="$(image_of finance)"
good="${good##*:}"
[[ "$good" =~ ^[0-9a-f]{40}$ ]] || fail "the cluster does not run a release: $good"
bad=ffffffffffffffffffffffffffffffffffffffff

work="$(mktemp -d)"
bad_images=()
cleanup() {
	rm -rf -- "$work"
	((${#bad_images[@]} == 0)) || docker image rm "${bad_images[@]}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

k8s_log "preparing a release whose finance service cannot start"
for service in auth capture family notes notifications recipes tasks telegram tgemu backup; do
	docker tag "$REGISTRY/$service:$good" "$REGISTRY/$service:$bad"
	bad_images+=("$REGISTRY/$service:$bad")
done
cat >"$work/Dockerfile" <<'EOF'
FROM postgres:18.7-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71
RUN printf '#!/bin/sh\n[ "$1" = -migrate ] && exit 0\nexit 1\n' >/server && chmod 0755 /server
USER 65532:65532
ENTRYPOINT ["/server"]
EOF
docker build -q -t "$REGISTRY/finance:$bad" "$work" >/dev/null
bad_images+=("$REGISTRY/finance:$bad")
"$k3d" image import -c "$CLUSTER" "${bad_images[@]}"

k8s_log "granting the namespace-scoped deployer"
kc apply -k "$K8S_ROOT/infra/k8s/rbac"
server="$(kc config view --minify --raw -o jsonpath='{.clusters[0].cluster.server}')"
kc config view --minify --raw -o jsonpath='{.clusters[0].cluster.certificate-authority-data}' | base64 -d >"$work/ca.crt"
token="$(kn create token deployer --duration=1h)"
deployer="$work/deployer.kubeconfig"
(
	umask 077
	cat >"$deployer" <<EOF
apiVersion: v1
kind: Config
clusters:
  - name: $KUBE_CONTEXT
    cluster:
      server: $server
      certificate-authority: $work/ca.crt
users:
  - name: deployer
    user:
      token: $token
contexts:
  - name: $KUBE_CONTEXT
    context:
      cluster: $KUBE_CONTEXT
      user: deployer
      namespace: $K8S_NAMESPACE
current-context: $KUBE_CONTEXT
EOF
)
if KUBECONFIG="$deployer" kn get secrets >/dev/null 2>&1; then
	fail "the deployer can read secrets"
fi
if KUBECONFIG="$deployer" kc get namespaces >/dev/null 2>&1; then
	fail "the deployer reaches beyond its namespace"
fi

release() {
	KUBECONFIG="$deployer" K8S_OVERLAY=local K8S_ROLLOUT_TIMEOUT=180 \
		K8S_SMOKE_CURL_ARGS="--insecure --connect-to ::127.0.0.1:$HTTPS_PORT" \
		bash "$here/deploy.sh" "$1"
}

k8s_log "releasing the good version"
release "$good" || fail "a good release did not succeed"

before="$(kn get deployments -o jsonpath='{range .items[*]}{.metadata.name}={.spec.template.spec.containers[0].image}{"\n"}{end}')"

k8s_log "releasing the broken version"
if release "$bad" 2>&1 | tee "$work/bad.log"; then
	fail "a broken release was reported as a success"
fi
grep -q 'rolled back' "$work/bad.log" || fail "deploy.sh did not report a rollback"

after="$(kn get deployments -o jsonpath='{range .items[*]}{.metadata.name}={.spec.template.spec.containers[0].image}{"\n"}{end}')"
[[ "$before" == "$after" ]] || fail "the images differ after rollback: $(diff <(echo "$before") <(echo "$after") || true)"
k8s_wait_apps 180
curl -fsS -o /dev/null --max-time 10 --insecure --connect-to "::127.0.0.1:$HTTPS_PORT" https://finance.localhost/readyz ||
	fail "finance does not answer after rollback"
[[ "$(kn get cronjob backup -o jsonpath='{.spec.jobTemplate.spec.template.spec.containers[0].image}')" == "$REGISTRY/backup:$good" ]] ||
	fail "the backup job still runs the broken release's image"

printf 'k8s-deploy-test: ok\n'
