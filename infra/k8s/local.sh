#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"

K3S_IMAGE="rancher/k3s:v1.37.3-k3s1@sha256:80bfd663457d6bab8f12c97a6023bd681ceca2a3e9de8279e995665a33a2b956"
CLUSTER="${K8S_CLUSTER:-fm-local}"
HTTP_PORT="${K8S_HTTP_PORT:-18480}"
HTTPS_PORT="${K8S_HTTPS_PORT:-18443}"
API_PORT="${K8S_API_PORT:-16448}"
REGISTRY=ghcr.io/nonamecat19/family-manager
SERVICES=(auth capture family finance notes notifications recipes tasks telegram)

k3d="$K8S_ROOT/.k8s-tools/bin/k3d"
export KUBECONFIG="$K8S_ROOT/.k8s-tools/kubeconfig-$CLUSTER"
export KUBE_CONTEXT="k3d-$CLUSTER"

cluster_exists() { "$k3d" cluster list --no-headers 2>/dev/null | awk '{print $1}' | grep -qx "$CLUSTER"; }

create_cluster() {
	if ! cluster_exists; then
		k8s_log "creating k3d cluster $CLUSTER"
		"$k3d" cluster create "$CLUSTER" \
			--image "$K3S_IMAGE" \
			--api-port "127.0.0.1:$API_PORT" \
			-p "127.0.0.1:$HTTP_PORT:80@loadbalancer" \
			-p "127.0.0.1:$HTTPS_PORT:443@loadbalancer" \
			--k3s-arg "--disable=traefik@server:0" \
			--k3s-arg "--disable=metrics-server@server:0" \
			--kubeconfig-update-default=false \
			--kubeconfig-switch-context=false \
			--wait --timeout 300s
	fi
	(umask 077 && "$k3d" kubeconfig get "$CLUSTER" >"$KUBECONFIG")
	kc wait --for=condition=Ready node --all --timeout=180s
}

build_images() {
	local tag="$1" service images=()
	for service in "${SERVICES[@]}"; do
		k8s_log "building $service"
		docker build -q -f "$K8S_ROOT/services/Dockerfile" --build-arg "SERVICE=$service" -t "$REGISTRY/$service:$tag" "$K8S_ROOT" >/dev/null
		images+=("$REGISTRY/$service:$tag")
	done
	k8s_log "building tgemu"
	docker build -q -f "$K8S_ROOT/services/telegram/Dockerfile.tgemu" -t "$REGISTRY/tgemu:$tag" "$K8S_ROOT" >/dev/null
	images+=("$REGISTRY/tgemu:$tag")
	k8s_log "building backup"
	docker build -q -f "$K8S_ROOT/infra/k8s/backup/Dockerfile" -t "$REGISTRY/backup:$tag" "$K8S_ROOT" >/dev/null
	images+=("$REGISTRY/backup:$tag")
	k8s_log "importing images"
	"$k3d" image import -c "$CLUSTER" "${images[@]}"
}

random_hex() { openssl rand -hex 24; }

secret() { local name="$1"; shift; kn create secret generic "$name" "$@" >/dev/null; }

create_local_secrets() {
	if kn get secret local-secrets-complete >/dev/null 2>&1; then
		return 0
	fi
	k8s_log "generating throwaway secrets"
	local service name superuser_password access secret_key
	local -A password
	superuser_password="$(random_hex)"
	local postgres_args=(--from-literal=POSTGRES_USER=postgres --from-literal=POSTGRES_PASSWORD="$superuser_password")
	for service in "${SERVICES[@]}"; do
		password[$service]="$(random_hex)"
		postgres_args+=(--from-literal="${service^^}_DB_PASSWORD=${password[$service]}")
	done
	secret postgres-secret "${postgres_args[@]}"

	url() { printf 'postgres://%s:%s@postgres:5432/%s?sslmode=disable' "$1" "${password[$1]}" "$1"; }

	for service in auth capture family finance notifications tasks; do
		secret "$service-secret" --from-literal="${service^^}_DATABASE_URL=$(url "$service")"
	done
	secret notes-secret --from-literal=NOTES_DB_PASSWORD="${password[notes]}"

	access="$(random_hex)"
	secret_key="$(random_hex)"
	secret recipes-secret --from-literal=RECIPES_DATABASE_URL="$(url recipes)" \
		--from-literal=RECIPES_STORAGE_ACCESS_KEY="$access" \
		--from-literal=RECIPES_STORAGE_SECRET_KEY="$secret_key"
	secret s3-secret --from-literal=AWS_ACCESS_KEY_ID="$access" --from-literal=AWS_SECRET_ACCESS_KEY="$secret_key"

	local telegram_args=(--from-literal=TELEGRAM_DATABASE_URL="$(url telegram)")
	local bot=1001
	for name in FINANCE RECIPES NOTES FAMILY TASKS; do
		telegram_args+=(--from-literal="TELEGRAM_${name}_TOKEN=$bot:${name,,}")
		bot=$((bot + 1))
	done
	secret telegram-secret "${telegram_args[@]}"

	openssl ecparam -name prime256v1 -genkey -noout | secret auth-signing-key --from-file=signing-key.pem=/dev/stdin
	openssl rand -base64 32 | secret capture-seal-key --from-file=seal-key=/dev/stdin
	openssl rand -base64 32 | secret telegram-token-key --from-file=token-key=/dev/stdin
	secret local-secrets-complete --from-literal=done=yes
}

backup_key() {
	local identity="$K8S_ROOT/.k8s-tools/age-$CLUSTER.txt" keygen="$K8S_ROOT/.k8s-tools/bin/age-keygen"
	[[ -s "$identity" ]] || (umask 077 && "$keygen" -o "$identity" 2>/dev/null)
	kn create secret generic backup-secret \
		--from-literal=BACKUP_ENCRYPTION_KEY="$("$keygen" -y "$identity")" \
		--dry-run=client -o yaml | kn apply -f - >/dev/null
}

up() {
	bash "$here/tools.sh" >/dev/null
	local tag
	tag="${K8S_TAG:-$(git -C "$K8S_ROOT" rev-parse HEAD)}"
	create_cluster
	build_images "$tag"
	kc create namespace "$K8S_NAMESPACE" --dry-run=client -o yaml | kc apply -f -
	create_local_secrets
	backup_key
	k8s_apply_data local "$tag"
	k8s_migrate local "$tag"
	k8s_apply_apps local "$tag"
	k8s_wait_apps
	k8s_log "up: https on 127.0.0.1:$HTTPS_PORT (hosts <service>.localhost), kubeconfig $KUBECONFIG, context $KUBE_CONTEXT"
}

down() {
	cluster_exists && "$k3d" cluster delete "$CLUSTER"
	rm -f -- "$KUBECONFIG" "$K8S_ROOT/.k8s-tools/age-$CLUSTER.txt"
}

case "${1:-}" in
up) up ;;
down) down ;;
backup-key) backup_key ;;
*)
	echo "usage: local.sh up|down|backup-key" >&2
	exit 2
	;;
esac
