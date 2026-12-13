# Testing and reproducibility

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](testing.vi.md)

Use Node 24 and Yarn Classic 1.22.22. From a clean checkout:

    yarn install --frozen-lockfile
    yarn run check
    yarn test:coverage

Tests create and remove isolated temporary SQLite fixtures automatically; no development database or seed command is required. `yarn syntax` validates JavaScript and JSON, `yarn lint` runs ESLint, `yarn test` runs unit and integration tests, and `yarn test:coverage` reports native coverage. Native tests cover transport, mapping/policy guards,
search contract, real loopback Express/SQLite authorization and synthetic initialization.
Search is simulated in native HTTP tests; do not interpret this as real-engine TLS qualification.
The synthetic generator's six source hashes and logical database rows are reproducible.
Run actual OpenSearch integration separately with a dedicated disposable engine, never a shared index.
Production HTTPS, persistent engine, least privilege and deployment checks require live verification.

GitHub Actions workflow (`.github/workflows/check.yml`) runs syntax validation, lint and the native suite with coverage. Hosted CI and
production deployment are not claimed until observed on the published revision.
