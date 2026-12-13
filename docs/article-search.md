# Article Search REST contract

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](article-search.vi.md)

GET /api/search/articles; SQLite CRUD routes remain unchanged. Query parameters
are single strings (duplicate or unknown parameters rejected). All strings
must be free of ASCII control characters. The server constructs all DSL.

| Parameter | Semantics |
| --- | --- |
| q | Trimmed, up to 200 characters, empty/omitted means match all |
| scope | all (default), title, abstract, content, comments |
| category | Exact case-sensitive category label (keyword), max 256 characters |
| author | Exact case-sensitive full name (authors.full_name.raw), max 511 |
| from / to | Valid YYYY-MM-DD, inclusive UTC calendar dates |
| min_shares | Nonnegative safe integer |
| sort | relevance (default), newest, oldest, shares |
| page / size | Positive integers, default 1/20, size <=50, page*size <=10000 |

Query uses analyzed match/multi_match, OR terms (not phrase/query_string);
all combines weighted title/abstract/content with nested comment body
(max nested score). Blank q matches all, including with filters. Filters AND.
No author/category IDs or comment IDs are inferred from indexed names.
Date sort puts missing last. Stable ID tie-break: newest ID descending,
other sorts ID ascending. Relevance score is engine-defined, not normalized.
Offset pagination is stable for unchanged index/query, not a snapshot across
requests. Empty or out-of-range valid page gives data=[] and exact total.
A window of 10000 results is supported, not cursor pagination.

Minimal demo example (one result): /api/search/articles?q=invented&scope=comments&sort=relevance&page=1&size=10

Response: {data:[{id,title,published_on,shares,score,highlights}],total,page,size,took}.
Nullable projected fields preserved; score null for non-relevance sorts;
took is engine milliseconds, excluding readiness checks and HTTP overhead.
highlights maps title/abstract/content/comments to arrays of fragments, each
an array of {text,matched}. Render text with interpolation/textContent only,
never raw HTML. Nested comments return up to two matching comments and up to
two fragments per comment; link the parent article, not a fabricated comment ID.
Source projection omits full body, comments, and relation payloads.

Invalid request: 400 INVALID_SEARCH_QUERY. Index unavailable, known pending
IDs, incompatible mapping, root-count mismatch, engine timeout/partial shard
failure or malformed response: 503 SEARCH_UNAVAILABLE; no raw engine errors
and no SQL fallback. Cache-Control: no-store. Search runs in existing
single-writer serialization so pending check and index query cannot race with
an in-process mutation. A dedicated index on a protected engine and an effective
policy denying automatic creation of that index are prerequisites. Engine search timeout 5s, transport request 8s (no retry);
guard requests and time queued behind a writer are separate from that budget.
No claim of protection from arbitrary external index corruption, concurrent
operators, or multiple API processes. No mapping migration.
