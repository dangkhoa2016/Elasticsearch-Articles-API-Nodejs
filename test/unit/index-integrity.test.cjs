const test = require('node:test');
const assert = require('node:assert/strict');
const search = require('../../src/services/elasticsearch');
const { mappings } = require('../../src/config/article-search-index.json');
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

test('managed whitelist permits only an explicitly denied concrete index', async () => {
  for (const policy of ['+logs*,.monitoring*', '-review*,+*', 'other', false, '-review_index,review_index']) {
    search.client = { ...good, cluster: { getSettings: async () => ({ body: { defaults: { 'action.auto_create_index': policy } } }) } };
    await search.requireWritableIndex(target);
  }
});
test('allow rules, invalid policies and system or wildcard targets fail closed', async () => {
  for (const policy of [true, 'true', ' TRUE ', '+*,-review*', 'review_*', '+review*', '*index', 'rev*ew_ind*x', '', 'logs*,,other', '+', 'logs?,other', [], {}, null]) {
    search.client = { ...good, cluster: { getSettings: async () => ({ body: { defaults: { 'action.auto_create_index': policy } } }) } };
    await assert.rejects(search.requireWritableIndex(target), /auto_create_index/);
  }

  search.client = good;

  for (const name of ['.system', '*', 'review,index', null, 123]) await assert.rejects(search.requireWritableIndex(name), /auto_create_index/);
});
test('policy is checked for the requested target before explicit creation or writes', async () => {
  search.client = { ...good,
    cluster: { getSettings: async () => ({ body: { persistent: { 'action.auto_create_index': '+other*' } } }) },
    indices: { exists: async () => assert.fail('must not check or create allowed target'), getMapping: async () => assert.fail('must not query mapping') },
    index: async () => assert.fail('must not write')
  };
  await assert.rejects(search.initIndex('other_index'), /auto_create_index/);
  await assert.rejects(search.indexDocument(1, {id:1}, 'other_index'), /auto_create_index/);
});
