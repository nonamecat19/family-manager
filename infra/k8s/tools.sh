#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
dir="${K8S_TOOLS_DIR:-$root/.k8s-tools}"
bin="$dir/bin"
mkdir -p "$bin"

[[ "$(uname -s)-$(uname -m)" == Linux-x86_64 ]] || {
	echo "tools.sh pins Linux amd64 binaries only" >&2
	exit 1
}

fetch() {
	local url="$1" sum="$2" out="$3"
	curl -fsSL --retry 3 -o "$out" "$url"
	printf '%s  %s\n' "$sum" "$out" | sha256sum -c --quiet - || {
		echo "checksum mismatch for $url" >&2
		rm -f -- "$out"
		exit 1
	}
}

install_tool() {
	local name="$1" version="$2" url="$3" sum="$4"
	shift 4
	local stamp="$dir/$name-$version"
	if [[ -e "$stamp" ]]; then
		return 0
	fi
	local work
	work="$(mktemp -d "$dir/download.XXXXXXXX")"
	fetch "$url" "$sum" "$work/asset"
	if (($#)); then
		tar -xzf "$work/asset" -C "$work"
		local member
		for member in "$@"; do
			install -m 0755 "$work/$member" "$bin/${member##*/}"
		done
	else
		install -m 0755 "$work/asset" "$bin/$name"
	fi
	rm -rf -- "$work"
	touch "$stamp"
	printf 'installed %s %s\n' "$name" "$version"
}

install_tool kubectl v1.37.3 \
	https://dl.k8s.io/release/v1.37.3/bin/linux/amd64/kubectl \
	9a1b55af2795b25dd288dbef62387db9b5530087ab918d28c6ad067f2e3cb07c
install_tool k3d v5.9.0 \
	https://github.com/k3d-io/k3d/releases/download/v5.9.0/k3d-linux-amd64 \
	06d8f25bc3a971c4eb29e0ff08429b180402db0f4dec838c9eac427e296800a0
install_tool kubeconform v0.8.0 \
	https://github.com/yannh/kubeconform/releases/download/v0.8.0/kubeconform-linux-amd64.tar.gz \
	9bc2bffbf71f261128533edaf912153948b7ff238f9a531ae6d34466ec287883 kubeconform
install_tool sops v3.13.3 \
	https://github.com/getsops/sops/releases/download/v3.13.3/sops-v3.13.3.linux.amd64 \
	e5bec3346a873ae91d871550f3e698c1aad962aff462a080e40f25fde17fef6b
install_tool age v1.4.0 \
	https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz \
	63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd age/age age/age-keygen
