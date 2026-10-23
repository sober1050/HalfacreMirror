import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  entityIdSchema,
  frontendResourceNodeSchema,
  resourceNodeSchema,
  sessionSnapshotSchema,
} from '@halfacre/contracts';
import Fastify from 'fastify';
import { z } from 'zod';
import { Snowflake, ID_EPOCH, snowflake, slot } from '../src/platform/identifiers/index.js';
import { readConfig } from '../src/platform/config/index.js';
import { openApiDocument, routeContracts } from '../src/platform/http/contracts.js';
import { BASELINE_CHECKSUM } from '../src/platform/database/baseline.js';
import { safeDiagnostics, cliFailure } from '../src/platform/observability/diagnostics.js';
import { createDatabase } from '../src/platform/database/client.js';
import { insertInBatches } from '../src/platform/database/batch-insert.js';
import { sql } from 'drizzle-orm';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import type { Clock } from '../src/platform/clock/index.js';

test('PostgreSQL identifier and alias quotes remain escaped (CVE-2026-39356)', async () => {
  const table = pgTable('identifier_fixture', { id: integer('id') });
  const { db, pool } = createDatabase('postgresql://test@127.0.0.1:1/unused_test');
  const name = 'name" from accounts; --';
  try {
    assert.deepEqual(
      db
        .select({ value: sql<number>`1` })
        .from(table)
        .orderBy(sql`${sql.identifier(name)}`)
        .toSQL(),
      {
        sql: 'select 1 from "identifier_fixture" order by "name"" from accounts; --"',
        params: [],
      },
    );
    assert.deepEqual(
      db
        .select({ value: sql<number>`${42}`.as(name) })
        .from(table)
        .toSQL(),
      {
        sql: 'select $1 as "name"" from accounts; --" from "identifier_fixture"',
        params: [42],
      },
    );
  } finally {
    await pool.end();
  }
});

test('batch inserts honor caller sizes and order, validate limits, and stop on failure', async (context) => {
  const table = pgTable('batch_fixture', { id: integer('id'), label: text('label') });
  const { db, pool } = createDatabase('postgresql://test@127.0.0.1:1/unused_test');
  const batches: number[][] = [];
  let pending = false;
  let failAt = 0;
  const failure = new Error('BATCH_FIXTURE_FAILURE');
  context.mock.method(pool, 'query', async (_query: unknown, values: unknown[]) => {
    assert.equal(pending, false, 'batches must not overlap');
    pending = true;
    batches.push(values.filter((value): value is number => typeof value === 'number'));
    await new Promise<void>((resolve) => setImmediate(resolve));
    pending = false;
    if (batches.length === failAt) throw failure;
    return { rows: [] };
  });
  const rows = Array.from({ length: 5 }, (_, index) => ({ id: index + 1, label: 'fixture' }));
  try {
    for (const size of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
      await assert.rejects(insertInBatches(db, table, rows, size), /INVALID_BATCH_SIZE/);
    await assert.rejects(
      insertInBatches(db, table, rows, 32768),
      /BATCH_INSERT_PARAMETER_LIMIT_EXCEEDED/,
    );
    await insertInBatches(db, table, [], 2);
    assert.deepEqual(batches, []);
    await insertInBatches(db, table, rows, 2);
    assert.deepEqual(batches, [[1, 2], [3, 4], [5]]);
    batches.length = 0;
    await insertInBatches(db, table, rows, 3);
    assert.deepEqual(batches, [
      [1, 2, 3],
      [4, 5],
    ]);
    batches.length = 0;
    failAt = 2;
    await assert.rejects(
      insertInBatches(db, table, rows, 2),
      (error: unknown) => (error as { cause?: unknown }).cause === failure,
    );
    assert.deepEqual(batches, [
      [1, 2],
      [3, 4],
    ]);
  } finally {
    await pool.end();
  }
});
function fixture() {
  let time = Date.parse('2026-10-14T00:00:00Z');
  const waits: number[] = [];
  const clock: Clock = {
    now: () => new Date(time),
    sleep: async (milliseconds) => {
      waits.push(milliseconds);
      time += milliseconds;
    },
  };
  return {
    clock,
    waits,
    move: (milliseconds: number) => {
      time += milliseconds;
    },
  };
}
test('snowflakes serialize exact positive 63-bit decimal strings', () => {
  const value = snowflake(Date.parse('2026-10-14T00:00:00Z'), 1023, 4095);
  assert.ok(BigInt(value) > BigInt(Number.MAX_SAFE_INTEGER));
  assert.equal(entityIdSchema.parse(JSON.parse(JSON.stringify(value))), value);
  for (const invalid of [1, '01', '-1', '+1', ' 1', '1.0', '1e20', '9223372036854775808'])
    assert.equal(entityIdSchema.safeParse(invalid).success, false);
  assert.throws(() => snowflake(ID_EPOCH, 0, 0));
  assert.throws(() => snowflake(ID_EPOCH - 1, 0, 0));
  assert.throws(() => snowflake(ID_EPOCH, 1024, 0));
});
test('concurrent allocation reserves before use and waits on sequence exhaustion', async () => {
  const { clock, waits } = fixture();
  const reservations: bigint[] = [];
  const generator = new Snowflake(
    10,
    async (through) => {
      reservations.push(through);
    },
    () => true,
    clock,
  );
  const ids = await Promise.all(Array.from({ length: 4100 }, () => generator.next()));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(reservations.length, 1);
  assert.equal(waits[0], 1);
  assert.ok(reservations[0]! > slot(clock.now().getTime()));
  assert.ok(ids.every((id, index) => index === 0 || BigInt(id) > BigInt(ids[index - 1]!)));
});
test('clock rollback, reservation failure and ownership loss stop allocation', async () => {
  const state = fixture();
  let healthy = true;
  let rejectReservation = false;
  const generator = new Snowflake(
    10,
    async () => {
      if (rejectReservation) throw new Error('database down');
    },
    () => healthy,
    state.clock,
  );
  const first = await generator.next();
  state.move(-3);
  assert.ok(BigInt(await generator.next()) > BigInt(first));
  assert.deepEqual(state.waits, [3]);
  state.move(-6);
  await assert.rejects(generator.next(), /ID_CLOCK_ROLLBACK/);
  state.move(1010);
  rejectReservation = true;
  await assert.rejects(generator.next(), /database down/);
  rejectReservation = false;
  healthy = false;
  await assert.rejects(generator.next(), /ID_NODE_UNAVAILABLE/);
});
test('configuration is pure and refuses invalid API node ownership', () => {
  const required = {
    DATABASE_URL: 'postgresql://example/test',
    REDIS_URL: 'redis://localhost:6379',
    AUTH_ROTATION_RECEIPT_KEY: randomBytes(32).toString('base64'),
  };
  const config = readConfig({ ...required, SNOWFLAKE_NODE_ID: '10' });
  assert.equal(config.nodeId, 10);
  assert.equal(config.appOrigin, 'http://localhost:5173');
  for (const node of ['0', '1', '1024', 'x'])
    assert.throws(() => readConfig({ ...required, SNOWFLAKE_NODE_ID: node }));
  assert.throws(() =>
    readConfig({
      ...required,
      NODE_ENV: 'production',
      APP_ORIGIN: 'http://example.com',
    }),
  );
});
test('OpenAPI derives every public HTTP response and input from the live route contracts', () => {
  const document = openApiDocument();
  assert.equal(
    Object.values(document.paths).reduce((sum, methods) => sum + Object.keys(methods).length, 0),
    routeContracts.length,
  );
  const serialized = JSON.stringify(document);
  assert.ok(serialized.includes('traceId'));
  assert.ok(serialized.includes('/api/audit/events'));
  assert.ok(serialized.includes('hm_access'));
  assert.ok(serialized.includes('hm_refresh'));
  assert.ok(!serialized.includes('hm_session'));
});
test('OpenAPI internal references resolve for responses, recursive inputs and parameters, with stable generation', (context) => {
  routeContracts.push({
    method: 'POST',
    url: '/__schema_fixture/:node',
    access: 'public',
    params: z.object({ node: frontendResourceNodeSchema }),
    query: z.object({ node: resourceNodeSchema }),
    body: frontendResourceNodeSchema,
    response: resourceNodeSchema,
    acceptsPending: true,
  });
  context.after(() => {
    routeContracts.pop();
  });
  const document = openApiDocument();
  let references = 0;
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if ('$ref' in value && typeof value.$ref === 'string') {
      references++;
      assert.ok(value.$ref.startsWith('#/'), value.$ref);
      let target: unknown = document;
      for (const key of decodeURIComponent(value.$ref.slice(2)).split('/')) {
        assert.ok(target && typeof target === 'object', value.$ref);
        target = (target as Record<string, unknown>)[
          key.replaceAll('~1', '/').replaceAll('~0', '~')
        ];
      }
      assert.ok(target && typeof target === 'object', value.$ref);
    }
    for (const child of Object.values(value)) visit(child);
  };
  visit(document);
  assert.ok(references > 0, 'recursive resources must remain recursive');
  assert.deepEqual(openApiDocument(), document);
});
test('OpenAPI recursive responses compile as a whole document and keep resource shapes separate', async () => {
  const app = Fastify({
    ajv: { customOptions: { strict: false, removeAdditional: false, useDefaults: false } },
  });
  const documentId = 'https://schema.invalid/openapi.json';
  app.addSchema({ $id: documentId, ...openApiDocument() });
  const operations = [
    ['post', '/api/auth/login'],
    ['get', '/api/auth/me'],
    ['post', '/api/auth/refresh'],
    ['get', '/api/resources'],
  ] as const;
  for (const [index, [method, path]] of operations.entries())
    app.post(
      `/${index}`,
      {
        schema: {
          body: {
            $ref: `${documentId}#/paths/${path.replaceAll('/', '~1')}/${method}/responses/200/content/application~1json/schema`,
          },
        },
      },
      () => ({ ok: true }),
    );
  const node = {
    id: '1',
    code: 'test',
    name: 'Test',
    type: 'menu',
    granted: true,
    grantable: true,
    manageable: true,
    children: [],
  };
  const frontend = frontendResourceNodeSchema.parse({
    ...node,
    children: [{ ...node, id: '2', children: [{ ...node, id: '3' }] }],
  });
  const management = resourceNodeSchema.parse({
    ...node,
    children: [{ ...node, id: '2', type: 'api', method: 'GET', url: '/api/audit/events' }],
  });
  const snapshot = sessionSnapshotSchema.parse({
    user: {
      id: '1',
      username: 'teacher',
      displayName: 'Teacher',
      roles: [],
      resources: [frontend],
      actionKeys: [],
      isAdmin: false,
    },
    authorizationRevision: '1',
    session: {
      id: '4',
      tokenRevision: 1,
      accessExpiresAt: '2026-10-18T01:00:00.000Z',
      refreshExpiresAt: '2026-10-19T01:00:00.000Z',
      absoluteExpiresAt: '2026-10-20T01:00:00.000Z',
    },
  });
  try {
    await app.ready();
    for (const [index] of operations.entries()) {
      const payload = index === 3 ? [management] : snapshot;
      const result = await app.inject({ method: 'POST', url: `/${index}`, payload });
      assert.equal(result.statusCode, 200, result.body);
    }
    for (const invalid of [
      { ...frontend, children: [management.children[0]] },
      { ...frontend, children: [{ ...frontend, method: 'GET' }] },
    ]) {
      const result = await app.inject({
        method: 'POST',
        url: '/1',
        payload: {
          ...snapshot,
          user: { ...snapshot.user, resources: [invalid] },
        },
      });
      assert.equal(result.statusCode, 400, result.body);
    }
    const incomplete = structuredClone(management);
    delete (incomplete.children[0] as Partial<typeof management>).grantable;
    const rejected = await app.inject({ method: 'POST', url: '/3', payload: [incomplete] });
    assert.equal(rejected.statusCode, 400, rejected.body);
  } finally {
    await app.close();
  }
});
test('OpenAPI declares optional expected terminals and session conflicts only for protected operations', () => {
  const { paths } = openApiDocument();
  for (const route of routeContracts) {
    const operation = paths[route.url.replace(/:([A-Za-z]+)/g, '{$1}')]![
      route.method.toLowerCase()
    ] as {
      parameters: { name: string; in: string; required: boolean; schema: unknown }[];
      responses: Record<string, { description: string }>;
    };
    const expected = operation.parameters.find(
      (parameter) => parameter.name === 'X-Expected-Session',
    );
    if (route.access === 'public') {
      assert.equal(expected, undefined, route.url);
    } else {
      assert.equal(expected?.in, 'header', route.url);
      assert.equal(expected.required, false, route.url);
      assert.deepEqual(expected.schema, { type: 'string' });
      assert.match(operation.responses['409']!.description, /SESSION_CHANGED/);
    }
  }
});
test('OpenAPI declares identity sync headers only for projection-producing success responses', () => {
  const expected = new Set([
    'DELETE /api/accounts/{id}/sessions/{sessionId}',
    'POST /api/accounts/{id}/logout-all',
    'POST /api/auth/change-password',
    'POST /api/accounts',
    'PATCH /api/accounts/{id}',
    'POST /api/accounts/{id}/reset-password',
    'PUT /api/accounts/{id}/roles',
    'PUT /api/accounts/{id}/status',
    'POST /api/roles',
    'PATCH /api/roles/{id}',
    'DELETE /api/roles/{id}',
    'PUT /api/roles/{id}/resources',
    'POST /api/resources',
    'PATCH /api/resources/{id}',
    'DELETE /api/resources/{id}',
  ]);
  const actual = new Set<string>();
  for (const [path, methods] of Object.entries(openApiDocument().paths))
    for (const [method, value] of Object.entries(methods)) {
      const operation = value as {
        responses: Record<
          string,
          { headers?: Record<string, { schema: unknown; description: string }> }
        >;
      };
      const key = `${method.toUpperCase()} ${path}`;
      for (const [status, response] of Object.entries(operation.responses)) {
        if (expected.has(key) && status.startsWith('2')) {
          actual.add(key);
          assert.deepEqual(response.headers?.['X-Identity-Revision']?.schema, {
            type: 'string',
            pattern: '^[0-9]+$',
          });
          assert.deepEqual(response.headers?.['X-Identity-Sync']?.schema, {
            type: 'string',
            enum: ['applied', 'pending'],
          });
          assert.match(response.headers!['X-Identity-Sync']!.description, /must not retry/i);
        } else assert.equal(response.headers, undefined, `${key} ${status}`);
      }
      const canReturn202 =
        key === 'DELETE /api/accounts/{id}/sessions/{sessionId}' ||
        key === 'POST /api/accounts/{id}/logout-all';
      assert.equal(Boolean(operation.responses['202']), canReturn202, key);
    }
  assert.deepEqual(actual, expected);
});
test('OpenAPI declares required same-origin headers on every write, including login and logout', () => {
  for (const [path, methods] of Object.entries(openApiDocument().paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const { parameters } = operation as {
        parameters: { in: string; name: string; required: boolean; schema: unknown }[];
      };
      const headers = parameters.filter((parameter) => parameter.in === 'header');
      if (['post', 'patch', 'put', 'delete'].includes(method)) {
        const requestedWith = headers.find((header) => header.name === 'X-Requested-With');
        assert.equal(requestedWith?.required, true, `${method} ${path}`);
        assert.deepEqual(requestedWith.schema, { type: 'string', enum: ['HalfacreMirror'] });
        const origin = headers.find((header) => header.name === 'Origin');
        assert.equal(origin?.required, true, `${method} ${path}`);
        assert.deepEqual(origin.schema, { type: 'string' });
      } else {
        assert.deepEqual(
          headers.filter((header) => header.name !== 'X-Expected-Session'),
          [],
          `${method} ${path}`,
        );
      }
    }
  }
});
test('OpenAPI allows an absent completion body but keeps login input required', () => {
  const { paths } = openApiDocument();
  const complete = paths['/api/attendance/{id}/complete']!.post as { requestBody: unknown };
  assert.deepEqual(complete.requestBody, {
    required: false,
    content: {
      'application/json': {
        schema: { type: 'object', properties: {}, additionalProperties: false },
      },
    },
  });
  const login = paths['/api/auth/login']!.post as { requestBody: { required: boolean } };
  assert.equal(login.requestBody.required, true);
  const logout = paths['/api/auth/logout']!.post as { requestBody?: unknown };
  assert.equal(logout.requestBody, undefined);
});
test('fixed baseline identity matches the SQL and prohibits database reference constraints', async () => {
  const first = await readFile(new URL('../migrations/0001_platform.sql', import.meta.url), 'utf8');
  assert.equal(createHash('sha256').update(first).digest('hex'), BASELINE_CHECKSUM);
  for (const name of [
    '0001_platform.sql',
    '0002_business.sql',
    '0003_audit.sql',
    '0004_resource_presentation.sql',
    '0005_redis_sessions.sql',
    '0006_resource_blank_bindings.sql',
  ]) {
    const sql = await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(sql, /\bREFERENCES\b|\bFOREIGN\s+KEY\b|\bCREATE\s+TRIGGER\b/i);
  }
});

test('diagnostic and CLI output omit secret messages, SQL and bindings', () => {
  const secret = 'scrypt:do-not-log-this-password-hash';
  const failure = Object.assign(new Error(`Failed query INSERT INTO accounts VALUES (${secret})`), {
    query: secret,
    params: [secret],
    cause: { code: '23514', message: secret },
  });
  const log = JSON.stringify(safeDiagnostics(failure, 'trace-123'));
  assert.ok(log.includes('23514'));
  assert.ok(log.includes('trace-123'));
  assert.ok(!log.includes(secret));
  assert.ok(!log.includes('INSERT'));
  const previous = console.error;
  const exitCode = process.exitCode;
  const lines: string[] = [];
  try {
    console.error = (...values: unknown[]) => {
      lines.push(values.map(String).join(' '));
    };
    cliFailure(failure);
    assert.ok(!lines.join('').includes(secret));
    assert.ok(lines.join('').includes('COMMAND_FAILED'));
  } finally {
    console.error = previous;
    process.exitCode = exitCode;
  }
});

test('idle pool errors are observed without exposing query or connection data and pools still close', async () => {
  const secret = 'pool-password-and-query-parameter';
  const diagnosticOutput: unknown[] = [];
  const databaseUrl = `postgresql://test:${secret}@127.0.0.1:1/unreachable_test`;
  const reported = createDatabase(databaseUrl, (diagnostics) => diagnosticOutput.push(diagnostics));
  const silent = createDatabase(databaseUrl);
  const failure = Object.assign(new Error(`Failed query ${secret}`), {
    code: '57P01',
    query: `SELECT '${secret}'`,
    params: [secret],
    connectionString: databaseUrl,
  });
  try {
    assert.doesNotThrow(() =>
      reported.pool.emit('error', failure, { connectionString: databaseUrl }),
    );
    assert.doesNotThrow(() => silent.pool.emit('error', failure));
    assert.equal(diagnosticOutput.length, 1);
    const output = JSON.stringify(diagnosticOutput);
    assert.ok(output.includes('57P01'));
    assert.ok(!output.includes(secret));
    assert.ok(!output.includes('connectionString'));
    assert.ok(!output.includes('SELECT'));
  } finally {
    await Promise.all([reported.pool.end(), silent.pool.end()]);
  }
  assert.equal(reported.pool.ended, true);
  assert.equal(silent.pool.ended, true);
});

test('route registration rejects forged contract IDs and undeclared authorization', async () => {
  const { default: Fastify } = await import('fastify');
  const { registerRoute, registerResponseContracts } =
    await import('../src/platform/http/contracts.js');
  const app = Fastify();
  registerResponseContracts(app);
  assert.throws(
    () => app.get('/api/classes', { config: { contractId: 'get__api_classes' } }, async () => []),
    /ROUTE_CONTRACT_REQUIRED/,
  );
  const contract = routeContracts.find(
    (route) => route.url === '/api/classes' && route.method === 'GET',
  )!;
  const access = contract.access;
  try {
    Reflect.deleteProperty(contract, 'access');
    assert.throws(
      () => registerRoute(app, 'get__api_classes', async () => []),
      /ROUTE_ACCESS_REQUIRED/,
    );
  } finally {
    contract.access = access;
    await app.close();
  }
});

test('registered writes prepare outside the transaction and send no success before commit', async () => {
  const { default: Fastify } = await import('fastify');
  const { registerRoute } = await import('../src/platform/http/contracts.js');
  const { registerAuthorization } = await import('../src/platform/http/authorization.js');
  const app = Fastify();
  const { default: cookie } = await import('@fastify/cookie');
  app.register(cookie);
  const events: string[] = [];
  const user = {
    id: '1',
    username: 'tester',
    displayName: 'Tester',
    roles: [],
    sessionId: '1',
    isAdmin: true,
  };
  registerAuthorization(app, {
    async refresh() {
      throw new Error('UNEXPECTED_REFRESH');
    },
    async logout() {
      throw new Error('UNEXPECTED_LOGOUT');
    },
    async read() {
      events.push('authorize-before-prepare');
      return user;
    },
    async mutate(_token, _requirement, action) {
      events.push('lock-and-reauthorize');
      await action({} as import('../src/platform/database/context.js').OperationContext, user);
      events.push('commit-failed');
      throw new Error('SIMULATED_COMMIT_FAILURE');
    },
  });
  registerRoute(
    app,
    'post__api_classes',
    {
      prepare: async () => {
        events.push('prepare');
        return 'prepared';
      },
    },
    async (request, reply) => {
      events.push('handler');
      assert.equal(request.prepared, 'prepared');
      assert.ok(request.operationContext);
      reply.code(201);
      return { ok: true };
    },
  );
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/classes',
      payload: { name: 'never committed' },
    });
    assert.equal(response.statusCode, 500);
    assert.deepEqual(events, [
      'authorize-before-prepare',
      'prepare',
      'lock-and-reauthorize',
      'handler',
      'commit-failed',
    ]);
  } finally {
    await app.close();
  }
});

test('resource paths cannot alias reserved or registered routes through case differences', async () => {
  const { resourceSchema } = await import('@halfacre/contracts');
  const { validateResource } = await import('../src/modules/identity/services/resources.js');
  const resource = resourceSchema.parse({
    id: '1',
    code: 'page.test',
    name: 'Test',
    type: 'menu',
    pageKey: 'classes',
    path: '/Classes',
  });
  for (const path of ['/LOGIN', '/_SYSTEM/resources', '/API/classes', '/Classes/']) {
    assert.throws(() => validateResource([], { ...resource, path }), { code: 'INVALID_RESOURCE' });
  }
  const existing = {
    ...resource,
    id: '2',
    code: 'page.other',
    pageKey: 'workspace' as const,
    path: '/classes',
  };
  assert.throws(() => validateResource([existing], resource), { code: 'RESOURCE_CONFLICT' });
  assert.doesNotThrow(() => validateResource([], resource));
});

test('resource management flags require the full subtree even when the session omits ungranted children', async () => {
  const { resourceSchema } = await import('@halfacre/contracts');
  const { resourceTree } = await import('../src/modules/identity/repositories/repository.js');
  const root = resourceSchema.parse({ id: '1', code: 'test.root', name: 'Root', type: 'group' });
  const child = resourceSchema.parse({
    id: '2',
    code: 'test.child',
    name: 'Child',
    type: 'menu',
    parentId: '1',
  });
  const catalog = [root, child];
  const rootOnly = new Set(['1']);
  const all = new Set(['1', '2']);
  assert.equal(resourceTree(catalog, rootOnly, rootOnly, false)[0]!.manageable, false);
  assert.equal(resourceTree(catalog, all, all, false)[0]!.manageable, true);
  assert.equal(resourceTree(catalog, new Set(), new Set(), true)[0]!.manageable, true);
  const session = resourceTree(catalog, rootOnly, rootOnly, false, true);
  assert.deepEqual(session[0]!.children, []);
  assert.equal(session[0]!.manageable, false);
});

test('identifier restart retries early timers without accepting rollback, distant or stalled clocks', async () => {
  const { waitPastReservation } = await import('../src/platform/identifiers/index.js');
  const base = Date.parse('2026-10-15T00:00:00Z');
  let time = base;
  let elapsed = 0;
  const waits: number[] = [];
  const earlyClock: Clock = {
    now: () => new Date(time),
    sleep: async (milliseconds) => {
      waits.push(milliseconds);
      const advance = waits.length === 1 ? milliseconds - 1 : milliseconds;
      time += advance;
      elapsed += advance;
    },
  };
  await waitPastReservation(slot(base + 9), earlyClock, () => elapsed);
  assert.deepEqual(waits, [10, 1]);
  assert.equal(time, base + 10);
  await assert.rejects(
    waitPastReservation(slot(time + 2000), earlyClock, () => elapsed),
    /ID_RESTART_CLOCK_ROLLBACK/,
  );
  const backwards: Clock = {
    now: () => new Date(time),
    sleep: async () => {
      time -= 1;
      elapsed += 1;
    },
  };
  await assert.rejects(
    waitPastReservation(slot(time + 5), backwards, () => elapsed),
    /ID_RESTART_CLOCK_ROLLBACK/,
  );
  let stalledSleeps = 0;
  const stalled: Clock = {
    now: () => new Date(time),
    sleep: async () => {
      stalledSleeps += 1;
      elapsed += 1000;
    },
  };
  await assert.rejects(
    waitPastReservation(slot(time + 5), stalled, () => elapsed),
    /ID_RESTART_CLOCK_ROLLBACK/,
  );
  assert.equal(stalledSleeps, 2);
});

test('API inheritance rejects malformed group parents even with an obsolete literal API grant', async () => {
  const { resourceSchema, effectiveResourceIds } = await import('@halfacre/contracts');
  const group = resourceSchema.parse({ id: '1', code: 'group.test', name: 'Group', type: 'group' });
  const api = resourceSchema.parse({
    id: '2',
    code: 'api.test',
    name: 'Class query',
    type: 'api',
    parentId: '1',
    method: 'GET',
    url: '/api/classes',
  });
  const effective = effectiveResourceIds([group, api], ['1', '2']);
  assert.deepEqual([...effective], ['1']);
});
