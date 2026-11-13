#!/usr/bin/env bash
set -euo pipefail
image_version=1.65.2
image_digest=sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
for package in playwright @playwright/test; do
  installed="$(node -p 'require(process.argv[1]).version' "$root/packages/ui/node_modules/$package/package.json")"
  [ "$installed" = "$image_version" ] || {
    echo "$package $installed is installed but the container is pinned to $image_version; update packages/ui/visual/container.sh" >&2
    exit 1; }
done
exec docker run --rm --init --ipc=host --user "$(id -u):$(id -g)" \
  -e HOME=/tmp -e CI -e UI_TEST_BROWSERS -e UI_TEST_WORKERS -e STORYBOOK_DISABLE_TELEMETRY=1 \
  -v "$root":/work -w /work/packages/ui \
  "mcr.microsoft.com/playwright:v$image_version-noble@$image_digest" "$@"
