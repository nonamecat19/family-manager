#!/usr/bin/env bash
set -euo pipefail

DEPLOY_ENV_FILE="${DEPLOY_ENV_FILE:-/etc/family-manager/deploy.env}"
if [[ -r "$DEPLOY_ENV_FILE" ]]; then
	# shellcheck source=/dev/null
	. "$DEPLOY_ENV_FILE"
fi

DEPLOY_DIR="${DEPLOY_DIR:-/opt/family-manager}"
PROJECT="family-manager"
COMPOSE_FILE="docker-compose.prod.yml"
STATE_FILE=".deployed-tag"
SERVICES=(auth family finance recipes notes notifications tasks telegram)
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-180}"

CONFIG_SYNC="${CONFIG_SYNC:-0}"
IMAGE_PREFIX="${IMAGE_PREFIX:-ghcr.io/nonamecat19/family-manager}"
RELEASES_DIR=releases
CURRENT_DIR=current
CONFIG_FILES=("$COMPOSE_FILE" Caddyfile nats.conf postgres-init/init-services.sh)
BACKUP_BEFORE_MIGRATIONS="${BACKUP_BEFORE_MIGRATIONS:-0}"
BACKUP_UNIT=family-manager-backup.service

log() { printf '==> %s\n' "$*"; }
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

cd "$DEPLOY_DIR" || fail "$DEPLOY_DIR does not exist — provision the box first"

compose() {
	if [[ "$CONFIG_SYNC" == 1 ]]; then
		docker compose -p "$PROJECT" --project-directory "$CURRENT_DIR" -f "$CURRENT_DIR/$COMPOSE_FILE" "$@"
	else
		docker compose -p "$PROJECT" -f "$COMPOSE_FILE" "$@"
	fi
}

[[ -f .env ]] || fail "$DEPLOY_DIR/.env is missing — copy infra/.env.example and fill it in"
if [[ "$CONFIG_SYNC" != 1 ]]; then
	[[ -f "$COMPOSE_FILE" ]] || fail "$DEPLOY_DIR/$COMPOSE_FILE is missing"
	[[ -f Caddyfile ]] || fail "$DEPLOY_DIR/Caddyfile is missing"
	[[ -f nats.conf ]] || fail "$DEPLOY_DIR/nats.conf is missing — nats will not start without it"
fi

KEY=secrets/auth-signing-key.pem
KEY_UID=65532
if [[ ! -s "$KEY" ]]; then
	fail "$DEPLOY_DIR/$KEY is missing or empty — auth cannot start without it. Generate one with:
    openssl ecparam -name prime256v1 -genkey -noout -out $DEPLOY_DIR/$KEY
  and re-run. There is deliberately no fallback: an auth service that invents its own signing
  key silently invalidates every issued token."
fi
if [[ "$(stat -c '%u:%g:%a' "$KEY")" != "$KEY_UID:$KEY_UID:400" ]]; then
	log "fixing $KEY ownership/mode (was $(stat -c '%U:%G %a' "$KEY"), want $KEY_UID:$KEY_UID 0400)"
	chown "$KEY_UID:$KEY_UID" "$KEY"
	chmod 0400 "$KEY"
fi

if [[ "$CONFIG_SYNC" != 1 ]]; then
	[[ -d postgres-init ]] || fail \
		"postgres-init/ is missing — on a fresh pgdata volume the services have no databases"
fi

tag="${1:-}"
if [[ -z "$tag" ]]; then
	tag="$(grep -E '^IMAGE_TAG=' .env | tail -n1 | cut -d= -f2- || true)"
	tag="${tag:-latest}"
	log "no tag given, using IMAGE_TAG=$tag from .env"
fi

previous="$(cat "$STATE_FILE" 2>/dev/null || true)"
[[ "$previous" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || previous=""
export IMAGE_TAG="$tag"

METRICS_DIR="${METRICS_DIR:-/var/lib/family-manager/metrics}"

mute_alerts_for() {
	local file="$METRICS_DIR/deploy.prom"
	if ! { mkdir -p "$METRICS_DIR" &&
		rm -f -- "$file.tmp" &&
		(umask 022 && set -C &&
			printf 'family_manager_deploy_mute_until_seconds %s\n' "$(($(date +%s) + $1))" >"$file.tmp") &&
		mv -T -- "$file.tmp" "$file"; } 2>/dev/null; then
		log "cannot write $file; deploy alerts are not muted"
	fi
}

mute_alerts_for 900
trap 'mute_alerts_for 300' EXIT

health_of() {
	local cid
	cid="$(compose ps -q "$1" 2>/dev/null | head -n1)"
	if [[ -z "$cid" ]]; then
		printf 'absent\n'
		return
	fi
	docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' \
		"$cid" 2>/dev/null || printf 'absent\n'
}

wait_healthy() {
	local deadline=$((SECONDS + HEALTH_TIMEOUT)) svc state
	for svc in "${SERVICES[@]}"; do
		while :; do
			state="$(health_of "$svc")"
			case "$state" in
			healthy)
				log "$svc healthy"
				break
				;;
			none)
				printf '%s has no healthcheck; cannot verify the deploy\n' "$svc" >&2
				return 1
				;;
			esac
			if ((SECONDS >= deadline)); then
				printf '%s is %s after %ss\n' "$svc" "$state" "$HEALTH_TIMEOUT" >&2
				compose logs --tail 50 "$svc" >&2 || true
				return 1
			fi
			sleep 3
		done
	done
}

release_complete() {
	local file
	for file in "${CONFIG_FILES[@]}"; do
		[[ -f "$1/$file" ]] || return 1
	done
}

fetch_release() {
	local release="$RELEASES_DIR/$1" image="$IMAGE_PREFIX/config:$1" staging cid
	if release_complete "$release"; then
		return 0
	fi
	log "fetching the configuration of $1"
	docker pull -q "$image" >/dev/null || fail "cannot pull $image"
	staging="$(mktemp -d "$RELEASES_DIR/.incoming.XXXXXXXX")"
	cid="$(docker create "$image" none)" || fail "cannot read $image"
	docker cp "$cid:/config/." "$staging" >/dev/null || fail "cannot copy the configuration out of $image"
	docker rm "$cid" >/dev/null
	release_complete "$staging" || fail "$image does not hold a complete configuration"
	chmod 0755 "$staging"
	rm -rf -- "${release:?}"
	mv -- "$staging" "$release"
}

keep_unversioned_config() {
	local release="$RELEASES_DIR/$1" file
	if release_complete "$release"; then
		return 0
	fi
	for file in "${CONFIG_FILES[@]}"; do
		[[ -f "$file" ]] || return 0
	done
	log "keeping the hand-copied configuration as the release of $1"
	for file in "${CONFIG_FILES[@]}"; do
		mkdir -p "$release/$(dirname "$file")"
		cp -- "$file" "$release/$file"
	done
}

recreate=()
apply_release() {
	local release="$RELEASES_DIR/$1" file
	recreate=()
	if [[ -f "$CURRENT_DIR/Caddyfile" ]] && ! cmp -s "$release/Caddyfile" "$CURRENT_DIR/Caddyfile"; then
		recreate+=(caddy)
	fi
	if [[ -f "$CURRENT_DIR/nats.conf" ]] && ! cmp -s "$release/nats.conf" "$CURRENT_DIR/nats.conf"; then
		recreate+=(nats)
	fi
	mkdir -p "$CURRENT_DIR/postgres-init"
	for file in "${CONFIG_FILES[@]}"; do
		cp -- "$release/$file" "$CURRENT_DIR/$file"
	done
	ln -sfn ../.env "$CURRENT_DIR/.env"
	ln -sfn ../secrets "$CURRENT_DIR/secrets"
}

start_stack() {
	compose up -d --remove-orphans
	if ((${#recreate[@]})); then
		compose up -d --no-deps --force-recreate "${recreate[@]}"
	fi
}

adds_migrations() {
	local new="$RELEASES_DIR/$tag/migrations.txt" old="$RELEASES_DIR/$previous/migrations.txt"
	[[ "$CONFIG_SYNC" == 1 && -n "$previous" && -s "$new" && -s "$old" ]] || return 0
	[[ -n "$(comm -23 <(sort "$new") <(sort "$old"))" ]]
}

database_running() {
	[[ -n "$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT" \
		--filter label=com.docker.compose.service=postgres)" ]]
}

take_backup() {
	local started stamp
	started="$(date +%s)"
	log "this release may migrate the database; backing up first"
	if ((EUID == 0)); then
		systemctl start "$BACKUP_UNIT" || fail "the backup failed; nothing was changed"
	else
		sudo -n /usr/bin/systemctl start "$BACKUP_UNIT" || fail "the backup failed; nothing was changed"
	fi
	stamp="$(awk '$1 == "family_manager_backup_last_success_timestamp_seconds" { print $2 }' \
		"$METRICS_DIR/backup.prom" 2>/dev/null || true)"
	[[ "$stamp" =~ ^[0-9]+$ ]] && ((stamp >= started)) ||
		fail "$BACKUP_UNIT finished without recording a new backup; nothing was changed"
}

if [[ "$CONFIG_SYNC" == 1 ]]; then
	[[ "$tag" =~ ^[0-9a-f]{40}$ ]] || fail "CONFIG_SYNC=1 needs a full commit SHA as the tag, got $tag"
	mkdir -p "$RELEASES_DIR" "$CURRENT_DIR"
	fetch_release "$tag"
	if [[ -n "$previous" ]]; then
		keep_unversioned_config "$previous"
	fi
fi

config_accepts_env() {
	if [[ "$CONFIG_SYNC" == 1 ]]; then
		docker compose -p "$PROJECT" --project-directory "$RELEASES_DIR/$1" --env-file .env \
			-f "$RELEASES_DIR/$1/$COMPOSE_FILE" config -q
	else
		compose config -q
	fi
}

config_accepts_env "$tag" ||
	fail "the compose file of $tag rejects $DEPLOY_DIR/.env (see the error above; a required variable such as TASKS_WEB_HOST is missing?); nothing was changed"

if [[ "$BACKUP_BEFORE_MIGRATIONS" == 1 && "$tag" != "$previous" ]] && database_running && adds_migrations; then
	take_backup
fi

if [[ "$CONFIG_SYNC" == 1 ]]; then
	apply_release "$tag"
fi

log "pulling $tag"
compose pull

log "starting stack at $tag (previous: ${previous:-none})"
start_stack

if wait_healthy; then
	printf '%s\n' "$tag" > "$STATE_FILE"
	docker image prune -f >/dev/null || true
	log "deployed $tag"
	exit 0
fi

printf 'ERROR: %s\n' "$tag did not come up healthy" >&2

if [[ -z "$previous" || "$previous" == "$tag" ]]; then
	fail "no previous tag recorded — leaving the stack up, investigate with: docker compose -f $COMPOSE_FILE logs"
fi

log "rolling back to $previous"
export IMAGE_TAG="$previous"
if [[ "$CONFIG_SYNC" == 1 ]]; then
	if release_complete "$RELEASES_DIR/$previous"; then
		apply_release "$previous"
	else
		printf 'ERROR: %s\n' "no configuration is kept for $previous; keeping that of $tag" >&2
		recreate=()
	fi
fi
start_stack

if wait_healthy; then
	log "rolled back to $previous; $tag needs fixing before the next deploy"
else
	printf 'ERROR: %s\n' "rollback to $previous is also unhealthy — this is not an image problem, check postgres/nats and the logs" >&2
fi
exit 1
