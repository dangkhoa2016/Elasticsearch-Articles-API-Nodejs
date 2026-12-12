const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { lockRuntimeDirectory, startEphemeralRuntime } = require('../../src/services/ephemeral-runtime');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, 'state');
  const events = [];
  const options = {
    directory, users: [], articlesPerCategory: 10, maximumDocuments: 1000,
    maximumLuceneDocuments: 4000, protectedTargets: ['historical'],
    generation: { target: 'generation-a', assertExclusiveTarget: async name => name === 'generation-a' },
    port: 0, host: '127.0.0.1',
    prepareState: async () => { events.push('prepare'); return { databasePath: 'fixture' }; },
    openRuntime: async ({ state, target }) => {
      assert.equal(state.databasePath, 'fixture');
      assert.equal(target, options.generation.target);
      events.push('open');

      return {
        models: {}, search: {},
        app: { listen: (...args) => {
          events.push('listen');

          return http.createServer((req, res) => res.end('ready')).listen(...args);
        } },
        drain: async () => events.push('drain'),
        close: async () => events.push('close')
      };
    },
    reconcile: async ({ indexName, assertExclusiveTarget }) => {
      events.push('reconcile');
      assert.equal(await assertExclusiveTarget(indexName), true);
      assert.equal(await assertExclusiveTarget('historical'), false);

      return { unchanged: 500 };
    }
  };

  return { options, events };
}

test('startup listens only after preparation and reconciliation, then drains before close', async t => {
  const { options, events } = fixture(t);
  const runtime = await startEphemeralRuntime(options);
  t.after(runtime.close);
  assert.deepEqual(events, ['prepare', 'open', 'reconcile', 'listen']);
  assert.deepEqual(runtime.result, { unchanged: 500 });
  assert.equal(await (await fetch('http://127.0.0.1:' + runtime.server.address().port)).text(), 'ready');
  await assert.rejects(startEphemeralRuntime(options), { code: 'EADDRINUSE' });
  await runtime.close();
  assert.deepEqual(events, ['prepare', 'open', 'reconcile', 'listen', 'drain', 'close']);
  await (await lockRuntimeDirectory(options.directory))();
});

test('protected target, insufficient capacity or denied ownership never prepares state', async t => {
  const { options, events } = fixture(t);
  await assert.rejects(startEphemeralRuntime({ ...options, generation: { ...options.generation, target: 'historical' } }), /configuration/);
  await assert.rejects(startEphemeralRuntime({ ...options, maximumLuceneDocuments: 2000 }), /capacity/);
  await assert.rejects(startEphemeralRuntime({ ...options, generation: { ...options.generation, assertExclusiveTarget: async () => false } }), /ownership/);
  assert.deepEqual(events, []);
  await (await lockRuntimeDirectory(options.directory))();
});

test('failed reconciliation or lost ownership never starts HTTP', async t => {
  const { options, events } = fixture(t);
  await assert.rejects(startEphemeralRuntime({ ...options, reconcile: async () => { throw new Error('provider failure'); } }), /provider failure/);
  assert.deepEqual(events, ['prepare', 'open', 'drain', 'close']);
  let owned = true;
  const generation = { ...options.generation, assertExclusiveTarget: async () => owned };
  await assert.rejects(startEphemeralRuntime({ ...options, generation, reconcile: async () => { owned = false; } }), /ownership lost/);
  assert.deepEqual(events, ['prepare', 'open', 'drain', 'close', 'prepare', 'open', 'drain', 'close']);
});

test('independent local directories can coexist and the kernel releases a crashed owner', async t => {
  const { options } = fixture(t);
  const other = options.directory + '-other';
  const unlockOther = await lockRuntimeDirectory(other);
  t.after(unlockOther);
  const child = spawn(process.execPath, ['-e',
    "require(process.argv[1]).lockRuntimeDirectory(process.argv[2]).then(() => console.log('locked'))",
    require.resolve('../../src/services/ephemeral-runtime'), options.directory], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const [output] = await once(child.stdout, 'data');
  assert.match(output.toString(), /locked/);
  await assert.rejects(lockRuntimeDirectory(options.directory), { code: 'EADDRINUSE' });
  child.kill('SIGKILL');
  await once(child, 'exit');
  await (await lockRuntimeDirectory(options.directory))();
});

test('managed lifecycle allocates under local lock and retires only after successful runtime shutdown', async t => {
  const { options, events } = fixture(t);
  const generation = { ...options.generation, retireAfterShutdown: async () => events.push('retire') };
  const managed = { ...options, generation: undefined, allocate: async () => {
    await assert.rejects(lockRuntimeDirectory(options.directory), { code: 'EADDRINUSE' });
    events.push('allocate');

    return generation;
  } };
  const runtime = await startEphemeralRuntime(managed);
  t.after(runtime.close);
  assert.deepEqual(events, ['prepare', 'allocate', 'open', 'reconcile', 'listen']);
  await runtime.close();
  assert.deepEqual(events, ['prepare', 'allocate', 'open', 'reconcile', 'listen', 'drain', 'close', 'retire']);
  events.length = 0;
  await assert.rejects(startEphemeralRuntime({ ...managed, reconcile: async () => { throw new Error('partial startup'); } }), /partial startup/);
  assert.deepEqual(events, ['prepare', 'allocate', 'open', 'drain', 'close']);
});

test('managed lifecycle does not reserve a generation if local state preparation fails', async t => {
  const { options, events } = fixture(t);
  await assert.rejects(startEphemeralRuntime({ ...options, generation: undefined,
    prepareState: async () => { throw new Error('invalid local state'); },
    allocate: async () => assert.fail('must not allocate') }), /invalid local state/);
  assert.deepEqual(events, []);
});
