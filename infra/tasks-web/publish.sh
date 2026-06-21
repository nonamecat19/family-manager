#!/bin/sh
set -eu

out=/out
next=a
if [ "$(readlink "$out/live" 2>/dev/null || true)" = a ]; then
	next=b
fi

rm -rf "${out:?}/$next" "$out/live.tmp"
cp -a /site "$out/$next"
ln -s "$next" "$out/live.tmp"
mv -T "$out/live.tmp" "$out/live"
printf 'tasks-web: published %s files to %s\n' "$(find "$out/$next" -type f | wc -l)" "$out/$next"
