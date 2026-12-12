const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { promisify } = require('node:util');
const sqlite = require('sqlite3');

let directory;

async function verifyDatabase(file) {
  const database = new sqlite.Database(file, sqlite.OPEN_READONLY);
  const all = promisify(database.all.bind(database));

  try {
    const expected = { articles: 5000, authors: 500, categories: 50, comments: 20000,
      authorships: 7000, articles_categories: 10000, search_pending_articles: 0 };

    for (const [table, count] of Object.entries(expected)) {
      const rows = await all('SELECT count(*) AS total FROM ' + table);

      if (rows[0].total !== count) throw new Error('Unexpected demo record count.');
    }

    const integrity = await all('PRAGMA integrity_check');

    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok' ||
        (await all('PRAGMA foreign_key_check')).length) throw new Error('Invalid demo database.');
  } finally {
    await promisify(database.close.bind(database))();
  }
}

async function bootstrap() {
  const username = process.env.CONTENT_DEMO_USERNAME;
  const password = process.env.CONTENT_DEMO_PASSWORD;
  delete process.env.CONTENT_DEMO_PASSWORD;
  delete process.env.CONTENT_DEMO_USERNAME;

  if (process.env.NODE_ENV !== 'production' || process.env.SQLITE_DATABASE_PATH || process.env.AUTH_USERS_FILE ||
      !/^[a-zA-Z0-9_.-]{1,64}$/.test(username || '') || !password || /[\r\n]/.test(password) ||
      Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 256) {
    throw new Error('Invalid demo configuration.');
  }

  process.umask(0o077);
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'content-free-demo-'));
  fs.chmodSync(directory, 0o700);
  const databasePath = path.join(directory, 'content.sqlite3');
  const usersPath = path.join(directory, 'auth-users.json');
  const env = { ...process.env, SQLITE_DATABASE_PATH: databasePath, AUTH_USERS_FILE: usersPath };

  // The offline child processes never need managed search credentials.
  for (const key of ['CONTENT_DEMO_READ_ONLY', 'ELASTICSEARCH_URL', 'ELASTICSEARCH_USERNAME',
    'ELASTICSEARCH_PASSWORD', 'ELASTICSEARCH_CA_FILE', 'defaultIndex', 'SEARCH_ENGINE',
    'SEARCH_URL', 'SEARCH_USERNAME', 'SEARCH_PASSWORD', 'SEARCH_CA_FILE', 'SEARCH_INDEX', 'DEBUG']) delete env[key];

  const run = (script, args, timeout, input) => {
    const result = spawnSync(process.execPath, [path.resolve(__dirname, '../src/manual', script), ...args],
      { env, input, timeout, stdio: ['pipe', 'ignore', 'ignore'] });

    if (result.status !== 0) throw new Error('Demo preparation failed.');
  };

  run('init-demo.js', ['--full', databasePath], 120000);
  await verifyDatabase(databasePath);
  run('provision-user.js', [username, 'viewer'], 15000, password);
  process.env.SQLITE_DATABASE_PATH = databasePath;
  process.env.AUTH_USERS_FILE = usersPath;
  process.env.CONTENT_DEMO_READ_ONLY = '1';
  console.info('Read-only demo database prepared.');
  require('./www');
}

process.once('exit', () => {
  if (directory) {
    try { fs.rmSync(directory, { recursive: true, force: true }); }
    catch { /* Best-effort cleanup of this startup's private files. */ }
  }
});

bootstrap().catch(() => {
  console.error('Read-only demo bootstrap failed.');
  process.exitCode = 1;
});
