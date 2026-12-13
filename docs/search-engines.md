# Search engine configuration

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](search-engines.vi.md)

The independent compatibility candidate selects one search engine per backend
process. SQLite remains the authoritative business store. OpenSearch 3.10.0
client is retained; Elasticsearch uses the official 8.19.2 client. Server
versions are supported only after actual engine qualification, not solely from
client compatibility claims.

Set SEARCH_ENGINE to opensearch (default) or elasticsearch. SEARCH_URL,
SEARCH_USERNAME, SEARCH_PASSWORD, SEARCH_INDEX and SEARCH_CA_FILE are the
preferred configuration names. Existing ELASTICSEARCH_* and defaultIndex
settings remain valid; conflicting values are rejected. Production requires
HTTPS, explicit credentials and certificate verification.

Elasticsearch requires a dedicated namespace with no matching composable or
legacy templates, and action.auto_create_index must deny that namespace.
Template inspection permissions are mandatory; a denied or malformed response
fails closed. Provision the exact registry for the selected engine separately.
Never reuse a protected historical index as a writable generation or switch
engines while a runtime is active. No dual-write or provider migration is
performed. OpenSearch's existing generation contract remains unchanged.
