const { elasticsearch: { client, indexName } } = require('../libs');
const indexSettings = require('../config/article-search-index.json');
const { documentFields, hashedDocument } = require('./projection-reconciliation');
const { projectionLimits, resourceLimits } = require('./projection-capacity');
const { requireNoAutoCreation } = require('./index-policy');

// Require the configured mapping as a subset; OpenSearch may add defaults.
function includesMapping(actual, expected) {
  if (expected === null || typeof expected !== 'object') return actual === expected;

  if (!actual || typeof actual !== 'object') return false;

  return Object.entries(expected).every(([key, value]) => includesMapping(actual[key], value));
}

class ElasticsearchService {
  #projectionProfile;

  // Startup-only opt-in. The caller must supply independently established
  // ownership for the entire runtime, not merely an index-name comparison.
  configureWritableProjection({ target, protectedTargets, assertExclusiveTarget, maximumDocuments, maximumLuceneDocuments, resources }) {
    if (this.#projectionProfile || process.env.CONTENT_DEMO_READ_ONLY === '1' ||
        target !== indexName || !/^[a-z0-9][a-z0-9_.-]{0,127}$/.test(target) ||
        !Array.isArray(protectedTargets) || !protectedTargets.length ||
        protectedTargets.some(name => typeof name !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,127}$/.test(name)) ||
        protectedTargets.includes(target) || typeof assertExclusiveTarget !== 'function') {
      throw new Error('Invalid writable projection profile');
    }

    this.#projectionProfile = { target, assertExclusiveTarget,
      limits: projectionLimits(maximumDocuments, maximumLuceneDocuments), resources: resourceLimits(resources) };
  }

  get writableProjectionLimits() {
    return this.#projectionProfile?.limits;
  }

  get requestOptions() {
    return this.#projectionProfile ? { maxRetries: 0, requestTimeout: 8000 } : undefined;
  }

  get writableResourceLimits() {
    return this.#projectionProfile?.resources;
  }

  async assertProjectionTarget(name) {
    const profile = this.#projectionProfile;

    if (profile && (name !== profile.target || await profile.assertExclusiveTarget(name) !== true)) {
      throw new Error('Exclusive writable projection target not established');
    }
  }

  requireIndexAdministration() {
    if (this.#projectionProfile) throw new Error('Writable runtime cannot administer indexes');
  }

  constructor(esClient) {
    this.client = esClient || client;
  }

  async deleteIndex(name = indexName) {
    this.requireIndexAdministration();
    const { body } = await this.client.indices.delete({ index: name });

    if (!body || body.acknowledged !== true) throw new Error('Index deletion not acknowledged');

    return true;
  }

  async indexExists(name = indexName) {
    await this.assertProjectionTarget(name);
    const { body } = await this.client.indices.exists({ index: name }, this.requestOptions);

    if (typeof body !== 'boolean') throw new Error('Invalid index existence response');

    return body;
  }

  async requireNoAutoCreation(name = indexName) {
    await this.assertProjectionTarget(name);
    await requireNoAutoCreation(this.client, name, this.requestOptions);
  }

  async requireMapping(name = indexName) {
    await this.assertProjectionTarget(name);
    const { body } = await this.client.indices.getMapping({ index: name }, this.requestOptions);

    const hashField = body?.[name]?.mappings?.properties?.projection_hash;

    if (this.#projectionProfile && (hashField?.type !== 'keyword' || hashField.doc_values === false)) {
      throw new Error('Projection hash mapping incompatible');
    }

    // A concrete, exact index is required; wildcard/alias targets are out of scope.
    if (!body || Object.keys(body).length !== 1 ||
        !includesMapping(body[name]?.mappings, indexSettings.mappings)) {
      throw new Error('Search index mapping is incompatible');
    }
  }

  async requireWritableIndex(name = indexName) {
    await this.requireNoAutoCreation(name);
    await this.requireMapping(name);
  }

  async initIndex(name = indexName) {
    this.requireIndexAdministration();
    await this.requireNoAutoCreation(name);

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
    await this.assertProjectionTarget(name);
    const { body } = await this.client.count({ index: name }, this.requestOptions);

    if (!Number.isSafeInteger(body?.count) || body._shards?.failed !== 0) throw new Error('Invalid search count response');

    return body.count;
  }

  documentFields(document) {
    return this.#projectionProfile ? hashedDocument(document) : documentFields(document);
  }

  async indexDocument(id, document, name = indexName) {
    id = id || document.id;

    if (!Number.isSafeInteger(Number(id)) || Number(id) < 1) throw new Error('Invalid document id');

    if (this.#projectionProfile && Number(id) !== document.id) throw new Error('Projection document ID mismatch');

    await this.requireWritableIndex(name);
    await this.assertProjectionTarget(name);
    const { body } = await this.client.index({
      index: name, id, body: this.documentFields(document), refresh: 'wait_for'
    }, this.requestOptions);

    if (!body || !['created', 'updated'].includes(body.result) || body._shards?.failed !== 0 ||
        (this.#projectionProfile && (body._index !== name || String(body._id) !== String(id)))) {
      throw new Error('Index document write incomplete');
    }

    return body;
  }

  async bulkIndexDocument(documents, name = indexName) {
    if (!documents.length) return { errors: false, items: [] };

    const operations = documents.flatMap(document => {
      if (!Number.isSafeInteger(Number(document.id)) || Number(document.id) < 1) throw new Error('Invalid document id');

      return [{ index: { _index: name, _id: document.id } }, this.documentFields(document)];
    });
    await this.requireWritableIndex(name);
    await this.assertProjectionTarget(name);
    const { body } = await this.client.bulk({ index: name, body: operations, refresh: 'wait_for' }, this.requestOptions);

    if (!body || body.errors !== false || !Array.isArray(body.items) ||
        body.items.length !== documents.length || body.items.some((item, index) =>
          !item.index || item.index.error || item.index.status < 200 || item.index.status >= 300 ||
          !Number.isInteger(item.index.status) || String(item.index._id) !== String(documents[index].id) ||
          item.index._shards?.failed !== 0 || (this.#projectionProfile && item.index._index !== name))) {
      throw new Error('Bulk index response contains failed or incomplete items');
    }

    return body;
  }

  async removeIndexDocument(id, name = indexName) {
    await this.requireWritableIndex(name);
    await this.assertProjectionTarget(name);

    try {
      const { body } = await this.client.delete({ index: name, id, refresh: 'wait_for' }, this.requestOptions);

      if (!body || body.result !== 'deleted' || body._shards?.failed !== 0 ||
          (this.#projectionProfile && (body._index !== name || String(body._id) !== String(id)))) {
        throw new Error('Index document deletion incomplete');
      }

      return body;
    } catch (error) {
      // A missing document is already reconciled; a missing index is NOT.
      if (error.statusCode === 404 && error.body?.result === 'not_found' &&
          (!this.#projectionProfile || (error.body._index === name && String(error.body._id) === String(id)))) return error.body;

      throw error;
    }
  }
}

module.exports = new ElasticsearchService();
