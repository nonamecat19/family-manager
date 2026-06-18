# syntax=docker/dockerfile:1
FROM golang:1.27.4-alpine@sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280 AS build

WORKDIR /src

COPY go.work go.work.sum* ./
COPY libs/go/ libs/go/
COPY sdk/go/ sdk/go/
COPY --parents services/*/go.mod services/*/go.sum ./
COPY apps/tui/go.mod apps/tui/go.sum apps/tui/
COPY tools/release/go.mod tools/release/
RUN go mod download all

COPY services/notes/cmd/ services/notes/cmd/
COPY services/notes/db/ services/notes/db/
COPY services/notes/internal/ services/notes/internal/

RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" \
    -o /out/server ./services/notes/cmd/server

FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5
COPY --from=build /out/server /server
USER nonroot:nonroot
EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=5s --retries=3 --start-period=60s \
    CMD ["/server", "-healthcheck"]

ENTRYPOINT ["/server"]
