const { elasticsearch: { client, indexName } } = require('../libs');
const indexSettings = require('../config/index.v7.json');

// Require the configured mapping as a subset; OpenSearch may add defaults.
function includesMapping(actual, expected) {
  if (expected === null || typeof expected !== 'object') return actual === expected;
  if (!actual || typeof actual !== 'object') return false;
  return Object.entries(expected).every(([key, value]) => includesMapping(actual[key], value));
}

class ElasticsearchService {
  constructor(esClient) {
    this.client = esClient || client;
  }

  async deleteIndex(name = indexName) {
    const { body } = await this.client.indices.delete({ index: name });
    if (!body || body.acknowledged !== true) throw new Error('Index deletion not acknowledged');
    return true;
  }

  async indexExists(name = indexName) {
    const { body } = await this.client.indices.exists({ index: name });
    if (typeof body !== 'boolean') throw new Error('Invalid index existence response');
    return body;
  }

  async requireNoAutoCreation() {
    const { body } = await this.client.cluster.getSettings({ include_defaults: true, flat_settings: true });
    const key = 'action.auto_create_index';
    const value = body?.transient?.[key] ?? body?.persistent?.[key] ?? body?.defaults?.[key];
    if (value !== false && value !== 'false') throw new Error('Search requires action.auto_create_index=false on a dedicated cluster');
  }

  async requireMapping(name = indexName) {
    const { body } = await this.client.indices.getMapping({ index: name });
    // A concrete, exact index is required; wildcard/alias targets are out of scope.
    if (!body || Object.keys(body).length !== 1 ||
        !includesMapping(body[name]?.mappings, indexSettings.mappings)) {
      throw new Error('Search index mapping is incompatible');
    }
  }

  async requireWritableIndex(name = indexName) {
    await this.requireNoAutoCreation();
    await this.requireMapping(name);
  }

  async initIndex(name = indexName) {
    await this.requireNoAutoCreation();
    if (await this.indexExists(name)) {
      await this.requireMapping(name);
      return true;
    }
    const { body } = await this.client.indices.create({ index: name, body: indexSettings });
    if (!body || body.acknowledged !== true) throw new Error('Index creation not acknowledged');
    await this.requireMapping(name);
    return true;
  }

  async countDocuments(name = indexName) {
    const { body } = await this.client.count({ index: name });
    if (!Number.isSafeInteger(body?.count) || body._shards?.failed !== 0) throw new Error('Invalid search count response');
    return body.count;
  }

  documentFields(document) {
    const { articles_categories, authorships, ...fields } = document;
    return fields;
  }

  async indexDocument(id, document, name = indexName) {
    id = id || document.id;
    if (!Number.isSafeInteger(Number(id)) || Number(id) < 1) throw new Error('Invalid document id');
    await this.requireWritableIndex(name);
    const { body } = await this.client.index({
      index: name, id, body: this.documentFields(document), refresh: 'wait_for'
    });
    if (!body || !['created', 'updated'].includes(body.result) || body._shards?.failed !== 0) {
      throw new Error('Index document write incomplete');
    }
    return body;
  }

  async bulkIndexDocument(documents, name = indexName) {
    if (!documents.length) return { errors: false, items: [] };
    const operations = documents.flatMap(doc => {
      if (!Number.isSafeInteger(Number(doc.id)) || Number(doc.id) < 1) throw new Error('Invalid document id');
      return [{ index: { _index: name, _id: doc.id } }, this.documentFields(doc)];
    });
    await this.requireWritableIndex(name);
    const { body } = await this.client.bulk({ index: name, body: operations, refresh: 'wait_for' });
    if (!body || body.errors !== false || !Array.isArray(body.items) ||
        body.items.length !== documents.length || body.items.some((item, index) =>
          !item.index || item.index.error || item.index.status < 200 || item.index.status >= 300 ||
          !Number.isInteger(item.index.status) || String(item.index._id) !== String(documents[index].id) ||
          item.index._shards?.failed !== 0)) {
      throw new Error('Bulk index response contains failed or incomplete items');
    }
    return body;
  }

  async removeIndexDocument(id, name = indexName) {
    await this.requireWritableIndex(name);
    try {
      const { body } = await this.client.delete({ index: name, id, refresh: 'wait_for' });
      if (!body || body.result !== 'deleted' || body._shards?.failed !== 0) throw new Error('Index document deletion incomplete');
      return body;
    } catch (error) {
      // A missing document is already reconciled; a missing index is NOT.
      if (error.statusCode === 404 && error.body?.result === 'not_found') return error.body;
      throw error;
    }
  }
}

module.exports = new ElasticsearchService();
