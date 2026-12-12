const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);

if (args.length > 1 || (args.length && args[0] !== '--coverage')) {
  console.error('Usage: node scripts/run-tests.cjs [--coverage]');
  process.exitCode = 1;
} else {
  const env = { ...process.env, NODE_ENV: 'test' };

  for (const key of ['ELASTICSEARCH_URL', 'ELASTICSEARCH_USERNAME', 'ELASTICSEARCH_PASSWORD',
    'ELASTICSEARCH_CA_FILE', 'defaultIndex', 'SQLITE_DATABASE_PATH', 'AUTH_USERS_FILE', 'DEBUG']) {
    delete env[key];
  }

  const coverage = args.length ? ['--experimental-test-coverage', '--test-coverage-include=src/**', '--test-coverage-include=datasets/**'] : [];
  const result = spawnSync(process.execPath, ['--test', ...coverage, 'test/**/*.test.cjs'], {
    cwd: root, env, stdio: 'inherit'
  });
  process.exitCode = result.status === null ? 1 : result.status;
}
