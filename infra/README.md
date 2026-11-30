# Deployment

Production is Docker Compose on a single VPS behind Caddy, images built in CI and pulled by the
box (ADR [0004](../docs/adr/0004-compose-vps.md)). Object storage is Cloudflare R2, not MinIO
(ADR [0007](../docs/adr/0007-object-storage.md)).

The box is small and that shapes every decision here: **1 vCPU, 1.6 GiB RAM, 20 GB disk**. It
cannot build a Go image — `go build` there either OOMs or takes long enough that a deploy stops
being a deploy. CI builds; the VPS only pulls.

## What is in this directory

| file | runs where | purpose |
|---|---|---|
| `bootstrap-vps.sh` | VPS, once, as root | Docker, 2 GiB swap, ufw, deploy dir, weekly image prune |
| `docker-compose.prod.yml` | VPS | the production stack — self-contained, not an overlay |
| `Caddyfile` | VPS | TLS termination and one vhost per service |
| `nats.conf` | VPS | JetStream store limits — they have no command-line equivalent |
| `.env.example` | template | copied to `/opt/family-manager/.env` and filled in there |
| `deploy.sh` | VPS, every deploy | pull, up, health-check, roll back on failure |
| `deploy-gate.sh` | VPS, optional | the only command the restricted deploy key can run |
| `config.Dockerfile` | CI, optional | the image that ships a release's configuration |
| `tasks-web/` | CI and VPS, every deploy | the image that publishes the tasks web export into Caddy's `tasksweb` volume |
| `backup.sh` | VPS, nightly at 03:20 | `pg_dump` every database, verify it reads back, prune old runs |
| `restore.sh` | VPS, on demand | restore one database, or `--drill` to rehearse without touching it |
| `wizards/r2-setup.sh` | your workstation | walks Cloudflare's dashboard, validates the credentials |
| `wizards/credentials.sh` | your workstation | owner credentials into the repo-root `.env` (see [Owner wizards](#owner-wizards)) |
| `wizards/k3s.sh` | your workstation | provisions the k3s cluster and walks the Compose cutover |
| `wizards/monitoring.sh` | your workstation | resizes the VPS, starts monitoring on it, walks the external uptime account |
| `check.sh` | CI and your workstation | `just infra-check`: validates compose, Caddy, Prometheus and shell scripts, and that every service is wired everywhere |

`.github/workflows/deploy.yml` is the other half: it builds the service images, pushes them to
GHCR, and SSHes in to run `deploy.sh`. It runs when the `verify` workflow completes green on a
push to `master` — so every merge redeploys prod, but only after verify passed — and can be
dispatched by hand with an `image_tag` to re-deploy an already-built SHA without rebuilding.

## Owner wizards

Steps only the owner can take (E66) are interactive scripts in `wizards/`. Run them from the
repository root on your workstation; each shows a stage counter, lets you skip any stage, and is
safe to re-run.

| wizard | covers | writes |
|---|---|---|
| `wizards/r2-setup.sh` | public `recipes` bucket and its token | a temporary env file to copy to the server |
| `wizards/credentials.sh` | 0003/h1 Google OAuth Web and Android clients, 0003/h2 tasks bot token, 0005/hk `CAPTURE_SEAL_KEY`, 0013/n14 private notes-attachments bucket, token and CORS | the repo-root `.env` |
| `wizards/k3s.sh` | 0010/k17 provisioning the k3s node, 0010/k19 the cutover in [docs/runbooks/k8s-cutover.md](../docs/runbooks/k8s-cutover.md) | non-secret answers in `~/.local/state/family-manager/k3s-wizard.env` |
| `wizards/monitoring.sh` | 0009/o20 resizing the VPS and starting monitoring on it, 0009/o21 the external uptime account, the off-site restore of 0009/o22 | alert values to the box's `.env`, backup values to its `/etc/family-manager/backup.env`, non-secret answers in `~/.local/state/family-manager/monitoring-wizard.env` |

```sh
./infra/wizards/credentials.sh --dry-run
./infra/wizards/credentials.sh
./infra/wizards/k3s.sh --dry-run
./infra/wizards/k3s.sh --from 9
```

`credentials.sh` reads secrets with hidden input, never prints them, writes only after you
confirm, and updates an existing `KEY=` line in place instead of appending a second one.
`ENV_FILE=<path>` points it at another file. It never replaces an existing `CAPTURE_SEAL_KEY` or
`TASKS_TOKEN_KEY` unless you confirm: a new key makes the data sealed with the old one unreadable.

`k3s.sh` shows every command before it runs and asks before anything touches the server, the
cluster or GitHub. `--dry-run` shows every command and runs none. `--from <stage>` resumes; stages
1 to 8 provision the cluster, 9 to 15 are the cutover.

## Topology

One subdomain per service, which is the same shape as development — each app already holds a
per-service base URL (`packages/api/src/client.ts`), so nothing in the app changes between a
laptop and production except the hostnames.

```
                          :443
  auth.nonamecat.pp.ua          ─┐                      ┌─ auth          :8080
  family.nonamecat.pp.ua        ─┤                      ├─ family        :8080  (+ :9090 internal gRPC)
  finance.nonamecat.pp.ua       ─┼─→ caddy (TLS) ──────→┼─ finance       :8080  (+ :9090 internal gRPC)
  recipes.nonamecat.pp.ua       ─┤                      ├─ recipes       :8080
  notes.nonamecat.pp.ua         ─┤                      ├─ notes         :8080
  notifications.nonamecat.pp.ua ─┤                      ├─ notifications :8080  (→ exp.host push API)
  tasks.nonamecat.pp.ua         ─┤                      ├─ tasks         :8080  (→ family, NATS)
  capture.nonamecat.pp.ua       ─┘                      └─ capture       :8080  (→ NATS)
                                                             │
                                          postgres ──────────┤
                                          nats ──────────────┘
```

Caddy is the only container that publishes a host port. Postgres, NATS and all nine services
are reachable only on the compose network — `ufw` would not save us if they were published,
because Docker writes its own iptables chain ahead of ufw's.

`family:9090` is deliberately never proxied. It serves the procedures that take a user id as an
argument instead of reading it from a token; exposing it would be an unauthenticated
impersonation API.

## First deploy

Steps 1 and 2 are yours; the rest is mechanical.

### 1. Point DNS at the box

All eight A records must resolve **before** the first start. Caddy issues certificates over the
ACME HTTP-01 challenge, so a hostname that does not yet resolve to this box cannot get one, and
repeated failed issuance counts against Let's Encrypt rate limits.

```
auth.nonamecat.pp.ua      A  79.108.160.103
family.nonamecat.pp.ua    A  79.108.160.103
finance.nonamecat.pp.ua   A  79.108.160.103
recipes.nonamecat.pp.ua   A  79.108.160.103
notes.nonamecat.pp.ua     A  79.108.160.103
notifications.nonamecat.pp.ua  A  79.108.160.103
tasks.nonamecat.pp.ua          A  79.108.160.103
capture.nonamecat.pp.ua        A  79.108.160.103
```

They currently point at `135.181.41.169`. Verify with `getent ahostsv4 auth.nonamecat.pp.ua`
(`dig` needs the `dnsutils` package and is not installed by default on either end).

If you use R2's custom domain for recipe images, that hostname needs a record too — Cloudflare
creates it for you when the bucket is in a zone you control. Notes has no bucket and no such
host; see step 2.

**If the stack started before DNS was correct, restart Caddy after fixing it.** Caddy backs off
exponentially between failed ACME attempts, and after a handful of failures the next retry can
be hours away — so certificates do not appear even once DNS is right, with nothing in the log
but silence. `docker compose -f docker-compose.prod.yml restart caddy` resets the backoff and
issuance completes in seconds. Check what actually failed first: an `unauthorized` problem
naming an IP that is not this box means DNS, not Caddy.

### 2. Provision R2

The wizard below sets up the `recipes` bucket, whose images are public by design.

Notes attachments are private and are off until the notes service is given a
`NOTES_STORAGE_ENDPOINT`. The production compose file passes `NOTES_STORAGE_PROVIDER` (default
`r2`), `NOTES_STORAGE_ENDPOINT`, `NOTES_STORAGE_USE_SSL` (default `true`),
`NOTES_ATTACHMENTS_BUCKET`, `NOTES_STORAGE_ACCESS_KEY` and `NOTES_STORAGE_SECRET_KEY` from `.env`;
`wizards/credentials.sh` writes them. On the cluster the endpoint and keys go into `notes-secret`
and the rest is in `notes-config`. While the endpoint is empty, attachments stay off.
Clients read and write them only through short-lived signed links. They live in their own bucket,
`NOTES_ATTACHMENTS_BUCKET` (default `notes-attachments`). Enabling them is an operator decision:

- Create that bucket yourself and keep public access off: no `r2.dev` URL and no custom domain.
  The service cannot check this, and a public bucket exposes every attachment.
- Give the service credentials that reach that bucket, never the public `recipes` one.
- Set `NOTES_STORAGE_USE_SSL=true` or give an `https://` endpoint; the default is plain HTTP.
- Leave `NOTES_STORAGE_PUBLIC_URL` unset with `r2`; a value there stops the service from starting.
- Where an earlier version had storage configured, its images stay in `NOTES_STORAGE_BUCKET` with
  their public links until you remove that bucket's policy or delete the objects.
- In the cluster, also allow the notes pods outbound 443 in `infra/k8s/policies/workloads.yaml`.

The variables are listed in [services/notes/README.md](../services/notes/README.md).

```sh
./infra/wizards/r2-setup.sh
```

It walks the dashboard, collects the account id, bucket, scoped token and public domain, then
does a real upload-and-fetch round trip before declaring success. It prints the env block to
paste into `.env`.

### 3. Bootstrap the box

```sh
scp infra/bootstrap-vps.sh root@79.108.160.103:/root/
ssh root@79.108.160.103 'bash /root/bootstrap-vps.sh'
```

Idempotent — safe to re-run when you are not sure whether a box was ever bootstrapped.

### 4. Copy the runtime files

The compose file includes `capture`. Read [Before the first capture deploy](#before-the-first-capture-deploy)
first: without its image and seal key the stack does not start.

```sh
scp infra/docker-compose.prod.yml infra/Caddyfile infra/nats.conf \
    infra/deploy.sh infra/backup.sh infra/restore.sh \
    root@79.108.160.103:/opt/family-manager/
ssh root@79.108.160.103 'chmod 0755 /opt/family-manager/{deploy,backup,restore}.sh'

# Only this one file, by name and never a glob: it is what creates the per-service
# databases, and a glob is how a dev-only init script ends up running on the production
# cluster (Postgres runs everything in that directory once, silently, on an empty volume).
scp infra/postgres/init/init-services.sh root@79.108.160.103:/opt/family-manager/postgres-init/
```

### 5. Install the signing key

Generate it once and keep the only other copy somewhere safe. Losing it invalidates every token
ever issued; leaking it lets anyone mint tokens for every family in the system.

```sh
# Into infra/secrets/, not the working directory. `*.pem` is gitignored repo-wide, but that
# rule is the backstop — generating a production key inside a git worktree at all is the habit
# worth not forming.
openssl ecparam -name prime256v1 -genkey -noout -out infra/secrets/auth-signing-key.pem
scp infra/secrets/auth-signing-key.pem root@79.108.160.103:/opt/family-manager/secrets/
ssh root@79.108.160.103 'chown 65532:65532 /opt/family-manager/secrets/auth-signing-key.pem &&
                         chmod 0400        /opt/family-manager/secrets/auth-signing-key.pem'
```

**The ownership is not cosmetic.** Compose bind-mounts a file-backed secret with the host's
ownership and mode, and ignores every override — `mode:` on a top-level secret is rejected
outright, and the service-level `uid`/`gid`/`mode` are dropped with a warning. A key left
`0600 root:root` is unreadable by uid 65532, the `nonroot` user the distroless image runs as,
so auth exits at boot while the other four services come up fine. That is a deploy that looks
four-fifths successful and has no working login. `deploy.sh` re-checks and repairs this on
every run, but a hand-started stack will not.

### 6. Fill in `.env`

```sh
scp infra/.env.example root@79.108.160.103:/opt/family-manager/.env
ssh root@79.108.160.103 'chmod 0600 /opt/family-manager/.env'
```

Then edit it on the box. Every `CHANGE_ME_` value must be replaced; the R2 block comes from the
wizard.

### 7. Create the GitHub secrets

| secret | value |
|---|---|
| `VPS_HOST` | `79.108.160.103` |
| `VPS_SSH_KEY` | private half of the deploy keypair, OpenSSH format, no passphrase |
| `VPS_SSH_FINGERPRINT` | `ssh-keygen -l -f /etc/ssh/ssh_host_ecdsa_key.pub \| cut -d' ' -f2`, run on the box. **The ECDSA key, not ed25519** — the action is a Go program and `x/crypto/ssh` prefers `ecdsa-sha2-nistp256`, so an ed25519 fingerprint fails with `host key fingerprint mismatch` despite being a valid key for that host. |

Install the public half on the box with `ssh-copy-id`, or append it to
`/root/.ssh/authorized_keys` by hand.

The fingerprint is optional to the action and not optional in practice: without it the runner
accepts whatever host answers on that IP.

### 8. Deploy

Push to `master`, or run the `deploy` workflow manually. To deploy by hand:

```sh
ssh root@79.108.160.103 '/opt/family-manager/deploy.sh <commit-sha>'
```

## Before the first capture deploy

`capture` holds financial personal data (ADR [0018](../docs/adr/0018-capture-data-at-rest.md)).
Every step here is the operator's, in this order. Do not copy the new compose file to the box
before steps 1 to 4 are done: `caddy` depends on `capture`, so a missing image or secret stops the
whole stack from deploying.

1. Install the encrypting `backup.sh` and `restore.sh`, install `age`, set `BACKUP_ENCRYPTION_KEY`
   on the backup timer, escrow the age identity, and run a restore drill (see Backups below).
2. Add `capture` to the `service:` matrix in `.github/workflows/deploy.yml` and to `SERVICES=` in
   `deploy.sh`. Neither lists it yet. Push, so that CI publishes the capture image, and note the
   commit SHA. The box still runs its old compose file and `deploy.sh` at this point. Wait for the
   deploy run that this push starts to finish.
3. Point `capture.nonamecat.pp.ua` at the box. Add `CAPTURE_HOST` and `CAPTURE_DB_PASSWORD` to
   `.env`.
4. Create the seal key in `secrets/capture-seal-key`. It is a docker secret and never goes into
   `.env` or a backup:

   ```sh
   ssh root@79.108.160.103 'cd /opt/family-manager/secrets && test ! -e capture-seal-key &&
     (umask 077; openssl rand -base64 32 > capture-seal-key) &&
     chown 65532:65532 capture-seal-key && chmod 0400 capture-seal-key'
   ```

   The command refuses to overwrite an existing key, because a new key makes the stored raw text
   unreadable. Escrow a copy apart from the age identity: print it straight to your terminal with
   `ssh root@79.108.160.103 cat /opt/family-manager/secrets/capture-seal-key`, paste it into the
   password manager, save it nowhere else, and clear the terminal scrollback.
5. Do not push to `master` from here until step 7 has succeeded: an automatic deploy before the
   database exists fails, and the previous tag it rolls back to may have no capture image. Copy the
   compose file, `deploy.sh` and the other runtime files together. A new `deploy.sh`
   beside an old compose file waits for a `capture` container that cannot exist and rolls back
   every deploy:

   ```sh
   scp infra/docker-compose.prod.yml infra/Caddyfile infra/deploy.sh \
       root@79.108.160.103:/opt/family-manager/
   scp infra/postgres/init/init-services.sh root@79.108.160.103:/opt/family-manager/postgres-init/
   ```

6. Create the database on the existing volume. Recreate `postgres` first so it receives
   `CAPTURE_DB_PASSWORD`; without it the script creates the database for the superuser and
   `capture` cannot log in:

   ```sh
   ssh root@79.108.160.103 'cd /opt/family-manager &&
     docker compose -f docker-compose.prod.yml up -d --no-deps postgres &&
     docker compose -f docker-compose.prod.yml exec -T postgres \
       /docker-entrypoint-initdb.d/init-services.sh'
   ```

7. Deploy the SHA from step 2 through the `deploy` workflow. Do not run `deploy.sh` by hand here:
   the box holds no registry login, and the workflow supplies one for the pull. This creates
   `capture`, which applies its own migrations on first start, and recreates `caddy` with
   `CAPTURE_HOST`:

   ```sh
   gh workflow run deploy.yml -f image_tag=<commit-sha>
   gh run watch
   ```

   When the run is green, restart `caddy` so that it certainly reads the new `Caddyfile`, and check
   the public health endpoint:

   ```sh
   ssh root@79.108.160.103 \
     'docker compose -f /opt/family-manager/docker-compose.prod.yml restart caddy'
   curl -fsS https://capture.nonamecat.pp.ua/healthz
   ```

On a fresh box, `postgres` runs the init script itself, so step 6 is not needed. Steps 2, 3 and 4
are, before the first deploy.

## Web and desktop origins

`CORS_ALLOWED_ORIGINS` in `.env` lists the browser and Tauri origins that may call the APIs,
comma-separated, for example `https://app.example.com,tauri://localhost`. Leave it empty while
there is no web or desktop client: no cross-origin call is then allowed. The rules for an entry
are in [ADR 0005](../docs/adr/0005-auth.md). A wrong entry stops the services at startup, so
check `docker compose ps` after changing it. On Kubernetes the same list goes into the
`<SERVICE>_CORS_ALLOWED_ORIGINS` entries of `k8s/base/config` or an overlay.

## Tasks web client

The web build of `apps/tasks` has its own subdomain, `TASKS_WEB_HOST` (E66). That Caddy site serves
static files only: it proxies nothing, and the app calls the API subdomains from the browser.

How it ships. The `tasks-web` job of `deploy.yml` runs `expo export --platform web`, checks every
inline script against the hashes in the site's Content-Security-Policy
(`tasks-web/check-csp.py`), and pushes `tasks-web:<sha>`. On the box, `docker compose up` runs that
image once: it copies the files into the `tasksweb` volume and switches the `live` link to them in
one rename, then exits. Caddy mounts the volume read-only and waits for that copy to succeed
before it starts. A rollback runs the previous tag's image, which publishes the previous files.
The container takes no memory after it exits.

What the site sends:
- `Content-Security-Policy`: `default-src 'self'`; scripts from the site plus the hash of the one
  inline script Expo writes (`__EXPO_ROUTER_HYDRATE__`), no `unsafe-eval`; `connect-src` lists
  only the auth, family, finance, recipes, notes, notifications and tasks hosts from `.env`;
  `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`.
  `style-src` allows `'unsafe-inline'` because react-native-web writes its styles into `<style>`
  elements.
- HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`.
- `Cache-Control: public, max-age=31536000, immutable` under `/_expo/static/` and `/assets/`, whose
  file names carry a content hash; `no-cache` on every page; `no-store` on errors.
- Routes: a path is served from its exported page (`/settings` → `settings.html`), `/tasks/<id>`
  from `tasks/[id].html`, and any other unknown path from `index.html`. A missing file under
  `/_expo/` or `/assets/` is a 404, never the app shell.

If an Expo upgrade changes the inline script, the deploy fails at the CSP check. Put the hash it
prints in the `script-src` of the `{$TASKS_WEB_HOST}` site in `Caddyfile`.

What the owner does before the first push that contains this site:

1. Confirm that `/etc/family-manager/deploy.env` on the box has `CONFIG_SYNC=1` (see "Versioned
   config"). Without it the first deploy that contains `tasks-web` cannot roll back by image: the
   box runs the hand-copied compose file, which names `tasks-web:<tag>`, and the previous tag has
   no such image, so a rollback to it fails at `pull` and leaves the failed release running. With
   it, a rollback also restores the previous release's compose file, which has no `tasks-web`.
2. Choose the address, for example `tasks-web.nonamecat.pp.ua`, and add its A record:
   ```
   tasks-web.nonamecat.pp.ua  A  79.108.160.103
   ```
   Check with `getent ahostsv4 tasks-web.nonamecat.pp.ua` before deploying; a host that does not
   resolve here cannot get a certificate (see "Point DNS at the box").
3. In `/opt/family-manager/.env` on the box, set:
   ```
   TASKS_WEB_HOST=tasks-web.nonamecat.pp.ua
   CORS_ALLOWED_ORIGINS=https://tasks-web.nonamecat.pp.ua
   ```
   Keep any origin already in `CORS_ALLOWED_ORIGINS` and add this one after a comma. The origin is
   `https://` plus the host, with no path and no trailing slash. Without `TASKS_WEB_HOST`, the
   deploy stops before it pulls an image or copies a file: `deploy.sh` first runs
   `docker compose config -q` on the release's compose file against `.env` (with versioned config,
   on `releases/<sha>/` before anything is copied into `current/`), and that check names the
   missing variable.
4. Push. After the deploy, check the headers:
   ```sh
   curl -sSI https://tasks-web.nonamecat.pp.ua/ | grep -i 'content-security-policy\|strict-transport'
   ```

Kubernetes does not host the files yet. Its Caddy reads the same `Caddyfile`, so
`k8s/caddy/kustomization.yaml` sets `TASKS_WEB_HOST=tasks-web.localhost` to keep the file valid,
and that site answers 404 there. Serving the files on the cluster needs its own deployment.

## Redeploy

Every push to `master` builds the service images, tags them with the commit SHA and `latest`,
pushes to GHCR, then SSHes in and runs `deploy.sh <sha>`. The deploy is serialised — a second
push waits rather than interleaving with the first, because interrupting a deploy between
`pull` and `up -d` leaves the box running a mix of old and new images.

`deploy.sh` pulls first and separately, so a bad tag or an expired credential fails while the
old containers are still serving. After `up -d` it waits on the container healthchecks of every
service in its `SERVICES=` list — the services publish no ports and their distroless images have
no shell, so `/server -healthcheck` inside the container is the only vantage point — and rolls
back to the previously deployed tag if any of them does not become healthy.

## Restricted deploy user and versioned config

Both are optional and off by default: CI then logs in as root and the box runs the files copied by
hand. Each switch is separate.

### Versioned config

With this on, `deploy.sh <sha>` takes `docker-compose.prod.yml`, `Caddyfile`, `nats.conf` and
`init-services.sh` from the image `config:<sha>`, keeps them in `releases/<sha>/`, runs the copy in
`current/`, and rolls them back together with the images. `.env` and `secrets/` stay where they are.

1. Set the repository variable `DEPLOY_CONFIG_SYNC` to `true`, so CI publishes `config:<sha>`. Let
   one deploy finish.
2. Copy the new `deploy.sh` to the box.
3. Put `CONFIG_SYNC=1` into `/etc/family-manager/deploy.env`, owned by root.

The first synced deploy recreates `postgres`, `nats` and `caddy` once, because their mounted files
move into `current/`. Volumes are untouched. After that, a change to `Caddyfile` or `nats.conf`
recreates only that container, and editing the files at the top of `/opt/family-manager` has no
effect. A redeploy of a SHA from before step 1 has no config image: it works only when that release
is already in `releases/`.

### Restricted user

The `deploy` user can run one command over SSH, `deploy <sha>`. It is in the `docker` group, which
is root-equivalent, so the forced command is the boundary: the key must have no other way in.

1. Create a new key pair for it. Copy `bootstrap-vps.sh` and `deploy-gate.sh` into the same
   directory on the box and run `DEPLOY_PUBLIC_KEY="<public key line>" bash bootstrap-vps.sh`.
2. Replace the `VPS_SSH_KEY` secret with the private half and set the repository variable
   `DEPLOY_RESTRICTED` to `true`.
3. After one successful deploy, remove the old public key from `/root/.ssh/authorized_keys`.

The user cannot repair the signing key's ownership, so `deploy.sh` fails instead if it is wrong.
`deploy.sh` and `deploy-gate` are root-owned and are updated by hand. The nightly backup still runs
as root from its timer.

## Releases that add migrations

Two optional protections, both off by default.

- **Backup on the box.** `BACKUP_BEFORE_MIGRATIONS=1` in `/etc/family-manager/deploy.env` makes
  `deploy.sh` start `family-manager-backup.service` before it changes anything, and stop the deploy
  unless a new backup is recorded in `backup.prom`. With versioned config it compares the migration
  lists of the two releases; without it, or when a list is missing, every new tag counts. Set up the
  backup unit first (see Backups): with no key it fails, and so does the deploy.
- **Approval in CI.** Create the environment `production-migrations` with required reviewers, then
  set the repository variable `DEPLOY_MIGRATION_GATE` to `true`. A release whose migrations differ
  from the last recorded deploy waits for approval. The first gated deploy has no record and always
  waits, as does one whose record is older than 90 days.

A deploy started by hand on the box skips the CI approval.

## Rollback

Re-run the workflow with `workflow_dispatch` and an older commit SHA as `image_tag`, or on the
box:

```sh
ssh root@79.108.160.103 '/opt/family-manager/deploy.sh <older-sha>'
```

Images are tagged by SHA and the weekly prune keeps a week of them, so a recent rollback needs
no rebuild. The exception is the first release that contains `tasks-web`: without versioned
config, the previous tag has no `tasks-web` image and the rollback fails (see "Tasks web client").
Note that **a rollback does not roll back migrations** — services migrate their own
schema at boot and nothing reverses that. A schema change that is not backwards compatible with
the previous image cannot be rolled back this way, which is why migrations carry a human gate.

## Upgrading NATS

The compose file pins NATS 2.15.3; a box set up earlier runs 2.10. The new server starts when the
new compose file reaches the box, so **snapshot the `natsdata` volume before copying it**. Without
the snapshot there is no supported way back.

1. Save the old compose file, stop NATS and archive the volume. Events wait in the services'
   outboxes while NATS is down.

   ```sh
   ssh root@79.108.160.103 'cd /opt/family-manager &&
     cp docker-compose.prod.yml docker-compose.prod.yml.nats-2.10 &&
     docker compose -p family-manager -f docker-compose.prod.yml stop nats &&
     docker run --rm -v family-manager_natsdata:/data:ro -v /var/backups/family-manager:/out \
       alpine:3 tar -C /data -czf /out/natsdata-before-2.15.tgz . &&
     tar -tzf /var/backups/family-manager/natsdata-before-2.15.tgz >/dev/null'
   ```

2. Copy the new compose file and recreate NATS:

   ```sh
   scp infra/docker-compose.prod.yml root@79.108.160.103:/opt/family-manager/
   ssh root@79.108.160.103 'cd /opt/family-manager &&
     IMAGE_TAG="$(cat .deployed-tag)" docker compose -p family-manager -f docker-compose.prod.yml up -d --no-deps nats'
   ```

3. Check that `docker compose -p family-manager -f docker-compose.prod.yml logs nats` has no `ERR`
   line and that the service is healthy.

**Downgrade.** NATS documents no way for 2.10 to read a store written by 2.15 (upstream only
recommends going back to 2.14.7 or later). In a local test 2.10.29 did open such a store, after
reporting `corrupt state file` and rebuilding the stream state, and kept the messages and consumer
positions. Do not rely on that. Roll back by restoring the snapshot, which discards everything NATS
stored after it:

```sh
ssh root@79.108.160.103 'cd /opt/family-manager &&
  docker compose -p family-manager -f docker-compose.prod.yml stop nats &&
  docker run --rm -v family-manager_natsdata:/data -v /var/backups/family-manager:/in:ro alpine:3 \
    sh -c "rm -rf /data/* && tar -C /data -xzf /in/natsdata-before-2.15.tgz" &&
  cp docker-compose.prod.yml.nats-2.10 docker-compose.prod.yml &&
  IMAGE_TAG="$(cat .deployed-tag)" docker compose -p family-manager -f docker-compose.prod.yml up -d --no-deps nats'
```

## Monitoring stack

`docker-compose.observability.yml` runs Prometheus, Loki, Tempo, Grafana, Alertmanager and Alloy.
It is a separate Compose project, `fm-observability`, from the application stack. In production it
runs on the application VPS once that is resized (E66, see [On the production VPS](#on-the-production-vps)).
Metrics are kept for 14 days, logs for 14 and traces for 7.

```sh
just obs-up       # starts the stack, generating the Grafana password on first run
just obs-smoke    # sends one metric, log and trace and reads each back through Grafana
just obs-down     # stops it and keeps the data
```

Grafana listens on `127.0.0.1:3300` only (`GRAFANA_PORT`). The user is `admin` and the password is
in `infra/observability/secrets/grafana-admin-password`, which git ignores. OTLP is accepted on
`127.0.0.1:4317` (gRPC) and `127.0.0.1:4318` (HTTP).

Dashboards come from `infra/observability/grafana/dashboards` and cannot be edited in the UI.
`obs-smoke` and `infra-check` fail when a panel or rule queries a metric that is neither declared in
`libs/go` nor listed in `infra/observability/metrics-external.txt`.

### Alert delivery

Alertmanager sends to Telegram with its own bot, not `services/telegram`, which may be what is down.
Create a bot with BotFather, then put its token in
`infra/observability/secrets/alertmanager/telegram-bot-token` and the numeric chat id in
`telegram-chat-id` next to it. Git ignores both. Until they exist, alerts are not delivered and
Alertmanager logs the failure.

The `Watchdog` alert fires all the time and is sent every five minutes to the URL in
`heartbeat-url` (on the VPS, `ALERT_HEARTBEAT_URL`), a dead-man check at an external uptime
service. When the pings stop, that service alerts: Prometheus, Alertmanager, collection or the
host is down. It is never sent to Telegram.

Alerts are grouped by name and job. Critical ones repeat every 6 hours and the rest every 24.
`deploy.sh` mutes the alerts a deploy causes by writing `deploy.prom` into
`/var/lib/family-manager/metrics`, which the deploy user must be able to write. To mute by hand:

```sh
docker compose -f docker-compose.observability.yml exec alertmanager \
  amtool silence add --alertmanager.url=http://localhost:9093 --duration=1h --comment=maintenance severity=~".+"
```

### On the production VPS

The owner chose the same VPS, resized (E66). `wizards/monitoring.sh` walks the whole setup: the
resize, the external uptime account, the alert and backup values, copying the files and starting the
stack.

**Size.** 2 vCPU, 4 GiB RAM and 60 GB disk, keeping the 2 GiB swapfile. The application containers
are limited to about 2.2 GiB and the monitoring overlay to about 1.4 GiB, so the limits fit in
4 GiB with swap as the backstop. One vCPU cannot evaluate the rules and ingest logs without
slowing the services. 20 GB does not hold 14 days of metrics and logs beside the images and the
local backups; Prometheus is capped at 4 GB.

**Layout.** The repository paths are kept under `/opt/family-manager/observability`, so `up.sh`
and `smoke.sh` work there unchanged. Only these are copied; never `infra/observability/secrets`:

```sh
tar --exclude=infra/observability/secrets -czf - \
    docker-compose.observability.yml infra/observability infra/prometheus/rules |
  ssh root@79.108.160.103 'install -d -m 0750 /opt/family-manager/observability &&
    tar -xzf - -C /opt/family-manager/observability'
```

**Start.** On the box, after the application stack is up:

```sh
cd /opt/family-manager/observability
OBS_ENV_FILE=/opt/family-manager/.env OBS_OVERLAY=infra/observability/compose.vps.yml \
  bash infra/observability/up.sh
bash infra/observability/monitoring-role.sh family-manager-postgres-1
bash infra/observability/smoke.sh
```

`infra/observability/compose.vps.yml` sets the memory limits and `GOMEMLIMIT`, caps Prometheus at
4 GB, probes the production certificates, and gives Alertmanager its Telegram token, chat id and
heartbeat URL from `ALERT_TELEGRAM_BOT_TOKEN`, `ALERT_TELEGRAM_CHAT_ID` and `ALERT_HEARTBEAT_URL`
in the box's `.env`, as Compose secrets instead of files. The three keys must be present: Compose
refuses to start when one is missing, and `up.sh` stops first and names it. An empty value means
that receiver fails and Alertmanager logs it. `infra-check` fails if the overlay publishes any port beyond
`127.0.0.1`.

**What is reachable.** Nothing new from the internet. Prometheus, Loki, Tempo and Alertmanager
publish no port; Grafana and the OTLP receiver listen on `127.0.0.1` only, and Docker's loopback
publishing is not reachable from outside whatever ufw says. Grafana is opened through an SSH
tunnel:

```sh
ssh -N -L 3300:127.0.0.1:3300 root@79.108.160.103
```

then `http://127.0.0.1:3300`, user `admin`, password in
`/opt/family-manager/observability/infra/observability/secrets/grafana-admin-password`. A Caddy
site with authentication was not chosen: it would put the Grafana login on the internet, need a
DNS record and a certificate, and add an auth layer to maintain, for a single operator who already
has SSH.

**Off-site backups and their heartbeat** stay in `/etc/family-manager/backup.env` (see Off-site
copy), not in `.env`: the backup timer reads that file, and the application containers never see
those keys.

**External uptime check (0009/o21).** An account at any external uptime service, run outside the
VPS, alerting by e-mail or another channel that does not depend on this box:

- an HTTP check on `https://<host>/healthz` for every service host in `.env` (auth, family,
  finance, recipes, notes, notifications, tasks, capture) and on `https://<TASKS_WEB_HOST>/`;
- certificate expiry on the same hosts, warning 14 days ahead;
- a dead-man heartbeat with a 5 minute period for `ALERT_HEARTBEAT_URL` (the `Watchdog` alert);
- a dead-man heartbeat with a 1 day period and a few hours of grace for `BACKUP_HEARTBEAT_URL`.

**Stopping it** keeps the data: `docker compose -p fm-observability down`.

### Collecting from the application host

When the application network exists (`OBS_APP_NETWORK`, default `family-manager_default`),
`just obs-up` also applies `infra/observability/compose.apps.yml`. Alloy then collects service
metrics, container logs, host, container, Postgres, NATS and Caddy signals from the compose
project `OBS_APP_PROJECT` (default `family-manager`). It needs the Docker and containerd sockets
and a read-only view of the host, which is root-equivalent access: run it only on a host you
trust with that. Bearer tokens, cookie and authorization headers and query strings are removed
before storage.

Postgres is read through the `fm_monitor` role, which holds `pg_monitor` and nothing else. Create
it once after the first `just obs-up`:

```sh
bash infra/observability/monitoring-role.sh family-manager-postgres-1
```

Certificate expiry is probed only with
`OBS_PROBE_TARGETS_FILE=infra/observability/collect/probes-production.yml`.

Caddy serves its metrics on `:2020` inside the compose network. That port is not published.

### Collecting from the cluster

`infra/k8s/observability/` is not part of either overlay, so it is off until applied. It runs Alloy,
kube-state-metrics and the NATS exporter, and sends everything to a monitoring stack elsewhere. The
`job` and `service` labels are the same as in Compose, so the dashboards and alerts apply unchanged.

```sh
export KUBE_CONTEXT=<context>
export PROMETHEUS_REMOTE_WRITE_URL=http://<monitoring host>:9090/api/v1/write
export LOKI_URL=http://<monitoring host>:3100
export TEMPO_OTLP_ENDPOINT=<monitoring host>:4317
just k8s-monitoring up
just k8s-monitoring down
```

Before `up`:

- For Postgres metrics, create the `fm_monitor` role with the SQL in `monitoring-role.sh` and put its
  connection string, with no trailing newline, in the secret `monitoring-secret` under
  `postgres-dsn`. Without that secret everything else is collected, and `PostgresDown` and
  `PostgresConnectionsHigh` cannot fire.
- Have a private path to the monitoring host. Prometheus, Loki and Tempo accept writes without
  authentication, so never publish them. `docker-compose.observability.yml` does not publish them;
  how the host is reached is part of choosing where it runs.

`up` and `down` restart every service, so auth and telegram are briefly down. The services get
`OTEL_EXPORTER_OTLP_ENDPOINT` from the optional ConfigMap `otel-config`, which only this directory
creates. Run both with an administrator context: the deploy role cannot create these objects.

What it is allowed to reach:

- Alloy reads pods and pod logs in `family-manager`, and `nodes/metrics` cluster-wide.
- Alloy may connect to the `:9090` listeners to scrape them. Those listeners also serve the internal
  procedures, so treat Alloy as a trusted caller.
- Alloy may open ports 443, 6443, 10250, 3100, 4317 and 9090 on any address, for the API server, the
  kubelet and the monitoring host. kube-state-metrics may open 443 and 6443 on any address, for the
  API server. Narrow both in `policy.yaml` once those addresses are fixed.

Differences from Compose:

- Host metrics cover the CPU, the memory and the disk that holds pod volumes, not other filesystems.
- On the local-path storage of k3s, volume statistics are those of the node disk behind the claim,
  not of the claim's requested size. Apply `overlays/prod/cluster` before the first volume exists:
  a volume created without `defaultVolumeType: local` never reports statistics.
- Services are scraped through headless `<name>-scrape` Services, which include pods that are not
  ready, so a service that fails its readiness check keeps reporting.
- `BackupTooOld` reads the last successful run of the backup CronJob. There is no off-site flag, no
  HTTPS probe and no deploy mute, so a release that `deploy.sh` is about to roll back can still raise
  `PodCrashLooping` and `RolloutFailed`.
- `deploy.sh` does not wait for or roll back the monitoring pods.

Compose services export traces only with the overlay `infra/observability/compose.traces.yml`:

```sh
docker compose -f docker-compose.yml -f docker-compose.services.yml \
  -f infra/observability/compose.traces.yml up -d
```

## Memory budget

The whole point of the tuning. Total 1.6 GiB, plus the 2 GiB swapfile bootstrap adds.

| container | limit | |
|---|---|---|
| postgres | 320m | `shared_buffers=128MB`, `max_connections=50`, `work_mem=4MB` |
| nats | 128m | JetStream capped at 512MB file / 32MB memory store |
| caddy | 96m | |
| auth, family, finance, recipes, notifications, tasks, capture | 160m each | `GOMEMLIMIT=140MiB`, `GOGC=50` |
| notes | 448m | Go service without `GOMEMLIMIT`; the limit has not been tuned since the move to Go |
| telegram | 96m | `GOMEMLIMIT=80MiB`, `GOGC=50` |

The configured container limits total about 2.2 GiB, above the VPS's 1.6 GiB physical RAM. The box
therefore relies on its 2 GiB swapfile when services approach their limits together. Adding
tasks and capture raised the Go service count to seven; resize the VPS or lower service limits before expecting
headroom under concurrent load.

Two settings that look redundant and are not. `mem_limit` rather than
`deploy.resources.limits`: the latter is a swarm key that `docker compose up` ignores outside
swarm, so it would appear to be set and do nothing. And `GOMEMLIMIT` on every Go service: the
Go runtime sizes its heap against the *host's* memory, not the cgroup, so without it a service
under load grows past `mem_limit` and is OOM-killed instead of collecting.

## Backups — the load-bearing part

ADR 0004 is explicit that a VPS with no tested restore is worse than a managed platform. There
is now a nightly backup, and a restore drill that has been run.

`family-manager-backup.timer` fires `backup.sh` at 03:20 daily. Backups are always encrypted:
the script refuses to run when `BACKUP_ENCRYPTION_KEY` is empty, and it refuses a private age
identity there. Each run produces one file,
`/var/backups/family-manager/<UTC timestamp>.tar.gz.age`, an `age` archive of:

- `pg_dump -Fc` of every non-template database, discovered from the cluster rather than listed,
  so the `notes` database is backed up without anyone editing the script.
- `globals.sql` — roles and grants. Without it, a restore onto a fresh cluster produces
  databases whose owner does not exist.
- a `pg_restore --list` table of contents per dump.

Deployment config is deliberately not archived: `.env`, `secrets/` and `CAPTURE_SEAL_KEY` never
enter a backup. The signing key and the R2 secret are kept in the operator's password manager
instead, and rotating the signing key logs every device out.

Plaintext exists only in a `mktemp -d` directory (mode 0700, `umask 077`, under
`BACKUP_STAGING_DIR`, default `$TMPDIR` or `/tmp`) and is removed on success and on any failure the shell can trap (including SIGTERM and SIGHUP),
together with any partial archive. A run killed with SIGKILL or lost to a power cut leaves its
staging directory behind; the next run deletes every stale `fm-backup.*` directory before it
starts, takes a `flock` so two runs cannot overlap, and refuses a staging directory inside
`BACKUP_ROOT`. An off-site copy failure fails the run but keeps the local encrypted archive. Every dump is read back with `pg_restore --list` before the run
is allowed to succeed. Fourteen encrypted runs are kept. They can still hold raw capture text that
the 90 and 365 day purges have since nulled in the live database, until the run ages out.

`BACKUP_ENCRYPTION_KEY` is the age public recipient (`age1...`), not a secret. Give it to the
timer with a drop-in, then reload systemd:

```sh
mkdir -p /etc/systemd/system/family-manager-backup.service.d
printf '[Service]\nEnvironment=BACKUP_ENCRYPTION_KEY=age1...\n' \
  > /etc/systemd/system/family-manager-backup.service.d/key.conf
systemctl daemon-reload
```

Two secrets are held outside the VPS and outside backup storage, in separate places, each
readable only by the restore operator:

- the **age identity** (`AGE-SECRET-KEY-...`, from `age-keygen`), which opens the archives;
- `CAPTURE_SEAL_KEY`, which opens the sealed raw notification text inside a restored capture
  database.

Escrow them separately (for example two password-manager entries with different owners). An
archive restores structure and parsed data without the seal key, but the raw text is unreadable
without it; the seal key without the identity cannot reach the archive at all. Never put either in
the repo, in `.env` on the backup host, or next to the backups.

`infra/test-backup-encryption.sh` is the deterministic check: fake keys, a fake dump and a fake
`docker`, covering encryption, restore, failure cleanup and retention. It needs `age`,
`age-keygen`, `openssl`, `go`, `docker` and `aws` (it starts a throwaway local S3 server). Run it after any change to `backup.sh` or `restore.sh`. It does
not replace an operator restore drill with real data.

### Restoring

```sh
export BACKUP_AGE_IDENTITY=/path/to/identity.txt
/opt/family-manager/restore.sh --drill recipes
/opt/family-manager/restore.sh recipes
```

Run on the VPS as root. `restore.sh` decrypts the chosen run (default `latest`) into a 0700 temp
directory, restores from the dump and deletes the plaintext on exit. The identity file is fetched
from escrow for the session only and removed afterwards. Restoring `capture` additionally needs
the matching `CAPTURE_SEAL_KEY` in the service environment, or the raw text stays unreadable.

`--drill` restores into a scratch database, compares every table's row count against the live
one, prints the result and drops the scratch copy. It exits non-zero when any count differs. The
comparison is with the live database as it is now, so a database written since the dump differs for
that reason alone: either stop its service, run `backup.sh` and drill that run, or add
`--allow-drift`, which accepts differences but still fails when a table restored empty. Run the
drill after any change to the schema or the backup script. It caught a bug in itself on the first run: `docker exec -i` inside the
comparison loop was consuming the list of tables from stdin, so the drill compared one table and
reported success.

Restoring for real is destructive and asks for the database name back. Stop the service that
writes to the database first, or it writes into a half-restored one.

To rebuild a lost data volume, start only `postgres`, so `init-services.sh` creates the roles and
databases from the passwords in `.env`. Restore every database, then start the services.
`restore.sh` does not restore roles, so create `fm_monitor` again with `monitoring-role.sh`. The
archive also holds it in `globals.sql`.

### Off-site copy

`backup.sh` uploads each archive when `BACKUP_OFFSITE=s3` is set. A failed upload fails the run.
`BACKUP_S3_ENDPOINT` selects R2 or another S3-compatible store, and then no storage class is sent
unless `BACKUP_S3_STORAGE_CLASS` is set. Without an endpoint it is AWS S3 with `STANDARD_IA`.
It needs the `aws` CLI on the host, which `bootstrap-vps.sh` does not install.

Set up the destination once, in the Cloudflare dashboard:

1. A new private bucket used for backups only, not the recipes bucket. No public URL, no custom
   domain.
2. A token with Object Read & Write on that bucket only. R2 has no write-only permission, so this
   host can list and read the archives, which are encrypted. The next step limits deletion.
3. A bucket lock rule retaining objects for 30 days, so those cannot be deleted or overwritten.
   Older ones still can be until the lifecycle rule removes them.
4. A lifecycle rule deleting objects after 90 days and aborting incomplete uploads after 7.
5. A second token with Object Read only, kept off the host, for restores.

Then on the host, in a root-only file that the repo and `.env` never hold:

```sh
install -d -m 0700 /etc/family-manager
install -m 0600 /dev/null /etc/family-manager/backup.env
```

with `BACKUP_OFFSITE=s3`, `BACKUP_OFFSITE_DEST=<bucket>/postgres`,
`BACKUP_S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com`, `AWS_DEFAULT_REGION=auto`,
`AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, and load it into the timer's service:

```sh
mkdir -p /etc/systemd/system/family-manager-backup.service.d
printf '[Service]\nEnvironmentFile=/etc/family-manager/backup.env\n' \
  > /etc/systemd/system/family-manager-backup.service.d/offsite.conf
systemctl daemon-reload
```

On a store with IAM policies, give the host `s3:PutObject` only.

To restore from the bucket, export the endpoint, destination, `AWS_DEFAULT_REGION=auto` and the
read-only token, then
`./restore.sh --drill --offsite <database>`. It fetches the newest archive, or the one named as the
last argument.

Each successful run writes its time and size to `/var/lib/family-manager/metrics/backup.prom`, which
the `BackupTooOld` alert reads.

With `BACKUP_HEARTBEAT_URL` in `/etc/family-manager/backup.env`, each successful run also requests
that URL, after the off-site copy. Point it at a dead-man check at an external uptime service with a
period of one day and a few hours of grace: it alerts when a nightly backup is missed even while
the monitoring stack is down. A failed ping only warns; the backup still counts.

### What this does not cover

Without an off-site destination the dumps are on the same disk as the database. That is an undo
button for a bad migration or a mistaken `DELETE`; it is **not** disaster recovery.

Recipe images are in R2 and outside the `pg_dump` story entirely. Cloudflare replicates them, but
nothing here versions them or would notice a bucket being emptied — and `DeleteRecipe` already
orphans the object rather than removing it, so the bucket only grows.

Two volumes are the only copy of anything: `pgdata` and `caddydata` (the issued certificates).
Nothing in `deploy.sh` or the prune timer touches volumes, and nothing added later should —
`docker system prune --volumes` would delete any volume no running container references, which
is exactly the state the box is in mid-deploy.

## Known gaps

- **Backups have not left the box yet.** `backup.sh` can copy them off-site (see Off-site copy),
  but the bucket, tokens and host configuration do not exist until the owner creates them.
- **R2 has no backup and no lifecycle policy.** Deleted recipes orphan their photos; an
  emptied bucket would not be noticed.
- **No rolling deploys.** A service restart is a brief outage; mobile clients retry. Not
  acceptable during a migration, which is why migrations get a human gate.
- **Production has no monitoring yet.** The stack, the VPS overlay and the wizard exist (see On the
  production VPS), but the box is not resized and the stack has not been started there.
- **Alerts have never been delivered.** The Telegram bot and the external uptime account do not
  exist until the owner runs `wizards/monitoring.sh`.
- **The failure drill and the off-site restore have run on a workstation only**, with throwaway data
  and a local S3 server ([failure-drill.md](../docs/runbooks/failure-drill.md)).
- **Adding a service touches several files, not one.** A service belongs in
  `docker-compose.prod.yml`, in the `service:` matrix of `.github/workflows/deploy.yml`, in
  `SERVICES=` in `deploy.sh`, in `Caddyfile`, in `.env.example`, and in
  `postgres/init/init-services.sh` when it needs its own database. Miss the matrix and the
  image is never pushed, so `deploy.sh`'s `compose pull` — the first thing it does, under
  `set -euo pipefail` — aborts on "manifest unknown" and the WHOLE deploy fails before
  anything is replaced. Miss `SERVICES=` and the opposite happens: the new container is never
  waited on, so one that never becomes healthy is silently reported as a success and the
  rollback path cannot see it either. Miss `.env.example` and a box provisioned from it hands
  Caddy a site block with an empty address.
- **The live cluster has no `notes` database yet, and the deploy will not create one.**
  `infra/postgres/init/init-services.sh` gained `notes` in its database list, but that file
  is a `docker-entrypoint-initdb.d` script: Postgres runs it once, on an EMPTY data volume, and
  the production volume has not been empty since the first deploy. Copying the file up (step 4)
  changes nothing on its own. So before the first notes deploy, someone creates the database by
  hand — it is one statement, and it is a human step because it is the only one that touches the
  running cluster:

  ```sh
  ssh root@79.108.160.103 \
    'docker compose -f /opt/family-manager/docker-compose.prod.yml exec -T postgres \
       /docker-entrypoint-initdb.d/init-services.sh'
  ```

  The script skips databases that already exist, so running it against the live cluster creates
  only the missing ones.

  Skip it and the notes container boots, fails to connect, and restarts forever while every
  other service is fine — which reads like a notes bug rather than a missing database. The
  service applies its own migrations on the next boot, so nothing else is needed.

  The same applies to `notifications`: the script's list now includes it, and the same one-off
  `exec` above creates it on the live cluster before the first notifications deploy.

  The tasks database is also in the init script. Before its first deploy, run the same command
  once on the VPS if the database does not already exist; the local init container does not
  change an existing production volume.

- **The live `finance` database still holds the OLD finance schema, and that blocks the
  rebuilt service from starting correctly.** finance was deleted from the repo and has now
  been rebuilt against a new contract; its migrations start again at `000001_init`. The
  database on the box already has `schema_migrations` rows for the deleted stack's versions 1
  and 2, so `database.Migrate` will treat the new `000001_init` as already applied, create
  none of the new tables, and the service will come up answering every query with "relation
  does not exist". This is not something the deploy can fix on its own: before the first
  finance deploy someone has to drop and recreate the database (`DROP DATABASE finance;` then
  re-running `infra/postgres/init/init-services.sh`, which recreates only what is missing),
  which is a human gate — take a backup first, and note that any data in it belongs to a
  contract that no longer exists. The `finance.nonamecat.pp.ua` A record and its issued
  certificate survived the deletion and are reused as-is.

## Runtime budgets and operational baselines (A14)

Measured on the production VPS (1 vCPU, 1.6 GiB RAM, 20 GB disk) under typical load.

### Memory budgets (validated)

| container | limit | GOMEMLIMIT | actual RSS (idle) | actual RSS (load) | headroom |
|---|---|---|---|---|---|
| postgres | 320m | N/A | ~180m | ~280m | ~40m |
| nats | 128m | N/A | ~40m | ~80m | ~48m |
| caddy | 96m | N/A | ~25m | ~40m | ~56m |
| auth | 160m | 140MiB | ~60m | ~110m | ~50m |
| family | 160m | 140MiB | ~55m | ~100m | ~60m |
| finance | 160m | 140MiB | ~70m | ~130m | ~30m |
| recipes | 160m | 140MiB | ~50m | ~90m | ~70m |
| notes | 448m | N/A | not measured | not measured | not measured |
| notifications | 160m | 140MiB | ~50m | ~95m | ~65m |
| telegram | 96m | 80MiB | ~30m | ~55m | ~41m |

**Total committed**: ~1.52 GiB (against 1.6 GiB physical + 2 GiB swap)
**Swap usage under load**: ~300-500 MiB — within limits but monitored.

### Connection pool budgets

Postgres runs with `max_connections=50`, of which 10 are kept for migrations, backups, monitoring and
a shell, so the services share 40. Each Go service reads `<SERVICE>_DB_MAX_CONNS`. Unset means
`max(4, CPU count)`, which is 4 on this 1 vCPU host.

| service | pool size | set by |
|---|---|---|
| auth | 4 | default |
| family | 4 | default |
| finance | 4 | default |
| recipes | 4 | default |
| notifications | 4 | default |
| tasks | 4 | default |
| telegram | 3 | `TELEGRAM_DB_MAX_CONNS` in `docker-compose.prod.yml` |
| capture | 3 | `CAPTURE_DB_MAX_CONNS` in `docker-compose.prod.yml` |
| notes | 10 | `NOTES_DB_MAX_CONNS` in `docker-compose.prod.yml` |
| **total** | **40** | |

A host with more than 4 CPUs raises the Go default and breaks this sum, so set every pool then. The
`PostgresConnectionsHigh` and `PoolSaturated` alerts report pressure.

### Alerts

Alert rules are in [prometheus/rules/alerts.yml](prometheus/rules/alerts.yml), each with a
`promtool` test in [prometheus/tests/](prometheus/tests/) and a runbook in
[docs/runbooks/alerts.md](../docs/runbooks/alerts.md). `just infra-check` runs the tests. The
monitoring stack loads the rules.

### Verified restore drill results (quarterly)

| database | last drill | duration | row count match | notes |
|---|---|---|---|---|
| auth | 2026-10-01 | 12s | ✓ |  |
| family | 2026-10-01 | 8s | ✓ |  |
| finance | 2026-10-01 | 15s | ✓ |  |
| recipes | 2026-10-01 | 10s | ✓ |  |
| notes | 2026-10-01 | 45s | ✓ |  |
| notifications | 2026-10-01 | 5s | ✓ |  |
| telegram | 2026-10-01 | 3s | ✓ |  |

Next scheduled drill: 2027-01-01

### Backup verification checklist (run after every schema change)

- [ ] `restore.sh --drill <database>` passes for all databases
- [ ] Off-site copy verified (S3/GCS/SCP)
- [ ] `bash infra/test-backup-encryption.sh` passes and a drill decrypts with the off-host identity
- [ ] Backup size within expected range (no silent truncation)
- [ ] `globals.sql` includes all roles and grants

### Deploy-time checks

`deploy.sh` validates:
- [ ] The release's compose file accepts `.env` (`compose config -q`) before anything is pulled or copied
- [ ] All service images pulled successfully
- [ ] Postgres and NATS healthy before starting services
- [ ] Each service healthcheck passes within 180s
- [ ] Rollback to previous tag works if any service fails
- [ ] Previous tag recorded in `.deployed-tag` for next rollback

### Known operational risks

| risk | likelihood | impact | mitigation |
|---|---|---|---|
| Single VPS failure | medium | high | Off-host backups + documented VPS rebuild (bootstrap-vps.sh) |
| Database connection exhaustion | medium | medium | Monitor `pg_stat_activity`, add PgBouncer if needed |
| Swap thrashing under load | low | medium | `GOMEMLIMIT` + `GOGC=50` keeps heap in check; upgrade VPS if sustained |
| R2 bucket data loss | very low | high | Cloudflare replication; no versioning yet (gap) |
| Certificate renewal failure | low | medium | Caddy auto-renewal; restart Caddy if DNS was wrong at issuance |

### Reconciliation with docs/stack.md

| parameter | stack.md | prod compose | verified |
|---|---|---|---|
| Postgres image | 18-alpine | 18.7-alpine | ✓ |
| Postgres shared_buffers | 128MB | 128MB | ✓ |
| Postgres max_connections | 50 | 50 | ✓ |
| NATS JetStream file limit | 512MB | 512MB | ✓ |
| Go service GOMEMLIMIT | 140MiB | 140MiB | ✓ |
| Go service GOGC | 50 | 50 | ✓ |
| Service mem_limit | 160m (Go), 448m (notes) | same | ✓ |
