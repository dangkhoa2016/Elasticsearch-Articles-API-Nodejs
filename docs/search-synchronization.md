# Search synchronization and recovery

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](search-synchronization.vi.md)

SQLite is the source of truth. OpenSearch is a derived search index. The application preserves the index mapping and successful REST payloads.

## Write contract

Article, comment and authorship mutations and author/category updates or
deletions that affect articles record the affected article IDs in
search_pending_articles in the same SQLite transaction as the change.
A deleted article ID is a tombstone, so the pending table deliberately has no
foreign key to articles. The existing Sequelize schema initialization creates
this small table without replacing the six business tables.

After commit the application serializes synchronization within one API writer
process, reads the current article through the existing serializer, and indexes
or deletes by article ID. Moving a comment or authorship queues both old and new
parents; identical parent IDs are deduplicated. Index requests wait for refresh
visibility and reject incomplete or failed bulk responses. Pending IDs are
removed only after all operations for that synchronization succeed.

If SQL committed but search synchronization (or clearing the pending rows)
failed, HTTP 503 contains code SEARCH_SYNC_PENDING, sqlCommitted=true,
retryMutation=false, resource, id and articleIds. The caller must not repeat
the mutation automatically; query the existing record using its ID instead.
A successful replay is idempotent at the search-document level, not a general
HTTP POST idempotency guarantee. Invalid parent or duplicate authorship
requests are rejected before SQL commit with HTTP 400 or 409 respectively.

## Bootstrap and recovery

Supply the actual private OpenSearch endpoint in ELASTICSEARCH_URL and its
explicit index name in defaultIndex (case-sensitive). Keep the API and index
private. Never use the test index as a production target.

For a new empty index and existing SQLite data, stop the API/writers and run:

    yarn search:import

The command reads from the configured SQLite database and uses checked bulk
indexing. It does not delete unexpected documents; if the root count is
wrong, it exits unsuccessfully. Import is not a general repair of arbitrary
external index corruption. First export the environment for the isolated test
or secure deployment as described in security.md.

Startup initializes the schema, verifies the existing index policy and mapping, replays pending IDs, and checks the root
document count against SQLite before listening. A missing/unavailable index
or count mismatch prevents readiness (a fresh empty index must be imported).
Equal counts are not proof of complete payload equality.

For manual recovery, stop the API and any other writers, then run:

    node src/manual/reconcile-search.js

The CLI requires an explicit endpoint and index and refuses a missing target.
It retries pending IDs, not the original SQL mutations. A nonzero exit leaves
unprocessed pending IDs recoverable. Replay again after the cause is resolved.
A second successful replay of an empty queue reports reconciled=0.

## Boundaries

This is a single-writer process design, not a distributed lock, background
worker, distributed transaction or multi-instance guarantee. A database
commit may be visible before search catches up; do not claim atomicity across
stores. Do not run manual import/replay concurrently with API writers.
There is no automatic polling worker or POST idempotency-key contract.
The Vue dashboard recognizes committed/pending receipts and warns on ambiguous
outcomes. Search REST is documented in article-search.md. The backend
authentication and request protection contract is documented in security.md.
Deployment-specific security verification remains necessary.

## Dedicated OpenSearch policy

Set action.auto_create_index=false in the dedicated cluster configuration before
importing. The application verifies the effective value (transient overrides
persistent, which overrides defaults), and the expected mapping before writes,
startup and manual replay. The API never creates a missing index; only the
explicit import command does. This is a deliberate deployment prerequisite:
do not apply a cluster-wide change to a shared cluster. The engine setting
prevents the check/write race from silently recreating the index, assuming
operators do not change that policy concurrently. Do not delete/recreate an
index or change its settings while API writers run except in isolated tests.
If an index is lost, stop writers, explicitly import the SQLite snapshot into
the correct target, then reconcile pending IDs and verify payload parity.

When upgrading from a revision before author-name normalization, stop the writer and import SQLite into a new dedicated index; verify results before switching configuration. A document-count check alone does not detect changed author names.
