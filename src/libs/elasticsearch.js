const { Client } = require('@opensearch-project/opensearch');
const { readFileSync } = require('node:fs');

function searchConfiguration(env) {
  const production = env.NODE_ENV === 'production';
  const host = env.ELASTICSEARCH_URL || (production ? '' : 'http://127.0.0.1:9200');
  const indexName = env.defaultIndex || (production ? '' : 'articles');
  let url;
  try { url = new URL(host); }
  catch { throw new Error('Invalid OpenSearch endpoint configuration.'); }
  if (!/^[a-z0-9][a-z0-9_.-]{0,127}$/.test(indexName) || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw new Error('Invalid OpenSearch endpoint or index configuration.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback && !production)) {
    throw new Error('OpenSearch requires HTTPS outside local development and test.');
  }
  const username = env.ELASTICSEARCH_USERNAME;
  const password = env.ELASTICSEARCH_PASSWORD;
  if (Boolean(username) !== Boolean(password) || (production && !username)) {
    throw new Error('Explicit OpenSearch credentials required in production.');
  }
  if (username && url.protocol !== 'https:') throw new Error('OpenSearch credentials require HTTPS.');
  const options = { node: url.origin, ssl: { rejectUnauthorized: true } };
  if (username) options.auth = { username, password };
  if (env.ELASTICSEARCH_CA_FILE) options.ssl.ca = readFileSync(env.ELASTICSEARCH_CA_FILE);
  return { indexName, options };
}
const { indexName, options } = searchConfiguration(process.env);
const client = new Client(options);
module.exports = { indexName, client, searchConfiguration };
