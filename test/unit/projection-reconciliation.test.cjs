const test = require('node:test');
const assert = require('node:assert/strict');
const { hashedDocument, reconcileProjection } = require('../../src/services/projection-reconciliation');

const article = (id, title = 'Original') => ({ id, title, authors: [{ full_name: 'Author' }], categories: ['A', 'B'],
  comments: [{ body: 'One', stars: 1 }, { body: 'Two', stars: 2 }], updated_at: new Date('2025-01-01T00:00:00Z') });

function fixture(local, initial) {
  const remote = new Map(initial.map(row => [row.id, hashedDocument(row)]));
  const writes = [], deletes = [];
  const options = {
    documents: local,
    expectedLocalCount: local.length,
    loadDocument: async id => local.find(row => row.id === id),
    readMetadata: async () => [...remote].map(([id, row]) => ({ id, hash: row.projection_hash ?? null })),
    upsert: async batch => {
      for (const row of batch) { writes.push(row.id); remote.set(row.id, row); }
    },
    remove: async id => { deletes.push(id); remote.delete(id); }
  };

  return { remote, writes, deletes, options };
}

test('hash excludes joins and itself; relation and object key order are stable', () => {
  const source = article(1);
  const reordered = { ...source, comments: [...source.comments].reverse(), categories: ['B', 'A'],
    authorships: [{ id: 2 }], articles_categories: [{ id: 3 }], projection_hash: 'untrusted' };
  assert.equal(hashedDocument(source).projection_hash, hashedDocument(reordered).projection_hash);
  assert.equal(hashedDocument(source).projection_hash, hashedDocument(JSON.parse(JSON.stringify(source))).projection_hash);
  assert.equal(hashedDocument(reordered).authorships, undefined);
  assert.equal(hashedDocument({ id: 1, object: { b: 2, a: 1 } }).projection_hash,
    hashedDocument({ object: { a: 1, b: 2 }, id: 1 }).projection_hash);
});

test('changes in article and each relation affect hash; duplicate entries remain meaningful', () => {
  const source = article(1);
  const original = hashedDocument(source).projection_hash;
  for (const change of [{ title: 'Changed' }, { comments: [] }, { authors: [] }, { categories: [] },
    { categories: ['A', 'A', 'B'] }, { comments: [{ ...source.comments[0], body: 'Changed' }, source.comments[1]] }]) {
    assert.notEqual(hashedDocument({ ...source, ...change }).projection_hash, original);
  }
});

test('same-count reset repairs missing, changed and orphan documents; second run is no-op', async () => {
  const f = fixture([article(1), article(2), article(3)], [article(1), article(2, 'Edited'), article(4)]);
  assert.deepEqual(await reconcileProjection(f.options), { unchanged: 1, created: 1, updated: 1, deleted: 1 });
  assert.deepEqual(f.writes, [3, 2]);
  assert.deepEqual(f.deletes, [4]);
  assert.deepEqual(await reconcileProjection(f.options), { unchanged: 3, created: 0, updated: 0, deleted: 0 });
  assert.deepEqual(f.writes, [3, 2]);
});

test('legacy missing hash is repaired', async () => {
  const f = fixture([article(1)], [article(1)]);
  delete f.remote.get(1).projection_hash;
  assert.equal((await reconcileProjection(f.options)).updated, 1);
});

test('partial bulk failure is retryable and only remaining document is written', async () => {
  const f = fixture([article(1), article(2), article(3)], []);
  const original = f.options.upsert;
  f.options.upsert = async batch => { await original(batch.slice(0, 1)); throw Error('Partial write'); };
  await assert.rejects(reconcileProjection(f.options), /Partial write/);
  f.options.upsert = original;
  assert.deepEqual(await reconcileProjection(f.options), { unchanged: 1, created: 2, updated: 0, deleted: 0 });
  assert.deepEqual(f.writes, [1, 2, 3]);
});

test('malformed or duplicate remote metadata fails before any mutations', async () => {
  for (const rows of [[{ id: 1, hash: 'bad' }], [{ id: 1, hash: null }, { id: 1, hash: null }], [{ id: 0, hash: null }]]) {
    const f = fixture([article(1)], [article(2)]);
    f.options.readMetadata = async () => rows;
    await assert.rejects(reconcileProjection(f.options));
    assert.deepEqual(f.deletes, []);
    assert.deepEqual(f.writes, []);
  }
});

test('duplicate local IDs and invalid IDs fail before remote access', async () => {
  for (const documents of [[article(1), article(1)], [article(-1)]]) {
    const f = fixture(documents, []);
    f.options.readMetadata = async () => assert.fail('must not read remote');
    await assert.rejects(reconcileProjection(f.options), /projection ID/i);
  }
});

test('local changes and silent partial writes fail closed', async () => {
  const f = fixture([article(1)], []);
  f.options.loadDocument = async () => article(1, 'Unexpected edit');
  await assert.rejects(reconcileProjection(f.options), /Local projection changed/);
  assert.deepEqual(f.writes, []);
  f.options.loadDocument = async () => article(1);
  f.options.upsert = async () => {};
  await assert.rejects(reconcileProjection(f.options), /parity verification failed/);
});

test('bounded batches and no orphan deletion on failed inventory', async () => {
  const f = fixture(Array.from({ length: 81 }, (_, i) => article(i + 1)), [article(100)]);
  const original = f.options.upsert;
  const sizes = [];
  f.options.upsert = async batch => { sizes.push(batch.length); await original(batch); };
  await reconcileProjection(f.options);
  assert.deepEqual(sizes, [40, 40, 1]);
  assert.deepEqual(f.deletes, [100]);
  const g = fixture([article(1)], [article(2)]);
  g.options.readMetadata = async () => { throw Error('Inventory incomplete'); };
  await assert.rejects(reconcileProjection(g.options), /Inventory incomplete/);
  assert.deepEqual(g.deletes, []);
});

test('incomplete local inventory cannot delete a remote document', async () => {
  const f = fixture([article(1)], [article(1), article(2)]);
  f.options.expectedLocalCount = 2;
  f.options.readMetadata = async () => assert.fail('must not read remote');
  await assert.rejects(reconcileProjection(f.options), /Incomplete local/);
  assert.deepEqual(f.deletes, []);
});
