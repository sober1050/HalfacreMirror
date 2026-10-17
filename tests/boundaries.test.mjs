import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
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

test('the real ownership manifest protects identity projection tables and platform tables', async () => {
  const manifest = await readFile(
    new URL('../scripts/table-ownership.json', import.meta.url),
    'utf8',
  );
  const owners = JSON.parse(manifest);
  for (const table of ['identifier_nodes', 'schema_migrations'])
    assert.equal(owners[table], 'platform');
  const sql = ['identity_projection_state', 'identity_outbox']
    .flatMap((table) => [`SELECT * FROM ${table}`, `UPDATE ${table} SET revision = 0`])
    .map((query, index) => `export const query${index} = '${query}';`)
    .join('\n');
  const errors = await fixture({
    'scripts/table-ownership.json': manifest,
    'apps/api/src/modules/classes/repositories/probe.ts': sql,
    'apps/api/src/modules/identity/repositories/probe.ts': sql,
  });
  assert.equal(errors.length, 4);
  assert.ok(
    errors.every((issue) => issue.code === 'table-owner' && issue.file.includes('/classes/')),
  );
});

const tableFactory = {
  'node_modules/drizzle-orm/pg-core/index.d.ts':
    'export declare function pgTable(name: string, columns: unknown): unknown;',
};
for (const [label, source] of [
  ['named import', "import { pgTable } from 'drizzle-orm/pg-core'; pgTable('students', {});"],
  [
    'import and local alias',
    "import { pgTable as table } from 'drizzle-orm/pg-core'; const create = table; create('students', {});",
  ],
  ['namespace import', "import * as pg from 'drizzle-orm/pg-core'; pg.pgTable('students', {});"],
])
  test(`module table registration follows ${label} and rejects missing or wrong owners`, async () => {
    const files = { ...tableFactory, 'apps/api/src/modules/classes/models/schema.ts': source };
    assert.deepEqual(await fixture(files), []);
    for (const owners of [{}, { students: 'identity' }]) {
      const errors = await fixture({
        ...files,
        'scripts/table-ownership.json': JSON.stringify(owners),
      });
      assert.equal(errors.length, 1);
      assert.equal(errors[0].code, 'table-registration');
      assert.match(errors[0].message, /students/);
    }
  });

test('dynamic module table names cannot silently bypass registration, unrelated factories are ignored', async () => {
  const errors = await fixture({
    ...tableFactory,
    'apps/api/src/modules/classes/models/schema.ts':
      "import { pgTable } from 'drizzle-orm/pg-core'; declare const name: string; pgTable(name, {});",
    'apps/api/src/modules/classes/models/other.ts':
      "function pgTable(name: string) { return name; } pgTable('unrelated');",
  });
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'table-registration');
  assert.match(errors[0].message, /静态/);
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

const layeredFiles = {
  'node_modules/fastify/index.d.ts':
    'export interface FastifyInstance { get(path: string, handler: () => unknown): void; post(path: string, handler: () => unknown): void }',
  'apps/api/src/platform/database/context.ts':
    'export interface OperationContext { readonly token: string }',
  'apps/api/src/platform/database/transactions.ts':
    'export class Transactions { connection() {} run(action: () => unknown) { return action(); } readSnapshot(action: () => unknown) { return action(); } }',
  'apps/api/src/platform/database/runtime.ts':
    "import type { Transactions } from './transactions.js'; export interface Runtime { transactions: Transactions }",
  'apps/api/src/platform/database/client.ts': 'export interface Connection { execute(): void }',
  'apps/api/src/platform/http/contracts.ts':
    "import type { FastifyInstance } from 'fastify'; export interface RouteContract { url: string } export const routeContracts: RouteContract[] = []; export function registerRoute(app: FastifyInstance, id: string, handler: () => unknown) { app.get(id, handler); }",
  'apps/api/src/modules/classes/repositories/repository.ts': 'export const read = () => 1;',
  'apps/api/src/modules/classes/services/service.ts':
    "import { read } from '../repositories/repository.js'; import type { Runtime } from '../../../platform/database/runtime.js'; export class Service { constructor(runtime: Runtime) {} read() { return read(); } }",
  'apps/api/src/modules/classes/capabilities/ClassesCapability.ts':
    "import type { Service } from '../services/service.js'; import type { OperationContext as Context } from '../../../platform/database/context.js'; export class Capability { constructor(private service: Service) {} read(context: Context) { return this.service.read(); } }",
  'apps/api/src/modules/classes/routes.ts':
    "import type { FastifyInstance } from 'fastify'; import type { Service } from './services/service.js'; export function registerRoutes(app: FastifyInstance, service: Service) { app.get('/classes', () => service.read()); }",
  'apps/api/src/modules/classes/module.ts':
    "import type { FastifyInstance } from 'fastify'; import type { Runtime } from '../../platform/database/runtime.js'; import { Service } from './services/service.js'; import { Capability } from './capabilities/ClassesCapability.js'; import { registerRoutes } from './routes.js'; export function create(runtime: Runtime) { const service = new Service(runtime); return { capability: new Capability(service), register: (app: FastifyInstance) => registerRoutes(app, service) }; }",
};

test('routes and capabilities enter services while services retain repository access', async () => {
  assert.deepEqual(await fixture(layeredFiles), []);
});

test('a service method named readSnapshot is still a business service call', async () => {
  assert.deepEqual(
    await fixture({
      ...layeredFiles,
      'apps/api/src/modules/classes/services/service.ts':
        'export class Service { readSnapshot() { return 1; } }',
      'apps/api/src/modules/classes/routes.ts':
        "import type { Service } from './services/service.js'; export const read = (service: Service) => service.readSnapshot();",
    }),
    [],
  );
});

test('pure OperationContext aliases and protocol metadata are allowed without HTTP executors', async () => {
  assert.deepEqual(
    await fixture({
      ...layeredFiles,
      'apps/api/src/modules/classes/metadata.ts':
        "export { routeContracts as endpoints } from '../../platform/http/contracts.js'; export type { RouteContract as Endpoint } from '../../platform/http/contracts.js';",
      'apps/api/src/modules/classes/services/service.ts':
        "import { endpoints, type Endpoint } from '../metadata.js'; export class Service { read(): Endpoint[] { return endpoints; } }",
      'apps/api/src/modules/classes/routes/context.ts':
        "export type Context = import('../../../platform/database/context.js').OperationContext;",
    }),
    [],
  );
});

test('identity authentication capability and its exact seed maintenance export remain permitted', async () => {
  assert.deepEqual(
    await fixture({
      ...layeredFiles,
      'apps/api/src/modules/identity/capabilities/IdentityCapability.ts':
        "import { read } from '../repositories/repository.js'; import { SessionStore } from '../sessions/store.js'; import { Transactions } from '../../../platform/database/transactions.js'; export class IdentityCapability { read() { return new Transactions().run(() => read(new SessionStore())); } }",
      'apps/api/src/modules/identity/repositories/repository.ts':
        'export const read = (...args: unknown[]) => 1;',
      'apps/api/src/modules/identity/sessions/store.ts': 'export class SessionStore {}',
      'apps/api/src/platform/redis/index.ts':
        "import { createClient } from 'redis'; export type RedisConnection = ReturnType<typeof createClient>;",
      'apps/api/src/modules/identity/repositories/seed.ts': 'export function seedIdentity() {}',
      'apps/api/src/modules/identity/module.ts':
        "import type { RedisConnection } from '../../platform/redis/index.js'; export { seedIdentity } from './repositories/seed.js';",
    }),
    [],
  );
});

for (const [label, source, extra = {}] of [
  ['direct repository', "import { read } from './repositories/repository.js';"],
  ['path alias', "import { read as query } from '#modules/classes/repositories/repository.js';"],
  ['re-export', "export { read } from './repositories/repository.js';"],
  ['dynamic import', "const repository = import('./repositories/repository.js');"],
  [
    'neutral barrel',
    "import { query } from './bridge.js';",
    {
      'apps/api/src/modules/classes/bridge.ts':
        "export { read as query } from './repositories/repository.js';",
    },
  ],
  [
    'service barrel',
    "import { query } from './services/barrel.js';",
    {
      'apps/api/src/modules/classes/services/barrel.ts':
        "export { read as query } from '../repositories/repository.js';",
    },
  ],
  [
    'namespace service barrel',
    "import * as service from './services/barrel.js'; service.read();",
    {
      'apps/api/src/modules/classes/services/barrel.ts':
        "export * from '../repositories/repository.js';",
    },
  ],
  [
    'helper wrapper',
    "import { query } from './bridge.js';",
    {
      'apps/api/src/modules/classes/bridge.ts':
        "import { read } from './repositories/repository.js'; export const query = () => read();",
    },
  ],
  [
    'database type alias',
    "import type { Database } from './bridge.js';",
    {
      'apps/api/src/modules/classes/bridge.ts':
        "export type { Connection as Database } from '../../platform/database/client.js';",
    },
  ],
  ['Runtime', "import type { Runtime } from '../../platform/database/runtime.js';"],
  ['ordinary capability', "import type { Capability } from './capabilities/ClassesCapability.js';"],
  ['Redis package', "import { createClient } from 'redis';"],
  [
    'session store',
    "import { Store } from './sessions/store.js';",
    {
      'apps/api/src/modules/classes/sessions/store.ts': 'export class Store {}',
    },
  ],
  [
    'projection',
    "import { Projection } from './projection/index.js';",
    {
      'apps/api/src/modules/classes/projection/index.ts': 'export class Projection {}',
    },
  ],
])
  test(`routes cannot bypass services through ${label}`, async () => {
    const errors = await fixture({
      ...layeredFiles,
      ...extra,
      'apps/api/src/modules/classes/routes.ts': source,
    });
    assert.ok(
      errors.some(
        (issue) => issue.file.endsWith('/classes/routes.ts') && issue.code === 'layer-dependency',
      ),
    );
  });

test('route folders and ordinary capabilities cannot own persistence or transactions', async () => {
  const errors = await fixture({
    ...layeredFiles,
    'apps/api/src/modules/classes/routes/query.ts':
      "declare const runtime: any; runtime.transactions.connection(); runtime.transactions['readSnapshot'](() => 1);",
    'apps/api/src/modules/classes/capabilities/ClassesCapability.ts':
      "import { read } from '../repositories/repository.js'; export const capability = { read };",
  });
  assert.equal(errors.filter((issue) => issue.code === 'layer-persistence-call').length, 2);
  assert.ok(
    errors.some(
      (issue) => issue.file.endsWith('/ClassesCapability.ts') && issue.code === 'layer-dependency',
    ),
  );
});

test('routes cannot invoke capabilities imported from another module public contract', async () => {
  const errors = await fixture({
    ...layeredFiles,
    'apps/api/src/modules/classes/public.ts':
      'export interface ClassesCapability { read(): number }',
    'apps/api/src/modules/attendance/routes.ts':
      "import type { ClassesCapability } from '../classes/public.js'; export const read = (classes: ClassesCapability) => classes.read();",
  });
  assert.ok(
    errors.some(
      (issue) =>
        issue.file.endsWith('/attendance/routes.ts') && issue.code === 'route-capability-call',
    ),
  );
});

test('composition cannot hide transaction ownership in an ordinary helper', async () => {
  const errors = await fixture({
    ...layeredFiles,
    'apps/api/src/modules/classes/module.ts':
      "import type { Runtime } from '../../platform/database/runtime.js'; import { prepare } from './startup.js'; export const create = (runtime: Runtime) => prepare(runtime);",
    'apps/api/src/modules/classes/startup.ts':
      "import type { Runtime } from '../../platform/database/runtime.js'; export const prepare = (runtime: Runtime) => runtime.transactions.connection();",
  });
  assert.ok(
    errors.some(
      (issue) =>
        issue.file.endsWith('/classes/module.ts') && issue.code === 'layer-persistence-call',
    ),
  );
});

test('the identity infrastructure exception does not authorize Fastify implementations', async () => {
  const errors = await fixture({
    ...layeredFiles,
    'apps/api/src/modules/identity/capabilities/IdentityCapability.ts':
      "import type { FastifyInstance } from 'fastify'; export const attach = (app: FastifyInstance) => app.get('/x', () => 1);",
  });
  assert.ok(
    errors.some(
      (issue) => issue.file.endsWith('/IdentityCapability.ts') && issue.code === 'layer-dependency',
    ),
  );
});

test('metadata and context re-exports do not exempt the rest of a helper from inspection', async () => {
  const errors = await fixture({
    ...layeredFiles,
    'apps/api/src/modules/classes/context.ts':
      "export type { OperationContext } from '../../platform/database/context.js'; import { read } from './repositories/repository.js'; read();",
    'apps/api/src/modules/classes/routes.ts':
      "import type { OperationContext } from './context.js'; export type Context = OperationContext;",
    'apps/api/src/modules/classes/metadata.ts':
      "export { routeContracts } from '../../platform/http/contracts.js'; import type { FastifyInstance } from 'fastify';",
    'apps/api/src/modules/classes/services/service.ts':
      "import { routeContracts } from '../metadata.js'; export const bindings = () => routeContracts;",
  });
  assert.ok(
    errors.some(
      (issue) => issue.file.endsWith('/classes/routes.ts') && issue.code === 'layer-dependency',
    ),
  );
  assert.ok(
    errors.some(
      (issue) => issue.file.endsWith('/services/service.ts') && issue.code === 'layer-dependency',
    ),
  );
});

for (const [label, source, extra = {}] of [
  [
    'route registration alias',
    "import { registerRoute as attach } from '../../platform/http/contracts.js'; declare const app: any; const alias = attach; alias(app, '/x', () => 1);",
  ],
  [
    'Fastify handler',
    "import type { FastifyInstance } from 'fastify'; export function create(app: FastifyInstance) { const server = app; server['post']('/x', () => 1); }",
  ],
  [
    'handler helper outside routes',
    "export { mount } from './http-helper.js';",
    {
      'apps/api/src/modules/classes/http-helper.ts':
        "import type { FastifyInstance } from 'fastify'; export function mount(app: FastifyInstance) { app.get('/x', () => 1); }",
    },
  ],
])
  test(`module composition rejects ${label}`, async () => {
    const errors = await fixture({
      ...layeredFiles,
      ...extra,
      'apps/api/src/modules/classes/module.ts': source,
    });
    assert.ok(
      errors.some(
        (issue) => issue.file.endsWith('/classes/module.ts') && issue.code === 'composition-http',
      ),
    );
  });

test('module repository aliases and renamed seed exports do not gain the maintenance exception', async () => {
  const errors = await fixture({
    ...layeredFiles,
    'apps/api/src/modules/classes/module.ts':
      "import { read } from '#modules/classes/repositories/repository.js'; export const create = () => read();",
    'apps/api/src/modules/identity/repositories/seed.ts': 'export function seedIdentity() {}',
    'apps/api/src/modules/identity/module.ts':
      "export { seedIdentity as seed } from './repositories/seed.js';",
  });
  assert.equal(errors.filter((issue) => issue.code === 'layer-dependency').length, 2);
});

for (const [label, source, extra = {}] of [
  ['routes', "import { registerRoutes } from '../routes.js';"],
  ['module', "import { create } from '../module.js';"],
  [
    'Fastify type via barrel',
    "import type { Http } from '../http-types.js';",
    {
      'apps/api/src/modules/classes/http-types.ts':
        "export type { FastifyInstance as Http } from 'fastify';",
    },
  ],
  [
    'HTTP executor beside allowed metadata',
    "import { routeContracts, registerRoute } from '../../../platform/http/contracts.js';",
  ],
])
  test(`services cannot depend on ${label}`, async () => {
    const errors = await fixture({
      ...layeredFiles,
      ...extra,
      'apps/api/src/modules/classes/services/service.ts': source,
    });
    assert.ok(
      errors.some(
        (issue) => issue.file.endsWith('/services/service.ts') && issue.code === 'layer-dependency',
      ),
    );
  });

test('identity composition and public capabilities cannot expose raw session or projection objects', async () => {
  for (const exported of [
    {
      'apps/api/src/modules/identity/module.ts':
        "import { Store } from './sessions/store.js'; export const create = () => { const storage = new Store(); return { storage }; };",
    },
    {
      'apps/api/src/modules/identity/capabilities/IdentityCapability.ts':
        "import { Store } from '../sessions/store.js'; export class IdentityCapability { constructor(readonly storage: Store) {} }",
    },
  ]) {
    const errors = await fixture({
      ...layeredFiles,
      'apps/api/src/modules/identity/sessions/store.ts': 'export class Store { value = 1; }',
      ...exported,
    });
    assert.ok(errors.some((error) => error.code === 'identity-storage-export'));
  }
  const errors = await fixture({
    ...layeredFiles,
    'apps/api/src/modules/identity/sessions/store.ts':
      'export interface PrivateSession { value: string }',
    'apps/api/src/modules/identity/public.ts':
      "export type { PrivateSession } from './sessions/store.js';",
  });
  assert.ok(errors.length > 0);
});
