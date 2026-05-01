# notes

## Attachment storage

Note files are private. Clients read and write them only through short-lived signed links.

| Variable | Meaning |
|---|---|
| `NOTES_STORAGE_PROVIDER` | `minio` (any S3-compatible server) or `r2` |
| `NOTES_STORAGE_ENDPOINT` | storage address as the service reaches it; empty disables attachments |
| `NOTES_STORAGE_ACCESS_KEY`, `NOTES_STORAGE_SECRET_KEY` | credentials |
| `NOTES_ATTACHMENTS_BUCKET` | bucket for attachments, default `notes-attachments` |
| `NOTES_STORAGE_BUCKET` | bucket of the earlier public images, default `notes`; the service does not change it |
| `NOTES_STORAGE_PUBLIC_URL` | `minio` only: storage address as clients reach it, used to sign links |

### minio

The service creates the attachments bucket if it is missing. It never removes or changes a bucket
policy. If the attachments bucket has a policy with an `Allow` statement, every attachment call
fails and the error is logged; remove the policy yourself or use another bucket.

Images uploaded by an earlier version stay in `NOTES_STORAGE_BUCKET` with their public links. To
withdraw them, remove that bucket's policy or delete the objects.

### r2

- Create the attachments bucket yourself.
- Turn public access off for it: no `r2.dev` URL and no custom domain. The service cannot check or
  change this setting, and a public bucket exposes every attachment to anyone who has its address.
- Unset `NOTES_STORAGE_PUBLIC_URL`. With `r2`, a value left over from an earlier configuration now
  stops the service from starting.
