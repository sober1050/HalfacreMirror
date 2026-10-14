import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { checkBoundaries } from '../scripts/check-boundaries.mjs';

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), 'halfacre-boundaries-'));
  const content = {
    'apps/api/tsconfig.json': JSON.stringify({
      compilerOptions: {
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        paths: { '#modules/*': ['./src/modules/*'], '#orm': ['../../node_modules/pg/index.d.ts'] },
      },
    }),
    'scripts/table-ownership.json': JSON.stringify({ students: 'classes', accounts: 'identity' }),
    'apps/api/src/modules/classes/public.ts': 'export interface Roster { ids: string[] }',
    'apps/api/src/modules/classes/services/store.ts': 'export const read = () => 1;',
    'apps/api/src/modules/classes/module.ts': 'export const create = () => ({});',
    ...files,
  };
  for (const [path, text] of Object.entries(content)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  try {
    return await checkBoundaries(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('public type imports and bootstrap composition are permitted', async () => {
  assert.deepEqual(
    await fixture({
      'apps/api/src/modules/attendance/use.ts':
        "import type { Roster } from '../classes/public.js'; export type Input = Roster;",
      'apps/api/src/bootstrap/index.ts':
        "import { create } from '../modules/classes/module.js'; create();",
    }),
    [],
  );
});

for (const [label, source] of [
  ['relative import', "import { read } from '../classes/services/store.js';"],
  ['alias import', "import { read } from '#modules/classes/services/store.js';"],
  ['re-export', "export { read } from '../classes/services/store.js';"],
  ['type re-export', "export type { Roster } from '../classes/services/store.js';"],
  ['runtime public import', "import { Roster } from '../classes/public.js';"],
  ['dynamic import', "const loaded = import('../classes/services/store.js');"],
])
  test(`cross-module ${label} cannot bypass the boundary`, async () => {
    assert.ok(
      (await fixture({ 'apps/api/src/modules/attendance/use.ts': source })).some(
        (issue) => issue.code === 'cross-module',
      ),
    );
  });

test('only bootstrap can compose modules, and platform cannot depend on modules', async () => {
  const errors = await fixture({
    'apps/api/src/platform/invalid.ts': "import { create } from '../modules/classes/module.js';",
  });
  assert.ok(errors.some((issue) => issue.code === 'composition-only'));
  assert.ok(errors.some((issue) => issue.code === 'platform-direction'));
});

test('public aliases cannot hide ORM types through another file', async () => {
  const errors = await fixture({
    'apps/api/src/modules/classes/public.ts':
      "export type { Secret as Roster } from './capabilities/types.js';",
    'apps/api/src/modules/classes/capabilities/types.ts':
      "import type { Pool } from 'pg'; export type Secret = Pool;",
  });
  assert.ok(errors.some((issue) => issue.code === 'public-leak'));
});

test('cycles include re-exports and aliases, and raw SQL obeys table ownership', async () => {
  const errors = await fixture({
    'apps/api/src/modules/classes/a.ts':
      "export * from './b.js'; export const sql = 'SELECT * FROM accounts';",
    'apps/api/src/modules/classes/b.ts': "export * from '#modules/classes/a.js';",
  });
  assert.ok(errors.some((issue) => issue.code === 'dependency-cycle'));
  assert.ok(errors.some((issue) => issue.code === 'table-owner'));
});

test('database foreign keys are rejected in ORM declarations and SQL migrations', async () => {
  const errors = await fixture({
    'apps/api/src/modules/classes/models/schema.ts':
      'column.references(() => accounts.id); foreignKey({ columns: [] });',
    'apps/api/migrations/0001_initial.sql':
      'CREATE TABLE child (parent_id bigint REFERENCES parent(id));',
  });
  assert.equal(errors.filter((issue) => issue.code === 'foreign-key').length, 3);
});

test('shared contracts cannot hide server objects or depend on application implementations', async () => {
  const errors = await fixture({
    'packages/contracts/src/unsafe.ts':
      "import type { Pool } from 'pg'; export type Database = Pool;",
    'packages/contracts/src/react.ts': "export type { ReactNode } from 'react';",
  });
  assert.equal(errors.filter((issue) => issue.code === 'contract-platform').length, 2);
});

test('schema-qualified and quoted SQL table names retain their owner', async () => {
  const errors = await fixture({
    'apps/api/src/modules/classes/read.ts': `const first = 'SELECT * FROM public.accounts'; const second = 'SELECT * FROM "public"."accounts"';`,
  });
  assert.equal(errors.filter((issue) => issue.code === 'table-owner').length, 2);
});

test('aliases to package declaration paths cannot leak database types through public APIs', async () => {
  const errors = await fixture({
    'apps/api/src/modules/classes/public.ts': "export type { Connection } from '#orm';",
    'node_modules/pg/index.d.ts': 'export interface Connection { query(sql: string): unknown }',
  });
  assert.ok(errors.some((issue) => issue.code === 'public-leak'));
});

test('runtime SQL cannot create foreign keys with cascade actions', async () => {
  const errors = await fixture({
    'apps/api/src/platform/database/invalid.ts': `const sql = 'CREATE TABLE child (parent_id bigint REFERENCES parent(id) ON DELETE CASCADE)';`,
  });
  assert.equal(errors.filter((issue) => issue.code === 'foreign-key').length, 1);
});
