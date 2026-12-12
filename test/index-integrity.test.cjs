const test = require('node:test');
const assert = require('node:assert/strict');
const search = require('../src/services/elasticsearch');
const { mappings } = require('../src/config/index.v7.json');
const original = search.client;
test.afterEach(() => { search.client = original; });
const target = 'review_index';
const good = { cluster: { getSettings: async () => ({ body: { defaults: { 'action.auto_create_index': 'false' } } }) }, indices: { getMapping: async () => ({ body: { [target]: { mappings } } }) } };
test('explicit false policy and configured mapping pass', async () => {
  search.client = good;
  await search.requireWritableIndex(target);
});
test('transient override defeats false default', async () => {
  search.client = { ...good, cluster: { getSettings: async () => ({ body: { transient: { 'action.auto_create_index': 'true' }, defaults: { 'action.auto_create_index': 'false' } } }) } };
  await assert.rejects(search.requireWritableIndex(target), /auto_create_index/);
});
test('missing policy is not safe', async () => {
  search.client = { ...good, cluster: { getSettings: async () => ({ body: {} }) } };
  await assert.rejects(search.requireWritableIndex(target), /auto_create_index/);
});
test('wrong nested mapping rejects', async () => {
  const bad = structuredClone(mappings);
  bad.properties.comments.type = 'object';
  search.client = { ...good, indices: { getMapping: async () => ({ body: { [target]: { mappings: bad } } }) } };
  await assert.rejects(search.requireWritableIndex(target), /mapping/);
});
test('missing index stops write before transport', async () => {
  search.client = { ...good, indices: { getMapping: async () => { throw Error('index missing'); } }, index: async () => assert.fail('must not index') };
  await assert.rejects(search.indexDocument(1, {id:1}, target), /index missing/);
});
test('alias resolution is not accepted as concrete target', async () => {
  search.client = { ...good, indices: { getMapping: async () => ({body:{different:{mappings}}}) } };
  await assert.rejects(search.requireWritableIndex(target), /mapping/);
});
