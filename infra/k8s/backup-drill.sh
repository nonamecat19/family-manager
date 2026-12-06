#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/lib.sh"

CLUSTER="${K8S_CLUSTER:-fm-local}"
k3d="$K8S_ROOT/.k8s-tools/bin/k3d"
export KUBE_CONTEXT="k3d-$CLUSTER"
WRITERS=(auth capture family finance notes notifications recipes tasks telegram)

bash "$here/tools.sh" >/dev/null
"$k3d" cluster list --no-headers 2>/dev/null | awk '{print $1}' | grep -qx "$CLUSTER" || bash "$here/local.sh" up
export KUBECONFIG="$K8S_ROOT/.k8s-tools/kubeconfig-$CLUSTER"
bash "$here/local.sh" backup-key
identity="$K8S_ROOT/.k8s-tools/age-$CLUSTER.txt"

stamp="$(date -u +%Y%m%d%H%M%S)"
dump="backup-drill-$stamp"
restore="restore-drill-$stamp"

cleanup() {
	local status=$? writer
	kn delete job "$dump" "$restore" --ignore-not-found --wait=false >/dev/null 2>&1 || true
	kn delete secret restore-drill-identity --ignore-not-found >/dev/null 2>&1 || true
	for writer in "${WRITERS[@]}"; do
		kn scale "deployment/$writer" --replicas=1 >/dev/null 2>&1 || status=1
	done
	k8s_wait_apps >/dev/null || status=1
	exit "$status"
}
trap cleanup EXIT

started=$SECONDS
k8s_log "stopping the writers so row counts cannot move"
for writer in "${WRITERS[@]}"; do
	kn scale "deployment/$writer" --replicas=0 >/dev/null
done
for writer in "${WRITERS[@]}"; do
	kn wait --for=delete pod -l "app.kubernetes.io/name=$writer,app.kubernetes.io/component=service" --timeout=180s >/dev/null
done

k8s_log "taking a backup with the CronJob's own template"
kn create job "$dump" --from=cronjob/backup >/dev/null
k8s_wait_jobs --field-selector "metadata.name=$dump" || { kn logs "job/$dump" >&2; exit 1; }
kn logs "job/$dump"

image="$(kn get cronjob backup -o jsonpath='{.spec.jobTemplate.spec.template.spec.containers[0].image}')"
kn create secret generic restore-drill-identity --from-file=identity.txt="$identity" >/dev/null

k8s_log "restoring every database into a scratch database and comparing row counts"
kn apply -f - >/dev/null <<EOF
apiVersion: batch/v1
kind: Job
metadata:
  name: $restore
  labels:
    app.kubernetes.io/component: backup
spec:
  backoffLimit: 0
  activeDeadlineSeconds: 900
  template:
    metadata:
      labels:
        app.kubernetes.io/component: backup
    spec:
      automountServiceAccountToken: false
      enableServiceLinks: false
      restartPolicy: Never
      securityContext:
        runAsNonRoot: true
        runAsUser: 70
        runAsGroup: 70
        fsGroup: 70
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: restore
          image: $image
          command:
            - bash
            - -c
            - |
              set -euo pipefail
              export PGPASSWORD="\$POSTGRES_PASSWORD"
              until pg_isready -q; do sleep 2; done
              databases="\$(psql -U "\$POSTGRES_USER" -d postgres -tAc "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' ORDER BY datname")"
              [[ -n "\$databases" ]]
              for db in \$databases; do
                /usr/local/bin/restore.sh --drill "\$db"
              done
              echo "restored: \$(wc -w <<<"\$databases") databases"
          env:
            - {name: PG_ACCESS, value: direct}
            - {name: PGHOST, value: postgres}
            - {name: BACKUP_SKIP_ROOT_CHECK, value: "1"}
            - {name: BACKUP_ROOT, value: /backups/archives}
            - {name: BACKUP_STAGING_DIR, value: /staging}
            - {name: BACKUP_AGE_IDENTITY, value: /identity/identity.txt}
            - name: POSTGRES_USER
              valueFrom: {secretKeyRef: {name: postgres-secret, key: POSTGRES_USER}}
            - name: POSTGRES_PASSWORD
              valueFrom: {secretKeyRef: {name: postgres-secret, key: POSTGRES_PASSWORD}}
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - {name: backups, mountPath: /backups, readOnly: true}
            - {name: staging, mountPath: /staging}
            - {name: identity, mountPath: /identity, readOnly: true}
            - {name: tmp, mountPath: /tmp}
      volumes:
        - name: backups
          persistentVolumeClaim: {claimName: backups}
        - name: staging
          emptyDir: {}
        - name: tmp
          emptyDir: {}
        - name: identity
          secret: {secretName: restore-drill-identity, defaultMode: 0440}
EOF
if ! k8s_wait_jobs --field-selector "metadata.name=$restore"; then
	kn logs "job/$restore" >&2
	exit 1
fi
kn logs "job/$restore"
printf 'k8s-backup-drill: ok in %ss with writers stopped\n' "$((SECONDS - started))"
