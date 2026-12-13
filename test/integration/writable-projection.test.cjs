const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { once } = require('node:events');
const { randomBytes, scryptSync } = require('node:crypto');
const { createDatabaseFixture } = require('../helpers/database-fixture.cjs');
const { directory, databasePath } = createDatabaseFixture();
const target = 'isolated_writable_fixture';
const protectedTarget = 'protected_fixture';
process.env.NODE_ENV = 'test';
process.env.SQLITE_DATABASE_PATH = databasePath;
process.env.defaultIndex = target;
const { createAuth, hashOptions } = require('../../src/security/auth');
const { createApp } = require('../../src/app');
const { sequelize, models } = require('../../src/models');
const search = require('../../src/services/elasticsearch');
const { reconcilePending, serialized } = require('../../src/services/search-sync');
const { hashedDocument } = require('../../src/services/projection-reconciliation');
const { writableProjectionSettings } = require('../../src/config/writable-projection');
const { reconcileEphemeralProjection } = require('../../src/services/ephemeral-projection');

test('writable profile reconciles startup and hashes actual HTTP CRUD, bulk relation writes and pending replay', async () => {
  const resources = { maximumRows: 20, maximumTextBytes: 7000, maximumDocumentBytes: 2048,
    maximumMutationBytes: 2048, maximumActiveRequests: 4, maximumRequestsPerMinute: 120 };
  const remote = new Map();
  let owned = true, blocked = false, writes = 0, bulkWrites = 0, guardCalls = 0, server;
  const guard = async name => {
    guardCalls++;

    return owned && name === target;
  };
  const mapping = writableProjectionSettings().mappings;
  const store = (name, id, row) => {
    assert.equal(name, target);

    if (blocked) throw new Error('Injected transport failure');

    assert.equal(row.projection_hash, hashedDocument(row).projection_hash);
    remote.set(Number(id), JSON.parse(JSON.stringify(row)));
    writes++;

    return { _index: name, _id: String(id), result: 'updated', status: 200, _shards: { failed: 0 } };
  };
  search.client = {
    cluster: { getSettings: async () => ({ body: { defaults: { 'action.auto_create_index': false } } }) },
    indices: { getMapping: async ({ index }) => ({ body: { [index]: { mappings: mapping } } }) },
    index: async ({ index, id, body }, options) => {
      assert.deepEqual(options, { maxRetries: 0, requestTimeout: 8000 });

      return { body: store(index, id, body) };
    },
    bulk: async ({ index, body }, options) => {
      assert.deepEqual(options, { maxRetries: 0, requestTimeout: 8000 });
      bulkWrites++;
      const items = [];

      for (let i = 0; i < body.length; i += 2) {
        assert.equal(body[i].index._index, index);
        items.push({ index: store(index, body[i].index._id, body[i + 1]) });
      }

      return { body: { errors: false, items } };
    },
    delete: async ({ index, id }) => {
      assert.equal(index, target);
      if (blocked) throw Error('Injected deletion failure');

      remote.delete(Number(id));
      writes++;

      return { body: { _index: index, _id: String(id), result: 'deleted', _shards: { failed: 0 } } };
    },
    count: async () => ({ body: { count: remote.size, _shards: { failed: 0 } } }),
    search: async ({ index, body }) => {
      assert.equal(index, target);
      const hits = [...remote].sort(([a], [b]) => a - b)
        .filter(([id]) => id > (body.search_after?.[0] || 0)).slice(0, body.size)
        .map(([id, row]) => body._source === false
          ? { _index: target, _id: String(id), sort: [id], fields: { id: [id], projection_hash: [row.projection_hash] } }
          : { _index: target, _id: String(id), _source: row, _score: 1 });

      return { body: { timed_out: false, took: 1, _shards: { failed: 0 }, hits: { total: { relation: 'eq', value: remote.size }, hits } } };
    }
  };
  const assertParity = async () => {
    const articles = await models.Article.findAll();
    assert.equal(remote.size, articles.length);

    for (const article of articles) {
      assert.deepEqual(remote.get(article.id), hashedDocument(await article.as_indexed_json()));
    }
  };

  try {
    assert.throws(() => search.configureWritableProjection({ target, protectedTargets: [target], assertExclusiveTarget: guard }));
    assert.equal(require('../../src/config/article-search-index.json').mappings.properties.projection_hash, undefined);
    await models.SearchPendingArticle.create({ article_id: 1 });
    await assert.rejects(reconcileEphemeralProjection({ models, search, indexName: target,
      maximumDocuments: 1, maximumLuceneDocuments: 1, protectedTargets: [protectedTarget], assertExclusiveTarget: guard }),
    /capacity bound/);
    assert.equal(guardCalls, 0);
    assert.equal(writes, 0);
    assert.equal(await models.SearchPendingArticle.count(), 1);
    assert.deepEqual(await reconcileEphemeralProjection({ models, search, indexName: target,
      maximumDocuments: 2, maximumLuceneDocuments: 4, protectedTargets: [protectedTarget], assertExclusiveTarget: guard, resources }),
    { unchanged: 0, created: 1, updated: 0, deleted: 0 });
    assert.equal(await models.SearchPendingArticle.count(), 0);
    await assertParity();
    const before = writes;
    await assert.rejects(search.removeIndexDocument(1, protectedTarget));
    await assert.rejects(search.initIndex());
    await assert.rejects(search.deleteIndex());
    owned = false;
    await assert.rejects(search.indexDocument(1, await (await models.Article.findByPk(1)).as_indexed_json()));
    assert.equal(writes, before);
    owned = true;
    const password = randomBytes(24).toString('base64url');
    const users = ['viewer', 'editor', 'admin'].map(role => {
      const salt = randomBytes(16);

      return { username: role, role, salt: salt.toString('hex'), hash: scryptSync(password, salt, 64, hashOptions).toString('hex') };
    });
    server = createApp(createAuth(users), [], resources).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    const tokens = {};
    async function call(method, route, role, payload, status = 200) {
      const headers = { 'Content-Type': 'application/json' };

      if (role) headers.Authorization = 'Bearer ' + tokens[role];
      const response = await fetch(base + route, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
      const body = await response.json();
      assert.equal(response.status, status, method + ' ' + route);
      assert.ok(!JSON.stringify(body).includes('projection_hash'));

      return body;
    }

    for (const role of ['viewer', 'editor', 'admin']) tokens[role] = (await call('POST', '/auth/login', null, { username: role, password })).token;
    const article = { title: 'Synthetic addition', content: '', abstract: '', shares: 0, published_on: null, authors: [1], categories: [1] };
    const added = await call('POST', '/articles', 'editor', article);
    await assertParity();
    const rootLimitWrites = writes;
    const rootLimit = await call('POST', '/articles', 'editor', article, 409);
    assert.equal(rootLimit.code, 'PROJECTION_CAPACITY_REACHED');
    assert.equal(rootLimit.sqlCommitted, false);
    assert.equal(await models.Article.count(), 2);
    assert.equal(await models.SearchPendingArticle.count(), 0);
    assert.equal(writes, rootLimitWrites);
    const tooLarge = await call('PUT', '/articles/' + added.id, 'editor',
      { ...article, content: 'x'.repeat(3000) }, 409);
    assert.equal(tooLarge.code, 'CONTENT_RESOURCE_LIMIT');
    assert.equal(tooLarge.sqlCommitted, false);
    assert.equal((await models.Article.findByPk(added.id)).content, '');
    assert.equal(writes, rootLimitWrites);
    // Individually valid documents can exceed the mutation budget together.
    for (const id of [1, added.id]) await call('PUT', '/articles/' + id, 'editor', { ...article, content: 'x'.repeat(1000) });
    const priorAuthor = (await models.Author.findByPk(1)).first_name;
    const beforeFanout = writes;
    assert.equal((await call('PUT', '/authors/1', 'editor', { first_name: 'Fanout', last_name: 'Limit' }, 409)).code, 'CONTENT_RESOURCE_LIMIT');
    assert.equal((await models.Author.findByPk(1)).first_name, priorAuthor);
    assert.equal(writes, beforeFanout);
    for (const id of [1, added.id]) await call('PUT', '/articles/' + id, 'editor', article);
    const oldHash = remote.get(1).projection_hash;
    await call('PUT', '/authors/1', 'editor', { first_name: 'Updated', last_name: 'Writer' });
    assert.notEqual(remote.get(1).projection_hash, oldHash);
    assert.ok(bulkWrites >= 2);
    await assertParity();
    await call('PUT', '/categories/1', 'editor', { title: 'Updated category' });
    await assertParity();
    const comment = { article_id: added.id, user: 'Fixture', body: 'New comment', user_location: '', stars: 2, pick: false };
    const created = await call('POST', '/comments', 'editor', comment);
    await assertParity();
    const nestedLimitWrites = writes;
    const nestedLimit = await call('POST', '/comments', 'editor', comment, 409);
    assert.equal(nestedLimit.code, 'PROJECTION_CAPACITY_REACHED');
    assert.equal(nestedLimit.sqlCommitted, false);
    assert.equal(await models.Comment.count(), 2);
    assert.equal(await models.SearchPendingArticle.count(), 0);
    assert.equal(writes, nestedLimitWrites);
    await call('PUT', '/comments/' + created.id, 'editor', { ...comment, article_id: 1 });
    await assertParity();
    const author = await call('POST', '/authors', 'editor', { first_name: 'Other', last_name: 'Writer' });
    const authorship = await call('POST', '/authorships', 'editor', { article_id: added.id, author_id: author.id });
    await assertParity();
    await call('PUT', '/authorships/' + authorship.id, 'editor', { article_id: 1, author_id: author.id });
    await assertParity();
    await call('DELETE', '/authorships/' + authorship.id, 'admin');
    await assertParity();
    const prior = writes;
    await call('PUT', '/articles/' + added.id, 'viewer', article, 403);
    await call('DELETE', '/articles/' + added.id, 'editor', undefined, 403);
    assert.equal(writes, prior);
    blocked = true;
    const pending = await call('PUT', '/articles/' + added.id, 'editor', { ...article, title: 'Committed once' }, 503);
    assert.equal(pending.code, 'SEARCH_SYNC_PENDING');
    assert.equal(pending.sqlCommitted, true);
    assert.equal(pending.retryMutation, false);
    assert.equal(await models.SearchPendingArticle.count(), 1);
    const denied = await call('PUT', '/articles/1', 'editor', { ...article, title: 'Must not commit' }, 503);
    assert.equal(denied.code, 'SEARCH_SYNC_UNAVAILABLE');
    assert.equal(denied.sqlCommitted, false);
    assert.notEqual((await models.Article.findByPk(1)).title, 'Must not commit');
    assert.equal(await models.SearchPendingArticle.count(), 1);
    blocked = false;
    // The next mutation automatically repairs the earlier projection first.
    await call('PUT', '/articles/1', 'editor', { ...article, title: 'Recovered mutation' });
    assert.equal(await reconcilePending(), 0);
    await assertParity();
    assert.equal(await models.SearchPendingArticle.count(), 0);
    await call('GET', '/search/articles?q=synthetic', 'viewer');
    blocked = true;
    const lostDelete = await call('DELETE', '/articles/' + added.id, 'admin', undefined, 503);
    assert.equal(lostDelete.sqlCommitted, true);
    assert.equal(await models.Article.count(), 1);
    assert.equal(remote.size, 2);
    const deniedCreate = await call('POST', '/articles', 'editor', article, 503);
    assert.equal(deniedCreate.code, 'SEARCH_SYNC_UNAVAILABLE');
    assert.equal(deniedCreate.sqlCommitted, false);
    assert.equal(await models.Article.count(), 1);
    assert.equal(remote.size, 2);
    assert.equal(await models.SearchPendingArticle.count(), 1);
    blocked = false;
    // Repair the deleted root before accepting another write.
    await call('PUT', '/articles/1', 'editor', { ...article, title: 'Recovered deletion' });
    await assertParity();
    // Deletion releases capacity; competing creates cannot exceed it.
    const competing = await Promise.all([1, 2].map(async () => {
      const response = await fetch(base + '/comments', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens.editor },
        body: JSON.stringify({ ...comment, article_id: 1 }) });

      return response.status;
    }));
    assert.deepEqual(competing.sort(), [200, 409]);
    assert.equal(await models.Comment.count(), 3);
    assert.equal(await models.SearchPendingArticle.count(), 0);
    await assertParity();
    // UTF-8 bytes, not JavaScript character count, also bound unlinked data.
    const largeAuthors = [];
    const initialAuthors = await models.Author.count();
    for (let i = 0; i < 6; i++) {
      const response = await fetch(base + '/authors', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens.editor },
        body: JSON.stringify({ first_name: '界'.repeat(255), last_name: '界'.repeat(255) }) });
      const body = await response.json();
      if (response.status === 409) {
        assert.equal(body.code, 'CONTENT_RESOURCE_LIMIT');
        break;
      }
      assert.equal(response.status, 200);
      largeAuthors.push(body.id);
    }
    assert.ok(largeAuthors.length > 0 && largeAuthors.length < 6);
    assert.equal(await models.Author.count(), initialAuthors + largeAuthors.length);
    for (const id of largeAuthors) await call('DELETE', '/authors/' + id, 'admin');
    // Unlinked rows count toward the same capacity and must roll back.
    let full = false;
    for (let i = 0; i < resources.maximumRows; i++) {
      const response = await fetch(base + '/authors', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens.editor },
        body: JSON.stringify({ first_name: 'Unlinked ' + i, last_name: '' }) });
      if (response.status === 409) {
        assert.equal((await response.json()).code, 'CONTENT_RESOURCE_LIMIT');
        full = true;
        break;
      }
      assert.equal(response.status, 200);
    }
    assert.equal(full, true);
    const categoryCount = await models.Category.count();
    assert.equal((await call('POST', '/categories', 'editor', { title: 'Over limit' }, 409)).code, 'CONTENT_RESOURCE_LIMIT');
    assert.equal(await models.Category.count(), categoryCount);
    let release;
    const hold = serialized(() => new Promise(resolve => { release = resolve; }));
    const queued = Array.from({ length: 3 }, () => serialized(async () => {}));
    await assert.rejects(serialized(async () => {}), { code: 'BUSINESS_BUSY' });
    release();
    await Promise.all([hold, ...queued]);
    // A caller-supplied hash is ignored, and mismatched write identities fail.
    const document = await (await models.Article.findByPk(1)).as_indexed_json();
    await search.indexDocument(1, { ...document, projection_hash: 'bad' });
    await assertParity();
    await assert.rejects(search.indexDocument(999, document));
    mapping.properties.projection_hash.doc_values = false;
    await assert.rejects(search.indexDocument(1, document));
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await sequelize.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('HTTP admission limits active requests and admitted requests per window, preserving health', async () => {
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { started = resolve; });
  const auth = {
    login: async (req, res) => {
      started();
      await gate;
      res.json({ ok: true });
    },
    authenticate: (req, res, next) => next(),
    authorize: (req, res, next) => next(),
    logout: (req, res) => res.sendStatus(204)
  };
  const app = createApp(auth, [], { maximumRows: 1, maximumTextBytes: 1, maximumDocumentBytes: 1,
    maximumMutationBytes: 1, maximumActiveRequests: 1, maximumRequestsPerMinute: 2 });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const login = () => fetch(base + '/api/auth/login', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: '{}' });

  try {
    const first = login();
    await entered;
    const busy = await login();
    assert.equal(busy.status, 429);
    assert.equal((await busy.json()).code, 'BUSINESS_BUSY');
    assert.equal(busy.headers.get('retry-after'), '1');
    release();
    assert.equal((await first).status, 200);
    assert.equal((await login()).status, 200);
    const limited = await login();
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
    assert.equal((await fetch(base)).status, 200);
  } finally {
    release();
    await new Promise(resolve => server.close(resolve));
  }
});
