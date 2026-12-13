# Backend deployment preparation

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](deployment.vi.md)

Status: local container packaging, not a production deployment. Select and approve the
hosting provider, budget, domain, OpenSearch patch version, and access policy
before provisioning. The application remains a single-writer Node.js REST API.

## Topology

Use one Linux VPS initially (proposed 4 vCPU, 8 GiB RAM, 75+ GB disk for the
synthetic demonstration). These are sizing estimates, not load-test results.
The host must support Docker and a dedicated OpenSearch node with
`vm.max_map_count >= 262144`. Do not change a shared host's kernel settings.
Use a supported OS, security updates, firewall, restricted SSH and backups.

- A trusted HTTPS reverse proxy is the only public entry point. Bind the API
  port to loopback for a host-based proxy, or use an isolated container network.
- One API container, one writer process, no replicas or overlapping releases.
  Stop the old writer before starting its replacement or running import/replay.
- SQLite and its sidecar files live in a writable, persistent directory, not
  the container layer. Keep the user file in a private persistent directory,
  mode 0600, owned by the runtime UID. The container runs as UID 1000 (node).
- OpenSearch is on a dedicated private network; do not publish ports 9200,
  9300 or 9600. Keep its data in a persistent volume. Enable the Security plugin
  with deployment-specific certificates, trusted CA and hostname verification.
  No demo certificates, demo users, disabled TLS verification or shared cluster.
- Keep the SQLite backup authoritative. Stop writers for an offline coherent
  backup (include SQLite sidecars if present), or use SQLite's backup API.
  Retain the private account file separately and test restore; the derived index
  can be rebuilt from SQLite. A Git bundle is not a runtime database backup.

Production must use a reviewed patched 2.19.x OpenSearch release; the historical
2.19.0 local test results apply only to that version. The vendor published
2.19.8 for security fixes in late 2026. Confirm current advisories and image
digest, then run scoped compatibility and private TLS tests on the chosen patch.

## Build

Use a clean checkout containing the Dockerfile and .dockerignore.

    docker build -t content-api:local .

This multi-stage image uses Node 24 on Debian Trixie, frozen Yarn Classic
1.22.22, production dependencies, and a non-root runtime. The build checks that
the sqlite3 native module loads. Build contexts must not contain private files.
Use the inspected image digest for deployment instead of an unreviewed mutable
tag. Record the exact source revision and base image digest when accepting the
packaging. The local build does not publish or push an image.

## Runtime configuration (values are examples/placeholders, not credentials)

    NODE_ENV=production
    HOST=0.0.0.0
    PORT=8080
    SQLITE_DATABASE_PATH=/data/full-demo.sqlite3
    AUTH_USERS_FILE=/data/users.json
    ELASTICSEARCH_URL=https://opensearch:9200
    defaultIndex=content_articles
    ELASTICSEARCH_CA_FILE=/trust/root-ca.pem

Inject ELASTICSEARCH_USERNAME and ELASTICSEARCH_PASSWORD privately. Supply
CORS_ALLOWED_ORIGINS as exact approved frontend origins, or leave empty before
frontend deployment. Never put secrets in VITE variables, Git, image layers,
URLs, or logs. Mount the CA certificate read-only; never share the CA private
key or OpenSearch admin certificate/key with the API. Keep runtime credentials
restricted to the concrete index and the read-only cluster settings guard;
use a separate provisioning identity for explicit index creation.

The following commands are operator templates, not executed provisioning.
Define IMAGE, DATA_DIR, TRUST_DIR, PRIVATE_NETWORK, RUNTIME_ENV and
IMPORT_ENV explicitly before using them. Keep env files private (0600).
Create DATA_DIR (0700, UID 1000) on persistent storage. TRUST_DIR contains only
the appropriate public CA certificate. RUNTIME_ENV and IMPORT_ENV must point to
the same SQLite path, HTTPS search host and concrete index; the import identity
has separate provisioning permissions.

First initialization only, while the API is stopped, using a new database path:

    docker run --rm --network none \
      --mount "type=bind,src=$DATA_DIR,dst=/data" "$IMAGE" \
      yarn seed:full /data/full-demo.sqlite3

Provision the requested role offline using stdin (see security.md). Example local admin:

    read -r -s -p "Choose a password: " password; printf "\n"
    printf "%s\n" "$password" | docker run --rm -i --network none \
      -e AUTH_USERS_FILE=/data/users.json \
      --mount "type=bind,src=$DATA_DIR,dst=/data" "$IMAGE" \
      node src/manual/provision-user.js local-admin admin
    unset password

Never add permanent default credentials or recreate SQLite on startup. Once the dedicated
TLS engine has been securely configured, with action.auto_create_index=false,
explicitly import while the API is stopped:

    docker run --rm --network "$PRIVATE_NETWORK" --env-file "$IMPORT_ENV" \
      --mount "type=bind,src=$DATA_DIR,dst=/data" \
      --mount "type=bind,src=$TRUST_DIR,dst=/trust,readonly" "$IMAGE" \
      yarn search:import

Then use one API container with the runtime identity and the same mounts,
behind the approved reverse proxy. Do not expose the API port directly to the
Internet. For a host-based proxy, publish 127.0.0.1:8080:8080 only; otherwise
use the private ingress network. For a host-based proxy:

    docker run -d --name content-api --init \
      --network "$PRIVATE_NETWORK" --env-file "$RUNTIME_ENV" \
      -p 127.0.0.1:8080:8080 \
      --mount "type=bind,src=$DATA_DIR,dst=/data" \
      --mount "type=bind,src=$TRUST_DIR,dst=/trust,readonly" "$IMAGE"

Omit -p if the proxy uses an isolated container network. Use --init and stop the old container before
replacement. Verify active-request draining and process termination in the
actual deployment; the current bin/www does not install a custom drain handler.

GET / is the existing liveness endpoint. Startup waits for SQLite and index
checks before listening. Liveness is not a continuous dependency readiness
check. An actual search request verifies dependency health. Do not restart-loop
blindly on a missing index or pending error. In recovery stop writers, use
reconcile-search.js with the same runtime configuration, and verify parity. Do
not retry a committed SQL mutation.

## Acceptance before frontend deployment

1. Approve provider and exact budget, region, public API hostname and access
   policy; confirm persistent filesystem, JVM resources and kernel settings.
2. Verify exact image identity, no private build context, TLS chain/hostname,
   no public search ports, least privileges, and actual HTTPS ingress.
3. Initialize only new synthetic data (14,530 rows). Explicit import; verify
   root/nested/relations parity and pending=0.
4. Test auth, RBAC, allowed and denied CORS, health, CRUD and nested search;
   verify denied actions do not write, and no secrets in logs.
5. With writers stopped, verify restart/replacement and persistence for SQLite,
   auth file and engine. Test pending synchronization/recovery without repeating
   a committed mutation. Test offline restore and safe process shutdown.
6. Record test results, source/image identity, endpoint and limitations.
   Only after backend passes, configure the exact HTTPS API base and approved
   frontend origin. Then build and deploy the Vue 3 static frontend separately.

References:
- https://docs.opensearch.org/latest/install-and-configure/install-opensearch/docker/
- https://opensearch.org/blog/mitigating-cve-2026-114938-in-self-managed-opensearch-deployments/
- https://www.ovhcloud.com/asia/vps/
- https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- https://render.com/docs/disks
- https://docs.railway.com/pricing/plans
