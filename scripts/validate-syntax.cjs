const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const ignored = new Set(['node_modules', '.git', 'coverage', 'generated', 'build', 'database']);
let checked = 0;
let failed = 0;

function validate(file) {
  try {
    if (file.endsWith('.json')) {
      JSON.parse(fs.readFileSync(file, 'utf8'));
    } else {
      const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });

      if (result.status !== 0) throw new Error(result.stderr || 'Node syntax check failed');
    }

    checked++;
  } catch (error) {
    failed++;
    console.error(path.relative(root, file) + ': ' + (file.endsWith('.json') ? 'Invalid JSON syntax' : error.message));
  }
}

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);

    if (entry.isDirectory() && !ignored.has(entry.name)) walk(file);
    else if (entry.isFile() && (/\.(?:js|cjs|mjs|json)$/.test(entry.name) || file === path.join(root, 'bin/www'))) validate(file);
  }
}

for (const directory of ['src', 'test', 'scripts', 'datasets', 'bin']) walk(path.join(root, directory));

for (const file of ['package.json', 'server.js', 'eslint.config.mjs']) validate(path.join(root, file));

console.log(`Syntax: ${checked} passed, ${failed} failed.`);

if (failed) process.exitCode = 1;
