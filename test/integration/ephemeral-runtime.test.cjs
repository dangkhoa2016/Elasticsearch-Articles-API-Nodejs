const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { startEphemeralRuntime, openPreparedRuntime } = require('../../src/services/ephemeral-runtime');
const { writableProjectionSettings } = require('../../src/config/writable-projection');
const { hashedDocument } = require('../../src/services/projection-reconciliation');

test('isolated startup wires actual SQLite seed, projection parity, accounts and authenticated HTTP', { timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ephemeral-runtime-integration-'));
  const directory = path.join(root, 'runtime');
  const target = 'local_generation_fixture';
  const remote = new Map();
  const users = ['viewer', 'editor', 'admin'].map(role => ({ username: role, role, password: randomBytes(24).toString('base64url') }));
  const mapping = writableProjectionSettings().mappings;
  let runtime, opened, writes = 0;

  function store(index, id, row) {
    assert.equal(index, target);
    assert.equal(row.projection_hash, hashedDocument(row).projection_hash);
    remote.set(Number(id), row);
    writes++;

    return { _index: target, _id: String(id), result: 'created', status: 201, _shards: { failed: 0 } };
  }

  try {
    runtime = await startEphemeralRuntime({ directory, users, articlesPerCategory: 10, maximumDocuments: 1000,
      maximumLuceneDocuments: 4000,
      resources: { maximumRows: 10000, maximumTextBytes: 8388608, maximumDocumentBytes: 32768,
        maximumMutationBytes: 4194304, maximumActiveRequests: 4, maximumRequestsPerMinute: 120 },
      protectedTargets: ['protected_fixture'], port: 0, host: '127.0.0.1',
      generation: { target, assertExclusiveTarget: async name => name === target },
      openRuntime: async config => {
        opened = await openPreparedRuntime(config);
        opened.search.client = {
          cluster: { getSettings: async () => ({ body: { defaults: { 'action.auto_create_index': false } } }) },
          indices: { getMapping: async ({ index }) => ({ body: { [index]: { mappings: mapping } } }) },
          count: async () => ({ body: { count: remote.size, _shards: { failed: 0 } } }),
          index: async ({ index, id, body }) => ({ body: store(index, id, body) }),
          bulk: async ({ index, body }) => {
            const items = [];

            for (let i = 0; i < body.length; i += 2) {
              assert.equal(body[i].index._index, index);
              items.push({ index: store(index, body[i].index._id, body[i + 1]) });
            }

            return { body: { errors: false, items } };
          },
          search: async ({ index, body }) => {
            assert.equal(index, target);
            const hits = [...remote].sort(([a], [b]) => a - b).filter(([id]) => id > (body.search_after?.[0] || 0))
              .slice(0, body.size).map(([id, row]) => ({ _index: target, _id: String(id), sort: [id],
                fields: { id: [id], projection_hash: [row.projection_hash] } }));

            return { body: { timed_out: false, _shards: { failed: 0 }, hits: { total: { relation: 'eq', value: remote.size }, hits } } };
          }
        };

        return opened;
      }
    });

    assert.deepEqual(runtime.result, { unchanged: 0, created: 500, updated: 0, deleted: 0 });
    assert.equal(writes, 500);
    console.info('SEED_MAX_PROJECTED_BYTES', Math.max(...[...remote.values()].map(row => Buffer.byteLength(JSON.stringify(row)))));
    assert.equal(await opened.models.Article.count(), 500);
    assert.equal(await opened.models.Comment.count(), 2000);
    assert.equal(await opened.models.SearchPendingArticle.count(), 0);
    const base = 'http://127.0.0.1:' + runtime.server.address().port;
    assert.equal((await fetch(base)).status, 200);
    assert.equal((await fetch(base + '/api/articles')).status, 401);
    const tokens = {};

    for (const user of users) {
      const response = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: user.username, password: user.password }) });
      assert.equal(response.status, 200);
      tokens[user.role] = (await response.json()).token;
      const me = await fetch(base + '/api/auth/me', { headers: { Authorization: 'Bearer ' + tokens[user.role] } });
      assert.equal(me.status, 200);
      assert.equal((await me.json()).user.role, user.role);
    }

    const payload = { title: 'Runtime integration fixture', content: '', abstract: '', shares: 0, published_on: null, authors: [1], categories: [1] };
    const create = role => fetch(base + '/api/articles', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens[role] }, body: JSON.stringify(payload) });
    assert.equal((await create('viewer')).status, 403);
    const response = await create('editor');
    assert.equal(response.status, 200);
    const article = await response.json();
    assert.equal(remote.size, 501);
    assert.equal(writes, 501);
    assert.deepEqual(remote.get(article.id), hashedDocument(await (await opened.models.Article.findByPk(article.id)).as_indexed_json()));
    assert.equal(await opened.models.SearchPendingArticle.count(), 0);
  } finally {
    if (runtime) await runtime.close();

    fs.rmSync(root, { recursive: true, force: true });
  }
});
