FROM scratch
COPY infra/docker-compose.prod.yml infra/Caddyfile infra/nats.conf infra/migrations.tx[t] /config/
COPY infra/postgres/init/init-services.sh /config/postgres-init/init-services.sh
