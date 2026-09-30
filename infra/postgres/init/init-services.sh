#!/bin/sh
set -e

# Service databases and their corresponding database users
# Format: "database:user:password_env_var"
SERVICE_DATABASES="
auth:auth:${AUTH_DB_PASSWORD:-}
family:family:${FAMILY_DB_PASSWORD:-}
finance:finance:${FINANCE_DB_PASSWORD:-}
notes:notes:${NOTES_DB_PASSWORD:-}
notifications:notifications:${NOTIFICATIONS_DB_PASSWORD:-}
recipes:recipes:${RECIPES_DB_PASSWORD:-}
telegram:telegram:${TELEGRAM_DB_PASSWORD:-}
tasks:tasks:${TASKS_DB_PASSWORD:-}
"

for entry in ${SERVICE_DATABASES}; do
	# Skip empty lines
	[ -z "${entry}" ] && continue

	db=$(echo "${entry}" | cut -d: -f1)
	user=$(echo "${entry}" | cut -d: -f2)
	password_var=$(echo "${entry}" | cut -d: -f3)

	# Get password from environment variable
	eval "password=\${${password_var}}"

	# If per-service password is not set, fall back to superuser
	if [ -z "${password}" ]; then
		echo "per-service password for ${user} not set, using superuser for ${db}"
		user="${POSTGRES_USER}"
		password="${POSTGRES_PASSWORD}"
	fi

	# Check if database exists
	exists=$(psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB:-postgres}" -tAc \
		"SELECT 1 FROM pg_database WHERE datname = '${db}'")
	if [ "${exists}" = "1" ]; then
		echo "database ${db} already exists, skipping creation"
	else
		echo "creating database ${db} owned by ${user}"
		psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB:-postgres}" -v ON_ERROR_STOP=1 \
			-c "CREATE DATABASE \"${db}\" OWNER \"${user}\""
	fi

	# Create user if not exists (skip if using superuser)
	if [ "${user}" != "${POSTGRES_USER}" ]; then
		user_exists=$(psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB:-postgres}" -tAc \
			"SELECT 1 FROM pg_roles WHERE rolname = '${user}'")
		if [ "${user_exists}" = "1" ]; then
			echo "user ${user} already exists, updating password"
			psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB:-postgres}" -v ON_ERROR_STOP=1 \
				-c "ALTER USER \"${user}\" WITH PASSWORD '${password}'"
		else
			echo "creating user ${user}"
			psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB:-postgres}" -v ON_ERROR_STOP=1 \
				-c "CREATE USER \"${user}\" WITH PASSWORD '${password}'"
		fi

		# Grant necessary permissions
		# The user owns the database, so it has all privileges on it by default
		# But we explicitly grant CONNECT and ensure ownership
		psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB:-postgres}" -v ON_ERROR_STOP=1 \
			-c "GRANT ALL PRIVILEGES ON DATABASE \"${db}\" TO \"${user}\""
		psql -U "${POSTGRES_USER}" -d "${db}" -v ON_ERROR_STOP=1 \
			-c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO \"${user}\""
		psql -U "${POSTGRES_USER}" -d "${db}" -v ON_ERROR_STOP=1 \
			-c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO \"${user}\""
		psql -U "${POSTGRES_USER}" -d "${db}" -v ON_ERROR_STOP=1 \
			-c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO \"${user}\""

		# Ensure the user can create schemas and extensions if needed for migrations
		psql -U "${POSTGRES_USER}" -d "${db}" -v ON_ERROR_STOP=1 \
			-c "GRANT CREATE ON SCHEMA public TO \"${user}\""
	fi

done
