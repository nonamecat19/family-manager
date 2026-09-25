# Architecture decision records

One file per decision that could reasonably have gone the other way. Format: context →
decision → alternatives → consequences. Numbered, never renumbered, never deleted — a reversed
decision gets a new ADR that supersedes the old one, and the old one's status changes to
`superseded by NNNN`.

| # | decision | status |
|---|---|---|
| [0001](0001-connectrpc.md) | ConnectRPC for app↔service, gRPC between services | accepted |
| [0002](0002-nativewind.md) | NativeWind for `packages/ui` | accepted |
| [0003](0003-nats-jetstream.md) | NATS JetStream as the event backbone | accepted |
| [0004](0004-compose-vps.md) | Docker Compose on a VPS for deployment | accepted |
| [0005](0005-auth.md) | ES256 JWT + rotating refresh tokens, JWKS verification | accepted |
| [0006](0006-observability.md) | OTel traces correlated with slog; CI runs the verify node | accepted |
| [0007](0007-object-storage.md) | MinIO in development, Cloudflare R2 in production | accepted |
| [0008](0008-rpc-interceptors.md) | Shared interceptor chain in `libs/go/rpc`; request ids before traces | accepted |
| [0009](0009-tauri-desktop.md) | Tauri v2 wrapping the Expo web export for the notes and tasks desktop apps | accepted |
| [0010](0010-telegram-bots.md) | One Go service hosting one Telegram bot per app | accepted |
| [0011](0011-user-settings.md) | Per-user settings owned by `services/family`, locale on the token | accepted |
| [0012](0012-notes-connect-java.md) | `services/notes` serves `notes.v1` over Connect from its first runtime | superseded by 0026 |
| [0013](0013-linked-identities.md) | Linked identities live in `services/auth`; one Telegram link covers every bot | accepted |
| [0014](0014-device-and-telegram-login.md) | Device-code login and "log in with Telegram" share one pending login grant | accepted |
| [0015](0015-prometheus-metrics.md) | Prometheus metrics from `rpc.Observe`, scraped off the internal listener | accepted |
| [0016](0016-notifications-service.md) | `services/notifications` turns domain events into Expo pushes; mute list per user | accepted |
| [0017](0017-terminal-client.md) | `apps/tui`: a Go + Bubble Tea terminal client, `fm`, that signs in with a device code | accepted |
| [0018](0018-capture-data-at-rest.md) | Seal and limit retention of captured bank notifications | proposed |
| [0019](0019-home-screen-widgets.md) | Shared snapshots and app session for home-screen widgets; adaptive tiles (0014) | proposed |
| [0020](0020-kubernetes.md) | Kubernetes as a second deployment target, Kustomize base and overlays | accepted |
| [0021](0021-design-system.md) | One component library in `@fm/ui`; no app-local UI | accepted |
| [0022](0022-localization.md) | Ukrainian and English everywhere, Ukrainian fallback, errors as codes | accepted |
| [0023](0023-notes-sync.md) | Notes sync by block operations, conflict copies, trash and versions | accepted |
| [0024](0024-seaweedfs-dev-object-store.md) | SeaweedFS replaces the MinIO server in development and tests | accepted |
| [0025](0025-notes-rich-text-input.md) | Rich text input in notes: `react-native-enriched-html` on Android behind a flag, own contenteditable on web | accepted |
| [0026](0026-notes-in-go.md) | `services/notes` is a Go service and the only notes runtime | accepted |
| [0027](0027-shared-libraries.md) | Shared libraries: layered `libs/go` helpers, `libs/go/service` and `libs/go/seal`, pin then move | accepted |

Write a new ADR when a change would displace a row in [../stack.md](../stack.md), add a
container to `docker-compose.yml`, or alter a boundary rule in
[../architecture.md](../architecture.md). Do not write one for library choices confined to a
single service or app.
