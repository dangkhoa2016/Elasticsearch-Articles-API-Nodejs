# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](CHANGELOG.vi.md)

## [1.0.0] - 2026-12-20

First tagged release.

### Added

- Authenticated Express REST API with paginated CRUD for articles, authors, categories, comments and authorships, plus relationship reads.
- Full-text article and comment search (`GET /api/search/articles`) with scopes, author, category, date and share filters, sorting and highlights. Queries are built server-side from a strict allowlist, and search fails closed on partial or inconsistent engine responses.
- Role-based access (viewer, editor, admin), one-hour sessions, offline account provisioning, explicit CORS, rate limiting and safe error logging.
- SQLite as the source of truth with transactional pending-index records; `yarn search:import` and `node src/manual/reconcile-search.js` keep the search index in sync, and `503 SEARCH_SYNC_PENDING` is returned while it lags.
- Deterministic synthetic dataset of 42,550 fictional records with SHA-256 checks and `yarn seed:minimal` / `yarn seed:full` profiles; see the [dataset documentation](datasets/synthetic/README.md).
- Non-root multi-stage Docker image, `yarn check` (syntax, ESLint, tests), CI on Node.js 24 and Dependabot.
- Bilingual English/Vietnamese documentation, community files and issue/pull-request templates.

### Verified engines

- Elasticsearch 8.19.26 / 9.6.0 (client 8.19.2)
- OpenSearch 2.19.0 / 3.9.0 (client 3.10.0)

Tested against isolated engines; managed-provider TLS/auth and deployment acceptance remain separate. No hosted deployment is announced.

[1.0.0]: https://github.com/dangkhoa2016/Elasticsearch-Articles-API-Nodejs/releases/tag/v1.0.0
