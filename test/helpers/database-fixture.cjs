const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function createDatabaseFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'content-security-test-'));
  const databasePath = path.join(directory, 'runtime.sqlite3');

  try {
    const initializer = path.resolve(__dirname, '../../src/manual/init-demo.js');
    const result = spawnSync(process.execPath, [initializer, '--minimal', databasePath], {
      env: { ...process.env, NODE_ENV: 'test' },
      encoding: 'utf8',
      timeout: 60000
    });

    if (result.status !== 0) throw new Error('Unable to initialize isolated test database.');

    return { directory, databasePath };
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });

    throw error;
  }
}

module.exports = { createDatabaseFixture };
