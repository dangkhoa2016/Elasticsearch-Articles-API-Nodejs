# Synthetic content management dataset

> 🌐 Language / Ngôn ngữ: **English** | [Tiếng Việt](README.vi.md)

Fictional deterministic records generated from AI-authored topic and phrase templates, without external corpus,
network, AI service, Faker, API key or GPU. These are invented scenarios, not independent news articles,
measurements or human opinions. Names and places are fictional; URLs use example.invalid. Not a factual or relevance benchmark.

| Generated file | Rows |
| --- | ---: |
| articles.jsonl | 1,000 |
| authors.csv | 200 |
| categories.csv | 30 |
| comments.jsonl | 10,000 |
| authorships.csv | 1,300 |
| articles_categories.csv | 2,000 |
| Total | 14,530 |

Eight topic groups; secondary categories are deterministic relation fixtures. CSV uses unquoted simple fields;
JSONL uses one object per line. IDs are local to this demo. Seed: 20261214.

From the repository root, after installing dependencies:

    yarn seed:full

This generates data in a private temporary directory and imports transactionally into a new SQLite file.
No generated data is tracked in Git. To export the same files into the default new directory or an existing empty absolute directory:

    yarn seed:generate

    # Explicit existing empty directory
    yarn seed:generate /absolute/path/to/empty-directory

The default export directory is `datasets/synthetic/generated/` and must not exist. The full demo database defaults to `src/database/full-demo.sqlite3`; use `yarn seed:full /absolute/new.sqlite3` to choose a different new file. Production requires explicit destinations.

Verify the exported files against [SHA256SUMS](SHA256SUMS). The generator and native regression preserve
the previous six file identities byte-for-byte. See [LICENSE](LICENSE) for the proposed data dedication.
