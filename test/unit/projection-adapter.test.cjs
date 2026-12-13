const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectionAdapter } = require('../../src/services/projection-adapter');
const { hashedDocument, reconcileProjection } = require('../../src/services/projection-reconciliation');
const indexName = 'isolated_fixture';
const hash = 'a'.repeat(64);

function fixture(size = 501) {
  const remote = new Map(Array.from({ length: size }, (_, i) => [i + 1, hash]));
  const queries = [], writes = [], deletes = [];
  const search = {
    requireWritableIndex: async name => assert.equal(name, indexName),
    client: {
      indices: { getMapping: async () => ({ body: { [indexName]: { mappings: { properties: { projection_hash: { type: 'keyword' } } } } } }) },
      search: async request => {
        assert.equal(request.index, indexName);
        assert.equal(request.allow_partial_search_results, false);
        assert.equal(request.body._source, false);
        assert.deepEqual(request.body.docvalue_fields, ['id', 'projection_hash']);
        queries.push(request.body);
        const last = request.body.search_after?.[0] || 0;
        const hits = [...remote].sort(([a], [b]) => a - b).filter(([id]) => id > last).slice(0, 500).map(([id, value]) => ({
          _index: indexName, _id: String(id), sort: [id], fields: { id: [id], ...(value === null ? {} : { projection_hash: [value] }) }
        }));
        return { body: { timed_out: false, _shards: { failed: 0 }, hits: { total: { relation: 'eq', value: remote.size }, hits } } };
      }
    },
    bulkIndexDocument: async (rows, name) => { assert.equal(name, indexName); for (const row of rows) { writes.push(row.id); remote.set(row.id, row.projection_hash); } },
    removeIndexDocument: async (id, name) => { assert.equal(name, indexName); deletes.push(id); remote.delete(id); }
  };
  const options = { search, indexName, maximumDocuments: 1000, assertExclusiveTarget: async name => name === indexName };
  return { search, options, remote, queries, writes, deletes };
}

test('metadata inventory uses bounded search_after pages and no source payload', async () => {
  const f = fixture();
  const rows = await createProjectionAdapter(f.options).readMetadata();
  assert.equal(rows.length, 501);
  assert.deepEqual(f.queries[1].search_after, [500]);
  assert.deepEqual(rows[500], { id: 501, hash });
});

test('ownership rejection prevents metadata and write requests', async () => {
  const f = fixture();
  f.options.assertExclusiveTarget = async () => false;
  const adapter = createProjectionAdapter(f.options);
  await assert.rejects(adapter.readMetadata(), /ownership/);
  await assert.rejects(adapter.upsert([hashedDocument({ id: 1 })]), /ownership/);
  await assert.rejects(adapter.remove(1), /ownership/);
  assert.deepEqual(f.queries, []);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.deletes, []);
});

test('invalid target and incompatible mapping fail before metadata search', async () => {
  const f = fixture();
  assert.throws(() => createProjectionAdapter({ ...f.options, indexName: '*' }), /isolated target/);
  f.search.client.indices.getMapping = async () => ({ body: { [indexName]: { mappings: {} } } });
  await assert.rejects(createProjectionAdapter(f.options).readMetadata(), /mapping incompatible/);
  assert.deepEqual(f.queries, []);
});

test('partial results, wrong target, over-limit and wrong IDs fail closed', async () => {
  for (const mutate of [body => { body.timed_out = true; }, body => { body._shards.failed = 1; },
    body => { body.hits.hits.pop(); }, body => { body.hits.hits[0]._index = 'different'; },
    body => { body.hits.total.value = 1001; }, body => { body.hits.hits[0]._id = '2'; }]) {
    const f = fixture(1);
    const original = f.search.client.search;
    f.search.client.search = async request => { const response = await original(request); mutate(response.body); return response; };
    await assert.rejects(createProjectionAdapter(f.options).readMetadata());
    assert.deepEqual(f.writes, []);
  }
});

test('reconciliation adapter repairs stale, missing and orphan documents and then no-ops', async () => {
  const f = fixture(3);
  f.remote.delete(2);
  f.remote.set(1, null);
  const local = [{ id: 1, title: 'One' }, { id: 2, title: 'Two' }];
  const options = { ...createProjectionAdapter(f.options), documents: local, expectedLocalCount: 2,
    loadDocument: async id => local.find(row => row.id === id) };
  assert.deepEqual(await reconcileProjection(options), { unchanged: 0, created: 1, updated: 1, deleted: 1 });
  assert.deepEqual(await reconcileProjection(options), { unchanged: 2, created: 0, updated: 0, deleted: 0 });
  assert.deepEqual(f.writes, [2, 1]);
  assert.deepEqual(f.deletes, [3]);
});
