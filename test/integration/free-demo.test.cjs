const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createDatabaseFixture } = require('../helpers/database-fixture.cjs');

const root = path.resolve(__dirname, '../..');
const env = { ...process.env, NODE_ENV: 'production', CONTENT_DEMO_READ_ONLY: '1',
  ELASTICSEARCH_URL: 'https://127.0.0.1:1', ELASTICSEARCH_USERNAME: 'fixture',
  ELASTICSEARCH_PASSWORD: 'fixture', defaultIndex: 'fixture-index' };

for (const key of ['AUTH_USERS_FILE', 'SQLITE_DATABASE_PATH', 'CONTENT_DEMO_USERNAME',
  'CONTENT_DEMO_PASSWORD', 'ELASTICSEARCH_CA_FILE', 'DEBUG']) delete env[key];

function execute(args, additions = {}) {
  return spawnSync(process.execPath, args, { cwd: root, env: { ...env, ...additions },
    encoding: 'utf8', timeout: 15000 });
}

test('demo bootstrap refuses missing secrets and existing runtime paths', () => {
  const missing = execute(['bin/free-demo.cjs']);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /bootstrap failed/);
  const existing = execute(['bin/free-demo.cjs'], { SQLITE_DATABASE_PATH: '/not-a-demo.sqlite3',
    CONTENT_DEMO_USERNAME: 'fixture', CONTENT_DEMO_PASSWORD: 'fixture-password' });
  assert.equal(existing.status, 1);
  assert.match(existing.stderr, /bootstrap failed/);
});

test('demo transport rejects mutations and other index targets before network access', () => {
  const result = execute(['-e', `
    const assert = require('node:assert/strict');
    const { client } = require('./src/libs/elasticsearch');
    for (const [method, path] of [
      ['PUT','/fixture-index'], ['POST','/_bulk'], ['DELETE','/fixture-index/_doc/1'],
      ['POST','/fixture-index/_update_by_query'], ['POST','/other-index/_search'],
      ['GET','/_cat/indices'], ['PUT','/_cluster/settings']
    ]) assert.throws(() => client.transport.request({ method, path }), /read-only/);
    client.close();
  `]);
  assert.equal(result.status, 0, result.stderr);
});

test('demo SQLite connections are read-only', () => {
  const fixture = createDatabaseFixture();

  try {
    const result = execute(['-e', `
      const assert = require('node:assert/strict');
      const { sequelize, models } = require('./src/models');
      (async () => {
        try {
          assert.equal(await models.Article.count(), 1);
          await assert.rejects(sequelize.query('DELETE FROM articles'), /SQLITE_READONLY/);
        } finally { await sequelize.close(); }
      })().catch(() => { process.exitCode = 1; });
    `], { SQLITE_DATABASE_PATH: fixture.databasePath });
    assert.equal(result.status, 0, result.stderr);
  } finally { fs.rmSync(fixture.directory, { recursive: true, force: true }); }
});

test('demo startup refuses non-viewer account configuration', () => {
  const fixture = createDatabaseFixture();

  try {
    const accounts = path.join(fixture.directory, 'auth-users.json');
    fs.writeFileSync(accounts, JSON.stringify([{ username: 'fixture', role: 'admin',
      salt: 'a'.repeat(32), hash: 'b'.repeat(128) }]), { mode: 0o600 });
    const result = execute(['-e', `
      const assert = require('node:assert/strict');
      assert.throws(() => require('./src/app').createConfiguredApp(), /viewers/);
    `], { SQLITE_DATABASE_PATH: fixture.databasePath, AUTH_USERS_FILE: accounts });
    assert.equal(result.status, 0, result.stderr);
  } finally { fs.rmSync(fixture.directory, { recursive: true, force: true }); }
});
