# Troubleshooting

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](troubleshooting.vi.md)

| Symptom | Safe action |
| --- | --- |
| SQLite native module does not load | Use the supported Node 24 / Debian Trixie image; verify libc compatibility, not an arbitrary downgrade |
| Startup exits | Verify explicit DB, private user file, HTTPS engine credentials, CA, policy, mapping and count |
| Index missing | Stop writers; import into the intended concrete index explicitly |
| SEARCH_SYNC_PENDING | SQL committed; do not repeat the mutation. Stop writers and reconcile |
| SEARCH_UNAVAILABLE | Verify engine availability, mapping, pending count and document parity |
| 401 after restart | Sign in again; sessions are memory-only |
| 403 with browser | Check role and exact CORS origin; no wildcard |
| Demo initializer refuses | Use a new absolute database path; never overwrite existing data |

See [security](security.md), [recovery](search-synchronization.md) and [deployment](deployment.md).
Report sanitized logs and exact revision; do not share secrets or private data.
