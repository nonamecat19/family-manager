set dotenv-load := true

buf_version := "1.76.0"
sqlc_version := "v1.31.1"

default:
    @just --list


up:
    docker compose up -d

up-all:
    docker compose -f docker-compose.yml -f docker-compose.services.yml up -d --build

down:
    docker compose down

down-all:
    docker compose -f docker-compose.yml -f docker-compose.services.yml down


install:
    pnpm install

dev-apps:
    pnpm turbo run dev

build-apps:
    pnpm turbo run build

check-ts:
    pnpm turbo run lint typecheck test


check-java:
    #!/usr/bin/env bash
    set -euo pipefail
    cd services/notes
    want="$(cat .java-version)"
    grep -qF "JavaLanguageVersion.of($want)" build.gradle || {
      echo "build.gradle toolchain differs from .java-version ($want)" >&2; exit 1; }
    for image in jdk jre; do
      grep -q "^FROM eclipse-temurin:$want-$image" Dockerfile.jvm || {
        echo "Dockerfile.jvm $image image differs from .java-version ($want)" >&2; exit 1; }
    done
    docker info >/dev/null 2>&1 || {
      echo "Notes integration tests need a reachable Docker daemon (Testcontainers)" >&2; exit 1; }
    rm -rf build/test-results/test
    ./gradlew --no-daemon test
    reports=(build/test-results/test/TEST-*.xml)
    [ -e "${reports[0]}" ] || { echo "Gradle reported success but ran no tests" >&2; exit 1; }
    total() { grep -ho "<testsuite [^>]*>" "${reports[@]}" | grep -o " $1=\"[0-9]*\"" | awk -F'"' '{ n += $2 } END { print n + 0 }'; }
    echo "notes tests: executed=$(total tests) skipped=$(total skipped)"
    [ "$(total tests)" -gt 0 ] && [ "$(total skipped)" -eq 0 ] || {
      echo "Required Notes tests were skipped or none ran" >&2; exit 1; }


go-sync:
    go work sync

check-go:
    bash tools/perf/verify/check-go.sh

lint-go:
    #!/usr/bin/env bash
    set -euo pipefail
    command -v golangci-lint >/dev/null || {
      echo "golangci-lint not installed; run 'just tools'" >&2; exit 1; }
    for dir in $(go list -m -f '{{{{.Dir}}'); do
      echo "--- $dir"
      (cd "$dir" && golangci-lint run ./...)
    done

vuln:
    #!/usr/bin/env bash
    set -euo pipefail
    command -v govulncheck >/dev/null || {
      echo "govulncheck not installed; run 'just tools'" >&2; exit 1; }
    failed=0
    for dir in $(go list -m -f '{{{{.Dir}}'); do
      echo "--- $dir"
      (cd "$dir" && govulncheck ./...) || failed=1
    done
    exit "$failed"


proto:
    cd libs/proto && buf generate
    cd libs/proto && buf generate --template buf.gen.java.yaml --path notes --path common

proto-check:
    #!/usr/bin/env bash
    set -euo pipefail
    base="${PROTO_BASE:-$(git merge-base HEAD origin/master)}"
    repo="$(realpath "$(git rev-parse --git-common-dir)")"
    cd libs/proto
    buf lint
    buf breaking --against "$repo#ref=$base,subdir=libs/proto"

proto-clean: tool-versions proto
    #!/usr/bin/env bash
    set -euo pipefail
    drift="$(git status --porcelain -- sdk libs/proto)"
    [ -z "$drift" ] || {
      echo "generated protobuf output differs from the committed tree:" >&2
      echo "$drift" >&2; exit 1; }

sqlc-clean: tool-versions
    #!/usr/bin/env bash
    set -euo pipefail
    for config in services/*/sqlc.yaml; do
      echo "--- ${config%/sqlc.yaml}"
      (cd "${config%/sqlc.yaml}" && sqlc diff)
    done

tool-versions:
    #!/usr/bin/env bash
    set -euo pipefail
    [ "$(buf --version)" = "{{buf_version}}" ] || {
      echo "buf {{buf_version}} required, found $(buf --version)" >&2; exit 1; }
    [ "$(sqlc version)" = "{{sqlc_version}}" ] || {
      echo "sqlc {{sqlc_version}} required, found $(sqlc version)" >&2; exit 1; }

check-integration:
    #!/usr/bin/env bash
    set -euo pipefail
    other_backends='^(TestSnapshotMatchesTheFlywayDatabase|TestSnapshotMatchesTheRawFlywayFiles|TestSnapshotRoundTrips|TestAttachmentOversizedPutIsRefusedByTheStore|TestProjectsMemberEventsOnceTheFamilyStreamExists|TestRelayPublishesToJetStreamLikeJava)$'
    suites=()
    for dir in services/*/; do
      service="$(basename "$dir")"
      var="$(tr '[:lower:]-' '[:upper:]_' <<<"$service")_TEST_DATABASE_URL"
      packages="$({ grep -rl --include='*_test.go' "\"$var\"" "$dir" || true; } | xargs -r -n1 dirname | sort -u)"
      [ -n "$packages" ] || continue
      [ -n "${!var:-}" ] || { echo "$var is required" >&2; exit 1; }
      for package in $packages; do suites+=("$service:./${package#"$dir"}"); done
    done
    [ "${#suites[@]}" -gt 0 ] || { echo "no integration suites found" >&2; exit 1; }
    export REQUIRE_INTEGRATION=1
    log="$(mktemp)"
    trap 'rm -f "$log"' EXIT
    for suite in "${suites[@]}"; do
      IFS=: read -r service package <<<"$suite"
      (cd "services/$service" && go test -race -count=1 -v -skip "$other_backends" "$package") | tee "$log"
      passed="$(grep -c -- '--- PASS' "$log" || true)"
      skipped="$(grep -c -- '--- SKIP' "$log" || true)"
      echo "$service $package integration tests: passed=$passed skipped=$skipped"
      [ "$passed" -gt 0 ] && [ "$skipped" -eq 0 ] || {
        echo "$service $package: required integration tests did not run" >&2; exit 1; }
    done

sqlc service:
    cd services/{{service}} && sqlc generate


tools:
    go install github.com/bufbuild/buf/cmd/buf@v{{buf_version}}
    go install github.com/sqlc-dev/sqlc/cmd/sqlc@{{sqlc_version}}
    go install github.com/air-verse/air@latest
    go install -tags 'postgres' github.com/golang-migrate/migrate/v4/cmd/migrate@latest
    go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.15.0
    go install golang.org/x/vuln/cmd/govulncheck@latest

hashpw:
    cd services/auth && go run ./cmd/hashpw


graph:
    node tools/repo-graph/extract.mjs

impact node:
    node tools/repo-graph/extract.mjs --impact {{node}}

graph-check:
    node tools/repo-graph/extract.mjs --check


gate-check:
    node tools/autonomy/gate-check.mjs

gate-check-range range="origin/master..HEAD":
    node tools/autonomy/gate-check.mjs --range {{range}}

backlog *args:
    node tools/backlog/backlog.mjs {{args}}


verify: check-go check-java check-ts i18n-check graph


tg-up:
    docker compose -f docker-compose.yml -f docker-compose.services.yml -f docker-compose.tgemu.yml up -d --build

tg-down:
    docker compose -f docker-compose.yml -f docker-compose.services.yml -f docker-compose.tgemu.yml down

test-telegram-emu:
    cd services/telegram && go test -race -count=1 ./internal/tgemu/

test-telegram:
    cd services/telegram && go test -tags e2e -count=1 -v ./e2e/

test-capture-e2e:
    cd services/capture && go test -tags e2e -count=1 -v ./e2e/

test-android app flow="" lang=env("TEST_LANG", "en"):
    #!/usr/bin/env bash
    set -euo pipefail
    export PATH="$PATH:$HOME/.maestro/bin"
    adb=${ANDROID_HOME:-$HOME/Android/Sdk}/platform-tools/adb
    bash .maestro/device-language.sh "{{lang}}"
    for port in 8081 8082 8083 8084 8085 8086 8087 8088 8089; do "$adb" reverse tcp:$port tcp:$port >/dev/null; done
    email="e2e-$(date +%s)@example.test"
    partner_email="${email%@*}+partner@${email#*@}"
    if [ -z "{{flow}}" ]; then
      maestro ${ANDROID_SERIAL:+--device "$ANDROID_SERIAL"} test -e APP_LANG="{{lang}}" -e TEST_EMAIL="$email" -e TEST_PARTNER_EMAIL="$partner_email" ".maestro/flows/{{app}}/"
    else
      maestro ${ANDROID_SERIAL:+--device "$ANDROID_SERIAL"} test -e APP_LANG="{{lang}}" -e TEST_EMAIL="$email" -e TEST_PARTNER_EMAIL="$partner_email" ".maestro/flows/{{app}}/{{flow}}.yaml"
    fi


test-mobile flow="":
    @just test-mobile-run {{flow}}

test-mobile-smoke:
    @just test-mobile-run smoke-launch

test-mobile-run flow:
    #!/usr/bin/env bash
    set -euo pipefail
    export PATH="$PATH:$HOME/.maestro/bin"
    if [ -z "{{flow}}" ]; then
      maestro test .maestro/flows/
    else
      maestro test ".maestro/flows/recipes/{{flow}}.yaml"
    fi

build-apk env="production":
    #!/usr/bin/env bash
    set -euo pipefail
    export EXPO_PUBLIC_API_ENV="{{env}}"
    cd apps/recipes
    npx expo prebuild --platform android --no-install --clean
    cd android
    JAVA_HOME=${JAVA_HOME:-/usr/lib/jvm/java-17-openjdk} \
    ANDROID_HOME=${ANDROID_HOME:-$HOME/Android} \
    ./gradlew assembleDebug

build-apk-release env="production" app="recipes":
    #!/usr/bin/env bash
    set -euo pipefail
    export EXPO_PUBLIC_API_ENV="{{env}}"
    sdk_dir="${ANDROID_HOME:-$HOME/Android/Sdk}"
    if [ ! -d "$sdk_dir/platform-tools" ]; then
      sdk_dir="${ANDROID_SDK_ROOT:-$HOME/Android}"
    fi
    export ANDROID_HOME="$sdk_dir" ANDROID_SDK_ROOT="$sdk_dir"
    cd "apps/{{app}}"
    npx expo prebuild --platform android --no-install --clean
    cd android
    JAVA_HOME=${JAVA_HOME:-/usr/lib/jvm/java-17-openjdk} \
    ./gradlew assembleRelease -x lintVitalRelease

install-apk-release app="recipes":
    #!/usr/bin/env bash
    set -euo pipefail
    sdk_dir="${ANDROID_HOME:-$HOME/Android/Sdk}"
    if [ ! -d "$sdk_dir/platform-tools" ]; then
      sdk_dir="${ANDROID_SDK_ROOT:-$HOME/Android}"
    fi
    export ANDROID_HOME="$sdk_dir"
    "$ANDROID_HOME/platform-tools/adb" install -r "apps/{{app}}/android/app/build/outputs/apk/release/app-release.apk"

check-ios-widgets app:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "apps/{{app}}"
    npx expo prebuild --platform ios --no-install --clean
    project="$(find ios -maxdepth 2 -name project.pbxproj -print -quit)"
    if [ -z "$project" ] || ! grep -Eq 'WidgetExtension|WidgetKit' "$project"; then
      echo "Widget target missing from $project" >&2
      exit 1
    fi
    if [ "$(uname -s)" != "Darwin" ]; then
      if [ "${CI:-}" = "true" ]; then
        echo "iOS widgets require macOS in CI" >&2
        exit 1
      fi
      echo "Widget target found; skipping iOS compile outside macOS."
      exit 0
    fi
    cd ios
    pod install
    workspace="$(find . -maxdepth 1 -name '*.xcworkspace' -print -quit)"
    scheme="$(basename "$workspace" .xcworkspace)"
    xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Debug -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO build

install-apk:
    #!/usr/bin/env bash
    set -euo pipefail
    export ANDROID_HOME=${ANDROID_HOME:-$HOME/Android}
    "$ANDROID_HOME/platform-tools/adb" install -r apps/recipes/android/app/build/outputs/apk/debug/app-debug.apk


desktop-shells:
    #!/usr/bin/env bash
    set -euo pipefail
    for shell in apps/*/desktop/src-tauri; do
      [ -d "$shell" ] || continue
      app="${shell#apps/}"
      echo "${app%%/*}"
    done

[private]
desktop-shell app:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ ! -d "apps/{{app}}/desktop/src-tauri" ]; then
      echo "no desktop shell for '{{app}}' (apps/{{app}}/desktop/src-tauri); shells: $(just desktop-shells | paste -sd' ')" >&2
      exit 1
    fi

desktop-dev app='notes': (desktop-shell app)
    cd apps/{{app}}/desktop/src-tauri && cargo tauri dev

desktop-build app='notes': (desktop-shell app)
    EXPO_PUBLIC_DESKTOP_SHELL=tauri pnpm --filter @fm/app-{{app}} exec expo export --platform web
    cd apps/{{app}}/desktop/src-tauri && cargo tauri build

check-desktop:
    #!/usr/bin/env bash
    set -euo pipefail
    if ! command -v cargo >/dev/null; then
      if [ "${CI:-}" = "true" ]; then
        echo "cargo not installed, and CI=true: the desktop check must not be skipped in CI" >&2
        exit 1
      fi
      echo "cargo not installed; skipping the desktop shell check." >&2
      echo "Install a Rust toolchain (see apps/notes/desktop/README.md) to run it." >&2
      exit 0
    fi
    for component in fmt clippy; do
      cargo "$component" --version >/dev/null 2>&1 || {
        echo "cargo-$component not installed; run 'rustup component add ${component/fmt/rustfmt}'" >&2
        exit 1; }
    done
    shells=(apps/*/desktop/src-tauri)
    if [ ! -d "${shells[0]}" ]; then
      echo "no desktop shell found under apps/*/desktop/src-tauri" >&2
      exit 1
    fi
    for shell in "${shells[@]}"; do
      echo "== $shell" >&2
      (cd "$shell" && cargo fmt --all --check && cargo clippy --all-targets --all-features -- -D warnings)
    done

perf-smoke:
    python3 tools/perf/perf.py smoke

perf-check name:
    python3 tools/perf/perf.py check {{name}}

perf-record name:
    python3 tools/perf/perf.py record {{name}}

ui-boundary *args:
    node tools/ui-boundary/ui-boundary.mjs {{args}}

i18n-check *args:
    node tools/i18n-check/i18n-check.mjs {{args}}

infra-check:
    bash infra/check.sh

obs-up:
    bash infra/observability/up.sh

obs-smoke:
    bash infra/observability/smoke.sh

obs-down:
    docker compose -f docker-compose.observability.yml down --remove-orphans

theme-presets:
    node packages/theme/src/generate.ts

k8s-secrets-check:
    node --test infra/k8s/secrets/check.test.mjs
    node infra/k8s/secrets/check.mjs
    bash infra/k8s/tools.sh
    bash infra/k8s/secrets/test-roundtrip.sh

k8s-check: k8s-secrets-check
    bash infra/k8s/check.sh

k8s-up:
    bash infra/k8s/local.sh up

k8s-down:
    bash infra/k8s/local.sh down

k8s-smoke:
    node tools/k8s-smoke/smoke.mjs

k8s-backup-drill:
    bash infra/k8s/backup-drill.sh

k8s-deploy-test:
    bash infra/k8s/test-deploy.sh

k8s-monitoring action:
    bash infra/k8s/monitoring.sh {{action}}

storybook-build:
    pnpm --filter @fm/ui build-storybook

ui-test *filter:
    UI_TEST_BROWSERS="${UI_TEST_BROWSERS:-chromium,webkit}" bash packages/ui/visual/container.sh node node_modules/vitest/vitest.mjs run {{filter}}

ui-visual *args: storybook-build
    bash packages/ui/visual/container.sh node node_modules/@playwright/test/cli.js test -c visual/playwright.config.ts {{args}}
    node tools/ui-stories/screenshot-budget.mjs

ui-visual-optimize:
    bash packages/ui/visual/container.sh node ../../tools/ui-stories/optimize-screenshots.mjs

ui-stories-check *args:
    node tools/ui-stories/ui-stories-check.mjs {{args}}

web-guard app="notes" *args:
    node --test tools/web-guard/web-guard.test.mjs
    node tools/web-guard/web-guard.mjs {{app}} {{args}}

test-android-token-expiry lang=env("TEST_LANG", "en"):
    PATH="$PATH:$HOME/.maestro/bin" bash .maestro/token-expiry.sh {{lang}}

notes-parity url run='.*':
    cd services/notes && NOTES_PARITY_URL='{{url}}' GOWORK=off go test -tags parity -count=1 -timeout 30m -run '{{run}}' ./parity/

notes-parity-java run='.*':
    just notes-parity "${NOTES_PARITY_JAVA_URL:-http://localhost:${NOTES_PORT:-8085}}" '{{run}}'

notes-parity-go database_url='' run='.*':
    #!/usr/bin/env bash
    set -euo pipefail
    db='{{database_url}}'
    db="${db:-${NOTES_PARITY_DATABASE_URL:-postgres://${POSTGRES_USER:-admin}:${POSTGRES_PASSWORD:-root}@localhost:${POSTGRES_PORT:-5432}/notes?sslmode=disable}}"
    port="${NOTES_PARITY_GO_PORT:-18085}"
    bare="${NOTES_PARITY_GO_BARE_PORT:-18086}"
    jwks="${NOTES_PARITY_JWKS_URL:-${NOTES_PARITY_AUTH_URL:-http://localhost:${AUTH_PORT:-8081}}/.well-known/jwks.json}"
    work="$(mktemp -d)"
    pids=()
    trap 'kill "${pids[@]}" 2>/dev/null || true; wait "${pids[@]}" 2>/dev/null || true; rm -rf "$work"' EXIT
    cd services/notes
    GOWORK=off go build -o "$work/notes" ./cmd/server
    NOTES_DATABASE_URL="$db" NOTES_JWKS_URL="$jwks" "$work/notes" -migrate >"$work/migrate.log" 2>&1 || { cat "$work/migrate.log" >&2; exit 1; }
    ready() {
      local p="$1" pid="$2" log="$3"
      for _ in $(seq 1 60); do
        curl -fsS "http://localhost:$p/readyz" >/dev/null 2>&1 && return 0
        kill -0 "$pid" 2>/dev/null || { cat "$work/$log" >&2; exit 1; }
        sleep 1
      done
      curl -fsS "http://localhost:$p/readyz" >/dev/null || { cat "$work/$log" >&2; exit 1; }
    }
    NOTES_DATABASE_URL="$db" \
    NOTES_HTTP_PORT="$port" \
    NOTES_GRPC_PORT="${NOTES_PARITY_GO_INTERNAL_PORT:-19085}" \
    NOTES_JWKS_URL="$jwks" \
    NOTES_NATS_URL="${NOTES_PARITY_NATS_URL:-nats://localhost:${NATS_PORT:-4222}}" \
    NOTES_STORAGE_PROVIDER=minio \
    NOTES_STORAGE_ENDPOINT="${NOTES_PARITY_STORAGE_ENDPOINT:-localhost:${MINIO_PORT:-9000}}" \
    NOTES_STORAGE_ACCESS_KEY="${MINIO_ACCESS_KEY:-minioadmin}" \
    NOTES_STORAGE_SECRET_KEY="${MINIO_SECRET_KEY:-minioadmin}" \
    NOTES_STORAGE_BUCKET=notes \
    NOTES_STORAGE_PUBLIC_URL="http://localhost:${MINIO_PORT:-9000}" \
    "$work/notes" >"$work/notes.log" 2>&1 &
    pids+=("$!")
    ready "$port" "$!" notes.log
    NOTES_DATABASE_URL="$db" \
    NOTES_HTTP_PORT="$bare" \
    NOTES_MIGRATE_MODE=verify \
    NOTES_GRPC_PORT="${NOTES_PARITY_GO_BARE_INTERNAL_PORT:-19086}" \
    NOTES_JWKS_URL="$jwks" \
    "$work/notes" >"$work/bare.log" 2>&1 &
    pids+=("$!")
    ready "$bare" "$!" bare.log
    cd ../..
    NOTES_PARITY_REQUIRE_NO_STORAGE=1 NOTES_PARITY_NO_STORAGE_URL="http://localhost:$bare" just notes-parity "http://localhost:$port" '{{run}}' || { tail -50 "$work/notes.log" >&2; exit 1; }

test-android-share lang=env("TEST_LANG", "en") cases="":
    PATH="$PATH:$HOME/.maestro/bin" bash .maestro/share-intent.sh {{lang}} {{cases}}

dup-report *args="--check":
    node tools/dup-report/report.mjs {{args}}

test-android-pair lang=env("TEST_LANG", "en"):
    PATH="$PATH:$HOME/.maestro/bin" bash .maestro/two-person.sh {{lang}}
