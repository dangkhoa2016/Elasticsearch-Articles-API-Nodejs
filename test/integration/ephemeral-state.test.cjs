const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomBytes, scryptSync } = require('node:crypto');
const { promisify } = require('node:util');
const sqlite = require('sqlite3');
const { prepareEphemeralState } = require('../../src/services/ephemeral-state');
const { loadUsers, hashOptions } = require('../../src/security/auth');

test('offline full bootstrap, retained SQLite edits, private account restoration and corruption rejection', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ephemeral-state-test-'));
  const directory = path.join(root, 'runtime');
  const users = ['viewer', 'editor', 'admin'].map(role => ({ username: role, role, password: randomBytes(24).toString('base64url') }));

  try {
    await assert.rejects(prepareEphemeralState({ directory, users: [users[0], users[0]] }));
    assert.equal(fs.existsSync(directory), false);
    const first = await prepareEphemeralState({ directory, users });
    assert.equal(first.fresh, true);
    assert.equal(fs.statSync(first.databasePath).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(first.databasePath)).mode & 0o777, 0o700);
    assert.equal(fs.statSync(first.usersPath).mode & 0o777, 0o600);
    const loaded = loadUsers(first.usersPath);
    assert.equal(loaded.length, 3);

    for (const user of loaded) {
      assert.equal(user.hash, scryptSync(users.find(item => item.username === user.username).password, Buffer.from(user.salt, 'hex'), 64, hashOptions).toString('hex'));
    }

    const database = new sqlite.Database(first.databasePath);
    try {
      await promisify(database.run.bind(database))('UPDATE articles SET title = ? WHERE id = 1', 'Retained visitor edit');
    } finally {
      await promisify(database.close.bind(database))();
    }
    const original = fs.readFileSync(first.databasePath);
    fs.unlinkSync(first.usersPath);
    const second = await prepareEphemeralState({ directory, users });
    assert.equal(second.fresh, false);
    assert.deepEqual(fs.readFileSync(second.databasePath), original);
    assert.equal(loadUsers(second.usersPath).length, 3);
    const corruptDirectory = path.join(root, 'corrupt');
    fs.mkdirSync(corruptDirectory, { mode: 0o700 });
    fs.mkdirSync(path.join(corruptDirectory, 'state'), { mode: 0o700 });
    const corrupt = path.join(corruptDirectory, 'state/content.sqlite3');
    fs.writeFileSync(corrupt, 'invalid database', { mode: 0o600 });
    await assert.rejects(prepareEphemeralState({ directory: corruptDirectory, users }));
    assert.equal(fs.readFileSync(corrupt, 'utf8'), 'invalid database');
    const symlinkDirectory = path.join(root, 'linked');
    fs.symlinkSync(directory, symlinkDirectory);
    await assert.rejects(prepareEphemeralState({ directory: symlinkDirectory, users }));
    assert.deepEqual(fs.readFileSync(second.databasePath), original);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reduced deployment baseline keeps all categories and deterministic canonical identities', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ephemeral-subset-test-'));
  const users = [{ username: 'editor', role: 'editor', password: randomBytes(24).toString('base64url') }];

  function inspect(file) {
    const db = new DatabaseSync(file, { readOnly: true });

    try {
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
      const tables = { articles: 500, authors: 500, categories: 50, comments: 2000,
        authorships: 700, articles_categories: 1000, search_pending_articles: 0 };
      const result = {};

      for (const [table, count] of Object.entries(tables)) {
        const rows = db.prepare('SELECT * FROM ' + table + ' ORDER BY ' +
          (table === 'search_pending_articles' ? 'article_id' : 'id')).all();
        assert.equal(rows.length, count, table);
        result[table] = rows;
      }

      assert.equal(db.prepare('SELECT count(DISTINCT category_id) AS n FROM articles_categories').get().n, 50);
      assert.equal(db.prepare('SELECT count(DISTINCT author_id) AS n FROM authorships').get().n, 500);
      assert.equal(db.prepare('SELECT count(*) AS n FROM articles WHERE (id-1)%100 >= 10').get().n, 0);
      assert.equal(db.prepare('SELECT count(*) AS n FROM articles WHERE id NOT IN (SELECT article_id FROM articles_categories GROUP BY article_id HAVING count(*)=2)').get().n, 0);

      return result;
    } finally { db.close(); }
  }

  try {
    const bad = path.join(root, 'invalid');
    await assert.rejects(prepareEphemeralState({ directory: bad, users, articlesPerCategory: 11 }));
    assert.equal(fs.existsSync(bad), false);
    const directory = path.join(root, 'first');
    const first = await prepareEphemeralState({ directory, users, articlesPerCategory: 10 });
    const second = await prepareEphemeralState({ directory: path.join(root, 'second'), users, articlesPerCategory: 10 });
    assert.equal(first.fresh, true);
    assert.equal(second.fresh, true);
    const rows = inspect(first.databasePath);
    assert.deepEqual(inspect(second.databasePath), rows);
    const retained = await prepareEphemeralState({ directory, users, articlesPerCategory: 100 });
    assert.equal(retained.fresh, false);
    assert.deepEqual(inspect(retained.databasePath), rows);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
