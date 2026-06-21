#!/usr/bin/env bash

set -euo pipefail


if [[ -t 1 ]] && command -v tput >/dev/null 2>&1 && [[ "$(tput colors 2>/dev/null || echo 0)" -ge 8 ]]; then
  BOLD=$(tput bold); DIM=$(tput dim); RESET=$(tput sgr0)
  BLUE=$(tput setaf 4); GREEN=$(tput setaf 2); YELLOW=$(tput setaf 3)
else
  BOLD=""; DIM=""; RESET=""; BLUE=""; GREEN=""; YELLOW=""
fi

TOTAL_STAGES=0

_STAGE_INDEX=0
ENV_FILE="${ENV_FILE:-.env}"
WRITTEN_ENV=()
WRITTEN_SECRET=()
SKIPPED=()

_clear() {
  [[ -t 1 ]] || return 0
  if command -v tput >/dev/null 2>&1; then tput clear; else printf '\033[2J\033[3J\033[H'; fi
}

banner() {
  _clear
  printf '\n%s%s  %s%s\n' "$BOLD" "$BLUE" "$1" "$RESET"
  printf '%s  %s stages%s\n\n' "$DIM" "$TOTAL_STAGES" "$RESET"
  printf '%s  You drive the browser; this wizard tells you exactly what to do and\n' "$DIM"
  printf '  captures the values you copy back. Stop any time with Ctrl-C and re-run\n'
  printf '  later, since it remembers values already saved.%s\n' "$RESET"
  pause "Ready to start?"
}

stage() {
  _clear
  _STAGE_INDEX=$((_STAGE_INDEX + 1))
  printf '\n%s%s▸ Stage %s/%s · %s%s\n' \
    "$BOLD" "$BLUE" "$_STAGE_INDEX" "$TOTAL_STAGES" "$1" "$RESET"
}

say()  { printf '  %s\n' "$1"; }
step() { printf '  %s•%s %s\n' "$BLUE" "$RESET" "$1"; }
note() { printf '  %s%s%s\n' "$DIM" "$1" "$RESET"; }
warn() { printf '  %s⚠ %s%s\n' "$YELLOW" "$1" "$RESET"; }

open_url() {
  local url="$1"
  printf '  %s↗ opening%s %s\n' "$GREEN" "$RESET" "$url"
  { if   command -v wslview     >/dev/null 2>&1; then wslview "$url"
    elif command -v explorer.exe >/dev/null 2>&1; then explorer.exe "$url"
    elif command -v xdg-open    >/dev/null 2>&1; then xdg-open "$url"
    elif command -v open        >/dev/null 2>&1; then open "$url"
    else warn "couldn't open a browser; visit it manually: $url"; fi
  } >/dev/null 2>&1 || warn "couldn't open a browser, so visit it manually: $url"
}

pause() {
  printf '  %s%s%s ' "$DIM" "${1:-Press Enter to continue}" "$RESET"
  read -r _ || true
}

confirm() {
  local reply=""
  printf '  %s? %s [y/N] ' "$YELLOW" "$1"
  read -r reply || true
  [[ "$reply" =~ ^[Yy] ]]
}

_existing() {
  [[ -f "$ENV_FILE" ]] || return 1
  local line; line=$(grep -E "^${1}=" "$ENV_FILE" | tail -n1) || return 1
  printf '%s' "${line#*=}"
}

ask() {
  local key="$1" prompt="$2" current input
  current=$(_existing "$key" || true)
  if [[ -n "$current" ]]; then
    printf '  %s%s%s %s[Enter keeps current]%s ' "$BOLD" "$prompt" "$RESET" "$DIM" "$RESET"
  else
    printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  fi
  read -r input || true
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

ask_secret() {
  local key="$1" prompt="$2" current input
  current=$(_existing "$key" || true)
  if [[ -n "$current" ]]; then
    printf '  %s%s%s %s[Enter keeps current]%s ' "$BOLD" "$prompt" "$RESET" "$DIM" "$RESET"
  else
    printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  fi
  read -rs input || true
  printf '\n'
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

write_env() {
  local key="$1" value="$2" tmp
  touch "$ENV_FILE"
  tmp=$(mktemp)
  grep -vE "^${key}=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  mv "$tmp" "$ENV_FILE"
  WRITTEN_ENV+=("$key")
  printf '  %s✓ wrote%s %s → %s\n' "$GREEN" "$RESET" "$key" "$ENV_FILE"
}

set_secret() {
  local name="$1" value="$2"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if printf '%s' "$value" | gh secret set "$name" >/dev/null 2>&1; then
      WRITTEN_SECRET+=("$name")
      printf '  %s✓ set%s GitHub secret %s\n' "$GREEN" "$RESET" "$name"
      return
    fi
  fi
  SKIPPED+=("GitHub secret $name (set it manually: gh secret set $name)")
  warn "skipped GitHub secret $name: gh not ready; set it later"
}

set_var() {
  local name="$1" value="$2"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if gh variable set "$name" --body "$value" >/dev/null 2>&1; then
      printf '  %s✓ set%s GitHub variable %s\n' "$GREEN" "$RESET" "$name"
      return
    fi
  fi
  SKIPPED+=("GitHub variable $name")
  warn "skipped GitHub variable $name, gh not ready; set it later"
}

finish() {
  _clear
  printf '\n%s%s  ✓ Setup complete%s\n' "$BOLD" "$GREEN" "$RESET"
  (( ${#WRITTEN_ENV[@]} ))    && note "wrote ${#WRITTEN_ENV[@]} value(s) to $ENV_FILE: ${WRITTEN_ENV[*]}"
  (( ${#WRITTEN_SECRET[@]} )) && note "set ${#WRITTEN_SECRET[@]} GitHub secret(s): ${WRITTEN_SECRET[*]}"
  if (( ${#SKIPPED[@]} )); then
    printf '\n'; warn "still to do by hand:"
    for s in "${SKIPPED[@]}"; do note "  - $s"; done
  fi
  printf '\n'
}

TOTAL_STAGES=15

umask 077

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/family-manager"
[[ "$ENV_FILE" == ".env" ]] && ENV_FILE="$STATE_DIR/k3s-wizard.env"
SECRET_DIR="${FM_SECRET_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/family-manager}"
DRY_RUN="${DRY_RUN:-0}"
FROM_STAGE=1

usage() {
  printf 'usage: %s [--dry-run] [--from <stage>]\n\n' "$(basename "$0")"
  printf '  0010/k17: provision single-node k3s for production.\n'
  printf '  0010/k19: cut production over from Compose (docs/runbooks/k8s-cutover.md).\n\n'
  printf '  --dry-run       show every command, run none of them\n'
  printf '  --from <n>      start at stage n (1-8 provision, 9-15 cutover)\n'
  printf '  ENV_FILE=<path> where the non-secret answers are kept (default %s)\n' "$STATE_DIR/k3s-wizard.env"
  printf '  FM_WIZARD_NO_BROWSER=1  print URLs instead of opening them\n'
}

while (( $# )); do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --from) FROM_STAGE="${2:?--from needs a stage number}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'unknown argument: %s\n\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done
if [[ ! "$FROM_STAGE" =~ ^[0-9]+$ ]] || (( FROM_STAGE < 1 || FROM_STAGE > TOTAL_STAGES )); then
  printf -- '--from must be 1-%s\n' "$TOTAL_STAGES" >&2
  exit 2
fi

visit() {
  if [[ "${FM_WIZARD_NO_BROWSER:-0}" == 1 ]]; then
    printf '  %s↗ visit%s %s\n' "$GREEN" "$RESET" "$1"
  else
    open_url "$1"
  fi
}

put_env() {
  local key="$1" value="$2" tmp
  if (( DRY_RUN )); then
    printf '  %s[dry-run]%s would record %s=%s in %s\n' "$YELLOW" "$RESET" "$key" "$value" "$ENV_FILE"
    return 0
  fi
  mkdir -p "$(dirname "$ENV_FILE")"
  touch "$ENV_FILE"
  tmp=$(mktemp)
  FM_KEY="$key" FM_VALUE="$value" awk '
    BEGIN { k = ENVIRON["FM_KEY"]; v = ENVIRON["FM_VALUE"]; p = k "=" }
    substr($0, 1, length(p)) == p { if (!done) { print p v; done = 1 } next }
    { print }
    END { if (!done) print p v }
  ' "$ENV_FILE" > "$tmp"
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
  chmod 600 "$ENV_FILE"
  WRITTEN_ENV+=("$key")
}

remember() {
  local key="$1" prompt="$2" default="${3:-}"
  ask "$key" "$prompt"
  [[ -z "${!key}" && -n "$default" ]] && printf -v "$key" '%s' "$default"
  put_env "$key" "${!key}"
}

load() {
  local key="$1" default="${2:-}" v
  v=$(_existing "$key" || true)
  printf -v "$key" '%s' "${v:-$default}"
}

show() { printf '    %s$ %s%s\n' "$DIM" "$1" "$RESET"; }

ssh_target() { printf '%s@%s' "$1" "$2"; }

on_host() {
  local target="$1" script="$2" what="$3" wrapped
  say ""
  say "On ${target}:"
  while IFS= read -r line; do show "$line"; done <<< "$script"
  if (( DRY_RUN )); then
    note "[dry-run] not run."
    return 0
  fi
  if ! confirm "Run this on ${target} now?"; then
    SKIPPED+=("$what (on ${target})")
    return 0
  fi
  wrapped="bash -euo pipefail -c $(printf '%q' "$script")"
  [[ "${target%%@*}" == root ]] || wrapped="sudo $wrapped"
  ssh -t "$target" "$wrapped" || { warn "failed: $what"; SKIPPED+=("$what (failed)"); }
}

here() {
  local script="$1" what="$2" where="${3:-this workstation}"
  say ""
  say "On ${where}:"
  while IFS= read -r line; do show "$line"; done <<< "$script"
  if (( DRY_RUN )); then
    note "[dry-run] not run."
    return 0
  fi
  if ! confirm "Run this now?"; then
    SKIPPED+=("$what")
    return 0
  fi
  (cd "$REPO_ROOT" && bash -euo pipefail -c "$script") || { warn "failed: $what"; SKIPPED+=("$what (failed)"); }
}

skip_to() {
  while (( _STAGE_INDEX + 1 < FROM_STAGE )); do _STAGE_INDEX=$((_STAGE_INDEX + 1)); done
}

load K3S_HOST
load K3S_SSH_USER root
load K3S_ADMIN_CIDR
load K3S_VERSION "v1.37.3+k3s1"
load COMPOSE_HOST 79.108.160.103
load RELEASE_SHA
KUBECONFIG_FILE="${HOME}/.kube/fm-prod.yaml"
RELEASE_DIR="${FM_RELEASE_DIR:-$HOME/fm-release}"
AGE_IDENTITY="${SECRET_DIR}/age/fm-prod.txt"
KC="KUBECONFIG=${KUBECONFIG_FILE} .k8s-tools/bin/kubectl --context fm-prod"

banner "Production Kubernetes: provision k3s (k17) and cut over from Compose (k19)"
(( DRY_RUN )) && warn "DRY RUN: every command is shown, none is run."
say "Every command is shown before it runs and nothing remote runs without a"
say "yes from you. Answers that are not secret are kept in ${ENV_FILE}."
say "Re-run with --from <stage> to resume. Read docs/runbooks/k8s-cutover.md first."
pause

if (( FROM_STAGE <= 1 )); then
stage "k17 · Order the server"
say "ADR 0020: one node, 4 vCPU and 8 GiB RAM (2 vCPU is the floor), SSD disk of"
say "80 GB or more, Ubuntu 24.04 LTS, a public IPv4 on the node's own interface"
say "(no 1:1 NAT: the cutover runbook needs real client addresses), SSH key login."
step "Order it in your provider's console and add your SSH public key."
step "Note its public IPv4 and your own public IP (for the API and SSH allow-list)."
remember K3S_HOST "Server public IPv4:"
remember K3S_SSH_USER "SSH user [root]:" root
remember K3S_ADMIN_CIDR "Your admin source address as CIDR (e.g. 203.0.113.7/32):"
[[ "$K3S_ADMIN_CIDR" =~ ^[0-9.]+/[0-9]+$ ]] || warn "expected an IPv4 CIDR like 203.0.113.7/32."
here "ssh -o BatchMode=yes -o ConnectTimeout=10 $(ssh_target "$K3S_SSH_USER" "$K3S_HOST") 'uname -a; nproc; free -g; df -h /'" \
  "k17: confirm SSH access and the server size" "the new server (read-only)"
pause
fi

skip_to
if (( FROM_STAGE <= 2 )); then
stage "k17 · Harden the host and set the firewall"
say "Only 22 (from your address), 80 and 443 are open. The API port 6443 stays"
say "closed to the internet: you reach it through an SSH tunnel (stage 4)."
say "The pod and service ranges of k3s are allowed so in-cluster traffic works."
warn "Keep this SSH session open until you have logged in again in a second one."
on_host "$(ssh_target "$K3S_SSH_USER" "$K3S_HOST")" "apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade
DEBIAN_FRONTEND=noninteractive apt-get -y install ufw unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades
printf 'PasswordAuthentication no\\nKbdInteractiveAuthentication no\\n' > /etc/ssh/sshd_config.d/00-family-manager.conf
sshd -t && systemctl reload ssh
ufw default deny incoming
ufw default allow outgoing
ufw allow from ${K3S_ADMIN_CIDR:-<admin-cidr>} to any port 22 proto tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow from 10.42.0.0/16 to any
ufw allow from 10.43.0.0/16 to any
ufw --force enable
ufw status verbose" "k17: harden host and firewall"
pause
fi

skip_to
if (( FROM_STAGE <= 3 )); then
stage "k17 · Install k3s with encrypted secrets and scheduled snapshots"
say "Pinned to ${K3S_VERSION}, the version the local k3d cluster runs."
note "secrets-encryption: Secrets are encrypted at rest in the datastore."
note "cluster-init: embedded etcd, so k3s can take and restore snapshots."
note "traefik and metrics-server are off, as locally: Caddy is the ingress."
note "The built-in service load balancer and network policies stay on."
remember K3S_VERSION "k3s version [${K3S_VERSION}]:" "$K3S_VERSION"
on_host "$(ssh_target "$K3S_SSH_USER" "$K3S_HOST")" "mkdir -p /etc/rancher/k3s
cat > /etc/rancher/k3s/config.yaml <<'YAML'
node-name: fm-prod
write-kubeconfig-mode: \"0600\"
secrets-encryption: true
cluster-init: true
disable:
  - traefik
  - metrics-server
tls-san:
  - 127.0.0.1
etcd-snapshot-schedule-cron: \"0 */6 * * *\"
etcd-snapshot-retention: 28
YAML
curl -sfL https://get.k3s.io | INSTALL_K3S_VERSION='${K3S_VERSION}' sh -s - server
k3s kubectl wait --for=condition=Ready node/fm-prod --timeout=180s
k3s secrets-encrypt status" "k17: install k3s"
pause
fi

skip_to
if (( FROM_STAGE <= 4 )); then
stage "k17 · Private API access from this workstation"
say "The admin kubeconfig is copied to ${KUBECONFIG_FILE} (mode 600, never shown),"
say "renamed to context fm-prod, and pointed at 127.0.0.1:6443, reached through an"
say "SSH tunnel. Nothing on the internet can reach the API."
here "bash infra/k8s/tools.sh
mkdir -p ~/.kube
(umask 077; ssh $(ssh_target "$K3S_SSH_USER" "$K3S_HOST") 'sudo cat /etc/rancher/k3s/k3s.yaml' \\
  | sed -E 's/(name|cluster|user|current-context): default\$/\\1: fm-prod/' > ${KUBECONFIG_FILE})" \
  "k17: fetch the admin kubeconfig"
say ""
say "Open the tunnel whenever you work on the cluster (it stays in the background):"
show "ssh -fN -L 6443:127.0.0.1:6443 $(ssh_target "$K3S_SSH_USER" "$K3S_HOST")"
here "ssh -fN -o ExitOnForwardFailure=yes -L 6443:127.0.0.1:6443 $(ssh_target "$K3S_SSH_USER" "$K3S_HOST")
${KC} get nodes -o wide" "k17: open the tunnel and check kubectl --context fm-prod get nodes" "this workstation and the cluster"
here "! timeout 5 bash -c '</dev/tcp/${K3S_HOST:-<host>}/6443' 2>/dev/null && echo 'port 6443 is closed from outside: good'" \
  "k17: confirm 6443 is closed to the internet" "this workstation (one TCP probe)"
note "Tip: export KUBECONFIG=${KUBECONFIG_FILE}:\$HOME/.kube/config to keep other contexts."
pause
fi

skip_to
if (( FROM_STAGE <= 5 )); then
stage "k17 · Production age key for cluster secrets"
say "SOPS encrypts infra/k8s/secrets/prod.enc.yaml to this key's public recipient"
say "(ADR 0020). It is separate from the backup age identity. The identity file"
say "stays off both servers and out of the repository."
here "mkdir -p $(dirname "$AGE_IDENTITY")
test -s ${AGE_IDENTITY} || .k8s-tools/bin/age-keygen -o ${AGE_IDENTITY}
.k8s-tools/bin/age-keygen -y ${AGE_IDENTITY}" "k17: create the production age key"
say ""
say "Put the printed age1... recipient (it is public) into .sops.yaml in place of"
say "age1REPLACE_WITH_THE_CLUSTER_RECIPIENT, then commit that change:"
here "recipient=\$(.k8s-tools/bin/age-keygen -y ${AGE_IDENTITY})
sed -i \"s/age1REPLACE_WITH_THE_CLUSTER_RECIPIENT/\$recipient/\" .sops.yaml
git diff -- .sops.yaml" "k17: write the recipient into .sops.yaml"
warn "Back up ${AGE_IDENTITY} now: password manager plus one offline copy."
warn "Without it nobody can decrypt or change the production secrets."
pause
fi

skip_to
if (( FROM_STAGE <= 6 )); then
stage "k17 · Fill, encrypt and apply the production secrets"
say "Fill a copy of the template outside the repository. Copy these from the"
say "Compose server unchanged, or users are signed out and data becomes unreadable:"
note "  secrets/auth-signing-key.pem, secrets/capture-seal-key, secrets/telegram-token-key,"
note "  TASKS_TOKEN_KEY, and POSTGRES_USER. BACKUP_OFFSITE must be set; the backup job"
note "  refuses to run without an off-site copy. BACKUP_ENCRYPTION_KEY is the public"
note "  recipient of the existing backup identity, so old archives stay restorable."
note "Also set ACME_EMAIL in infra/k8s/overlays/prod/apps/kustomization.yaml."
here "work=\$(mktemp -d)
cp infra/k8s/secrets/prod.template.yaml \"\$work/prod.yaml\"
\${EDITOR:-vi} \"\$work/prod.yaml\"
SOPS_AGE_KEY_FILE=${AGE_IDENTITY} .k8s-tools/bin/sops --encrypt --filename-override infra/k8s/secrets/prod.enc.yaml \"\$work/prod.yaml\" > infra/k8s/secrets/prod.enc.yaml
shred -u \"\$work/prod.yaml\" 2>/dev/null || rm -f \"\$work/prod.yaml\"
rmdir \"\$work\"
just k8s-secrets-check" "k17: encrypt infra/k8s/secrets/prod.enc.yaml"
here "${KC} create namespace family-manager --dry-run=client -o yaml | ${KC} apply -f -
${KC} apply -k infra/k8s/overlays/prod/cluster
SOPS_AGE_KEY_FILE=${AGE_IDENTITY} KUBECONFIG=${KUBECONFIG_FILE} KUBECTL='.k8s-tools/bin/kubectl --context fm-prod' bash infra/k8s/secrets/apply.sh infra/k8s/secrets/prod.enc.yaml family-manager
${KC} -n family-manager get secrets" "k17: namespace, storage class, RBAC and secrets" "the cluster (through the tunnel)"
pause
fi

skip_to
if (( FROM_STAGE <= 7 )); then
stage "k17 · Cluster-state backup and upgrade plan"
say "etcd snapshots run every 6 hours on the node (28 kept). To restore one you"
say "also need the server token, so it is copied off the box now."
on_host "$(ssh_target "$K3S_SSH_USER" "$K3S_HOST")" "k3s etcd-snapshot save --name wizard-check
k3s etcd-snapshot ls" "k17: take and list a cluster snapshot"
here "mkdir -p ${SECRET_DIR}
(umask 077; ssh $(ssh_target "$K3S_SSH_USER" "$K3S_HOST") 'sudo cat /var/lib/rancher/k3s/server/token' > ${SECRET_DIR}/fm-prod-k3s-token)" \
  "k17: copy the k3s server token off the box"
warn "Move ${SECRET_DIR}/fm-prod-k3s-token into the password manager, then delete it."
say ""
say "Off-site: snapshots live on the node's disk. Copy them off with k3s's"
say "etcd-s3 options in /etc/rancher/k3s/config.yaml (a bucket and a token of"
say "their own), or pull /var/lib/rancher/k3s/server/db/snapshots/ nightly."
say "Application data is covered separately by the backup CronJob."
say ""
say "Upgrade plan:"
note "  1. take a snapshot: k3s etcd-snapshot save --name pre-upgrade"
note "  2. one minor version at a time: re-run the installer with INSTALL_K3S_VERSION"
note "  3. kubectl --context fm-prod get nodes; just k8s-smoke against the hosts"
note "  4. bump K3S_IMAGE in infra/k8s/local.sh to the same version"
SKIPPED+=("k17: choose the off-site target for etcd snapshots")
pause
fi

skip_to
if (( FROM_STAGE <= 8 )); then
stage "k17 · GitHub environment for later releases"
say "Releases after the cutover run through .github/workflows/deploy-k8s.yml, which"
say "needs the production-k8s environment with required reviewers, the secret"
say "K8S_DEPLOY_KUBECONFIG (a token for the deployer service account) and the"
say "variable K8S_CONTEXT."
warn "The API is private, so a GitHub-hosted runner cannot reach it as is. Decide"
warn "how (a VPN on the runner, or a self-hosted runner) before relying on it."
warn "Until then, release from this workstation with infra/k8s/deploy.sh."
here "gh api -X PUT 'repos/{owner}/{repo}/environments/production-k8s' -F 'reviewers[][type]=User' -F \"reviewers[][id]=\$(gh api user --jq .id)\" >/dev/null
gh api 'repos/{owner}/{repo}/environments/production-k8s' --jq '.protection_rules[].type'" \
  "k17: create the production-k8s environment" "GitHub"
pause
fi

skip_to
if (( FROM_STAGE <= 9 )); then
stage "k19 · Before the day"
say "From docs/runbooks/k8s-cutover.md, 'Before the day'. Confirm each:"
step "Rehearsed: just k8s-up, just k8s-smoke, just k8s-backup-drill, just k8s-deploy-test."
step "Rehearsed the restore with a real production archive; the summed time is the"
step "  downtime you announce."
step "DNS TTL of all eight hosts lowered to 60 s at least one old TTL ago."
step "Every service, capture included, has an image for the release commit."
remember RELEASE_SHA "Release commit (full 40-char SHA, already built and published):"
[[ "$RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]] || warn "not a full commit SHA; deploy.sh will refuse it."
remember COMPOSE_HOST "Current Compose server [${COMPOSE_HOST}]:" "$COMPOSE_HOST"
confirm "All of the above done?" || SKIPPED+=("k19: finish 'Before the day' first")
pause
fi

skip_to
if (( FROM_STAGE <= 10 )); then
stage "k19 · Disable the automatic Compose deploy"
say "First, so no deploy restarts the writers you are about to stop. Setting"
say "PRODUCTION_PLATFORM=kubernetes makes deploy.yml skip its deploy job and"
say "lets deploy-k8s.yml run. Then cancel any deploy run already admitted."
here "gh variable set PRODUCTION_PLATFORM --body kubernetes
gh run list --workflow deploy.yml --status in_progress
gh run list --workflow deploy.yml --status queued" "k19: set PRODUCTION_PLATFORM=kubernetes" "GitHub"
note "Cancel any listed run with: gh run cancel <run id>"
pause
fi

skip_to
if (( FROM_STAGE <= 11 )); then
stage "k19 · Stop writers, drain, final dump (on the Compose server)"
say "Write down the clock time now: downtime starts here."
on_host "root@${COMPOSE_HOST}" "cd /opt/family-manager
docker compose -f docker-compose.prod.yml stop caddy auth family finance recipes notes notifications tasks capture telegram
docker compose -f docker-compose.prod.yml rm -f telegram
docker compose -f docker-compose.prod.yml start family finance recipes notes notifications tasks capture" \
  "k19: stop writers and the telegram poller, restart publishers to drain"
say ""
say "Repeat this until every count is 0 and no JetStream consumer has pending messages:"
on_host "root@${COMPOSE_HOST}" "cd /opt/family-manager
for db in family:family_event_outbox finance:finance_event_outbox recipes:recipe_event_outbox notes:note_event_outbox; do
  docker compose -f docker-compose.prod.yml exec -T postgres sh -c \"psql -U \\\"\\\$POSTGRES_USER\\\" -d \${db%%:*} -tAc 'SELECT count(*) FROM \${db##*:} WHERE published_at IS NULL'\"
done
docker compose -f docker-compose.prod.yml exec -T nats wget -qO- 'http://127.0.0.1:8222/jsz?consumers=true' | grep -E '\"num_(pending|ack_pending)\"' | sort | uniq -c" \
  "k19: check the outboxes are drained"
on_host "root@${COMPOSE_HOST}" "cd /opt/family-manager
docker compose -f docker-compose.prod.yml stop family finance recipes notes notifications tasks capture
systemctl start family-manager-backup.service
ls -lt /opt/family-manager/backups/archives | head -3" "k19: stop services and take the final dump"
warn "Note the archive name. Keep it: it is the way back."
pause
fi

skip_to
if (( FROM_STAGE <= 12 )); then
stage "k19 · Data layer, restore, row check"
say "The release is checked out in its own worktree, ${RELEASE_DIR}, so this"
say "checkout is not touched."
here "test -d ${RELEASE_DIR} || git worktree add --detach ${RELEASE_DIR} ${RELEASE_SHA:-<release sha>}
cd ${RELEASE_DIR}
git checkout --detach ${RELEASE_SHA:-<release sha>}
bash infra/k8s/tools.sh
export KUBECONFIG=${KUBECONFIG_FILE} KUBE_CONTEXT=fm-prod
source infra/k8s/lib.sh
k8s_apply_data prod ${RELEASE_SHA:-<release sha>}" "k19: apply the data layer only" "the cluster"
say ""
say "Restore (runbook step 6, by hand): copy the final archive into the backups"
say "volume under archives/, then run restore.sh <database> for each of the nine"
say "databases from a pod on the backup image with PG_ACCESS=direct, PGHOST=postgres,"
say "label app.kubernetes.io/component=backup and the backup age identity mounted"
say "from a temporary Secret. infra/k8s/backup-drill.sh has a working pod spec."
say "Delete the temporary Secret afterwards."
say ""
say "Then compare SELECT count(*) for every table, server against cluster."
warn "Any difference stops the cutover. Going back is still free: see stage 15."
confirm "Restore done and every row count matches?" || SKIPPED+=("k19: restore and row check")
pause
fi

skip_to
if (( FROM_STAGE <= 13 )); then
stage "k19 · Switch DNS, then deploy with infra/k8s/deploy.sh"
say "Caddy can only get certificates once the names resolve to the cluster, and"
say "deploy.sh's smoke test calls https://<host>/readyz, so DNS goes first."
step "Point all eight A records (auth, family, finance, recipes, notes,"
step "  notifications, tasks, capture .nonamecat.pp.ua) at ${K3S_HOST:-<new server>}."
here "for h in auth family finance recipes notes notifications tasks capture; do getent ahostsv4 \$h.nonamecat.pp.ua | head -1; done" \
  "k19: check DNS" "this workstation"
warn "Point of no return: the first write the cluster accepts. After that, going"
warn "back needs a reverse dump (runbook, 'Going back')."
here "cd ${RELEASE_DIR}
export KUBECONFIG=${KUBECONFIG_FILE} KUBE_CONTEXT=fm-prod K8S_SMOKE_TIMEOUT=900
bash infra/k8s/tools.sh
bash infra/k8s/deploy.sh ${RELEASE_SHA:-<release sha>}" "k19: deploy the release" "the cluster"
pause
fi

skip_to
if (( FROM_STAGE <= 14 )); then
stage "k19 · Verify"
here "for h in auth family finance recipes notes notifications tasks capture; do
  printf '%s ' \$h; curl -fsS -o /dev/null -w '%{http_code}\\n' --max-time 10 https://\$h.nonamecat.pp.ua/healthz || echo FAIL
done
${KC} -n family-manager get pods -l app.kubernetes.io/name=telegram" "k19: healthz on every host" "the public hosts and the cluster"
step "Sign in with an existing session, open a capture, send each bot a message."
step "Check that auth logs your real address, not a cluster-internal one."
step "Write down the clock time: the difference from stage 11 is the downtime."
pause
fi

skip_to
if (( FROM_STAGE <= 15 )); then
stage "k19 · Keep the old server stopped for two weeks"
say "Leave the Compose server stopped but intact, with its final archive, for two"
say "weeks, and until the cluster has produced and drilled off-site backups of its"
say "own. Then decide about Compose (ADR 0020 retires it only after 30 days)."
on_host "root@${COMPOSE_HOST}" "cd /opt/family-manager
docker compose -f docker-compose.prod.yml stop
systemctl disable --now family-manager-backup.timer || true
docker compose -f docker-compose.prod.yml ps" "k19: keep the Compose server stopped"
keep_until=$(date -d '+14 days' +%F 2>/dev/null || date -v+14d +%F)
put_env COMPOSE_KEEP_UNTIL "$keep_until"
note "Recorded COMPOSE_KEEP_UNTIL=${keep_until}. Put it in your calendar."
note "Going back before then: runbook 'Going back' (scale the cluster to 0, point"
note "DNS back, remove PRODUCTION_PLATFORM, docker compose up -d)."
SKIPPED+=("k19: raise the DNS TTL again; on ${keep_until} decide about the Compose server")
pause
fi

finish
(( DRY_RUN )) && note "dry run: nothing was run; answers were not recorded."
exit 0
