# Local SQLite databases

This directory holds generated local SQLite files, not source data.

- `yarn seed:minimal` creates `development.sqlite3` with a minimal fictional fixture.
- `yarn seed:full` creates `full-demo.sqlite3` with the full synthetic dataset.

Both commands refuse to overwrite existing files. Database files and SQLite
sidecars are excluded from Git and Docker. Automated tests create separate
temporary databases; they never need either local database.

In production, set `SQLITE_DATABASE_PATH` to an explicit absolute path on
persistent storage. Keep database and account files private. See
[deployment](../../docs/deployment.md) and [testing](../../docs/testing.md).
