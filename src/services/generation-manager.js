const { randomBytes } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { writableProjectionSettings } = require('../config/writable-projection');
const { projectionLimits } = require('./projection-capacity');
const { requireNoAutoCreation } = require('./index-policy');

const slots = ['slot-1', 'slot-2'];
const concreteName = name => typeof name === 'string' && /^[a-z0-9][a-z0-9_.-]{0,127}$/.test(name);
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9_.-]{1,128}$/.test(value);
const options = { maxRetries: 0, requestTimeout: 8000 };
function indexSettings(replicas, engine = 'opensearch') {
  if (!['opensearch', 'elasticsearch'].includes(engine)) throw new Error('Invalid search engine configuration');

  if (replicas !== 0 && replicas !== 1) throw new Error('Invalid generation replica configuration');

  return { number_of_shards: '1', number_of_replicas: String(replicas), auto_expand_replicas: 'false',
    default_pipeline: '_none', final_pipeline: '_none', ...(engine === 'opensearch' ? { 'search.default_pipeline': '_none' } : {}) };
}
const generatedSettings = new Set(['index.creation_date', 'index.provided_name', 'index.uuid',
  'index.version.created', 'index.replication.type', 'index.number_of_routing_shards']);

function registryContract({ registry, prefix, service, protectedTargets, maximumDocuments, maximumLuceneDocuments, replicas = 0 }) {
  indexSettings(replicas);
  const limits = projectionLimits(maximumDocuments, maximumLuceneDocuments);

  if (!concreteName(registry) || typeof prefix !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,70}-$/.test(prefix) ||
      !identity(service) || !Array.isArray(protectedTargets) || !protectedTargets.length ||
      !protectedTargets.every(concreteName) || protectedTargets.includes(registry) ||
      [registry, ...protectedTargets].some(name => name.startsWith(prefix))) {
    throw new Error('Invalid generation registry configuration');
  }

  return { version: 1, prefix, service, slots: slots.length, replicas, ...limits,
    protectedTargets: [...new Set(protectedTargets)].sort() };
}

// Provision once by an operator, never implicitly by the runtime.
function registrySettings(config, engine = 'opensearch') {
  return {
    settings: { index: indexSettings(config.replicas ?? 0, engine) },
    mappings: { dynamic: 'strict', _meta: { content_generation_registry: registryContract(config) },
      properties: { target: { type: 'keyword' }, owner: { type: 'keyword' }, instance: { type: 'keyword' } } }
  };
}

// Inspect the concrete index before any reservation or seed writes.
// This is a post-creation guard, not a replacement for template preflight.
async function requireIndexContract(client, index, expected) {
  if (!concreteName(index)) throw new Error('Exact concrete generation index required');

  const { body } = await client.indices.get({ index, flat_settings: true }, options);
  const actual = body?.[index];
  const expectedMapping = structuredClone(expected.mappings);
  const hash = actual?.mappings?.properties?.projection_hash;

  // OpenSearch omits doc_values:true for keyword fields in its mapping response.
  // Normalize only this observed equivalent; explicit false still fails.
  if (expectedMapping.properties?.projection_hash?.doc_values === true &&
      hash?.type === 'keyword' && !Object.hasOwn(hash, 'doc_values')) {
    delete expectedMapping.properties.projection_hash.doc_values;
  }

  if (!actual || Object.keys(body).length !== 1 || !isDeepStrictEqual(actual.mappings, expectedMapping) ||
      !isDeepStrictEqual(actual.aliases, {})) throw new Error('Generation index mapping or alias contract mismatch');

  const settings = actual.settings;

  if (!settings || Object.entries(expected.settings.index).some(([key, value]) =>
    String(settings['index.' + key]) !== String(value)) ||
    Object.keys(settings).some(key => !(key.startsWith('index.') && Object.hasOwn(expected.settings.index, key.slice(6))) &&
      !generatedSettings.has(key) &&
      !(client.engine === 'elasticsearch' && key === 'index.routing.allocation.include._tier_preference' &&
        settings[key] === 'data_content')) ||
    (client.engine === 'elasticsearch' && settings['index.replication.type'] !== undefined) ||
    settings['index.provided_name'] !== index ||
    (settings['index.replication.type'] !== undefined && settings['index.replication.type'] !== 'DOCUMENT')) {
    throw new Error('Generation index settings contract mismatch');
  }
}

async function exactMapping(client, index) {
  const { body } = await client.indices.getMapping({ index }, options);

  if (!body || Object.keys(body).length !== 1 || !body[index]?.mappings) {
    throw new Error('Exact concrete generation index required');
  }

  return body[index].mappings;
}

// All participating runtimes obey one pre-provisioned registry. No other
// writer/operator may modify its reservations or recycle generation names.
// Full-access credentials do not enforce this contract against external actors.
async function allocateGeneration({ client, config, instance }) {
  const contract = registryContract(config);
  const { registry } = config;

  if (!identity(instance)) throw new Error('Explicit instance identity required');

  await requireNoAutoCreation(client, registry);
  await requireIndexContract(client, registry, registrySettings(config, client.engine));

  const owner = randomBytes(24).toString('hex');
  const target = contract.prefix + owner;
  const reservation = { target, owner, instance };
  await requireNoAutoCreation(client, target);

  let slot;
  for (const id of slots) {
    let result;

    try {
      result = await client.index({ index: registry, id, op_type: 'create', body: reservation }, options);
    } catch (error) {
      // Only an explicit create conflict permits trying the next slot.
      // Ambiguous requests can have succeeded; leave any reservation intact.
      if (error.statusCode === 409 && error.body?.error?.type === 'version_conflict_engine_exception') continue;

      throw error;
    }

    const body = result.body;
    if (body?._index !== registry || body._id !== id || body.result !== 'created' ||
        body._shards?.failed !== 0 || !Number.isSafeInteger(body._seq_no) || body._seq_no < 0 ||
        !Number.isSafeInteger(body._primary_term) || body._primary_term < 1) {
      throw new Error('Generation reservation not acknowledged');
    }

    slot = id;
    break;
  }

  if (!slot) throw new Error('Generation capacity exhausted; retained reservations require review');

  const marker = { registry, slot, owner, instance };
  const settings = writableProjectionSettings();
  settings.settings.index = indexSettings(contract.replicas, client.engine);
  settings.mappings._meta = { content_generation: marker };
  const created = await client.indices.create({ index: target, body: settings, wait_for_active_shards: 'all' }, options);

  if (created.body?.acknowledged !== true || created.body.shards_acknowledged !== true || created.body.index !== target) {
    throw new Error('Generation index creation not acknowledged');
  }

  async function verifyGeneration() {
    const { body } = await client.get({ index: registry, id: slot, realtime: true }, options);

    if (body?._index !== registry || body._id !== slot || body.found !== true ||
        !isDeepStrictEqual(body._source, reservation) || !Number.isSafeInteger(body._seq_no) ||
        body._seq_no < 0 || !Number.isSafeInteger(body._primary_term) || body._primary_term < 1) {
      throw new Error('Generation reservation mismatch');
    }

    const mapping = await exactMapping(client, target);

    if (!isDeepStrictEqual(mapping._meta?.content_generation, marker)) throw new Error('Generation ownership marker mismatch');

    return { if_seq_no: body._seq_no, if_primary_term: body._primary_term };
  }

  await requireIndexContract(client, target, settings);
  await verifyGeneration();
  let active = true, retirement;

  // Exclusive ownership follows from atomic reservation + fresh unique index
  // creation, not from a check-then-write lease or an instance-list heuristic.
  // Only the successful owner may retire, after its HTTP/SQL/search shutdown.
  return {
    target,
    assertExclusiveTarget: name => active && name === target,
    retireAfterShutdown() {
      if (!retirement) {
        active = false;
        retirement = (async () => {
          await requireNoAutoCreation(client, registry);
          await requireNoAutoCreation(client, target);
          const condition = await verifyGeneration();
          const deleted = await client.indices.delete({ index: target }, options);

          if (deleted.body?.acknowledged !== true) throw new Error('Generation index deletion not acknowledged');

          const released = await client.delete({ index: registry, id: slot, ...condition }, options);

          if (released.body?._index !== registry || released.body._id !== slot ||
              released.body.result !== 'deleted' || released.body._shards?.failed !== 0) {
            throw new Error('Generation reservation release not acknowledged');
          }
        })();
      }

      return retirement;
    }
  };
}

module.exports = { registrySettings, requireIndexContract, allocateGeneration };
