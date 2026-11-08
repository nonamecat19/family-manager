# syntax=docker/dockerfile:1
FROM golang:1.26.9-alpine AS build

WORKDIR /src

COPY go.work go.work.sum* ./
COPY libs/go/ libs/go/
COPY sdk/go/ sdk/go/
COPY --parents services/*/go.mod services/*/go.sum ./
COPY apps/tui/go.mod apps/tui/go.sum apps/tui/
COPY tools/release/go.mod tools/release/
RUN go mod download all

COPY services/capture/ services/capture/

RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" \
    -o /out/server ./services/capture/cmd/server

FROM alpine:3.20

RUN apk add --no-cache ca-certificates tzdata

WORKDIR /app

COPY --from=build /out/server /server

EXPOSE 8080 9090

ENTRYPOINT ["/server"]
