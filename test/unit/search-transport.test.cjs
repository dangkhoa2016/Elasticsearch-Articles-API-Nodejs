const test = require('node:test');
const assert = require('node:assert/strict');
const search = require('../../src/services/elasticsearch');
const original = search.client;
const originalGuard = search.requireWritableIndex;
const originalPolicy = search.requireNoAutoCreation;
test.beforeEach(() => {
  search.requireWritableIndex = async () => {};
  search.requireNoAutoCreation = async () => {};
});
test.afterEach(() => { search.client = original; search.requireWritableIndex = originalGuard; search.requireNoAutoCreation = originalPolicy; });
const item = id => ({ index: { _id: String(id), status: 200, _shards: { failed: 0 } } });
const documents = [{ id: 1 }, { id: 2 }];
test('transport index failures propagate', async () => {
  const failure = new Error('unavailable');
  search.client = { index: async () => { throw failure; } };
  await assert.rejects(search.indexDocument(1, documents[0]), error => error === failure);
});
test('incomplete index acknowledgement rejects', async () => {
  search.client = { index: async () => ({ body: {} }) };
  await assert.rejects(search.indexDocument(1, documents[0]), /incomplete/);
});
test('valid bulk response and refresh contract', async () => {
  search.client = { bulk: async req => {
    assert.equal(req.refresh, 'wait_for');
    assert.equal(req.body.length, 4);

    return { body: { errors: false, items: documents.map(document => item(document.id)) } };
  } };
  assert.equal((await search.bulkIndexDocument(documents)).items.length, 2);
});
test('partial bulk item error rejects', async () => {
  search.client = { bulk: async () => ({ body: { errors: true, items: [
    item(1), { index: { _id: '2', status: 400, error: { type: 'mapping' } } }
  ] } }) };
  await assert.rejects(search.bulkIndexDocument(documents), /failed or incomplete/);
});
test('bulk item failure rejects even if errors false', async () => {
  search.client = { bulk: async () => ({ body: { errors: false, items: [item(1), { index: { _id: '2', status: 500 } }] } }) };
  await assert.rejects(search.bulkIndexDocument(documents), /failed or incomplete/);
});
test('missing bulk item rejects', async () => {
  search.client = { bulk: async () => ({ body: { errors: false, items: [item(1)] } }) };
  await assert.rejects(search.bulkIndexDocument(documents), /failed or incomplete/);
});
test('wrong item ID rejects', async () => {
  search.client = { bulk: async () => ({ body: { errors: false, items: [item(1), item(3)] } }) };
  await assert.rejects(search.bulkIndexDocument(documents), /failed or incomplete/);
});
test('failed shard rejects', async () => {
  search.client = { bulk: async () => ({ body: { errors: false, items: [item(1), { index: { _id: '2', status: 200, _shards: { failed: 1 } } }] } }) };
  await assert.rejects(search.bulkIndexDocument(documents), /failed or incomplete/);
});
test('missing document deletion is idempotent', async () => {
  search.client = { delete: async () => { throw Object.assign(new Error('missing'), { statusCode: 404, body: { result: 'not_found' } }); } };
  assert.equal((await search.removeIndexDocument(1)).result, 'not_found');
});
test('missing index is not successful deletion', async () => {
  search.client = { delete: async () => { throw Object.assign(new Error('missing index'), { statusCode: 404, body: { error: { type: 'index_not_found_exception' } } }); } };
  await assert.rejects(search.removeIndexDocument(1), /missing index/);
});
test('index existence transport failure propagates', async () => {
  search.client = { indices: { exists: async () => { throw new Error('offline'); } } };
  await assert.rejects(search.initIndex(), /offline/);
});
test('unacknowledged index creation fails startup', async () => {
  search.client = { indices: { exists: async () => ({ body: false }), create: async () => ({ body: { acknowledged: false } }) } };
  await assert.rejects(search.initIndex(), /not acknowledged/);
});
test('count shard failure rejects', async () => {
  search.client = { count: async () => ({ body: { count: 929, _shards: { failed: 1 } } }) };
  await assert.rejects(search.countDocuments(), /Invalid search count/);
});
