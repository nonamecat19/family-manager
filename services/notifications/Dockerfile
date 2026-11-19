# syntax=docker/dockerfile:1
FROM golang:1.27.4-alpine AS build

WORKDIR /src

COPY go.work go.work.sum* ./
COPY libs/go/ libs/go/
COPY sdk/go/ sdk/go/
COPY --parents services/*/go.mod services/*/go.sum ./
COPY apps/tui/go.mod apps/tui/go.sum apps/tui/
COPY tools/release/go.mod tools/release/
RUN go mod download all

COPY services/notifications/ services/notifications/

RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" \
    -o /out/server ./services/notifications/cmd/server

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/server /server
USER nonroot:nonroot
EXPOSE 8080
ENTRYPOINT ["/server"]
