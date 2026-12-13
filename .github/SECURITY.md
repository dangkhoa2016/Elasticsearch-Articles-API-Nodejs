# Security policy

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](SECURITY.vi.md)

Report suspected vulnerabilities privately using GitHub private vulnerability reporting if enabled, or
email i.am@dangkhoa.dev with affected revision, component, minimal reproduction and impact.
Do not post secrets, private data or exploitable details in public issues.

Security fixes target main and supported releases where applicable; historical revisions are not guaranteed backports.
Critical boundaries are exact CORS, opaque bearer sessions, server-side RBAC, input limits,
private OpenSearch TLS, concrete index policy, one SQLite writer and safe logs.
See [security contract](../docs/security.md) for runtime configuration and limitations.
