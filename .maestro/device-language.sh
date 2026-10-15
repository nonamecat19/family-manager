#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
  en) tag=en-US ;;
  uk) tag=uk-UA ;;
  *) echo "usage: device-language.sh en|uk" >&2; exit 2 ;;
esac

adb=${ANDROID_HOME:-$HOME/Android/Sdk}/platform-tools/adb

current() {
  local value
  value="$("$adb" shell settings get system system_locales | tr -d '\r')"
  [ "$value" != null ] || value=
  [ -n "$value" ] || value="$("$adb" shell getprop persist.sys.locale | tr -d '\r')"
  [ -n "$value" ] || value="$("$adb" shell getprop ro.product.locale | tr -d '\r')"
  echo "$value"
}

[ "$(current)" != "$tag" ] || exit 0

"$adb" root >/dev/null
"$adb" wait-for-device
[ "$("$adb" shell id -u | tr -d '\r')" = 0 ] || {
  echo "the device language is $(current) and adb has no root to change it; set it to $tag by hand" >&2
  exit 1; }

"$adb" shell "settings put system system_locales $tag; setprop persist.sys.locale $tag"
sleep 5
"$adb" shell "setprop sys.boot_completed 0; setprop ctl.restart zygote"
for _ in $(seq 90); do
  if [ "$("$adb" shell getprop sys.boot_completed | tr -d '\r')" = 1 ] &&
    [[ "$("$adb" shell dumpsys window 2>/dev/null | grep mCurrentFocus=)" == *[Ll]auncher* ]]; then
    exit 0
  fi
  sleep 2
done
echo "the device did not come back after switching to $tag" >&2
exit 1
