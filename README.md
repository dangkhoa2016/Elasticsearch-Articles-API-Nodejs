# Elasticsearch Articles API — Node.js

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](README.vi.md)

<p align="center">
  <a href=".github/workflows/check.yml"><img alt="CI configuration" src="https://img.shields.io/badge/CI-configured-586069"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-green.svg"></a>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white">
  <img alt="Express" src="https://img.shields.io/badge/Express-5.3-404040?logo=express">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-persistent-003B57?logo=sqlite&logoColor=white">
  <img alt="OpenSearch" src="https://img.shields.io/badge/OpenSearch-2.19-005EB8?logo=opensearch">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-non--root-2496ED?logo=docker&logoColor=white">
  <img alt="Version" src="https://img.shields.io/badge/package-1.0.0-orange">
  <img alt="Docs" src="https://img.shields.io/badge/Docs-EN%20%7C%20VI-informational">
</p>

An authenticated Express REST API for articles, authors, categories, comments and authorships. SQLite is the source of truth and OpenSearch is its derived search index. The companion Vue 3 dashboard communicates through REST only.

## At a glance

| Component | Profile |
| --- | --- |
| Runtime | Node.js 24, Express 5.3 |
| ORM / database | Sequelize 6, SQLite 3 driver |
| Search engine | OpenSearch 2.19.x; local baseline 2.19.0 |
| Auth | Opaque bearer, viewer/editor/admin RBAC |
| Demo | 14,530 fictional records, generated on demand |
| Deployment | Non-root Docker, single writer, HTTPS/private TLS required for production |
| Status | No published release or verified production hosting |

## Architecture

```mermaid
flowchart LR
    A[Vue 3] -->|REST| B[Express API]
    B --> C[(SQLite)]
    C --> D[Pending index IDs]
    D --> E[(OpenSearch)]
    B --> E
```

See the [architecture guide](docs/architecture.md).

## Features

- Paginated CRUD, relationship reads, role-based authorization and input validation.
- Full-text article and nested-comment search, exact author/category filters, date/share filters, sorting and text-safe highlights.
- Offline user provisioning, one-hour opaque sessions, explicit CORS and safe errors.
- Transactional pending-index records, explicit import/replay and fail-closed search.

## Local quickstart

Requires Node.js 24, Yarn Classic 1.22.22, a dedicated OpenSearch engine and Docker for the example below. The locally verified baseline is OpenSearch 2.19.0; use a reviewed patched 2.19.x release for deployment. Work from a checkout of this revision. Only after this revision has been published to the official repository, use:

```sh
git clone https://github.com/dangkhoa2016/Elasticsearch-Articles-API-Nodejs.git
cd Elasticsearch-Articles-API-Nodejs
```

```sh
yarn install --frozen-lockfile
```

Choose **one** seed profile for a new database. Minimal is required for native tests; full is recommended for interactive exploration (1,000 articles, 200 authors, 30 categories and 10,000 comments).

```sh
# Minimal (tests and first request)
yarn seed:minimal
# OR full (interactive demo)
# yarn seed:full
```

Set `SQLITE_DATABASE_PATH` to the database you chose before importing into OpenSearch and starting the API. Both modes refuse to overwrite existing data. Generated databases are ignored by Git. The full demo uses deterministically generated fictional CSV/JSONL records, requires no AI service or API key, and is not a real news corpus. See [dataset documentation](datasets/synthetic/README.md). Alternatively, use an authorized compatible SQLite database.

Use `yarn seed:generate` to export the six verified CSV/JSONL files into `datasets/synthetic/generated/`. The seed commands default to the local paths above (minimal: `src/database/development.sqlite3`, full: `src/database/full-demo.sqlite3`); pass a new absolute database path to either seed command to override the default. Production requires an explicit destination. Import only with the chosen database and dedicated search index configured, while the API writer is stopped.

Use a dedicated OpenSearch instance with effective `action.auto_create_index=false`. Example **local testing only**:

```sh
docker run -d --name content-demo-opensearch \
  -p 127.0.0.1:9200:9200 --memory 1800m \
  -e discovery.type=single-node \
  -e action.auto_create_index=false \
  -e node.store.allow_mmap=false \
  -e DISABLE_SECURITY_PLUGIN=true \
  -e OPENSEARCH_JAVA_OPTS="-Xms512m -Xmx512m" \
  opensearchproject/opensearch:2.19.0
```

Never forward or expose this insecure test engine. Check readiness with `curl --fail --silent --show-error "http://127.0.0.1:9200/_cluster/health?wait_for_status=yellow&timeout=30s"`; wait for yellow or green with `timed_out: false`. Choose an unused index and export configuration in Bash:

```sh
export NODE_ENV=development
export HOST=127.0.0.1 PORT=8080
export ELASTICSEARCH_URL=http://127.0.0.1:9200
export defaultIndex=content_demo_articles
# For the full demo, use "$PWD/src/database/full-demo.sqlite3" instead.
export SQLITE_DATABASE_PATH="$PWD/src/database/development.sqlite3"
umask 077
private_dir=$(mktemp -d)
export AUTH_USERS_FILE="$private_dir/users.json"
export CORS_ALLOWED_ORIGINS=http://127.0.0.1:5173
read -r -s -p "Choose a password: " password; printf "\n"
printf "%s\n" "$password" | node src/manual/provision-user.js local-admin admin
unset password
yarn search:import
node bin/www
```

Use a password of 12–256 UTF-8 bytes. Keep the account file private and available for restarts. Provision viewer/editor accounts offline with the same utility. Do not regenerate the database on restart. `node bin/www` runs in the foreground; `yarn dev` is the watch-mode alternative. `yarn start` requires production configuration.

### Try the API

In a second terminal, run `curl --fail http://127.0.0.1:8080/`. Expect HTTP 200 and `Content Management API`. With Python 3 installed, the following example prompts for the password, keeps the token in process memory, lists articles, searches the minimal demo and logs out. For full demo, an unfiltered search should return 1,000 articles; the example prints totals, not credentials.

```sh
python3 - <<'PYAPI'
import getpass, json, urllib.request

base = "http://127.0.0.1:8080/api"
def request(path, token=None, payload=None, method="GET"):
    headers = {"Authorization": "Bearer " + token} if token else {}
    body = None
    if payload is not None:
        body = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json"
    with urllib.request.urlopen(
        urllib.request.Request(base + path, data=body, headers=headers, method=method),
        timeout=15,
    ) as response:
        raw = response.read()
        return json.loads(raw) if raw else None

token = request("/auth/login", payload={
    "username": "local-admin", "password": getpass.getpass("Password: ")
}, method="POST")["token"]
try:
    print("Articles:", request("/articles?take=1&showTotal=true", token)["total"])
    print("All search:", request("/search/articles?size=1", token)["total"])
    print("Comment matches:", request("/search/articles?q=invented&scope=comments", token)["total"])
finally:
    request("/auth/logout", token, method="POST")
PYAPI
```

For the minimal demo all three totals are 1. When finished, stop the API with Ctrl+C and run `docker stop content-demo-opensearch`. The companion Vue 3 dashboard is separate and is not required for this example.

## REST contract

Except GET / (health), all paths are prefixed with /api.

| Method | Path | Access |
| --- | --- | --- |
| POST | /auth/login | Public, JSON username/password |
| GET | /auth/me | Authenticated |
| POST | /auth/logout | Authenticated |
| GET, HEAD | /{resource}, /{resource}/:id | Viewer, editor, admin |
| POST | /{resource} | Editor, admin |
| PUT, PATCH | /{resource}/:id | Editor, admin, full editable payload |
| DELETE | /{resource}/:id | Admin |
| GET | /authors/:id/articles, /categories/:id/articles | Authenticated |
| GET | /articles/:id/comments | Authenticated |
| GET | /search/articles | Authenticated |

Resources: articles, authors, categories, comments, authorships. Protected requests require an Authorization Bearer header. PUT and PATCH both use replacement semantics. Article relations are numeric ID arrays. GET/HEAD and valid PUT/PATCH for a missing record return HTTP 404 NOT_FOUND; DELETE remains idempotent (no GET alias). Lists support skip, take (1–50), showTotal and resource-specific filters.

See [Search](docs/article-search.md), [Security](docs/security.md) and [Synchronization](docs/search-synchronization.md). On HTTP 503 SEARCH_SYNC_PENDING, SQL has committed: do not repeat the mutation. Stop writers and run node src/manual/reconcile-search.js with the same exported configuration.

## Verification and deployment

```sh
test -f src/database/development.sqlite3 || yarn seed:minimal
yarn test
```

Native tests use disposable SQLite and simulated search transport. This is a single-writer application with in-memory sessions and rate limits. Production requires HTTPS ingress, verified OpenSearch TLS, a private engine, minimum privileges and safe logging. Local tests do not certify production security.

## Documentation and contributions

- [Documentation index](docs/README.md) — architecture, search, security and data.
- [Testing](docs/testing.md) · [Docker and deployment](docs/deployment.md) · [Troubleshooting](docs/troubleshooting.md).
- [Contributing](.github/CONTRIBUTING.md) · [Support](.github/SUPPORT.md) · [Security policy](.github/SECURITY.md).
- [Changelog](CHANGELOG.md). The initial history was reconstructed from the earlier implementation; its dates are a reconstructed sequence, not original development timestamps.

**Author:** Đăng Khoa ([dangkhoa2016](https://github.com/dangkhoa2016)) · i.am@dangkhoa.dev.

## License and data

Application code: [MIT](LICENSE). Third-party dependencies retain their own licenses. No third-party article/comment corpus is distributed. See [Data policy](docs/data-policy.md).
