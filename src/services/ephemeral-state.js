const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { promisify } = require('node:util');
const sqlite = require('sqlite3');
const { createAuth, loadUsers } = require('../security/auth');

const { syntheticProfile } = require('../config/synthetic-profile');

function inspect(file) {
  try { return fs.lstatSync(file); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function privatePath(file, directory) {
  const stat = inspect(file);

  if (!stat || stat.uid !== process.getuid() || (stat.mode & 0o777) !== (directory ? 0o700 : 0o600) ||
      (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) {
    throw new Error('Invalid private runtime path');
  }
}

function validateUsers(users) {
  if (!Array.isArray(users) || !users.length || users.length > 100) throw new Error('Invalid bootstrap accounts');
  const names = new Set();

  for (const user of users) {
    if (!user || Object.keys(user).length !== 3 || typeof user.username !== 'string' ||
        !/^[a-zA-Z0-9_.-]{1,64}$/.test(user.username) || names.has(user.username) ||
        !['viewer', 'editor', 'admin'].includes(user.role) || typeof user.password !== 'string' ||
        /[\r\n]/.test(user.password) || Buffer.byteLength(user.password) < 12 ||
        Buffer.byteLength(user.password) > 256) throw new Error('Invalid bootstrap accounts');

    names.add(user.username);
  }
}

function offline(script, args, env, timeout, input) {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '../manual', script), ...args], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', ...env },
    input, timeout, stdio: ['pipe', 'ignore', 'ignore']
  });

  if (result.status !== 0) throw new Error('Offline runtime preparation failed');
}

async function verifyDatabase(file, fresh, baseline) {
  privatePath(file, false);
  const database = new sqlite.Database(file, sqlite.OPEN_READONLY);
  const all = promisify(database.all.bind(database));

  try {
    const integrity = await all('PRAGMA integrity_check');

    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok' ||
        (await all('PRAGMA foreign_key_check')).length) throw new Error('Invalid SQLite runtime');

    for (const [table, expected] of Object.entries(baseline)) {
      const rows = await all('SELECT count(*) AS total FROM ' + table);

      if (fresh && rows[0].total !== expected) throw new Error('Incomplete synthetic baseline');
    }
  } finally {
    await promisify(database.close.bind(database))();
  }
}

// Offline only. The caller owns this directory exclusively for the lifetime of
// the runtime. Do not use this function to recover an arbitrary database.
async function prepareEphemeralState({ directory, users, articlesPerCategory = 100 }) {
  const { counts: baseline } = syntheticProfile(articlesPerCategory);
  validateUsers(users);

  if (typeof directory !== 'string' || !path.isAbsolute(directory) ||
      path.normalize(directory) !== directory || directory === path.parse(directory).root ||
      fs.realpathSync(path.dirname(directory)) !== path.dirname(directory)) throw new Error('Invalid runtime directory');

  if (!inspect(directory)) fs.mkdirSync(directory, { mode: 0o700 });
  privatePath(directory, true);
  const state = path.join(directory, 'state');
  const databasePath = path.join(state, 'content.sqlite3');
  const usersPath = path.join(state, 'auth-users.json');
  const fresh = !inspect(state);

  if (!fresh) {
    privatePath(state, true);
    await verifyDatabase(databasePath, false, baseline);

    if (inspect(usersPath)) privatePath(usersPath, false);
  }

  const staging = fs.mkdtempSync(path.join(directory, 'prepare-'));
  fs.chmodSync(staging, 0o700);

  try {
    const stagedUsers = path.join(staging, 'auth-users.json');

    for (const user of users) {
      offline('provision-user.js', [user.username, user.role], { AUTH_USERS_FILE: stagedUsers }, 15000, user.password);
    }

    privatePath(stagedUsers, false);
    createAuth(loadUsers(stagedUsers));

    if (fresh) {
      const stagedDatabase = path.join(staging, 'content.sqlite3');
      offline('init-demo.js', ['--subset', stagedDatabase, String(articlesPerCategory)], {}, 120000);
      await verifyDatabase(stagedDatabase, true, baseline);

      // Publish the complete database and account directory in one rename.
      // A competing nonempty state directory cannot be replaced.
      fs.renameSync(staging, state);
    } else {
      fs.renameSync(stagedUsers, usersPath);
    }

    return { databasePath, usersPath, fresh };
  } finally {
    // Remove only the staging directory created by this invocation.
    if (inspect(staging)) fs.rmSync(staging, { recursive: true, force: true });
  }
}

module.exports = { prepareEphemeralState };
