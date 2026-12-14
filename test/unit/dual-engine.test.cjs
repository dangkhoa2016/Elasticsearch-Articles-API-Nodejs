const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { searchConfiguration } = require('../../src/config/search-connection');
const { createSearchClient } = require('../../src/libs/search-client');
const { requireNoAutoCreation } = require('../../src/services/index-policy');
const { registrySettings, requireIndexContract } = require('../../src/services/generation-manager');

test('legacy config defaults to OpenSearch and explicit Elasticsearch uses TLS', () => {
  assert.equal(searchConfiguration({}).engine, 'opensearch');
  const config = searchConfiguration({ NODE_ENV: 'production', SEARCH_ENGINE: 'elasticsearch',
    SEARCH_URL: 'https://search.example.invalid', SEARCH_INDEX: 'articles',
    SEARCH_USERNAME: 'fixture', SEARCH_PASSWORD: 'fixture' });
  assert.equal(config.engine, 'elasticsearch');
  assert.equal(config.options.tls.rejectUnauthorized, true);
  assert.equal(config.options.ssl, undefined);
  assert.deepEqual(config.options.auth, { username: 'fixture', password: 'fixture' });
  assert.throws(() => searchConfiguration({ SEARCH_ENGINE: 'unknown' }), /engine/);
  assert.throws(() => searchConfiguration({ SEARCH_INDEX: 'articles', defaultIndex: 'other' }), /Conflicting/);
  assert.throws(() => searchConfiguration({ SEARCH_PASSWORD: 'a', ELASTICSEARCH_PASSWORD: 'b' }), /Conflicting/);
  assert.throws(() => searchConfiguration({ SEARCH_URL: 'http://remote.invalid' }), /HTTPS/);
});

test('Elasticsearch template policy fails closed for matching or malformed templates', async () => {
  let templates = [];
  let legacy = {};
  const client = { engine: 'elasticsearch', cluster: { getSettings: async () => ({
    body: { defaults: { 'action.auto_create_index': false } }
  }) }, indices: {
    getIndexTemplate: async () => ({ body: { index_templates: templates } }),
    getTemplate: async () => ({ body: legacy })
  } };
  await requireNoAutoCreation(client, 'fixture-gen');
  templates = [{ index_template: { index_patterns: ['other-*'], allow_auto_create: true } }];
  await requireNoAutoCreation(client, 'fixture-gen');
  templates = [{ index_template: { index_patterns: ['fixture-*'], allow_auto_create: true } }];
  await assert.rejects(requireNoAutoCreation(client, 'fixture-gen'), /matches an index template/);
  templates = [];
  legacy = { legacy: { index_patterns: ['*'] } };
  await assert.rejects(requireNoAutoCreation(client, 'fixture-gen'), /matches an index template/);
  legacy = { legacy: {} };
  await assert.rejects(requireNoAutoCreation(client, 'fixture-gen'), /Unrecognized/);
  client.indices.getTemplate = async () => { throw new Error('forbidden'); };
  await assert.rejects(requireNoAutoCreation(client, 'fixture-gen'), /forbidden/);
});

test('engine-specific registry settings retain strict mapping, aliases and ownership', async () => {
  const config = { registry: 'registry', prefix: 'fixture-', service: 'service',
    protectedTargets: ['historical'], maximumDocuments: 1000, maximumLuceneDocuments: 4000, replicas: 1 };
  const os = registrySettings(config);
  const es = registrySettings(config, 'elasticsearch');
  assert.equal(os.settings.index['search.default_pipeline'], '_none');
  assert.equal(es.settings.index['search.default_pipeline'], undefined);
  assert.deepEqual(os.mappings, es.mappings);
  const actual = { mappings: es.mappings, aliases: {}, settings: {
    ...Object.fromEntries(Object.entries(es.settings.index).map(([k,v]) => ['index.' + k, v])),
    'index.provided_name': 'registry'
  } };
  const client = { engine: 'elasticsearch', indices: { get: async () => ({ body: { registry: actual } }) } };
  await requireIndexContract(client, 'registry', es);
  actual.settings['index.routing.allocation.include._tier_preference'] = 'data_content';
  await requireIndexContract(client, 'registry', es);
  actual.settings['index.routing.allocation.include._tier_preference'] = 'data_hot';
  await assert.rejects(requireIndexContract(client, 'registry', es), /settings contract mismatch/);
  delete actual.settings['index.routing.allocation.include._tier_preference'];
  actual.settings['index.search.default_pipeline'] = '_none';
  await assert.rejects(requireIndexContract(client, 'registry', es), /settings contract mismatch/);
  delete actual.settings['index.search.default_pipeline'];
  actual.aliases.unexpected = {};
  await assert.rejects(requireIndexContract(client, 'registry', es), /alias contract mismatch/);
});

for (const engine of ['opensearch', 'elasticsearch']) {
  test(engine + ' real client HTTP fixture: response envelope, errors, CRUD wire and read-only transport', async () => {
    const requests = [];
    const server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const payload = Buffer.concat(chunks).toString();
      const path = new URL(req.url, 'http://localhost').pathname;
      requests.push({ method: req.method, path, payload, query: req.url });
      res.setHeader('content-type', 'application/json');
      res.setHeader('x-elastic-product', 'Elasticsearch');
      let body = { acknowledged: true };

      if (path === '/_cluster/settings') body = { defaults: { 'action.auto_create_index': false } };
      else if (path === '/_index_template') body = { index_templates: [] };
      else if (path === '/_template') body = {};
      else if (path.endsWith('/_count')) body = { count: 3, _shards: { failed: 0 } };
      else if (path.endsWith('/_search')) body = { hits: { total: { value: 0, relation: 'eq' }, hits: [] } };
      else if (path.endsWith('/_bulk')) body = { errors: false, items: [] };
      else if (path.endsWith('/_create/1') || path.endsWith('/_doc/1') && req.method !== 'DELETE') {
        body = { _id: '1', _index: 'fixture', result: 'created', _shards: { failed: 0 }, _seq_no: 1, _primary_term: 1 };
      } else if (path.endsWith('/_doc/2')) {
        res.statusCode = 409;
        body = { error: { type: 'version_conflict_engine_exception' }, status: 409 };
      } else if (path.endsWith('/_doc/3')) {
        res.statusCode = 404;
        body = { _index: 'fixture', _id: '3', result: 'not_found' };
      }

      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const configuration = searchConfiguration({ SEARCH_ENGINE: engine,
      SEARCH_URL: 'http://127.0.0.1:' + server.address().port, SEARCH_INDEX: 'fixture' });
    const client = createSearchClient(configuration, { bounded: true });
    const viewer = createSearchClient(configuration, { readOnly: true });

    try {
      assert.equal((await client.count({ index: 'fixture' })).body.count, 3);
      assert.equal((await client.indices.exists({ index: 'fixture' })).body, true);
      assert.equal((await client.index({ index: 'fixture', id: '1', body: { title: 'hello' } })).body.result, 'created');
      assert.deepEqual(JSON.parse(requests.at(-1).payload), { title: 'hello' });
      await client.bulk({ index: 'fixture', body: [{ index: { _id: '1' } }, { title: 'hello' }], refresh: 'wait_for' });
      assert.deepEqual(requests.at(-1).payload.trim().split('\n').map(JSON.parse), [{ index: { _id: '1' } }, { title: 'hello' }]);
      await assert.rejects(client.index({ index: 'fixture', id: '2', body: {} }), err =>
        err.statusCode === 409 && err.body?.error?.type === 'version_conflict_engine_exception');
      await assert.rejects(client.delete({ index: 'fixture', id: '3' }), err =>
        err.statusCode === 404 && err.body?.result === 'not_found');
      await requireNoAutoCreation(viewer, 'fixture');
      assert.equal((await viewer.count({ index: 'fixture' })).body.count, 3);
      assert.equal((await viewer.search({ index: 'fixture', body: { query: { match_all: {} } } })).body.hits.total.value, 0);
      const before = requests.length;
      await assert.rejects(async () => viewer.index({ index: 'fixture', id: '1', body: {} }), /read-only/);
      await assert.rejects(async () => viewer.search({ index: 'other', body: {} }), /read-only/);
      await assert.rejects(async () => viewer.indices.delete({ index: 'fixture' }), /read-only/);
      assert.equal(requests.length, before);
    } finally {
      await Promise.all([client.close(), viewer.close()]);
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    }
  });
}
