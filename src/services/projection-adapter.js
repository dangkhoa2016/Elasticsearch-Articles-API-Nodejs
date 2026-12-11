// Explicit adapter for an already approved isolated index. No default client,
// index discovery, automatic creation or index-level deletion is allowed here.
function createProjectionAdapter({ search, indexName, maximumDocuments, assertExclusiveTarget }) {
  if (typeof indexName !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,127}$/.test(indexName) ||
      !Number.isSafeInteger(maximumDocuments) || maximumDocuments < 1 || typeof assertExclusiveTarget !== 'function') {
    throw new Error('Explicit isolated target, inventory bound and ownership check required');
  }

  async function guard() {
    if (await assertExclusiveTarget(indexName) !== true) throw new Error('Exclusive target ownership not established');
  }

  async function readMetadata() {
    await guard();
    await search.requireWritableIndex(indexName);
    const mapping = await search.client.indices.getMapping({ index: indexName });
    const hashField = mapping.body?.[indexName]?.mappings?.properties?.projection_hash;

    if (Object.keys(mapping.body || {}).length !== 1 || hashField?.type !== 'keyword' || hashField.doc_values === false) {
      throw new Error('Projection hash mapping incompatible');
    }

    const rows = [];
    let total, lastId = 0;

    do {
      await guard();
      const body = { size: 500, track_total_hits: true, _source: false,
        docvalue_fields: ['id', 'projection_hash'], sort: [{ id: 'asc' }], query: { match_all: {} } };

      if (lastId) body.search_after = [lastId];

      const response = await search.client.search({ index: indexName, allow_partial_search_results: false, body },
        { requestTimeout: 8000, maxRetries: 0 });
      const result = response.body;
      const pageTotal = result?.hits?.total?.value;
      const hits = result?.hits?.hits;

      if (result?.timed_out !== false || result._shards?.failed !== 0 || result.hits?.total?.relation !== 'eq' ||
          !Number.isSafeInteger(pageTotal) || pageTotal < 0 || pageTotal > maximumDocuments ||
          (total !== undefined && pageTotal !== total) || !Array.isArray(hits) ||
          hits.length !== Math.min(500, pageTotal - rows.length)) throw new Error('Incomplete projection inventory');

      total = pageTotal;

      for (const hit of hits) {
        const ids = hit.fields?.id;
        const hashes = hit.fields?.projection_hash;
        const id = ids?.[0];

        if (!Array.isArray(ids) || ids.length !== 1 || !Number.isSafeInteger(id) || id <= lastId ||
            hit._index !== indexName || hit._id !== String(id) || !Array.isArray(hit.sort) || hit.sort.length !== 1 ||
            hit.sort[0] !== id || (hashes !== undefined && (!Array.isArray(hashes) || hashes.length !== 1 ||
            typeof hashes[0] !== 'string' || !/^[a-f0-9]{64}$/.test(hashes[0])))) throw new Error('Invalid projection metadata');

        rows.push({ id, hash: hashes === undefined ? null : hashes[0] });
        lastId = id;
      }
    } while (rows.length < total);

    return rows;
  }

  async function upsert(documents) {
    await guard();
    await search.bulkIndexDocument(documents, indexName);
  }

  async function remove(id) {
    await guard();
    await search.removeIndexDocument(id, indexName);
  }

  return { readMetadata, upsert, remove };
}

module.exports = { createProjectionAdapter };
