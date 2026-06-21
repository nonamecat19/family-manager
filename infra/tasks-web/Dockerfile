FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY --from=site . /site
COPY --chmod=0755 infra/tasks-web/publish.sh /usr/local/bin/publish-tasks-web
ENTRYPOINT ["/usr/local/bin/publish-tasks-web"]
