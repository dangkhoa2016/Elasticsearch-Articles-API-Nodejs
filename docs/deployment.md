# Backend deployment preparation

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](deployment.vi.md)

Status: managed deployment preparation, not a production deployment.
Infrastructure, public access, account provisioning and runtime recovery require
separate approval. This guide does not authorize changes to the search cluster.

## Managed topology

Use one Render Docker web service, one Node.js writer, and the existing
Bonsai managed OpenSearch 3.9.0 index over verified HTTPS. SQLite remains
authoritative; the Vue 3 frontend calls only the API. No self-hosted engine,
additional search index, VPS, JVM tuning or separate reverse proxy is needed.

| Render setting | Planned value |
| --- | --- |
| Compute | Starter (legacy name), 0.5c-512mb: 0.5 CPU, 512 MB RAM |
| Region | Virginia (near the existing US East search endpoint) |
| Instances | 1, no autoscaling |
| Persistent disk | 1 GB at /var/data |
| Auto-deploy | Off; deploy only an approved exact revision |
| Health check | GET / |
| Ingress | Render HTTPS; approved frontend origins only |

List-price estimate: $7 compute + $0.25 disk per month, excluding taxes,
workspace/usage charges and Bonsai. Verify actual checkout before provisioning;
memory, latency and bandwidth still need production measurement.
Free ephemeral storage is not suitable for the writable runtime database.
A disk is mounted only in the service runtime, not builds, pre-deploy commands
or one-off jobs. Disk-backed redeploys stop the old instance before replacement;
accept downtime rather than overlapping writers.

## Build and configuration

Render builds the existing Dockerfile from approved Git source. Local builds
remain optional and do not publish an image. Record the actual deployed revision
and image identity. Keep credentials and runtime files out of Git, build
arguments used by Dockerfile instructions, image layers, logs and frontend code.

    NODE_ENV=production
    HOST=0.0.0.0
    SQLITE_DATABASE_PATH=/var/data/content.sqlite3
    AUTH_USERS_FILE=/var/data/auth-users.json
    ELASTICSEARCH_URL=https://your-bonsai-host
    defaultIndex=<existing-approved-index>

Use the PORT assigned by Render. Inject ELASTICSEARCH_USERNAME and
ELASTICSEARCH_PASSWORD privately, separately from the HTTPS origin; set
ELASTICSEARCH_CA_FILE only if a trusted custom CA is needed. Set
CORS_ALLOWED_ORIGINS to exact approved origins (empty before frontend approval).
Keep TLS verification enabled and the existing concrete index policy/mapping
guard intact. See [security](security.md).

## First start: controlled bootstrap of the existing dataset

The normal entrypoint requires existing SQLite and account files and checks
the index before listening. Do not seed an empty disk or import into Bonsai.

Before provisioning, qualify the Docker image locally: runtime user node (UID
1000), home .ssh directory owned by node with mode 0700, and a working shell.
Stop if these prerequisites fail; qualify any separately approved packaging
change first. Local qualification does not prove actual Render SSH/SCP access.

1. After separate hosting approval, create the single disk-backed service with
   a temporary Docker Command override. Use a minimal HTTP maintenance process
   on the assigned PORT, without loading the app, database or search client.
   Its health response is not API acceptance. Do not start another writer.
2. Verify actual Render SSH/SCP access to that running instance and writable
   mount ownership for UID 1000. Stop before any transfer if either check fails.
3. With all business writers stopped, privately transfer the accepted SQLite
   snapshot to a new temporary destination on /var/data using authenticated
   SCP/SFTP with verified host identity. Never upload the source snapshot
   publicly. Verify the expected SHA-256, SQLite integrity, foreign keys,
   42,550 business rows, 5,000 articles, pending=0 and the accepted projection
   identity; ensure the existing index target and counts match without writes.
   Install the verified copy at /var/data/content.sqlite3 only if absent.
4. Provision explicitly approved accounts offline using stdin (see security);
   no default credentials. Keep DB and account files mode 0600, accessible to
   the non-root runtime user, and their directory private and writable.
5. Remove the temporary command override to restore the normal node bin/www
   command. Stop on missing files, target drift, nonempty pending queue or guard
   failure before activating the API. Do not import, reseed or manually replay
   merely to make startup pass. Do not expose a bootstrap process as the API.

The accepted snapshot is immutable; only its independent runtime copy may be
written by the approved API. Never start a stale SQLite snapshot against the
current index. Before first activation confirm exclusive writer ownership.

## Persistence, backup and acceptance

GET / is liveness, not continuous search readiness. Verify actual HTTPS startup,
auth/RBAC, CORS allow/deny, resource reads and representative search, then
restart persistence, session invalidation, shutdown and safe logs.
Do not introduce content-write fixtures without separate approval and quota checks.
The current entrypoint has no custom drain handler; verify termination behavior.

Keep coherent SQLite backups using the SQLite Backup API or an offline copy with
all required sidecars, plus a separate private account backup. Store backups
securely off the disk and test recovery independently. Render daily snapshots
are supplemental; do not use a raw disk restore as database recovery.
Git bundles protect source, not runtime data. Before restoring, stop writers and
verify SQL/index consistency; no automatic rollback or index mutation.
A committed SQL mutation must not be retried. Use the documented pending recovery
procedure only when separately authorized for the current target.

Record exact revision, actual endpoint, costs, resource/bandwidth measurements,
test results and limitations. Deploy the Vue 3 frontend only after API acceptance;
approve its exact CORS origin and access/data policy separately.

References:
- https://render.com/pricing
- https://render.com/docs/compute-plans
- https://render.com/docs/regions
- https://render.com/docs/disks
- https://render.com/docs/docker
- https://render.com/docs/ssh

### Free viewer-only demo (separate activation)

For an approved ephemeral demo, set the Docker Command to `node bin/free-demo.cjs`
and inject `CONTENT_DEMO_USERNAME` and `CONTENT_DEMO_PASSWORD` privately with the
existing search settings. Do not set SQLITE_DATABASE_PATH or AUTH_USERS_FILE.
Each start creates a new private SQLite database from the bundled fictional
generator, checks record counts, integrity, foreign keys and zero pending rows,
and provisions only a viewer. Runtime SQLite is read-only; startup never replays
pending changes, and the search transport permits only the existing index
guards, count and search. Existing index identity and data parity must be
accepted separately before activation. Sessions expire on restart; no content
writes, persistent disk or search import are supported in this mode.
