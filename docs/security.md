# Backend authentication and security contract

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](security.vi.md)

## Provisioning and runtime configuration

There is no default account or public registration. Provision users offline with
the API stopped, one operator at a time. Keep the users file outside the source
tree, in a private directory accessible only to the runtime user. Use an absolute
path and mode 0600. The provisioning utility reads a password from stdin (12–256
UTF-8 bytes), creates a random salt and scrypt hash, and rejects duplicate names.
Do not supply a real password as a command-line argument, commit user files or
put credentials in a frontend environment variable. For Bash, with tracing off:

    export AUTH_USERS_FILE=/absolute/private/path/to/users.json
    read -r -s -p 'Password: ' password; printf '\n'
    printf '%s\n' "$password" | node src/manual/provision-user.js chosen-user viewer
    unset password

Valid roles: viewer, editor, admin. Change/revoke accounts offline and restart
the API to reload configuration and invalidate existing sessions. The utility
only adds users; it is not an account-management service. Do not edit the file
concurrently. Password material and hashes must not enter evidence archives.

| Variable | Contract |
| --- | --- |
| AUTH_USERS_FILE | Required for API startup; private JSON array, max 100 users/64 KiB |
| SQLITE_DATABASE_PATH | Absolute existing runtime DB file; required in production; local default is generated development seed |
| CORS_ALLOWED_ORIGINS | Comma-separated exact HTTP(S) origins, no wildcard; empty means no cross-origin browser access |
| HOST / PORT | Default 127.0.0.1 / 8080 |
| ELASTICSEARCH_URL | Explicit HTTPS URL in production; HTTP only loopback in nonproduction |
| defaultIndex | Explicit concrete lowercase index in production; case-sensitive variable name |
| ELASTICSEARCH_USERNAME / ELASTICSEARCH_PASSWORD | Both required in production; injected privately; never embed in URL |
| ELASTICSEARCH_CA_FILE | Optional absolute trusted CA bundle path for private TLS |

Use an independent runtime copy of the SQLite seed, not an accepted source
snapshot. Export runtime variables before running the API, import or replay.
Development .env.local is loaded by bin/www and import.js; replay reads the
exported environment directly. Production does not load .env.local automatically.
For a new empty index only, run an explicitly approved import with the API stopped.
For an accepted managed SQLite/index pair, do not reimport or reseed. Start only
when the index policy, mapping, pending and count checks succeed. See search-synchronization.md.
The insecure loopback OpenSearch engine is only for local development/testing;
use NODE_ENV=test for isolated tests. Never expose it through a forwarded port.
Production requires verified TLS, a protected search endpoint (managed HTTPS
or a private engine network), least-privilege credentials restricted to the
intended index and the read-only cluster settings
needed by the index guard. Use a separate provisioning identity for index creation.
These permissions and the production TLS handshake require deployment-specific
verification; configuration checks alone are not proof.

## HTTP API

POST /api/auth/login: JSON object containing exactly username and password.
Successful response: token (opaque), expiresAt (Unix milliseconds), user with
username and role. Send Authorization: Bearer followed by the token on protected
requests. GET /api/auth/me returns the user object. POST /api/auth/logout returns
204 and revokes the current session. Never put tokens into URLs, localStorage,
logs, cache keys or analytics; do not send credentials across endpoint changes or
redirects. Use HTTPS for browser-facing production ingress, terminated at a
trusted ingress (such as Render's managed HTTPS proxy), with the application
bound to the hosting platform's required interface. There is no cookie auth.

All five resource routers and search require authentication. All roles can read;
editor/admin can POST, PUT and PATCH; only admin can DELETE resources. Relation
edits by editors remain permitted through authorized updates. Unknown methods
are denied. Legacy GET/HEAD deletion aliases are absent. CORS is not a
replacement for authentication. Allowed browser origins get exact origin
headers, preflight and no ambient cookie credentials. Sensitive API responses
are no-store.

401: missing/invalid/expired session or invalid login. 403: insufficient role
or disallowed origin. 400: invalid request; 415: wrong media type; 413: body
too large. 429: login limit (Retry-After: 60). The search error and committed
SEARCH_SYNC_PENDING response are preserved. A committed SQL mutation must not
be retried automatically; query its ID and reconcile search.

POST uses validated fields with existing defaults. PUT and PATCH both use
replacement semantics and require every editable field; absent article relation
arrays are rejected rather than silently unlinking data. Explicit empty arrays
remain intentional unlink operations. IDs are positive safe integers; list
pagination and field sizes are bounded; unknown/duplicate query parameters and
unknown body fields are rejected. Login accepts JSON up to 4 KiB, content up to
1 MiB; compressed request bodies are unsupported. Article content max 500,000
characters, abstract and comment body 100,000, labels 255, relation arrays 1,000
unique IDs. CRUD skip max 1,000,000 and take max 50. Search retains its own
strict query contract (article-search.md).

## Limits and operational responsibilities

One process only: sessions have fixed one-hour lifetimes, max 1,024 active
sessions, and are lost on restart. Token digests, not raw tokens, are stored in
memory. The global login limit is 30 attempts per minute and two concurrent
password derivations; an aggressive client can temporarily consume that budget.
No durable/distributed rate limiting, account management, refresh tokens,
MFA or SSO. These are deliberate limits of the single-process implementation.

HTTP request logs contain only a bounded method, status and duration; the pending synchronization warning is fixed text. No URLs, query strings, headers or body data are logged. Server request/response body and header debug logging and raw OpenSearch
transport listeners are removed; SQL logging is disabled. Operational manual
scripts outside the API may display sample data and should not be exposed.
Configure reverse proxies and infrastructure not to log authorization headers,
passwords or sensitive query strings. No credentials in source or test evidence.

Run yarn test for native regression; security HTTP tests use a real loopback
Express server and a disposable SQLite copy with simulated OpenSearch transport.
They are not production security certification or a live OpenSearch TLS test.
The frontend uses authenticated transport. Production deployment configuration
verification remains necessary.

GET/HEAD and valid PUT/PATCH of a missing record return 404 NOT_FOUND; these writes do not commit SQL. DELETE remains idempotent.
