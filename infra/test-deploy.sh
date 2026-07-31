#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

old=1111111111111111111111111111111111111111
new=2222222222222222222222222222222222222222
bad=3333333333333333333333333333333333333333
absent=4444444444444444444444444444444444444444

failures=0
check() {
	local what="$1"
	shift
	if "$@"; then
		printf 'ok: %s\n' "$what"
	else
		printf 'FAIL: %s\n' "$what" >&2
		failures=$((failures + 1))
	fi
}

mkdir -p "$work/bin" "$work/images"
cat >"$work/bin/docker" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
printf 'tag=%s %s\n' "${IMAGE_TAG:-}" "$*" >>"$FAKE/calls"
image_dir() { printf '%s/images/%s' "$FAKE" "${1##*/}"; }
case "$1" in
compose)
	case " $* " in
	*" ps -q "*) echo cid ;;
	esac
	;;
inspect)
	if [[ " ${FAKE_BAD_TAGS:-} " == *" ${IMAGE_TAG} "* ]]; then
		echo unhealthy
	else
		echo healthy
	fi
	;;
pull) [[ -d "$(image_dir "${*: -1}")" ]] ;;
create) printf '%s\n' "${2##*/}" ;;
cp) cp -a "$FAKE/images/${2%%:/*}/." "$3" ;;
rm | image | login | logout) ;;
*)
	echo "unexpected docker $*" >&2
	exit 64
	;;
esac
FAKE
cat >"$work/bin/stat" <<'FAKE'
#!/usr/bin/env bash
if [[ "${*: -1}" == secrets/* ]]; then
	echo 65532:65532:400
else
	exec /usr/bin/stat "$@"
fi
FAKE
chmod 0755 "$work/bin/docker" "$work/bin/stat"

config_image() {
	local dir="$work/images/config:$1"
	mkdir -p "$dir/postgres-init"
	echo "compose of $1" >"$dir/docker-compose.prod.yml"
	echo "caddy ${2:-same}" >"$dir/Caddyfile"
	echo "nats same" >"$dir/nats.conf"
	echo "init" >"$dir/postgres-init/init-services.sh"
}

config_image "$old"
config_image "$new" changed
config_image "$bad" broken

box() {
	rm -rf -- "$work/box"
	mkdir -p "$work/box/secrets" "$work/box/postgres-init" "$work/box/metrics"
	echo key >"$work/box/secrets/auth-signing-key.pem"
	echo "compose hand copied" >"$work/box/docker-compose.prod.yml"
	echo "caddy hand copied" >"$work/box/Caddyfile"
	echo "nats same" >"$work/box/nats.conf"
	echo "init" >"$work/box/postgres-init/init-services.sh"
	touch "$work/box/.env"
	: >"$work/calls"
}

deploy() {
	env PATH="$work/bin:$PATH" FAKE="$work" DEPLOY_DIR="$work/box" METRICS_DIR="$work/box/metrics" \
		DEPLOY_ENV_FILE="$work/deploy.env" HEALTH_TIMEOUT=0 "$@" >"$work/output" 2>&1
}

content() { [[ "$(cat "$1")" == "$2" ]]; }
called() { grep -qE -- "$1" "$work/calls"; }
not_called() { ! called "$1"; }
refused() { ! deploy "$@"; }

box
check "default deploy succeeds" deploy bash "$here/deploy.sh" "$new"
check "default deploy uses the hand-copied compose file" called ' compose -p family-manager -f docker-compose.prod.yml pull'
check "default deploy never pulls a config image" not_called 'config:'
check "default deploy creates no release directories" test ! -e "$work/box/releases"
check "default deploy records the tag" content "$work/box/.deployed-tag" "$new"

box
echo "$old" >"$work/box/.deployed-tag"
check "synced deploy succeeds" deploy CONFIG_SYNC=1 bash "$here/deploy.sh" "$new"
check "synced deploy runs the released compose file" content "$work/box/current/docker-compose.prod.yml" "compose of $new"
check "synced deploy keeps the previous hand-copied config" content "$work/box/releases/$old/Caddyfile" "caddy hand copied"
check "synced deploy points compose at current/" called '--project-directory current -f current/docker-compose.prod.yml up -d'
check "synced deploy links the environment file" test -L "$work/box/current/.env"
check "a second release with another Caddyfile succeeds" deploy CONFIG_SYNC=1 bash "$here/deploy.sh" "$old"
check "a changed Caddyfile recreates caddy" called 'up -d --no-deps --force-recreate caddy$'

box
echo "$old" >"$work/box/.deployed-tag"
check "an unhealthy release fails" refused CONFIG_SYNC=1 FAKE_BAD_TAGS="$bad" bash "$here/deploy.sh" "$bad"
check "the rollback restores the previous config" content "$work/box/current/Caddyfile" "caddy hand copied"
check "the rollback runs the previous images" called "tag=$old compose .* up -d --remove-orphans"
check "the failed tag is not recorded" content "$work/box/.deployed-tag" "$old"

box
check "synced deploy rejects a moving tag" refused CONFIG_SYNC=1 bash "$here/deploy.sh" latest
check "a missing config image fails" refused CONFIG_SYNC=1 bash "$here/deploy.sh" "$absent"
check "nothing was started" not_called ' up -d'

box
echo "CONFIG_SYNC=1" >"$work/deploy.env"
check "the host switch file turns syncing on" deploy bash "$here/deploy.sh" "$new"
check "the switch file reached the deploy" content "$work/box/current/Caddyfile" "caddy changed"
rm -f -- "$work/deploy.env"

if ((failures)); then
	printf 'test-deploy: %s failure(s); last output:\n' "$failures" >&2
	cat "$work/output" >&2
	exit 1
fi
printf 'test-deploy: ok\n'
