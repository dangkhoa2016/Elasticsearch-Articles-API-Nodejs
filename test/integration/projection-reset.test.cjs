const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Sequelize } = require('sequelize');
const initModels = require('../../src/models/init-models');
const search = require('../../src/services/elasticsearch');
const { mappings } = require('../../src/config/article-search-index.json');
const { hashedDocument, reconcileProjection } = require('../../src/services/projection-reconciliation');
const { createProjectionAdapter } = require('../../src/services/projection-adapter');

const indexName = 'isolated_reset_fixture';
const timestamp = new Date('2025-01-01T00:00:00Z');

async function initialize(file) {
  const sequelize = new Sequelize({ dialect: 'sqlite', storage: file, logging: false });
  const models = initModels(sequelize);
  await sequelize.sync();
  const dates = { created_at: timestamp, updated_at: timestamp };
  await models.Article.bulkCreate([1, 2, 3].map(id => ({ id, title: 'Article ' + id, ...dates })));
  const author = await models.Author.create({ id: 1, first_name: 'Synthetic', last_name: 'Author', ...dates });
  const category = await models.Category.create({ id: 1, title: 'Engineering', ...dates });
  const article = await models.Article.findByPk(2);
  await article.setAuthors([author]);
  await article.setCategories([category]);
  await models.Comment.create({ id: 1, article_id: 2, body: 'Original comment', stars: 3, ...dates });

  return { sequelize, models };
}

async function* documents(Article) {
  for (const row of await Article.findAll({ order: [['id', 'ASC']] })) yield row.as_indexed_json();
}

// Simulate only transport; exercise actual ORM projection and guarded search writes.
function engine() {
  const remote = new Map(), writes = [], deletes = [];
  const fixtureMapping = structuredClone(mappings);
  fixtureMapping.properties.projection_hash = { type: 'keyword' };
  const client = {
    cluster: { getSettings: async () => ({ body: { defaults: { 'action.auto_create_index': 'false' } } }) },
    indices: { getMapping: async ({ index }) => { assert.equal(index, indexName); return { body: { [index]: { mappings: fixtureMapping } } }; } },
    bulk: async ({ index, body }) => {
      assert.equal(index, indexName);
      const items = [];
      for (let offset = 0; offset < body.length; offset += 2) {
        const { _index, _id } = body[offset].index;
        assert.equal(_index, indexName);
        const row = body[offset + 1];
        assert.equal(row.projection_hash, hashedDocument(row).projection_hash);
        remote.set(Number(_id), JSON.parse(JSON.stringify(row)));
        writes.push(Number(_id));
        items.push({ index: { _id: String(_id), status: 200, _shards: { failed: 0 } } });
      }
      return { body: { errors: false, items } };
    },
    delete: async ({ index, id }) => { assert.equal(index, indexName); remote.delete(id); deletes.push(id); return { body: { result: 'deleted', _shards: { failed: 0 } } }; },
    search: async ({ index, body }) => {
      assert.equal(index, indexName);
      assert.equal(body._source, false);
      const hits = [...remote].sort(([a], [b]) => a - b).filter(([id]) => id > (body.search_after?.[0] || 0)).slice(0, body.size).map(([id, row]) => ({
        _index: indexName, _id: String(id), sort: [id], fields: { id: [id], projection_hash: [row.projection_hash] }
      }));
      return { body: { timed_out: false, _shards: { failed: 0 }, hits: { total: { relation: 'eq', value: remote.size }, hits } } };
    }
  };

  return { client, remote, writes, deletes };
}

test('actual SQLite file reset restores original article and relation projections without full rewrite', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'projection-reset-test-'));
  const file = path.join(root, 'runtime.sqlite3');
  const originalClient = search.client;
  const fixture = engine();
  let database;
  search.client = fixture.client;

  try {
    database = await initialize(file);
    const baseline = [];
    for await (const document of documents(database.models.Article)) baseline.push(hashedDocument(document));
    await search.bulkIndexDocument(baseline, indexName);
    await database.models.Comment.update({ body: 'Visitor edit' }, { where: { id: 1 } });
    await database.models.Article.destroy({ where: { id: 3 } });
    await database.models.Article.create({ id: 4, title: 'Visitor article' });
    const edited = [];
    for (const id of [2, 4]) edited.push(hashedDocument(await (await database.models.Article.findByPk(id)).as_indexed_json()));
    await search.bulkIndexDocument(edited, indexName);
    await search.removeIndexDocument(3, indexName);
    assert.equal(fixture.remote.size, 3);
    await database.sequelize.close();
    database = undefined;
    fs.unlinkSync(file);
    database = await initialize(file);
    fixture.writes.length = 0;
    fixture.deletes.length = 0;
    const adapter = createProjectionAdapter({ search, indexName, maximumDocuments: 10, assertExclusiveTarget: async target => target === indexName });
    const reconcile = async () => reconcileProjection({ ...adapter, documents: documents(database.models.Article),
      expectedLocalCount: await database.models.Article.count(),
      loadDocument: async id => (await database.models.Article.findByPk(id)).as_indexed_json() });
    assert.deepEqual(await reconcile(), { unchanged: 1, created: 1, updated: 1, deleted: 1 });
    assert.deepEqual(fixture.writes, [3, 2]);
    assert.deepEqual(fixture.deletes, [4]);
    for (const row of baseline) assert.deepEqual(fixture.remote.get(row.id), row);
    assert.deepEqual(await reconcile(), { unchanged: 3, created: 0, updated: 0, deleted: 0 });
    assert.deepEqual(fixture.writes, [3, 2]);
    assert.deepEqual(fixture.deletes, [4]);
  } finally {
    search.client = originalClient;
    if (database) await database.sequelize.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
