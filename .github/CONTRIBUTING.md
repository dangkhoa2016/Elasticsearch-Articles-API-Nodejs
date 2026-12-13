# Contributing

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](CONTRIBUTING.vi.md)

Keep changes focused, reproducible and reviewable. Preserve the REST contract, single-writer design,
data licensing, and existing attribution. Use small logical commits and accurate timestamps; do not
weaken fail-closed checks just to make a test pass.

Run the [native checks](../docs/testing.md) on a clean synthetic database and `git diff --check`.
Changes to search, TLS, persistence or deployment require relevant integration tests separately.
Never commit real credentials, private corpus, runtime databases or internal logs.

Use the issue templates and describe behavior changes, migration impact, verification and limitations.

The initial history was reconstructed from the earlier implementation; reconstructed timestamps are not original development times. Use actual timestamps for new contributions.

On GitHub, append `template=vietnamese.md` to the new pull-request URL to select the Vietnamese template; English is the default.
