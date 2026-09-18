# ADR 0024 — SeaweedFS replaces MinIO in development and tests

- Status: accepted
- Date: 2026-12-07
- Amends: [0007](0007-object-storage.md) (the development server; production stays on R2)

## Context

The `minio/minio` repository is archived, so the server that `just up` and the Notes
integration tests ran, from the floating `:latest` tag, receives no further fixes. ADR 0007
needs a development server that behaves like a self-managed S3: path-style addressing,
`CreateBucket`, `PutBucketPolicy` with anonymous `s3:GetObject`, and presigned URLs.

## Decision

Development and tests run **SeaweedFS 4.56** (`weed server -s3`), pinned by version and index
digest:

`chrislusf/seaweedfs:4.56@sha256:01e431db4f26c46be5c9a038e52931e7a067066b4d1fa3cbf08f720481f8466d`

- The pin appears in `docker-compose.yml` and in `NoteImageUploadIT`. Change both together.
- The compose service is `seaweedfs`. It keeps host port 9000 and takes its credentials from
  `MINIO_ACCESS_KEY` and `MINIO_SECRET_KEY`, so an existing `.env` keeps working. `MINIO_PORT`
  keeps its name for the same reason.
- Only the S3 port listens outside the container. The master, volume and filer APIs are bound
  to loopback, because the filer is unauthenticated by default. Telemetry is off, and the
  Iceberg and Lance listeners are disabled.
- Tests use a Testcontainers `GenericContainer`.
- `minio-go` and `minio-java` stay. The `minio` value of `*_STORAGE_PROVIDER` stays and now
  means "a self-managed S3 server where the service creates the bucket and sets its policy".
- Production is unchanged: Cloudflare R2, provider `r2`.

Checked against this pin: bucket creation and a repeated `PutBucketPolicy`; anonymous `GET` of
an object in a bucket with the read policy; refusal of anonymous `PUT`, `DELETE` and listing,
and of anonymous `GET` from a bucket with no policy; presigned `PUT` and `GET`; refusal of a
tampered or expired presigned URL and of a wrong secret; data surviving a container restart
and recreation.

## Image size

For linux/amd64 the SeaweedFS image is about 298 MB to download and 1.1 GB unpacked, against
about 62 MB and 240 MB for the last MinIO image used here. Resident memory measured about
64 MB just after start and 130 MB after use. The size is paid once per developer machine and CI
runner; nothing ships to production.

## Alternatives

- **Garage** — smaller, but needs a cluster layout and keys provisioned after start, and
  grants anonymous reads through its website endpoint and not through `PutBucketPolicy`, so
  both storage clients would need a third behaviour. It was the fallback had SeaweedFS failed
  presigned or anonymous-read checks; it was not needed and was not tested here.
- **The final MinIO community release, pinned by digest** — no code or compose changes, but
  unmaintained. Last resort only.

## Consequences

- Existing local objects are not migrated: the `miniodata` volume is a MinIO on-disk format
  and the new volume is `seaweeddata`. Stored `image_url` values keep their shape but return
  an error until the image is uploaded again.
- A checkout that ran the old stack still has a `minio` container holding port 9000. Remove it
  once, with `docker rm -f <project>-minio-1`, before `just up`. The `miniodata` volume can be
  deleted when its contents are no longer wanted.
- There is no web console on port 9001 any more.
- The first write to a new bucket takes several seconds while SeaweedFS allocates volumes.
