#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
bin="$root/.k8s-tools/bin"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

fail() { printf 'test-roundtrip: %s\n' "$*" >&2; exit 1; }

"$bin/age-keygen" -o "$work/identity" 2>/dev/null
recipient="$("$bin/age-keygen" -y "$work/identity")"
sed "s/age1REPLACE_WITH_THE_CLUSTER_RECIPIENT/$recipient/" "$root/.sops.yaml" >"$work/sops.yaml"
mkdir -p "$work/infra/k8s/secrets"
marker="roundtrip-marker-$$"
sed "s/CHANGE_ME_auth_database_url/$marker/" "$here/prod.template.yaml" >"$work/plain"
"$bin/sops" --config "$work/sops.yaml" --encrypt --filename-override infra/k8s/secrets/test.enc.yaml \
	--input-type yaml --output-type yaml "$work/plain" >"$work/infra/k8s/secrets/test.enc.yaml"
encrypted="$work/infra/k8s/secrets/test.enc.yaml"

grep -q "$marker" "$encrypted" && fail "a value survived encryption"
node --input-type=module -e '
import fs from "node:fs";
const { findings } = await import(process.argv[1]);
const problems = findings("x.enc.yaml", fs.readFileSync(process.argv[2], "utf8"));
if (problems.length) { console.error(problems); process.exit(1); }
' "$here/check.mjs" "$encrypted" || fail "the checker rejects a file SOPS encrypted"

printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$*" >"%s/args"\ncat >"%s/applied"\n' "$work" "$work" >"$work/kubectl"
chmod 0755 "$work/kubectl"
SOPS_AGE_KEY_FILE="$work/identity" SOPS="$bin/sops" KUBECTL="$work/kubectl" \
	bash "$here/apply.sh" "$encrypted" family-manager || fail "apply.sh failed"
grep -q "$marker" "$work/applied" || fail "apply.sh did not pipe the decrypted file to kubectl"
grep -q -- '--server-side' "$work/args" || fail "a client-side apply would keep the values in an annotation"

if SOPS_AGE_KEY_FILE=/dev/null SOPS="$bin/sops" KUBECTL="$work/kubectl" \
	bash "$here/apply.sh" "$encrypted" family-manager >/dev/null 2>&1; then
	fail "apply.sh succeeded without the identity"
fi
printf 'test-roundtrip: ok\n'
