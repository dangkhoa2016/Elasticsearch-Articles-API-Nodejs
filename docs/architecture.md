# Architecture

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](architecture.vi.md)

```mermaid
flowchart LR
    UI[Vue 3 dashboard] -->|HTTPS REST and bearer| API[Express 5 API]
    API -->|Single writer| DB[(SQLite)]
    DB -->|Atomic pending IDs| SYNC[Search synchronization]
    SYNC -->|Private verified TLS| OS[(OpenSearch)]
    API -->|Validated search| OS
```

| Layer | Responsibility |
| --- | --- |
| HTTP | JSON validation, exact CORS, no-store, bearer authentication and RBAC |
| SQL | Articles, authors, categories, comments, authorships, article-category relations |
| Synchronization | Transactional pending IDs, serialized indexing and tombstones |
| Search | Strict query parameters, nested comments and text-safe highlights |
| Operations | Explicit offline initialization, provision, import and reconciliation |

SQLite is authoritative; OpenSearch is a derived projection. Startup checks the existing concrete index,
mapping, auto-create policy, pending replay and root count before listening. No implicit index creation or
stale search fallback. One writer and in-memory sessions deliberately exclude distributed guarantees.

Read [search contract](article-search.md), [synchronization](search-synchronization.md), security (`security.md`)
and deployment (`deployment.md`). No direct browser access to SQLite or OpenSearch.
