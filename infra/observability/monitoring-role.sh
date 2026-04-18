#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

container="${1:?usage: monitoring-role.sh <postgres container>}"
password_file=infra/observability/secrets/postgres-monitoring-password
[[ -s "$password_file" ]] || { printf 'monitoring-role: %s is missing; run just obs-up first\n' "$password_file" >&2; exit 1; }
password="$(cat "$password_file")"
[[ "$password" =~ ^[0-9a-f]+$ ]] || { printf 'monitoring-role: the password must be hexadecimal\n' >&2; exit 1; }

docker exec -i "$container" sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres' <<SQL
SET log_statement = 'none';
SET log_min_error_statement = 'panic';
SELECT 'CREATE ROLE fm_monitor' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fm_monitor') \gexec
ALTER ROLE fm_monitor WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3 PASSWORD '$password';
GRANT pg_monitor TO fm_monitor;
SQL
printf 'monitoring-role: fm_monitor is ready\n'
