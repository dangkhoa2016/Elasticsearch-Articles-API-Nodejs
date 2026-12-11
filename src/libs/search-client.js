function createSearchClient({ engine, indexName, options }, { readOnly = false, bounded = false } = {}) {
  const elastic = engine === 'elasticsearch';

  if (!elastic && engine !== 'opensearch') throw new Error('Invalid search engine configuration');

  const { Client, Transport } = elastic ? require('@elastic/elasticsearch') : require('@opensearch-project/opensearch');
  const settings = { ...options };

  if (bounded || readOnly) Object.assign(settings, { maxRetries: 0, requestTimeout: 8000 });

  if (readOnly) {
    const allowed = new Set([
      'GET /_cluster/settings', 'GET /' + indexName + '/_mapping',
      'GET /' + indexName + '/_count', 'POST /' + indexName + '/_search'
    ]);

    if (elastic) {
      allowed.add('GET /_index_template');
      allowed.add('GET /_template');
      allowed.add('POST /' + indexName + '/_count');
    }

    settings.Transport = class ReadOnlyTransport extends Transport {
      request(params, options, callback) {
        if (!allowed.has(params.method + ' ' + params.path)) throw new Error('Demo search transport is read-only.');

        return super.request(params, options, callback);
      }
    };
  }

  const client = new Client(settings);

  if (!elastic) return client;

  // Preserve the existing service contract; do not change the shared search DSL.
  const wrap = (receiver, name) => (params, options) => receiver[name](params, { ...options, meta: true });

  return {
    engine,
    indices: Object.fromEntries(['delete', 'exists', 'getMapping', 'create', 'get', 'getIndexTemplate', 'getTemplate', 'stats', 'refresh']
      .map(name => [name, wrap(client.indices, name)])),
    cluster: { getSettings: wrap(client.cluster, 'getSettings') },
    ...Object.fromEntries(['count', 'index', 'bulk', 'delete', 'get', 'search', 'info'].map(name => [name, wrap(client, name)])),
    close: () => client.close()
  };
}

module.exports = { createSearchClient };
