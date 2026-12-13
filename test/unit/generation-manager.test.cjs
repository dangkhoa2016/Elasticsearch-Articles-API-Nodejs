const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { registrySettings, allocateGeneration } = require('../../src/services/generation-manager');
const { readConfiguration } = require('../../bin/start-ephemeral.cjs');

function fixture(replicas = 0) {
  const config = { registry: 'runtime_registry', prefix: 'runtime-generation-', service: 'fixture-service',
    protectedTargets: ['historical'], maximumDocuments: 1000, maximumLuceneDocuments: 4000, replicas };
  const mappings = new Map([['historical', { properties: {} }], [config.registry, registrySettings(config).mappings]]);
  const settings = new Map();
  const aliases = new Map();

  function configure(index, body) {
    settings.set(index, { ...Object.fromEntries(Object.entries(body.settings.index).map(([key, value]) =>
      ['index.' + key, String(value)])), 'index.provided_name': index });
    aliases.set(index, {});
  }

  configure(config.registry, registrySettings(config));
  const reservations = new Map();
  const events = [];
  let sequence = 0;

  const client = {
    cluster: { getSettings: async () => ({ body: { defaults: { 'action.auto_create_index': false } } }) },
    indices: {
      get: async ({ index, flat_settings }) => {
        assert.equal(flat_settings, true);

        return { body: mappings.has(index) ? { [index]: { mappings: structuredClone(mappings.get(index)),
          settings: structuredClone(settings.get(index)), aliases: structuredClone(aliases.get(index)) } } : {} };
      },
      getMapping: async ({ index }) => ({ body: mappings.has(index) ? { [index]: { mappings: structuredClone(mappings.get(index)) } } : {} }),
      create: async ({ index, body, wait_for_active_shards }) => {
        assert.equal(wait_for_active_shards, 'all');
        assert.ok(index.startsWith(config.prefix));
        assert.ok(!mappings.has(index));
        mappings.set(index, structuredClone(body.mappings));
        configure(index, body);
        events.push(['create-index', index]);

        return { body: { acknowledged: true, shards_acknowledged: true, index } };
      },
      delete: async ({ index }) => {
        assert.ok(index.startsWith(config.prefix));
        assert.ok(mappings.delete(index));
        events.push(['delete-index', index]);

        return { body: { acknowledged: true } };
      }
    },
    index: async ({ index, id, op_type, body }) => {
      assert.equal(index, config.registry);
      assert.equal(op_type, 'create');
      assert.ok(['slot-1', 'slot-2'].includes(id));
      events.push(['reserve-attempt', id]);

      if (reservations.has(id)) throw Object.assign(new Error('conflict'), {
        statusCode: 409, body: { error: { type: 'version_conflict_engine_exception' } }
      });

      const row = { _index: index, _id: id, found: true, _source: structuredClone(body),
        _seq_no: sequence++, _primary_term: 1 };
      reservations.set(id, row);

      return { body: { ...row, result: 'created', _shards: { failed: 0 } } };
    },
    get: async ({ index, id, realtime }) => {
      assert.equal(index, config.registry);
      assert.equal(realtime, true);

      return { body: structuredClone(reservations.get(id)) };
    },
    delete: async ({ index, id, if_seq_no, if_primary_term }) => {
      assert.equal(index, config.registry);
      const row = reservations.get(id);
      assert.equal(if_seq_no, row._seq_no);
      assert.equal(if_primary_term, row._primary_term);
      assert.ok(!mappings.has(row._source.target));
      reservations.delete(id);
      events.push(['release', id]);

      return { body: { _index: index, _id: id, result: 'deleted', _shards: { failed: 0 } } };
    }
  };

  return { config, client, mappings, settings, aliases, reservations, events,
    allocate: instance => allocateGeneration({ client, config, instance }) };
}

test('atomic slots permit two concurrent generations, deny a third and never reuse retired targets', async () => {
  const f = fixture();
  const results = await Promise.allSettled(['instance-a', 'instance-b', 'instance-c'].map(f.allocate));
  const accepted = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  assert.equal(accepted.length, 2);
  assert.match(results.find(result => result.status === 'rejected').reason.message, /capacity exhausted/);
  const [a, b] = accepted;
  assert.notEqual(a.target, b.target);
  assert.equal(a.assertExclusiveTarget(a.target), true);
  assert.equal(a.assertExclusiveTarget(b.target), false);
  assert.equal(a.assertExclusiveTarget('historical'), false);
  assert.equal(f.reservations.size, 2);
  const retiredTarget = a.target;
  await a.retireAfterShutdown();
  await a.retireAfterShutdown();
  assert.equal(a.assertExclusiveTarget(retiredTarget), false);
  assert.ok(!f.mappings.has(retiredTarget));
  assert.ok(f.mappings.has(b.target));
  assert.equal(f.reservations.size, 1);
  const c = await f.allocate('instance-d');
  assert.notEqual(c.target, retiredTarget);
  assert.notEqual(c.target, b.target);
  await Promise.all([b.retireAfterShutdown(), c.retireAfterShutdown()]);
  assert.equal(f.reservations.size, 0);
  assert.deepEqual([...f.mappings.keys()].sort(), ['historical', f.config.registry].sort());
});

test('ambiguous slot reservation keeps capacity occupied and does not attempt another slot', async () => {
  const f = fixture();
  const reserve = f.client.index;
  f.client.index = async params => {
    await reserve(params);
    throw new Error('unknown transport outcome');
  };
  await assert.rejects(f.allocate('instance-a'), /unknown transport outcome/);
  assert.equal(f.reservations.size, 1);
  assert.deepEqual(f.events, [['reserve-attempt', 'slot-1']]);
  f.client.index = reserve;
  const b = await f.allocate('instance-b');
  await assert.rejects(f.allocate('instance-c'), /capacity exhausted/);
  await b.retireAfterShutdown();
  assert.equal(f.reservations.size, 1);
});

test('ambiguous index creation retains the reservation and does not delete the index', async () => {
  const f = fixture();
  const create = f.client.indices.create;
  f.client.indices.create = async params => {
    await create(params);

    return { body: { acknowledged: false } };
  };
  await assert.rejects(f.allocate('instance-a'), /creation not acknowledged/);
  assert.equal(f.reservations.size, 1);
  assert.ok(f.mappings.has(f.reservations.get('slot-1')._source.target));
  assert.ok(!f.events.some(([event]) => event === 'delete-index' || event === 'release'));
});

test('registry mismatch, protected names and automatic creation policy reject before any reservation', async () => {
  const f = fixture();
  await assert.rejects(allocateGeneration({ client: f.client, config: { ...f.config, maximumDocuments: 900 }, instance: 'a' }), /contract mismatch/);
  await assert.rejects(allocateGeneration({ client: f.client, config: { ...f.config, registry: 'historical' }, instance: 'a' }), /configuration/);
  f.client.cluster.getSettings = async () => ({ body: { defaults: { 'action.auto_create_index': true } } });
  await assert.rejects(f.allocate('instance-a'), /auto_create_index/);
  assert.deepEqual(f.events, []);
});

test('retirement rejects changed ownership and preserves reservations after uncertain deletion', async () => {
  const f = fixture();
  const a = await f.allocate('instance-a');
  const marker = f.mappings.get(a.target)._meta.content_generation;
  marker.owner = 'different';
  await assert.rejects(a.retireAfterShutdown(), /marker mismatch/);
  assert.ok(f.mappings.has(a.target));
  assert.equal(f.reservations.size, 1);

  const b = await f.allocate('instance-b');
  f.client.indices.delete = async () => ({ body: { acknowledged: false } });
  await assert.rejects(b.retireAfterShutdown(), /deletion not acknowledged/);
  assert.equal(f.reservations.size, 2);
  assert.ok(!f.events.some(([event]) => event === 'release'));
});

test('entrypoint configuration protects historical target and registry, with explicit bounded seed and no provider management key', () => {
  const env = {
    NODE_ENV: 'production', defaultIndex: 'historical', ELASTICSEARCH_URL: 'https://search.example.invalid',
    ELASTICSEARCH_USERNAME: 'fixture', ELASTICSEARCH_PASSWORD: randomBytes(24).toString('hex'),
    CONTENT_BOOTSTRAP_USERS_JSON: JSON.stringify([{ username: 'fixture', role: 'editor', password: randomBytes(24).toString('hex') }]),
    CONTENT_ARTICLES_PER_CATEGORY: '10', CONTENT_MAX_ARTICLES: '1000', CONTENT_MAX_LUCENE_DOCUMENTS: '4000',
    CONTENT_MAX_SQL_ROWS: '10000', CONTENT_MAX_TEXT_BYTES: '8388608',
    CONTENT_MAX_DOCUMENT_BYTES: '32768', CONTENT_MAX_MUTATION_BYTES: '4194304',
    CONTENT_MAX_ACTIVE_REQUESTS: '4', CONTENT_MAX_REQUESTS_PER_MINUTE: '120',
    CONTENT_GENERATION_REGISTRY: 'runtime_registry', CONTENT_GENERATION_PREFIX: 'runtime-generation-',
    CONTENT_SEARCH_REPLICAS: '0',
    RENDER_SERVICE_ID: 'fixture-service', RENDER_INSTANCE_ID: 'fixture-instance', PORT: '8080',
    HOST: '0.0.0.0', CONTENT_EPHEMERAL_DATA_DIR: '/tmp/fixture-state'
  };
  const settings = readConfiguration(env);
  assert.deepEqual(settings.protectedTargets, ['historical', 'runtime_registry']);
  assert.equal(settings.config.maximumLuceneDocuments, 4000);
  assert.equal(settings.config.replicas, 0);
  assert.equal(readConfiguration({ ...env, CONTENT_SEARCH_REPLICAS: '1' }).config.replicas, 1);
  for (const value of [undefined, '', '2', '-1', '01', 'true', 1]) {
    assert.throws(() => readConfiguration({ ...env, CONTENT_SEARCH_REPLICAS: value }), /CONTENT_SEARCH_REPLICAS/);
  }
  assert.equal(settings.articlesPerCategory, 10);
  assert.equal(settings.resources.maximumRows, 10000);
  assert.throws(() => readConfiguration({ ...env, CONTENT_MAX_SQL_ROWS: '' }), /numeric/);
  assert.equal(settings.connection.ssl.rejectUnauthorized, true);
  assert.throws(() => readConfiguration({ ...env, CONTENT_MAX_LUCENE_DOCUMENTS: '2000' }), /capacity/);
  assert.throws(() => readConfiguration({ ...env, CONTENT_GENERATION_REGISTRY: 'historical' }), /configuration/);
  assert.throws(() => readConfiguration({ ...env, CONTENT_DEMO_READ_ONLY: '1' }), /writable/);
  assert.throws(() => readConfiguration({ ...env, CONTENT_BOOTSTRAP_USERS_JSON: 'invalid' }));
});

test('registry contract rejects aliases, pipelines and unexpected settings before reserving', async () => {
  const f = fixture();
  f.aliases.get(f.config.registry).unexpected = {};
  await assert.rejects(f.allocate('a'), /alias contract mismatch/);
  f.aliases.set(f.config.registry, {});
  f.settings.get(f.config.registry)['index.final_pipeline'] = 'unexpected';
  await assert.rejects(f.allocate('a'), /settings contract mismatch/);
  f.settings.get(f.config.registry)['index.final_pipeline'] = '_none';
  f.settings.get(f.config.registry)['index.plugins.index_state_management.policy_id'] = 'unexpected';
  await assert.rejects(f.allocate('a'), /settings contract mismatch/);
  assert.deepEqual(f.events, []);
});

test('generation contract fails closed before ownership when creation adds unexpected configuration', async () => {
  for (const change of [
    (f, index) => { f.aliases.get(index).unexpected = {}; },
    (f, index) => { f.mappings.get(index).properties.extra = { type: 'keyword' }; },
    (f, index) => { f.mappings.get(index).properties.projection_hash.doc_values = false; },
    (f, index) => { f.settings.get(index)['index.number_of_replicas'] = '1'; },
    (f, index) => { f.settings.get(index)['index.auto_expand_replicas'] = '0-all'; },
    (f, index) => { f.settings.get(index)['index.default_pipeline'] = 'unexpected'; },
    (f, index) => { f.settings.get(index)['index.search.default_pipeline'] = 'unexpected'; },
    (f, index) => { f.settings.get(index)['index.analysis.analyzer.default.type'] = 'keyword'; }
  ]) {
    const f = fixture();
    const create = f.client.indices.create;
    f.client.indices.create = async params => {
      const result = await create(params);
      change(f, params.index);

      return result;
    };
    await assert.rejects(f.allocate('a'), /contract mismatch/);
    assert.equal(f.reservations.size, 1);
    assert.ok(f.mappings.has(f.reservations.get('slot-1')._source.target));
    assert.ok(!f.events.some(([event]) => event === 'delete-index' || event === 'release'));
  }
});

test('generation contract accepts an omitted default doc_values true for the keyword projection hash', async () => {
  const f = fixture();
  const create = f.client.indices.create;
  f.client.indices.create = async params => {
    const result = await create(params);
    delete f.mappings.get(params.index).properties.projection_hash.doc_values;

    return result;
  };
  const generation = await f.allocate('a');
  assert.equal(generation.assertExclusiveTarget(generation.target), true);
  await generation.retireAfterShutdown();
  assert.equal(f.reservations.size, 0);
});

test('one replica is bound to registry and generation contracts', async () => {
  const f = fixture(1);
  const expected = registrySettings(f.config);
  assert.equal(expected.settings.index.number_of_replicas, '1');
  assert.equal(expected.mappings._meta.content_generation_registry.replicas, 1);
  await assert.rejects(allocateGeneration({ client: f.client, config: { ...f.config, replicas: 0 }, instance: 'a' }), /contract mismatch/);
  assert.deepEqual(f.events, []);
  const generation = await f.allocate('a');
  assert.equal(f.settings.get(generation.target)['index.number_of_replicas'], '1');
  await generation.retireAfterShutdown();
  assert.equal(f.reservations.size, 0);
  assert.throws(() => registrySettings({ ...f.config, replicas: 2 }), /replica configuration/);
});

test('one-replica contract retains reservation if replicas are not acknowledged', async () => {
  const f = fixture(1);
  const create = f.client.indices.create;
  f.client.indices.create = async params => {
    const result = await create(params);
    result.body.shards_acknowledged = false;

    return result;
  };
  await assert.rejects(f.allocate('a'), /creation not acknowledged/);
  assert.equal(f.reservations.size, 1);
  assert.ok(!f.events.some(([event]) => event === 'delete-index' || event === 'release'));
});
