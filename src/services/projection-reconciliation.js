const { createHash } = require('node:crypto');

// Match the existing OpenSearch write projection; the hash is never part of itself.
function documentFields(document) {
  // eslint-disable-next-line no-unused-vars
  const { articles_categories, authorships, ...fields } = document;

  return fields;
}

function canonical(value, unordered = false) {
  if (Array.isArray(value)) {
    const items = value.map(item => canonical(item));

    if (unordered) items.sort();

    return '[' + items.join(',') + ']';
  }

  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }

  return JSON.stringify(value);
}

function hashedDocument(document) {
  const fields = JSON.parse(JSON.stringify(documentFields(document)));
  delete fields.projection_hash;
  validateId(fields.id);
  // These three root collections have no semantic ordering in the search projection.
  const normalized = '{' + Object.keys(fields).sort().map(key => JSON.stringify(key) + ':' +
    canonical(fields[key], ['authors', 'categories', 'comments'].includes(key))).join(',') + '}';

  return { ...fields, projection_hash: createHash('sha256').update(normalized).digest('hex') };
}

function validateId(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid projection ID');
}

function metadataMap(rows) {
  const result = new Map();

  for (const { id, hash } of rows) {
    validateId(id);

    if (result.has(id) || (hash !== null && (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)))) {
      throw new Error('Invalid projection metadata');
    }

    result.set(id, hash);
  }

  return result;
}

// The caller must stop all other writers and serve no requests during reconciliation.
// The adapter must reject incomplete writes, deletes and metadata reads.
// No live client, default index or environment is accessed here.
async function reconcileProjection({ documents, expectedLocalCount, loadDocument, readMetadata, upsert, remove, batchSize = 40 }) {
  if (!Number.isSafeInteger(expectedLocalCount) || expectedLocalCount < 0) throw new Error('Invalid local inventory count');
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 40) throw new Error('Invalid batch size');

  const expected = new Map();

  for await (const document of documents) {
    const { id, projection_hash: hash } = hashedDocument(document);

    if (expected.has(id)) throw new Error('Duplicate local projection ID');

    expected.set(id, hash);
  }

  if (expected.size !== expectedLocalCount) throw new Error('Incomplete local projection inventory');

  const actual = metadataMap(await readMetadata());
  const missing = [], changed = [], orphan = [];

  for (const [id, hash] of expected) {
    if (!actual.has(id)) missing.push(id);
    else if (actual.get(id) !== hash) changed.push(id);
  }

  for (const id of actual.keys()) {
    if (!expected.has(id)) orphan.push(id);
  }

  // Free up document quota first. Never delete until both inventories are valid.
  for (const id of orphan) await remove(id);

  const ids = [...missing, ...changed];

  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const batch = [];

    for (const id of ids.slice(offset, offset + batchSize)) {
      const document = hashedDocument(await loadDocument(id));

      if (document.id !== id || document.projection_hash !== expected.get(id)) {
        throw new Error('Local projection changed during reconciliation');
      }

      batch.push(document);
    }

    await upsert(batch);
  }

  const verified = metadataMap(await readMetadata());

  if (verified.size !== expected.size || [...expected].some(([id, hash]) => verified.get(id) !== hash)) {
    throw new Error('Projection parity verification failed');
  }

  return { unchanged: expected.size - ids.length, created: missing.length, updated: changed.length, deleted: orphan.length };
}

module.exports = { documentFields, hashedDocument, reconcileProjection };
