const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { syntheticProfile } = require('../config/synthetic-profile');
const { projectionLimits, resourceLimits } = require('./projection-capacity');

// Linux abstract sockets are released by the kernel even after SIGKILL.
// This protects a private local directory in one network namespace only;
// it is not a distributed lock and confers no OpenSearch privileges.
async function lockRuntimeDirectory(directory) {
  if (process.platform !== 'linux' || typeof directory !== 'string' ||
      !path.isAbsolute(directory) || path.normalize(directory) !== directory ||
      directory === path.parse(directory).root ||
      fs.realpathSync(path.dirname(directory)) !== path.dirname(directory)) {
    throw new Error('Invalid local runtime directory');
  }

  const lock = net.createServer(socket => socket.destroy());
  const address = '\0content-runtime-' + createHash('sha256').update(directory).digest('hex');
  lock.listen(address);
  await once(lock, 'listening');

  return () => new Promise((resolve, reject) => lock.close(error => error ? reject(error) : resolve()));
}

// A fresh process is required because the existing models and search client
// capture their configuration at module load time.
async function openPreparedRuntime({ state, target, resources }) {
  const modules = ['../models', '../app', '../services/elasticsearch', '../libs/elasticsearch'];

  if (process.env.CONTENT_DEMO_READ_ONLY === '1' || modules.some(name => require.cache[require.resolve(name)])) {
    throw new Error('Writable ephemeral runtime requires a fresh process');
  }

  process.env.SQLITE_DATABASE_PATH = state.databasePath;
  process.env.AUTH_USERS_FILE = state.usersPath;
  process.env.defaultIndex = target;
  if (process.env.SEARCH_INDEX !== undefined) process.env.SEARCH_INDEX = target;
  const { sequelize, models } = require('../models');

  try {
    const search = require('./elasticsearch');
    const { client } = require('../libs/elasticsearch');
    const { drainSerialized } = require('./search-sync');
    const app = require('../app').createConfiguredApp(resources);

    return {
      app, models, search,
      drain: drainSerialized,
      close: async () => {
        await sequelize.close();
        await client.close();
      }
    };
  } catch (error) {
    await sequelize.close();
    throw error;
  }
}

// Hold the local lock while preparing state, allocating an isolated target,
// reconciling, serving and retiring. The provider-specific allocator owns
// the remote lifecycle; this coordinator never directly administers indexes.
// openRuntime binds the prepared paths and target before importing app/models.
async function startEphemeralRuntime({ directory, users, articlesPerCategory, maximumDocuments,
  maximumLuceneDocuments, generation, allocate, protectedTargets, resources,
  prepareState = require('./ephemeral-state').prepareEphemeralState,
  openRuntime = openPreparedRuntime,
  reconcile = require('./ephemeral-projection').reconcileEphemeralProjection, port, host }) {
  const limits = projectionLimits(maximumDocuments, maximumLuceneDocuments);
  resources = resourceLimits(resources);
  const { counts } = syntheticProfile(articlesPerCategory);
  const validName = name => typeof name === 'string' && /^[a-z0-9][a-z0-9_.-]{0,127}$/.test(name);
  const managed = typeof allocate === 'function';
  const validGeneration = value => validName(value?.target) && !protectedTargets.includes(value.target) &&
    typeof value.assertExclusiveTarget === 'function' && (!managed || typeof value.retireAfterShutdown === 'function');

  if (!Array.isArray(protectedTargets) || !protectedTargets.length || !protectedTargets.every(validName) ||
      (managed ? generation !== undefined : allocate !== undefined || !validGeneration(generation)) ||
      ![prepareState, openRuntime, reconcile].every(fn => typeof fn === 'function') ||
      !Number.isInteger(port) || port < 0 || port > 65535 || typeof host !== 'string' || !host) {
    throw new Error('Invalid isolated runtime configuration');
  }

  if (counts.articles > maximumDocuments || counts.articles + counts.comments > maximumLuceneDocuments ||
      (resources && Object.values(counts).reduce((sum, count) => sum + count, 0) > resources.maximumRows)) {
    throw new Error('Synthetic baseline exceeds capacity bound');
  }

  const unlock = await lockRuntimeDirectory(directory);
  let runtime, server, closing, ready = false, owned = true;
  const guard = async name => owned && name === generation?.target &&
    await generation.assertExclusiveTarget(name) === true && owned;

  async function close() {
    if (!closing) closing = (async () => {
      if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));

      // Drain serialized mutations before closing the database. Never release
      // the local lock if database shutdown fails.
      if (runtime) await runtime.drain();

      owned = false;

      if (runtime) await runtime.close();

      try {
        // Only a successfully started runtime can retire its own generation.
        // Ambiguous startup/transport failures retain the reservation.
        if (ready && managed) await generation.retireAfterShutdown();
      } finally {
        await unlock();
      }
    })();

    return closing;
  }

  try {
    if (!managed && !await guard(generation.target)) throw new Error('Exclusive generation ownership not established');

    const state = await prepareState({ directory, users, articlesPerCategory });

    if (managed) generation = await allocate();

    if (!validGeneration(generation) || !await guard(generation.target)) {
      throw new Error('Exclusive generation ownership not established');
    }

    const target = generation.target;
    runtime = await openRuntime({ state, target, resources });
    const result = await reconcile({ models: runtime.models, search: runtime.search, indexName: target,
      ...limits, protectedTargets, assertExclusiveTarget: guard, resources });

    if (!await guard(target)) throw new Error('Exclusive generation ownership lost before listen');

    server = runtime.app.listen(port, host);
    await once(server, 'listening');
    ready = true;

    return { server, result, close };
  } catch (error) {
    await close();
    throw error;
  }
}

module.exports = { lockRuntimeDirectory, openPreparedRuntime, startEphemeralRuntime };
