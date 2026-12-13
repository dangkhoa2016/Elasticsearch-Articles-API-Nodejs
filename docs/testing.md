# Testing and reproducibility

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](testing.vi.md)

Use Node 24 and Yarn Classic 1.22.22. From a clean checkout:

    yarn install --frozen-lockfile
    yarn seed:minimal
    yarn test

HTTP tests require `src/database/development.sqlite3` specifically; the full demo is not a substitute. Initialize only if that file is absent. Native tests cover transport, mapping/policy guards,
search contract, real loopback Express/SQLite authorization and synthetic initialization.
Search is simulated in native HTTP tests; do not interpret this as real-engine TLS qualification.
The synthetic generator's six source hashes and logical database rows are reproducible.
Run actual OpenSearch integration separately with a dedicated disposable engine, never a shared index.
Production HTTPS, persistent engine, least privilege and deployment checks require live verification.

GitHub Actions [workflow](../.github/workflows/check.yml) runs the native suite. Hosted CI and
production deployment are not claimed until observed on the published revision.
