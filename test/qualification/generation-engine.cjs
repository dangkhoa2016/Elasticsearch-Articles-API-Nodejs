const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { createSearchClient } = require('../../src/libs/search-client');
const { searchConfiguration } = require('../../src/config/search-connection');
const { registrySettings, allocateGeneration } = require('../../src/services/generation-manager');
const { startEphemeralRuntime } = require('../../src/services/ephemeral-runtime');

test('real isolated search engine generation allocation, runtime startup and retirement', { timeout: 120000 }, async () => {
  const port = process.env.CONTENT_GENERATION_TEST_PORT;
  const cluster = process.env.CONTENT_GENERATION_TEST_CLUSTER;

  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(port || '', /^[1-9][0-9]{0,4}$/);
  assert.ok(Number(port) <= 65535);
  assert.match(cluster || '', /^content-generation-fixture-[a-f0-9]{16}$/);
  assert.equal(process.env.ELASTICSEARCH_USERNAME, undefined);
  assert.equal(process.env.ELASTICSEARCH_PASSWORD, undefined);
  assert.equal(process.env.SEARCH_USERNAME, undefined);
  assert.equal(process.env.SEARCH_PASSWORD, undefined);
  const engine = process.env.CONTENT_GENERATION_TEST_ENGINE ?? 'opensearch';
  assert.ok(['opensearch', 'elasticsearch'].includes(engine));
  const node = 'http://127.0.0.1:' + port;
  process.env.ELASTICSEARCH_URL = node;
  process.env.SEARCH_URL = node;
  process.env.SEARCH_ENGINE = engine;
  const client = createSearchClient(searchConfiguration(process.env), { bounded: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'real-generation-fixture-'));
  let runtime;

  try {
    const info = await client.info();
    assert.equal(info.body.cluster_name, cluster);
    if (engine === 'opensearch') assert.equal(info.body.version.distribution, 'opensearch');
    else assert.equal(info.body.version.distribution, undefined);
    if (process.env.CONTENT_GENERATION_TEST_VERSION) {
      assert.equal(info.body.version.number, process.env.CONTENT_GENERATION_TEST_VERSION);
    }
    console.info('REAL_ENGINE_IDENTITY', engine, info.body.version.number);
    const prefix = 'fixture-generation-' + randomBytes(6).toString('hex') + '-';
    const historical = prefix.replace('generation', 'protected') + 'sentinel';
    const registry = prefix.replace('generation', 'registry') + 'control';
    const config = { registry, prefix, service: cluster, protectedTargets: [historical],
      maximumDocuments: 1000, maximumLuceneDocuments: 4000 };
    await client.indices.create({ index: historical, body: { settings: { index: { number_of_shards: 1, number_of_replicas: 0 } } } });
    await client.index({ index: historical, id: 'sentinel', body: { intact: true }, refresh: 'wait_for' });
    await client.indices.create({ index: registry, body: registrySettings(config, engine) });
    const allocate = instance => allocateGeneration({ client, config, instance });
    const concurrent = await Promise.allSettled(['instance-a', 'instance-b', 'instance-c'].map(allocate));
    const owners = concurrent.filter(result => result.status === 'fulfilled').map(result => result.value);
    assert.equal(owners.length, 2, concurrent.filter(result => result.status === 'rejected').map(result => result.reason.message).join('; '));
    assert.match(concurrent.find(result => result.status === 'rejected').reason.message, /capacity exhausted/);
    assert.notEqual(owners[0].target, owners[1].target);
    const retired = owners[0].target;
    await owners[0].retireAfterShutdown();
    assert.equal((await client.indices.exists({ index: retired })).body, false);
    await assert.rejects(client.index({ index: retired, id: 'late', body: { title: 'late' } }), error => error.statusCode === 404);
    assert.equal((await client.indices.exists({ index: retired })).body, false);
    assert.equal((await client.indices.exists({ index: owners[1].target })).body, true);
    console.info('REAL_ENGINE_ATOMIC_ALLOCATION_AND_NO_RECREATE_PASS');

    const users = ['viewer', 'editor', 'admin'].map(role => ({ username: role, role, password: randomBytes(24).toString('hex') }));
    let generation;
    runtime = await startEphemeralRuntime({ directory: path.join(root, 'runtime'), users,
      articlesPerCategory: 10, maximumDocuments: 1000, maximumLuceneDocuments: 4000,
      protectedTargets: [historical, registry], port: 0, host: '127.0.0.1',
      allocate: async () => {
        generation = await allocate('instance-runtime');
        assert.notEqual(generation.target, retired);

        return generation;
      }
    });
    assert.deepEqual(runtime.result, { unchanged: 0, created: 500, updated: 0, deleted: 0 });
    assert.equal((await client.count({ index: generation.target })).body.count, 500);
    const stats = await client.indices.stats({ index: generation.target, metric: 'docs' });
    assert.equal(stats.body.indices[generation.target].primaries.docs.count, 2500);
    const base = 'http://127.0.0.1:' + runtime.server.address().port;
    assert.equal((await fetch(base)).status, 200);
    const login = async user => {
      const result = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: user.username, password: user.password }) });
      assert.equal(result.status, 200);

      return (await result.json()).token;
    };
    const tokens = {};

    for (const user of users) tokens[user.role] = await login(user);

    const title = 'Generation integration unique keyword';
    const create = role => fetch(base + '/api/articles', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens[role] },
      body: JSON.stringify({ title, content: '', abstract: '', shares: 0, published_on: null, authors: [1], categories: [1] }) });
    assert.equal((await create('viewer')).status, 403);
    const response = await create('editor');
    assert.equal(response.status, 200);
    const article = await response.json();
    assert.equal((await client.get({ index: generation.target, id: article.id })).body._source.title, title);
    assert.equal((await client.count({ index: generation.target })).body.count, 501);
    const searched = await client.search({ index: generation.target, body: { query: { match: { title } },
      highlight: { fields: { title: {} } }, track_total_hits: true } });
    assert.equal(searched.body.hits.hits[0]._id, String(article.id));
    assert.ok(searched.body.hits.hits[0].highlight.title.length);
    const searchResponse = await fetch(base + '/api/search/articles?scope=title&q=' + encodeURIComponent(title),
      { headers: { Authorization: 'Bearer ' + tokens.viewer } });
    assert.equal(searchResponse.status, 200);
    const searchResult = await searchResponse.json();
    assert.equal(searchResult.data[0].id, article.id);
    assert.ok(searchResult.data[0].highlights.title.length);
    console.info('REAL_ENGINE_SEARCH_HIGHLIGHT_PASS');
    const removed = await fetch(base + '/api/articles/' + article.id, { method: 'DELETE',
      headers: { Authorization: 'Bearer ' + tokens.admin } });
    assert.equal(removed.status, 200);
    assert.equal((await client.count({ index: generation.target })).body.count, 500);
    console.info('REAL_ENGINE_SQLITE_SEED_2500_LUCENE_DOCS_AND_HTTP_CRUD_PASS');

    await runtime.close();
    runtime = undefined;
    assert.equal((await client.indices.exists({ index: generation.target })).body, false);
    await owners[1].retireAfterShutdown();
    await client.indices.refresh({ index: registry });
    assert.equal((await client.count({ index: registry })).body.count, 0);
    assert.deepEqual((await client.get({ index: historical, id: 'sentinel' })).body._source, { intact: true });
    console.info('REAL_ENGINE_RETIREMENT_AND_PROTECTED_SENTINEL_PASS');
  } finally {
    if (runtime) await runtime.close();

    await client.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
