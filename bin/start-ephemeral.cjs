const { createSearchClient } = require('../src/libs/search-client');
const { searchConfiguration, configuredValue } = require('../src/config/search-connection');
const { startEphemeralRuntime } = require('../src/services/ephemeral-runtime');
const { allocateGeneration, registrySettings } = require('../src/services/generation-manager');
const { syntheticProfile } = require('../src/config/synthetic-profile');
const { resourceLimits } = require('../src/services/projection-capacity');

function readConfiguration(env) {
  if (env.NODE_ENV !== 'production' || env.CONTENT_DEMO_READ_ONLY === '1' ||
      env.SQLITE_DATABASE_PATH || env.AUTH_USERS_FILE || !configuredValue(env, 'SEARCH_INDEX', 'defaultIndex')) {
    throw new Error('Explicit writable ephemeral production configuration required');
  }

  function integer(name) {
    const value = env[name];

    if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw new Error('Invalid numeric runtime configuration');
    }

    return Number(value);
  }

  if (!env.CONTENT_BOOTSTRAP_USERS_JSON || Buffer.byteLength(env.CONTENT_BOOTSTRAP_USERS_JSON) > 65536) {
    throw new Error('Invalid bootstrap account configuration');
  }

  const users = JSON.parse(env.CONTENT_BOOTSTRAP_USERS_JSON);
  const articlesPerCategory = integer('CONTENT_ARTICLES_PER_CATEGORY');
  const { counts } = syntheticProfile(articlesPerCategory);
  const maximumDocuments = integer('CONTENT_MAX_ARTICLES');
  const maximumLuceneDocuments = integer('CONTENT_MAX_LUCENE_DOCUMENTS');
  const resources = resourceLimits({
    maximumRows: integer('CONTENT_MAX_SQL_ROWS'),
    maximumTextBytes: integer('CONTENT_MAX_TEXT_BYTES'),
    maximumDocumentBytes: integer('CONTENT_MAX_DOCUMENT_BYTES'),
    maximumMutationBytes: integer('CONTENT_MAX_MUTATION_BYTES'),
    maximumActiveRequests: integer('CONTENT_MAX_ACTIVE_REQUESTS'),
    maximumRequestsPerMinute: integer('CONTENT_MAX_REQUESTS_PER_MINUTE')
  });
  if (!['0', '1'].includes(env.CONTENT_SEARCH_REPLICAS)) {
    throw new Error('Explicit CONTENT_SEARCH_REPLICAS must be 0 or 1');
  }

  const search = searchConfiguration(env);
  const registry = env.CONTENT_GENERATION_REGISTRY;
  const protectedTargets = [search.indexName, ...(env.CONTENT_PROTECTED_SEARCH_INDEXES || '').split(',').map(name => name.trim()).filter(Boolean)];
  const config = { registry, prefix: env.CONTENT_GENERATION_PREFIX, service: env.RENDER_SERVICE_ID,
    protectedTargets, maximumDocuments, maximumLuceneDocuments, replicas: Number(env.CONTENT_SEARCH_REPLICAS) };

  // Validate the same immutable contract used by the separately provisioned registry.
  registrySettings(config, search.engine);
  const port = integer('PORT');

  if (!env.CONTENT_EPHEMERAL_DATA_DIR || !env.HOST || !/^[a-zA-Z0-9_.-]{1,128}$/.test(env.RENDER_INSTANCE_ID || '') ||
      port > 65535 || counts.articles > maximumDocuments || counts.articles + counts.comments > maximumLuceneDocuments ||
      Object.values(counts).reduce((sum, count) => sum + count, 0) > resources.maximumRows) {
    throw new Error('Invalid runtime identity, endpoint or capacity configuration');
  }

  return { config, instance: env.RENDER_INSTANCE_ID, directory: env.CONTENT_EPHEMERAL_DATA_DIR,
    users, articlesPerCategory, maximumDocuments, maximumLuceneDocuments, resources,
    protectedTargets: [...protectedTargets, registry], port, host: env.HOST,
    connection: search.options, search };
}

async function main() {
  let client, runtime, stopping, stopRequested = false;

  function shutdown() {
    stopRequested = true;
    if (!runtime || stopping) return;

    stopping = (async () => {
      try {
        await runtime.close();
        console.info('Ephemeral runtime retired.');
      } catch {
        console.error('Runtime shutdown incomplete; generation review required.');
        process.exitCode = 1;
      } finally {
        await client.close();
      }
    })().catch(() => { process.exitCode = 1; });
  }

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  try {
    const { search, connection, config, instance, ...settings } = readConfiguration(process.env);
    delete process.env.CONTENT_BOOTSTRAP_USERS_JSON;
    client = createSearchClient({ ...search, options: connection }, { bounded: true });
    runtime = await startEphemeralRuntime({ ...settings,
      allocate: () => {
        if (stopRequested) throw new Error('Shutdown requested before allocation');

        return allocateGeneration({ client, config, instance });
      }
    });

    if (stopRequested) shutdown();
    else console.info('Ephemeral runtime ready.');
  } catch {
    console.error('Ephemeral startup failed; verify configuration and generation reservations.');
    if (client) await client.close();
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch(() => { process.exitCode = 1; });
}

module.exports = { readConfiguration };
