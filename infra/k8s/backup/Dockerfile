FROM postgres:18.7-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71
RUN apk add --no-cache age aws-cli bash coreutils findutils tar
COPY --chmod=0755 infra/backup.sh infra/restore.sh /usr/local/bin/
USER 70:70
ENTRYPOINT []
CMD ["/usr/local/bin/backup.sh"]
