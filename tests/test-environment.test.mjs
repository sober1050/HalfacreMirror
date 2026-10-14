import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withOwnedDatabase, waitUntilReady, run } from '../scripts/test-environment.mjs';

test('isolated databases are unique and cleanup targets only the database this run created', async () => {
  const statements = [];
  const admin = {
    query: async (sql) => {
      statements.push(sql);
    },
  };
  let first;
  await withOwnedDatabase(
    admin,
    'postgresql://test:secret@localhost/existing_development',
    async (url, name) => {
      first = name;
      assert.match(name, /^hm_[a-f\d]{32}_test$/);
      assert.equal(new URL(url).pathname, `/${name}`);
    },
  );
  await assert.rejects(
    withOwnedDatabase(
      admin,
      'postgresql://test:secret@localhost/existing_development',
      async (_url, name) => {
        assert.notEqual(name, first);
        throw new Error('fixture failure');
      },
    ),
    /fixture failure/,
  );
  assert.equal(statements.length, 4);
  assert.equal(
    statements[1],
    statements[0].replace('CREATE DATABASE', 'DROP DATABASE') + ' WITH (FORCE)',
  );
  assert.equal(
    statements[3],
    statements[2].replace('CREATE DATABASE', 'DROP DATABASE') + ' WITH (FORCE)',
  );
  assert.ok(statements.every((sql) => !sql.includes('existing_development')));
});

test('failed database creation never drops an existing database', async () => {
  const statements = [];
  await assert.rejects(
    withOwnedDatabase(
      {
        query: async (sql) => {
          statements.push(sql);
          throw new Error('permission denied');
        },
      },
      'postgresql://localhost/development',
      () => assert.fail('must not run'),
    ),
    /permission denied/,
  );
  assert.equal(statements.length, 1);
  assert.match(statements[0], /^CREATE DATABASE/);
});

test('readiness polling respects cancellation and does not report false readiness', async () => {
  const controller = new AbortController();
  controller.abort(new Error('cancelled'));
  await assert.rejects(
    waitUntilReady(() => false, { signal: controller.signal }),
    /cancelled/,
  );
  await assert.rejects(
    waitUntilReady(() => false, { timeout: 1 }),
    /超时/,
  );
});

test(
  'cancellation waits for the owned command to exit before resource cleanup',
  { skip: process.platform === 'win32' },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'halfacre-cancel-'));
    const marker = join(directory, 'state');
    const controller = new AbortController();
    try {
      const source = `const fs = require('node:fs'); const file = ${JSON.stringify(marker)}; process.on('SIGTERM', () => setTimeout(() => { fs.writeFileSync(file, 'stopped'); process.exit(0); }, 100)); fs.writeFileSync(file, 'ready'); setInterval(() => {}, 1000);`;
      const finished = assert.rejects(
        run(process.execPath, ['-e', source], { capture: true, signal: controller.signal }),
        /cancelled/,
      );
      await waitUntilReady(async () => (await readFile(marker, 'utf8')) === 'ready');
      controller.abort(new Error('cancelled'));
      await finished;
      assert.equal(await readFile(marker, 'utf8'), 'stopped');
    } finally {
      controller.abort();
      await rm(directory, { recursive: true, force: true });
    }
  },
);
