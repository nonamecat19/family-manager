# Build stage
FROM golang:1.26.9-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache git make

# Copy go.work and go.mod files for dependency resolution
COPY go.work go.work.sum ./
COPY services/capture/go.mod services/capture/go.sum ./services/capture/
COPY libs/go/auth/go.mod libs/go/auth/go.sum ./libs/go/auth/
COPY libs/go/database/go.mod libs/go/database/go.sum ./libs/go/database/
COPY libs/go/events/go.mod libs/go/events/go.sum ./libs/go/events/
COPY libs/go/logger/go.mod ./libs/go/logger/
COPY libs/go/rpc/go.mod libs/go/rpc/go.sum ./libs/go/rpc/
COPY libs/go/storage/go.mod libs/go/storage/go.sum ./libs/go/storage/
COPY sdk/go/go.mod sdk/go/go.sum ./sdk/go/
COPY tools/release/go.mod ./tools/release/
COPY . .

# Download dependencies
RUN go work sync

# Build the service
WORKDIR /app/services/capture
RUN CGO_ENABLED=0 go build -o /server ./cmd/server

# Runtime stage
FROM alpine:3.20

RUN apk add --no-cache ca-certificates tzdata

WORKDIR /app

COPY --from=builder /server /server

EXPOSE 8080 9090

ENTRYPOINT ["/server"]
