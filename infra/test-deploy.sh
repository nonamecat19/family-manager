#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

old=1111111111111111111111111111111111111111
new=2222222222222222222222222222222222222222
bad=3333333333333333333333333333333333333333
absent=4444444444444444444444444444444444444444
web=5555555555555555555555555555555555555555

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
config_check() {
	local file="" env_file=.env
	while (($#)); do
		case "$1" in
		-f) file="$2" ;;
		--env-file) env_file="$2" ;;
		esac
		shift
	done
	if grep -q 'needs TASKS_WEB_HOST' "$file" && ! grep -q '^TASKS_WEB_HOST=.' "$env_file"; then
		echo "required variable TASKS_WEB_HOST is missing a value" >&2
		return 1
	fi
}
case "$1" in
compose)
	case " $* " in
	*" ps -q "*) echo cid ;;
	*" config -q "*) config_check "$@" ;;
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
ps) [[ -n "${FAKE_NO_DATABASE:-}" ]] || echo pg ;;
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
cat >"$work/bin/systemctl" <<'FAKE'
#!/usr/bin/env bash
printf 'systemctl %s\n' "$*" >>"$FAKE/calls"
case "${FAKE_BACKUP:-ok}" in
ok) printf 'family_manager_backup_last_success_timestamp_seconds %s\n' "$(date +%s)" >"$METRICS_DIR/backup.prom" ;;
silent) ;;
fail) exit 1 ;;
esac
FAKE
cat >"$work/bin/sudo" <<'FAKE'
#!/usr/bin/env bash
[[ "$1 $2" == "-n /usr/bin/systemctl" ]] || exit 64
shift 2
exec systemctl "$@"
FAKE
chmod 0755 "$work/bin/docker" "$work/bin/stat" "$work/bin/systemctl" "$work/bin/sudo"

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
echo "auth 000001 aaa" >"$work/images/config:$old/migrations.txt"
printf 'auth 000001 aaa\nauth 000002 bbb\n' >"$work/images/config:$new/migrations.txt"
echo "auth 000001 aaa" >"$work/images/config:$bad/migrations.txt"
config_image "$web" web
echo "compose of $web needs TASKS_WEB_HOST" >"$work/images/config:$web/docker-compose.prod.yml"
echo "auth 000001 aaa" >"$work/images/config:$web/migrations.txt"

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

box
deploy CONFIG_SYNC=1 bash "$here/deploy.sh" "$old"
: >"$work/calls"
check "a release whose compose needs an unset variable is refused" refused CONFIG_SYNC=1 bash "$here/deploy.sh" "$web"
check "the release compose file was checked against the box .env" called "--project-directory releases/$web --env-file .env -f releases/$web/docker-compose.prod.yml config -q"
check "nothing was pulled for the refused release" not_called ' pull$'
check "nothing was started for the refused release" not_called ' up -d'
check "the running config is unchanged" content "$work/box/current/docker-compose.prod.yml" "compose of $old"
check "the refused tag is not recorded" content "$work/box/.deployed-tag" "$old"
echo "TASKS_WEB_HOST=tasks-web.example.test" >"$work/box/.env"
check "the same release deploys once the variable is set" deploy CONFIG_SYNC=1 bash "$here/deploy.sh" "$web"
check "and runs its compose file" content "$work/box/current/docker-compose.prod.yml" "compose of $web needs TASKS_WEB_HOST"

box
echo "compose hand copied needs TASKS_WEB_HOST" >"$work/box/docker-compose.prod.yml"
check "a hand-copied compose file that needs an unset variable is refused" refused bash "$here/deploy.sh" "$new"
check "the hand-copied compose file was checked" called ' compose -p family-manager -f docker-compose.prod.yml config -q$'
check "nothing was pulled without the variable" not_called ' pull$'
check "nothing was started without the variable" not_called ' up -d'

synced_from_old() {
	box
	echo "$old" >"$work/box/.deployed-tag"
	mkdir -p "$work/box/releases"
	cp -a "$work/images/config:$old" "$work/box/releases/$old"
	: >"$work/calls"
}
gated=(CONFIG_SYNC=1 BACKUP_BEFORE_MIGRATIONS=1)

synced_from_old
check "the backup switch is off by default" deploy CONFIG_SYNC=1 bash "$here/deploy.sh" "$new"
check "no backup is taken when it is off" not_called '^systemctl'

synced_from_old
check "a release with a new migration deploys after a backup" deploy "${gated[@]}" bash "$here/deploy.sh" "$new"
check "the backup unit was started" called '^systemctl start family-manager-backup.service$'
check "the backup came before the stack" test "$(grep -nE '^systemctl|up -d' "$work/calls" | head -n1 | cut -d: -f2 | cut -c1-9)" = systemctl

synced_from_old
check "a release without new migrations deploys" deploy "${gated[@]}" bash "$here/deploy.sh" "$bad"
check "and takes no backup" not_called '^systemctl'

synced_from_old
check "a failed backup stops the deploy" refused "${gated[@]}" FAKE_BACKUP=fail bash "$here/deploy.sh" "$new"
check "nothing was started after a failed backup" not_called ' up -d'
check "the running config is left alone" test ! -e "$work/box/current/Caddyfile"

synced_from_old
check "a backup that records nothing stops the deploy" refused "${gated[@]}" FAKE_BACKUP=silent bash "$here/deploy.sh" "$new"
check "nothing was started without a recorded backup" not_called ' up -d'

box
echo "$old" >"$work/box/.deployed-tag"
check "unknown migrations are backed up first" deploy BACKUP_BEFORE_MIGRATIONS=1 bash "$here/deploy.sh" "$new"
check "the backup ran without config sync" called '^systemctl start'

box
check "a box with no database skips the backup" deploy BACKUP_BEFORE_MIGRATIONS=1 FAKE_NO_DATABASE=1 bash "$here/deploy.sh" "$new"
check "no backup without a database" not_called '^systemctl'

if ((failures)); then
	printf 'test-deploy: %s failure(s); last output:\n' "$failures" >&2
	cat "$work/output" >&2
	exit 1
fi
printf 'test-deploy: ok\n'
