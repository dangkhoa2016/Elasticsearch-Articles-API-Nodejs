const { readFileSync } = require('node:fs');

function configuredValue(env, current, legacy) {
  if (env[current] !== undefined && env[legacy] !== undefined && env[current] !== env[legacy]) {
    throw new Error('Conflicting search configuration: ' + current);
  }

  return env[current] ?? env[legacy];
}

function searchConfiguration(env) {
  const engine = env.SEARCH_ENGINE ?? 'opensearch';

  if (!['opensearch', 'elasticsearch'].includes(engine)) throw new Error('Invalid search engine configuration');

  const production = env.NODE_ENV === 'production';
  const host = configuredValue(env, 'SEARCH_URL', 'ELASTICSEARCH_URL') || (production ? '' : 'http://127.0.0.1:9200');
  const indexName = configuredValue(env, 'SEARCH_INDEX', 'defaultIndex') || (production ? '' : 'articles');
  let url;

  try { url = new URL(host); }
  catch { throw new Error('Invalid search endpoint configuration.'); }

  if (!/^[a-z0-9][a-z0-9_.-]{0,127}$/.test(indexName) || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw new Error('Invalid search endpoint or index configuration.');
  }

  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback && !production)) {
    throw new Error('Search requires HTTPS outside local development and test.');
  }

  const username = configuredValue(env, 'SEARCH_USERNAME', 'ELASTICSEARCH_USERNAME');
  const password = configuredValue(env, 'SEARCH_PASSWORD', 'ELASTICSEARCH_PASSWORD');

  if (Boolean(username) !== Boolean(password) || (production && !username)) {
    throw new Error('Explicit search credentials required in production.');
  }

  if (username && url.protocol !== 'https:') throw new Error('Search credentials require HTTPS.');

  const tls = { rejectUnauthorized: true };
  const options = { node: url.origin, [engine === 'opensearch' ? 'ssl' : 'tls']: tls };

  if (username) options.auth = { username, password };

  const ca = configuredValue(env, 'SEARCH_CA_FILE', 'ELASTICSEARCH_CA_FILE');

  if (ca) tls.ca = readFileSync(ca);

  return { engine, indexName, options };
}

module.exports = { searchConfiguration, configuredValue };
