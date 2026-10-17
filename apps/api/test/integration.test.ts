import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { insertSnapshot } from '../src/modules/attendance/repositories/repository.js';
import { importStudents as insertStudents } from '../src/modules/classes/repositories/repository.js';
import {
  roleResources,
  resources as resourceTable,
} from '../src/modules/identity/models/schema.js';
import type { AppConfig } from '../src/platform/config/index.js';
import { isolatedConfig, cookieHeader, projectFixture } from './session-fixtures.js';
import { flattenResources, resourceSchema, type Resource } from '@halfacre/contracts';
import { pageResourceIds, selectedPages } from './resource-fixtures.js';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import type {
  Account,
  ApiError,
  AttendanceDetail,
  AttendanceRecord,
  Classroom,
  RandomRollCallStudent,
  Role,
  SessionUser,
  SessionSnapshot,
  Student,
  StudentInput,
} from '@halfacre/contracts';
import { buildApp } from '../src/app.js';
import { routeContracts } from '../src/platform/http/contracts.js';
import { DatabaseIdGenerator } from '../src/platform/identifiers/index.js';
import { migrateDatabase } from '../src/platform/database/migrate.js';
import { seedDatabase } from '../src/bootstrap/seed.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const origin = 'http://localhost:5173';
const password = 'Test-password-2026!';
const writeHeaders = { origin, 'x-requested-with': 'HalfacreMirror' };

describe(
  'PostgreSQL authentication and authorization',
  { skip: !databaseUrl ? 'TEST_DATABASE_URL 未设置，真实 PostgreSQL 集成测试未执行。' : false },
  () => {
    let app: FastifyInstance;
    let config: AppConfig;
    let pool: pg.Pool;
    let adminCookie: string;
    let adminRole: Role;
    let teacherRole: Role;
    let adminAccount: Account;
    let catalog: Resource[];
    const grantsForPages = (pages: string[]) => pageResourceIds(catalog, pages);
    const userPages = (user: SessionUser) =>
      flattenResources(user.resources)
        .filter((resource) => resource.granted && resource.pageKey)
        .map((resource) => resource.pageKey);

    async function login(username: string, suppliedPassword = password) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: writeHeaders,
        payload: { username, password: suppliedPassword },
      });
      assert.equal(response.statusCode, 200, response.body);
      const rawCookie = response.headers['set-cookie'];
      return {
        cookie: cookieHeader(rawCookie),
        user: response.json<SessionSnapshot>().user,
        snapshot: response.json<SessionSnapshot>(),
        rawCookie: [rawCookie].flat().join('; '),
      };
    }
    async function makeRole(
      code: string,
      menuIds: string[] = ['workspace'],
      details: Partial<Pick<Role, 'name' | 'description'>> = {},
    ): Promise<Role> {
      const created = await app.inject({
        method: 'POST',
        url: '/api/roles',
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { code, name: code, description: '', ...details },
      });
      assert.equal(created.statusCode, 201, created.body);
      const role = created.json<Role>();
      const granted = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: grantsForPages(menuIds) },
      });
      assert.equal(granted.statusCode, 200, granted.body);
      return granted.json<Role>();
    }
    async function linkLegacyApi(roleId: string, resourceId: string) {
      await projectFixture(config, { roleIds: [roleId] }, async (connection, nextId) => {
        await connection.insert(roleResources).values({ id: await nextId(), roleId, resourceId });
      });
    }
    async function makeAccount(
      username: string,
      roleIds = [teacherRole.id],
      displayName = username,
    ): Promise<Account> {
      const response = await app.inject({
        method: 'POST',
        url: '/api/accounts',
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { username, displayName, password, roleIds },
      });
      assert.equal(response.statusCode, 201, response.body);
      assert.ok(!response.body.includes('passwordHash'));
      return response.json<Account>();
    }
    async function makeClass(cookie: string, name = '三年级一班') {
      const response = await app.inject({
        method: 'POST',
        url: '/api/classes',
        headers: { ...writeHeaders, cookie },
        payload: { name },
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json<Classroom>();
    }
    async function makeStudent(
      cookie: string,
      classId: string,
      input: { name: string } & Partial<StudentInput> = { name: '小明' },
    ) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/classes/${classId}/students`,
        headers: { ...writeHeaders, cookie },
        payload: input,
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json<Student>();
    }
    async function startAttendance(cookie: string, classId: string, requestId = randomUUID()) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/attendance',
        headers: { ...writeHeaders, cookie },
        payload: { classId, requestId },
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json<AttendanceDetail>();
    }
    before(async () => {
      assert.ok(databaseUrl);
      assert.ok(
        new URL(databaseUrl).pathname.endsWith('_test'),
        'TEST_DATABASE_URL 必须指向名称以 _test 结尾的独立测试数据库。',
      );
      await migrateDatabase(databaseUrl);
      await migrateDatabase(databaseUrl); // Reapplying tracked migrations is safe.
      pool = new pg.Pool({ connectionString: databaseUrl });
    });
    beforeEach(async () => {
      await pool.query(
        'TRUNCATE audit_events, attendance_start_requests, attendance_entries, attendance_sessions, students, classes, identity_outbox, identity_projection_state, account_roles, role_resources, resources, accounts, roles',
      );
      await seedDatabase(databaseUrl!, 'admin', password);
      config = isolatedConfig(databaseUrl!);
      app = await buildApp({
        ...config,
        databaseUrl: databaseUrl!,
        appOrigin: origin,
        production: false,
        port: 3001,
        host: '127.0.0.1',
      });
      await app.ready();
      const adminSession = await login('admin');
      adminCookie = adminSession.cookie;
      catalog = flattenResources(
        (await app.inject({ url: '/api/resources', headers: { cookie: adminCookie } })).json<
          import('@halfacre/contracts').ResourceNode[]
        >(),
      ).map((resource) => resourceSchema.parse(resource));
      const rolesResponse = await app.inject({
        url: '/api/roles',
        headers: { cookie: adminCookie },
      });
      const roleList = rolesResponse.json<Role[]>();
      adminRole = roleList.find((role) => role.code === 'admin')!;
      teacherRole = roleList.find((role) => role.code === 'teacher')!;
      const accountsResponse = await app.inject({
        url: '/api/accounts',
        headers: { cookie: adminCookie },
      });
      adminAccount = accountsResponse.json<Account[]>()[0]!;
    });
    afterEach(async () => {
      await app?.close();
    });
    after(async () => {
      await pool?.end();
    });

    it('rejects NUL management text without changing rows, audit or authorization revisions', async () => {
      const role = await makeRole('text-probe', []);
      const { id: resourceId, ...resource } = catalog.find((entry) => entry.type === 'group')!;
      const state = async () =>
        (
          await pool.query(`SELECT
            (SELECT jsonb_agg(jsonb_build_array(id, display_name, credential_revision) ORDER BY id)
              FROM accounts) AS accounts,
            (SELECT jsonb_agg(jsonb_build_array(id, name, description) ORDER BY id)
              FROM roles) AS roles,
            (SELECT jsonb_agg(jsonb_build_array(id, name) ORDER BY id)
              FROM resources) AS resources,
            (SELECT revision FROM identity_projection_state WHERE scope = 'identity') AS revision,
            (SELECT count(*) FROM identity_outbox) AS outbox,
            (SELECT count(*) FROM audit_events) AS audit`)
        ).rows[0];
      const before = await state();
      for (const [method, url, input, fields] of [
        [
          'POST',
          '/api/accounts',
          { username: 'nul-probe', displayName: 'Valid', password, roleIds: [] },
          ['displayName'],
        ],
        ['PATCH', `/api/accounts/${adminAccount.id}`, { displayName: 'Valid' }, ['displayName']],
        ['POST', '/api/roles', { code: 'nul-probe', name: 'Valid' }, ['name', 'description']],
        ['PATCH', `/api/roles/${role.id}`, { name: 'Valid' }, ['name', 'description']],
        ['POST', '/api/resources', { code: 'nul.probe', name: 'Valid', type: 'group' }, ['name']],
        ['PATCH', `/api/resources/${resourceId}`, resource, ['name']],
      ] as const) {
        for (const field of fields) {
          const response = await app.inject({
            method,
            url,
            headers: { ...writeHeaders, cookie: adminCookie },
            payload: { ...input, [field]: 'A\0B' },
          });
          assert.equal(response.statusCode, 400, response.body);
          const error = response.json<ApiError>();
          assert.equal(error.code, 'VALIDATION_FAILED');
          assert.deepEqual(error.issues, [{ path: [field], code: 'INVALID_CHARACTERS' }]);
        }
      }
      assert.deepEqual(await state(), before);
    });

    it('grants one action explicitly, validates dependencies only at save time, and rejects sibling APIs', async () => {
      const role = await makeRole('create-only', []);
      const button = catalog.find((resource) => resource.actionKey === 'classes.create')!;
      const { resourceSelectionDependencies } = await import('@halfacre/contracts');
      const selected = resourceSelectionDependencies(catalog, [button.id]).requiredIds;
      const incomplete = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: [button.id] },
      });
      assert.equal(incomplete.statusCode, 400, incomplete.body);
      const granted = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: selected },
      });
      assert.equal(granted.statusCode, 200, granted.body);
      await makeAccount('creator-only', [role.id]);
      const creator = await login('creator-only');
      assert.deepEqual(creator.user.actionKeys, ['classes.create']);
      const classroom = await makeClass(creator.cookie);
      for (const method of ['PATCH', 'DELETE'] as const) {
        const denied = await app.inject({
          method,
          url: `/api/classes/${classroom.id}`,
          headers: { ...writeHeaders, cookie: creator.cookie },
          ...(method === 'PATCH' ? { payload: { name: 'denied' } } : {}),
        });
        assert.equal(denied.statusCode, 403, denied.body);
      }
      assert.equal(
        (await app.inject({ url: '/api/classes', headers: { cookie: creator.cookie } })).statusCode,
        200,
      );
      assert.equal(
        (
          await app.inject({
            method: 'HEAD',
            url: '/api/accounts',
            headers: { cookie: creator.cookie },
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (await app.inject({ url: '/api/menus', headers: { cookie: creator.cookie } })).statusCode,
        404,
      );
    });

    it('saves large resource selections and preserves grants when the selection exceeds contract limits', async () => {
      const role = await makeRole('large-selection', []);
      const ids = await DatabaseIdGenerator.open(databaseUrl!, 24);
      const resourceIds: string[] = [];
      try {
        for (let index = 0; index < 900; index++) resourceIds.push(await ids.next());
      } finally {
        await ids.close();
      }
      await projectFixture(config, { resourceIds }, async (connection) => {
        await connection.insert(resourceTable).values(
          resourceIds.map((id, index) => ({
            id,
            code: `large-selection.${index + 1}`,
            name: `Group ${index + 1}`,
            type: 'group' as const,
          })),
        );
      });
      const payload = { resourceIds };
      assert.ok(Buffer.byteLength(JSON.stringify(payload)) > 16 * 1024);
      const granted = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload,
      });
      assert.equal(granted.statusCode, 200, granted.body);
      assert.deepEqual(granted.json<Role>().resourceIds.sort(), [...resourceIds].sort());
      const originalLinks = (
        await pool.query(
          'SELECT id,role_id,resource_id FROM role_resources WHERE role_id=$1 ORDER BY id',
          [role.id],
        )
      ).rows;
      for (const [count, code] of [
        [10_000, 'INVALID_RESOURCES'],
        [10_001, 'VALIDATION_FAILED'],
      ] as const) {
        const rejected = await app.inject({
          method: 'PUT',
          url: `/api/roles/${role.id}/resources`,
          headers: { ...writeHeaders, cookie: adminCookie },
          payload: {
            resourceIds: Array.from({ length: count }, (_, index) =>
              (9_000_000_000_000_000_000n + BigInt(index)).toString(),
            ),
          },
        });
        assert.equal(rejected.statusCode, 400, rejected.body);
        assert.equal(rejected.json().code, code);
        assert.deepEqual(
          (
            await pool.query(
              'SELECT id,role_id,resource_id FROM role_resources WHERE role_id=$1 ORDER BY id',
              [role.id],
            )
          ).rows,
          originalLinks,
        );
      }
    });

    it('authorizes APIs only from their direct menu or button and ignores obsolete literal API grants', async () => {
      const role = await makeRole('direct-parent-only', []);
      const api = catalog.find(
        (resource) => resource.method === 'GET' && resource.url === '/api/classes',
      )!;
      const menu = catalog.find((resource) => resource.id === api.parentId)!;
      const group = catalog.find((resource) => resource.id === menu.parentId)!;
      await linkLegacyApi(role.id, api.id);
      await makeAccount('direct-parent-user', [role.id]);
      const actor = await login('direct-parent-user');
      const headers = { ...writeHeaders, cookie: actor.cookie };
      assert.equal('resourceIds' in actor.user, false);
      assert.equal(
        flattenResources(actor.user.resources).some((node) => node.id === api.id),
        false,
      );
      assert.equal((await app.inject({ url: '/api/classes', headers })).statusCode, 403);
      const rejected = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: [api.id] },
      });
      assert.equal(rejected.statusCode, 400, rejected.body);
      const groupOnly = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: [group.id] },
      });
      assert.equal(groupOnly.statusCode, 200, groupOnly.body);
      assert.equal(groupOnly.json<Role>().resourceIds.includes(api.id), false);
      assert.equal((await app.inject({ url: '/api/classes', headers })).statusCode, 403);
      const grantMenu = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: [group.id, menu.id] },
      });
      assert.equal(grantMenu.statusCode, 200, grantMenu.body);
      assert.equal((await app.inject({ url: '/api/classes', headers })).statusCode, 200);
      const noButton = await app.inject({
        method: 'POST',
        url: '/api/classes',
        headers,
        payload: { name: 'Not granted' },
      });
      assert.equal(noButton.statusCode, 403, noButton.body);
      await linkLegacyApi(role.id, api.id);
      const container = await app.inject({
        method: 'POST',
        url: '/api/resources',
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { code: 'ungranted.container', name: 'Separate container', type: 'menu' },
      });
      assert.equal(container.statusCode, 201, container.body);
      const before = (
        await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')
      ).rows;
      const { id, ...input } = api;
      const moved = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${id}`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { ...input, parentId: container.json<Resource>().id },
      });
      assert.equal(moved.statusCode, 200, moved.body);
      assert.deepEqual(
        (await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')).rows,
        before,
      );
      assert.equal((await app.inject({ url: '/api/classes', headers })).statusCode, 403);
      const me = (await app.inject({ url: '/api/auth/me', headers })).json<SessionSnapshot>().user;
      assert.equal('resourceIds' in me, false);
      assert.equal(
        flattenResources(me.resources).some((node) => node.id === api.id && node.granted),
        false,
      );
      assert.equal(
        flattenResources(me.resources).find((node) => node.id === menu.id)?.granted,
        true,
      );
    });

    it('normalizes blank bindings on multiple directory creations and updates', async () => {
      const headers = { ...writeHeaders, cookie: adminCookie };
      const created: Resource[] = [];
      for (const [index, blank] of ['', ' \t '].entries()) {
        const response = await app.inject({
          method: 'POST',
          url: '/api/resources',
          headers,
          payload: {
            code: `blank.directory.${index}`,
            name: `Directory ${index}`,
            type: 'menu',
            path: blank,
            url: blank,
          },
        });
        assert.equal(response.statusCode, 201, response.body);
        const resource = response.json<Resource>();
        assert.equal(resource.path, null);
        assert.equal(resource.url, null);
        created.push(resource);
      }
      for (const [index, { id, ...resource }] of created.entries()) {
        const response = await app.inject({
          method: 'PATCH',
          url: `/api/resources/${id}`,
          headers,
          payload: { ...resource, name: `Updated ${index}`, path: ' \t ', url: '' },
        });
        assert.equal(response.statusCode, 200, response.body);
        assert.equal(response.json<Resource>().path, null);
        assert.equal(response.json<Resource>().url, null);
      }
      const stored = await pool.query<{ path: string | null; url: string | null }>(
        'SELECT path,url FROM resources WHERE id = ANY($1::bigint[])',
        [created.map((resource) => resource.id)],
      );
      assert.deepEqual(stored.rows, [
        { path: null, url: null },
        { path: null, url: null },
      ]);
      const terminals = await app.inject({ url: '/api/auth/sessions', headers });
      assert.equal(terminals.statusCode, 200, terminals.body);
      const current = terminals
        .json<{ id: string; current: boolean }[]>()
        .find((row) => row.current);
      assert.ok(current);
      const { createRedis, closeRedis } = await import('../src/platform/redis/index.js');
      const redis = await createRedis(config.redisUrl);
      const key = `${config.redisKeyPrefix}:projection:resources`;
      const legacyId = created[0]!.id;
      let original: string | null = null;
      try {
        original = await redis.hGet(key, legacyId);
        assert.ok(original);
        // Simulate the pre-upgrade projection without resetting its epoch or existing sessions.
        await redis.hSet(
          key,
          legacyId,
          JSON.stringify({ ...JSON.parse(original), path: '', url: '' }),
        );
        const snapshot = await app.inject({ url: '/api/auth/me', headers });
        assert.equal(snapshot.statusCode, 200, snapshot.body);
        assert.equal(snapshot.json<SessionSnapshot>().session.id, current.id);
        const projected = flattenResources(snapshot.json<SessionSnapshot>().user.resources);
        for (const resource of created) {
          const actual = projected.find((entry) => entry.id === resource.id);
          assert.ok(actual);
          assert.equal(actual.path, null);
        }
      } finally {
        try {
          if (original !== null) await redis.hSet(key, legacyId, original);
        } finally {
          await closeRedis(redis);
        }
      }
    });

    it('persists resource icons and exposes named registered endpoints while rejecting API icons and protocol-only names', async () => {
      const { API_NAMES, endpointKey } = await import('@halfacre/contracts');
      const headers = { ...writeHeaders, cookie: adminCookie };
      const bindings = await app.inject({ url: '/api/resource-bindings', headers });
      assert.equal(bindings.statusCode, 200, bindings.body);
      const endpoints = bindings.json<import('@halfacre/contracts').ResourceBindings>().endpoints;
      assert.equal(
        endpoints.length,
        routeContracts.filter((route) => route.access === 'resource').length,
      );
      for (const endpoint of endpoints)
        assert.equal(endpoint.name, API_NAMES[endpointKey(endpoint.method, endpoint.url)]);
      const menu = catalog.find((resource) => resource.pageKey === 'classes')!;
      const { id, ...input } = menu;
      const before = (
        await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')
      ).rows;
      const changed = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${id}`,
        headers,
        payload: { ...input, iconKey: 'book-open' },
      });
      assert.equal(changed.statusCode, 200, changed.body);
      assert.equal(changed.json<Resource>().iconKey, 'book-open');
      assert.equal(
        (await pool.query('SELECT icon_key FROM resources WHERE id=$1', [id])).rows[0]?.icon_key,
        'book-open',
      );
      assert.deepEqual(
        (await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')).rows,
        before,
      );
      const api = catalog.find((resource) => resource.parentId === id && resource.type === 'api')!;
      const { id: apiId, ...apiInput } = api;
      for (const payload of [
        { ...apiInput, iconKey: 'folder' },
        { ...apiInput, name: api.url },
        { ...apiInput, name: `${api.method} ${api.url}` },
      ]) {
        const rejected = await app.inject({
          method: 'PATCH',
          url: `/api/resources/${apiId}`,
          headers,
          payload,
        });
        assert.equal(rejected.statusCode, 400, rejected.body);
      }
      const named = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${apiId}`,
        headers,
        payload: { ...apiInput, name: 'Custom class query' },
      });
      assert.equal(named.statusCode, 200, named.body);
      assert.equal(named.json<Resource>().name, 'Custom class query');
      const me = (await app.inject({ url: '/api/auth/me', headers })).json<SessionSnapshot>().user;
      assert.equal(
        flattenResources(me.resources).find((resource) => resource.id === id)?.iconKey,
        'book-open',
      );
    });

    it('APIs added below granted menus take effect immediately without changing stored grants', async () => {
      const role = await makeRole('stable-grants', ['classes']);
      await makeAccount('stable-grants-user', [role.id]);
      const actor = await login('stable-grants-user');
      const before = await pool.query(
        'SELECT id,role_id,resource_id FROM role_resources ORDER BY id',
      );
      const menu = catalog.find((resource) => resource.pageKey === 'classes')!;
      const created = await app.inject({
        method: 'POST',
        url: '/api/resources',
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: {
          code: 'classes.extra-query',
          name: 'Extra query',
          type: 'api',
          parentId: menu.id,
          method: 'GET',
          url: '/api/accounts',
        },
      });
      assert.equal(created.statusCode, 201, created.body);
      const extra = created.json<Resource>();
      assert.deepEqual(
        (await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')).rows,
        before.rows,
      );
      assert.equal(
        (await app.inject({ url: '/api/classes', headers: { cookie: actor.cookie } })).statusCode,
        200,
      );
      assert.equal(
        (await app.inject({ url: '/api/accounts', headers: { cookie: actor.cookie } })).statusCode,
        200,
      );
      const child = catalog.find(
        (resource) => resource.parentId === menu.id && resource.type === 'api',
      )!;
      const referencedRemoval = await app.inject({
        method: 'DELETE',
        url: `/api/resources/${child.id}`,
        headers: { ...writeHeaders, cookie: adminCookie },
      });
      assert.equal(referencedRemoval.statusCode, 200, referencedRemoval.body);
      const removed = await app.inject({
        method: 'DELETE',
        url: `/api/resources/${extra.id}`,
        headers: { ...writeHeaders, cookie: adminCookie },
      });
      assert.equal(removed.statusCode, 200, removed.body);
      assert.deepEqual(
        (await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')).rows,
        before.rows,
      );
    });

    it('rebinds an already granted API by ID without changing any role links or hiding pages and actions', async () => {
      const role = await makeRole('rebound-api-role', ['classes']);
      await makeAccount('rebound-api-user', [role.id]);
      const actor = await login('rebound-api-user');
      const resource = catalog.find(
        (item) => item.type === 'api' && item.method === 'GET' && item.url === '/api/classes',
      )!;
      const { id, ...input } = resource;
      const before = (
        await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')
      ).rows;
      const rebound = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${id}`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { ...input, url: '/api/accounts' },
      });
      assert.equal(rebound.statusCode, 200, rebound.body);
      assert.equal(rebound.json<Resource>().id, id);
      assert.deepEqual(
        (await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')).rows,
        before,
      );
      assert.equal(
        (await app.inject({ url: '/api/classes', headers: { cookie: actor.cookie } })).statusCode,
        403,
      );
      assert.equal(
        (await app.inject({ url: '/api/accounts', headers: { cookie: actor.cookie } })).statusCode,
        200,
      );
      const session = (
        await app.inject({ url: '/api/auth/me', headers: { cookie: actor.cookie } })
      ).json<SessionSnapshot>().user;
      assert.deepEqual(userPages(session), userPages(actor.user));
      assert.deepEqual(session.actionKeys, actor.user.actionKeys);
      assert.equal(
        flattenResources(session.resources).some((node) => node.id === id),
        false,
      );
      assert.equal(JSON.stringify(session).includes('"method"'), false);
      assert.equal(JSON.stringify(session).includes('"url"'), false);
    });

    it('bounds delegated resource creation, metadata updates and rebinding by owned capabilities and affected roles', async () => {
      const adminHeaders = { ...writeHeaders, cookie: adminCookie };
      const create = async (payload: Record<string, unknown>) => {
        const response = await app.inject({
          method: 'POST',
          url: '/api/resources',
          headers: adminHeaders,
          payload,
        });
        assert.equal(response.statusCode, 201, response.body);
        const resource = response.json<Resource>();
        catalog.push(resource);
        return resource;
      };
      const container = await create({
        code: 'delegated.container',
        name: 'Delegated APIs',
        type: 'menu',
        parentId: catalog.find((resource) => resource.code === 'group.workspace')!.id,
      });
      const resource = await create({
        code: 'delegated.api',
        name: 'Class list copy',
        type: 'api',
        parentId: container.id,
        method: 'GET',
        url: '/api/classes',
      });
      const role = await makeRole('resource-maintainer', [
        'resources',
        'roles',
        'authorization',
        'classes',
      ]);
      const { resourceSelectionDependencies } = await import('@halfacre/contracts');
      const grant = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: adminHeaders,
        payload: {
          resourceIds: resourceSelectionDependencies(catalog, [...role.resourceIds, container.id])
            .requiredIds,
        },
      });
      assert.equal(grant.statusCode, 200, grant.body);
      await makeAccount('resource-maintainer-user', [role.id]);
      const actor = await login('resource-maintainer-user');
      const headers = { ...writeHeaders, cookie: actor.cookie };
      const { id, ...input } = resource;
      const renamed = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${id}`,
        headers,
        payload: { ...input, name: 'Renamed' },
      });
      assert.equal(renamed.statusCode, 200, renamed.body);
      const rebound = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${id}`,
        headers,
        payload: { ...input, url: '/api/classes/:id' },
      });
      assert.equal(rebound.statusCode, 200, rebound.body);
      for (const url of ['/api/audit/events', '/api/accounts']) {
        const denied = await app.inject({
          method: 'PATCH',
          url: `/api/resources/${id}`,
          headers,
          payload: { ...input, url },
        });
        assert.equal(denied.statusCode, 403, denied.body);
      }
      const linksBeforeCreate = (
        await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')
      ).rows;
      const newCopy = await app.inject({
        method: 'POST',
        url: '/api/resources',
        headers,
        payload: { ...input, code: 'delegated.new-copy', url: '/api/classes' },
      });
      assert.equal(newCopy.statusCode, 201, newCopy.body);
      assert.deepEqual(
        (await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')).rows,
        linksBeforeCreate,
      );
      const created = newCopy.json<Resource>();
      const { id: createdId, ...createdInput } = created;
      const inheritedMaintenance = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${createdId}`,
        headers,
        payload: { ...createdInput, name: 'Inherited API maintenance' },
      });
      assert.equal(inheritedMaintenance.statusCode, 200, inheritedMaintenance.body);
      const inherited = (await app.inject({ url: '/api/auth/me', headers })).json<SessionSnapshot>()
        .user;
      assert.equal('resourceIds' in inherited, false);
      assert.equal(
        flattenResources(inherited.resources).some((node) => node.id === createdId),
        false,
      );
      const highRole = await makeRole('resource-higher-role', ['accounts']);
      const currentCatalog = (
        await app.inject({ url: '/api/resources', headers: adminHeaders })
      ).json<import('@halfacre/contracts').ResourceNode[]>();
      const highGrant = await app.inject({
        method: 'PUT',
        url: `/api/roles/${highRole.id}/resources`,
        headers: adminHeaders,
        payload: {
          resourceIds: resourceSelectionDependencies(flattenResources(currentCatalog), [
            ...highRole.resourceIds,
            container.id,
          ]).requiredIds,
        },
      });
      assert.equal(highGrant.statusCode, 200, highGrant.body);
      const changesHigherRole = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${id}`,
        headers,
        payload: { ...input, url: '/api/classes/:id/students' },
      });
      assert.equal(changesHigherRole.statusCode, 403, changesHigherRole.body);
      const metadataOnly = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${id}`,
        headers,
        payload: { ...input, url: '/api/classes/:id', name: 'Cosmetic edit' },
      });
      assert.equal(metadataOnly.statusCode, 200, metadataOnly.body);
      const createdCatalog = (await app.inject({ url: '/api/resources', headers })).json<
        import('@halfacre/contracts').ResourceNode[]
      >();
      assert.equal(
        flattenResources(createdCatalog).find((node) => node.id === container.id)!.manageable,
        true,
      );
      const linksBeforeDelete = (
        await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')
      ).rows;
      const referencedDelete = await app.inject({
        method: 'DELETE',
        url: `/api/resources/${id}`,
        headers,
      });
      assert.equal(referencedDelete.statusCode, 200, referencedDelete.body);
      assert.deepEqual(
        (await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')).rows,
        linksBeforeDelete,
      );
      const afterDelete = (
        await app.inject({ url: '/api/auth/me', headers })
      ).json<SessionSnapshot>().user;
      assert.ok(flattenResources(afterDelete.resources).some((node) => node.id === container.id));
      assert.equal('resourceIds' in afterDelete, false);
      assert.equal(
        flattenResources(afterDelete.resources).some((node) => node.id === id),
        false,
      );
    });

    it('deletes referenced definitions without editing grants and lets a delegated owner repair their dangling role', async () => {
      const role = await makeRole('dangling-owner', [
        'resources',
        'roles',
        'authorization',
        'classes',
      ]);
      await makeAccount('dangling-owner-user', [role.id]);
      const api = catalog.find(
        (resource) => resource.method === 'GET' && resource.url === '/api/classes',
      )!;
      await linkLegacyApi(role.id, api.id);
      const actor = await login('dangling-owner-user');
      const headers = { ...writeHeaders, cookie: actor.cookie };
      const before = (
        await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')
      ).rows;
      const removed = await app.inject({
        method: 'DELETE',
        url: `/api/resources/${api.id}`,
        headers,
      });
      assert.equal(removed.statusCode, 200, removed.body);
      assert.deepEqual(
        (await pool.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')).rows,
        before,
      );
      const session = (await app.inject({ url: '/api/auth/me', headers })).json<SessionSnapshot>()
        .user;
      assert.equal('resourceIds' in session, false);
      assert.equal(
        flattenResources(session.resources).some((node) => node.id === api.id),
        false,
      );
      assert.deepEqual(session.actionKeys, actor.user.actionKeys);
      assert.equal((await app.inject({ url: '/api/classes', headers })).statusCode, 403);
      const roles = (await app.inject({ url: '/api/roles/page', headers })).json<{
        items: Role[];
      }>().items;
      const current = roles.find((item) => item.id === role.id)!;
      assert.ok(current.resourceIds.includes(api.id));
      assert.equal(current.manageable, true);
      assert.equal(current.assignable, true);
      const metadata = await app.inject({
        method: 'PATCH',
        url: `/api/roles/${role.id}`,
        headers,
        payload: { name: 'Still manageable', description: '' },
      });
      assert.equal(metadata.statusCode, 200, metadata.body);
      const invalid = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers,
        payload: { resourceIds: current.resourceIds },
      });
      assert.equal(invalid.statusCode, 400, invalid.body);
      assert.equal(invalid.json<{ code: string }>().code, 'INVALID_RESOURCES');
      const repaired = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers,
        payload: { resourceIds: grantsForPages(['resources', 'roles', 'authorization']) },
      });
      assert.equal(repaired.statusCode, 200, repaired.body);
      assert.equal(repaired.json<Role>().resourceIds.includes(api.id), false);
      assert.equal(
        flattenResources(
          (await app.inject({ url: '/api/auth/me', headers })).json<SessionSnapshot>().user
            .resources,
        ).some((node) => node.id === api.id),
        false,
      );
    });

    it('rejects invalid resource graphs, reserved paths and unregistered or public endpoint bindings', async () => {
      const headers = { ...writeHeaders, cookie: adminCookie };
      const menu = catalog.find((resource) => resource.pageKey === 'classes')!;
      for (const [method, url] of [
        ['GET', '/api/nonexistent'],
        ['GET', '/api/classes/1'],
        ['POST', '/api/auth/login'],
        ['GET', '/api/auth/me'],
      ] as const) {
        const response = await app.inject({
          method: 'POST',
          url: '/api/resources',
          headers,
          payload: {
            code: 'invalid.api',
            name: 'Invalid',
            type: 'api',
            parentId: menu.id,
            method,
            url,
          },
        });
        assert.equal(response.statusCode, 400, response.body);
      }
      for (const path of ['/classes/', '/_system/resources', '/login', 'https://example.com']) {
        const { id, ...input } = menu;
        const response = await app.inject({
          method: 'PATCH',
          url: `/api/resources/${id}`,
          headers,
          payload: { ...input, path },
        });
        assert.equal(response.statusCode, 400, response.body);
      }
      const group = catalog.find((resource) => resource.code === 'group.workspace')!;
      const { id, ...input } = group;
      const cycle = await app.inject({
        method: 'PATCH',
        url: `/api/resources/${id}`,
        headers,
        payload: { ...input, parentId: menu.id },
      });
      assert.equal(cycle.statusCode, 400, cycle.body);
      const referenced = await app.inject({
        method: 'DELETE',
        url: `/api/resources/${menu.id}`,
        headers,
      });
      assert.equal(referenced.statusCode, 409, referenced.body);
    });

    it('keeps account profile, role assignment and status APIs independently authorized', async () => {
      const role = await makeRole('profile-editor', []);
      const { resourceSelectionDependencies } = await import('@halfacre/contracts');
      const action = catalog.find((resource) => resource.actionKey === 'accounts.update')!;
      const grant = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: resourceSelectionDependencies(catalog, [action.id]).requiredIds },
      });
      assert.equal(grant.statusCode, 200, grant.body);
      const account = await makeAccount('profile-editor-user', [role.id]);
      const actor = await login(account.username);
      const headers = { ...writeHeaders, cookie: actor.cookie };
      const updated = await app.inject({
        method: 'PATCH',
        url: `/api/accounts/${account.id}`,
        headers,
        payload: { displayName: 'Updated' },
      });
      assert.equal(updated.statusCode, 200, updated.body);
      for (const payload of [
        { displayName: 'Escalate', roleIds: [adminRole.id] },
        { displayName: 'Disable', status: 'disabled' },
      ]) {
        const rejected = await app.inject({
          method: 'PATCH',
          url: `/api/accounts/${account.id}`,
          headers,
          payload,
        });
        assert.equal(rejected.statusCode, 400, rejected.body);
      }
      for (const [suffix, payload] of [
        ['roles', { roleIds: [adminRole.id] }],
        ['status', { status: 'disabled' }],
      ] as const) {
        const rejected = await app.inject({
          method: 'PUT',
          url: `/api/accounts/${account.id}/${suffix}`,
          headers,
          payload,
        });
        assert.equal(rejected.statusCode, 403, rejected.body);
      }
      const response = await app.inject({ url: '/api/accounts/page', headers });
      const administrator = response
        .json<{ items: Account[] }>()
        .items.find((item) => item.id === adminAccount.id)!;
      assert.equal(administrator.manageable, false);
    });

    it('keeps administrator recovery actions after editable resource definitions are removed and seed is rerun', async () => {
      const action = catalog.find((resource) => resource.actionKey === 'resources.create')!;
      const child = catalog.find((resource) => resource.parentId === action.id)!;
      for (const id of [child.id, action.id]) {
        const response = await app.inject({
          method: 'DELETE',
          url: `/api/resources/${id}`,
          headers: { ...writeHeaders, cookie: adminCookie },
        });
        assert.equal(response.statusCode, 200, response.body);
      }
      await seedDatabase(databaseUrl!, 'admin', password);
      assert.equal(
        (await pool.query('SELECT id FROM resources WHERE id=$1', [action.id])).rowCount,
        0,
      );
      const me = await app.inject({ url: '/api/auth/me', headers: { cookie: adminCookie } });
      assert.ok(me.json<SessionSnapshot>().user.actionKeys.includes('resources.create'));
      const create = await app.inject({
        method: 'POST',
        url: '/api/resources',
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { code: 'recovery.group', name: 'Recovery', type: 'group' },
      });
      assert.equal(create.statusCode, 201, create.body);
    });

    it('searches accounts in PostgreSQL with literal text and combined status filters', async () => {
      const first = await makeAccount('search-first', [teacherRole.id], 'Math 100%_!\\ Exact');
      const second = await makeAccount('search-second', [teacherRole.id], 'Math 100abcX Exact');
      const disabled = await app.inject({
        method: 'PUT',
        url: `/api/accounts/${second.id}/status`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { status: 'disabled' },
      });
      assert.equal(disabled.statusCode, 200, disabled.body);
      async function search(query: Record<string, string>) {
        const response = await app.inject({
          url: `/api/accounts?${new URLSearchParams(query)}`,
          headers: { cookie: adminCookie },
        });
        assert.equal(response.statusCode, 200, response.body);
        assert.ok(!response.body.includes('passwordHash'));
        return response.json<Account[]>();
      }
      const ids = async (query: Record<string, string>) =>
        (await search(query)).map((account) => account.id).sort();

      assert.deepEqual(await ids({ search: '  SEARCH-FIRST  ' }), [first.id]);
      assert.deepEqual(await ids({ search: 'MaTh' }), [first.id, second.id].sort());
      assert.deepEqual(await ids({ search: 'search-first Math' }), [first.id]);
      for (const literal of ['%', '_', '!', '\\', '100%_!\\'])
        assert.deepEqual(await ids({ search: literal }), [first.id], literal);
      assert.deepEqual(await ids({ search: 'Math', status: 'active' }), [first.id]);
      assert.deepEqual(await ids({ search: 'Math', status: 'disabled' }), [second.id]);
      assert.deepEqual(await ids({ search: 'SEARCH-FIRST', status: 'disabled' }), []);
      assert.deepEqual(await ids({ status: 'disabled' }), [second.id]);
      assert.deepEqual(await ids({ search: '   ' }), await ids({}));
      assert.deepEqual(await ids({ search: '' }), await ids({}));
      assert.deepEqual(await ids({ search: "' OR 1=1 --" }), []);
      const [matched] = await search({ search: 'search-first' });
      assert.deepEqual(matched?.roleIds, [teacherRole.id]);
      assert.deepEqual(
        matched?.roles.map((role) => role.name),
        [teacherRole.name],
      );
    });

    it('searches role names, codes and descriptions while preserving role metadata', async () => {
      const first = await makeRole('science-team', ['workspace', 'accounts'], {
        name: 'Science Group',
        description: 'Assessments 100%_!\\ Exact',
      });
      const second = await makeRole('science-observers', ['workspace'], {
        name: 'Planning Group',
        description: 'Assessments 100abcX Exact',
      });
      await makeAccount('science-user', [first.id]);
      async function search(value?: string) {
        const response = await app.inject({
          url: `/api/roles${value === undefined ? '' : `?${new URLSearchParams({ search: value })}`}`,
          headers: { cookie: adminCookie },
        });
        assert.equal(response.statusCode, 200, response.body);
        return response.json<Role[]>();
      }
      const ids = async (value?: string) => (await search(value)).map((role) => role.id).sort();

      assert.deepEqual(await ids('  SCIENCE GROUP  '), [first.id]);
      assert.deepEqual(await ids('SCIENCE-TEAM'), [first.id]);
      assert.deepEqual(await ids('aSsessments'), [first.id, second.id].sort());
      assert.deepEqual(await ids('Group science-team Assessments'), [first.id]);
      for (const literal of ['%', '_', '!', '\\', '100%_!\\'])
        assert.deepEqual(await ids(literal), [first.id], literal);
      assert.deepEqual(await ids('missing role'), []);
      assert.deepEqual(await ids('   '), await ids());
      assert.deepEqual(await ids(''), await ids());
      const [matched] = await search('science-team');
      assert.deepEqual(selectedPages(catalog, matched!.resourceIds), ['workspace', 'accounts']);
      assert.equal(matched?.accountCount, 1);
    });

    it('validates list queries and applies the original permissions to filtered requests', async () => {
      for (const path of ['/api/accounts', '/api/roles']) {
        for (const query of [
          'search=one&search=two',
          `search=${'x'.repeat(201)}`,
          'search=%00',
          'unknown=value',
          'status=all',
        ]) {
          const response = await app.inject({
            url: `${path}?${query}`,
            headers: { cookie: adminCookie },
          });
          assert.equal(response.statusCode, 400, `${path}?${query}: ${response.body}`);
          assert.equal(response.json<{ code: string }>().code, 'VALIDATION_FAILED');
        }
        assert.equal((await app.inject({ url: `${path}?search=admin` })).statusCode, 401);
      }
      const duplicateStatus = await app.inject({
        url: '/api/accounts?status=active&status=disabled',
        headers: { cookie: adminCookie },
      });
      assert.equal(duplicateStatus.statusCode, 400);
      await makeAccount('search-teacher');
      const teacher = await login('search-teacher');
      for (const path of ['/api/accounts', '/api/roles'])
        for (const query of ['search=admin', 'status=invalid'])
          assert.equal(
            (await app.inject({ url: `${path}?${query}`, headers: { cookie: teacher.cookie } }))
              .statusCode,
            403,
          );

      const managerRole = await makeRole('search-manager', ['accounts']);
      await makeAccount('search-manager', [managerRole.id]);
      const manager = await login('search-manager');
      for (const path of ['/api/accounts', '/api/roles']) {
        const response = await app.inject({
          url: `${path}?search=search-manager`,
          headers: { cookie: manager.cookie },
        });
        assert.equal(response.statusCode, 200, response.body);
        assert.equal(response.json<Account[] | Role[]>().length, 1);
      }
    });

    it('enforces same-origin writes, opaque HttpOnly cookies and server-side permissions', async () => {
      const noHeader = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { origin },
        payload: { username: 'admin', password },
      });
      assert.equal(noHeader.statusCode, 403);
      const foreign = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { ...writeHeaders, origin: 'https://evil.example' },
        payload: { username: 'admin', password },
      });
      assert.equal(foreign.statusCode, 403);
      const noOrigin = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { 'x-requested-with': 'HalfacreMirror', cookie: adminCookie },
      });
      assert.equal(noOrigin.statusCode, 403);
      const authenticated = await login('admin');
      assert.match(authenticated.rawCookie, /HttpOnly/);
      assert.match(authenticated.rawCookie, /SameSite=Strict/);
      assert.match(authenticated.cookie, /^hm_access=[a-f0-9]{64}; hm_refresh=[a-f0-9]{64}$/);
      assert.equal(
        (await pool.query("SELECT to_regclass('public.sessions') AS name")).rows[0]!.name,
        null,
      );
      await makeAccount('teacher');
      const teacher = await login('teacher');
      assert.deepEqual(userPages(teacher.user), [
        'workspace',
        'classes',
        'attendance',
        'random-roll-call',
      ]);
      assert.equal(
        (await app.inject({ url: '/api/accounts', headers: { cookie: teacher.cookie } }))
          .statusCode,
        403,
      );
      assert.equal(
        (await app.inject({ url: '/api/roles', headers: { cookie: teacher.cookie } })).statusCode,
        403,
      );
      assert.equal((await app.inject({ url: '/api/accounts' })).statusCode, 401);
      assert.equal((await app.inject({ url: '/api/health' })).statusCode, 200);
    });

    it('reflects role grants and revocations on the next request, including multiple roles', async () => {
      const managerRole = await makeRole('manager', ['accounts']);
      await makeAccount('manager', [teacherRole.id, managerRole.id]);
      const manager = await login('manager');
      assert.ok(manager.user.actionKeys.includes('accounts.create'));
      assert.equal(
        (await app.inject({ url: '/api/roles', headers: { cookie: manager.cookie } })).statusCode,
        200,
      );
      assert.equal(
        (await app.inject({ url: '/api/accounts', headers: { cookie: manager.cookie } }))
          .statusCode,
        200,
      );
      const changed = await app.inject({
        method: 'PUT',
        url: `/api/roles/${managerRole.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: grantsForPages([]) },
      });
      assert.equal(changed.statusCode, 200, changed.body);
      assert.deepEqual(changed.json<Role>().resourceIds, []);
      assert.equal(
        (await app.inject({ url: '/api/accounts', headers: { cookie: manager.cookie } }))
          .statusCode,
        403,
      );
      const me = await app.inject({ url: '/api/auth/me', headers: { cookie: manager.cookie } });
      assert.deepEqual(userPages(me.json<SessionSnapshot>().user), [
        'workspace',
        'classes',
        'attendance',
        'random-roll-call',
      ]);
    });

    it('prevents delegated managers from elevating roles or changing administrators', async () => {
      const delegatedRole = await makeRole('delegated', ['accounts', 'authorization']);
      const powerfulRole = await makeRole('powerful', ['accounts', 'roles', 'authorization']);
      const delegatedAccount = await makeAccount('delegated', [delegatedRole.id]);
      const delegated = await login('delegated');
      const headers = { ...writeHeaders, cookie: delegated.cookie };
      for (const roleId of [adminRole.id, powerfulRole.id]) {
        const elevated = await app.inject({
          method: 'PUT',
          url: `/api/accounts/${delegatedAccount.id}/roles`,
          headers,
          payload: { roleIds: [roleId] },
        });
        assert.equal(elevated.statusCode, 403, elevated.body);
      }
      const updateAdmin = await app.inject({
        method: 'PATCH',
        url: `/api/accounts/${adminAccount.id}`,
        headers,
        payload: { displayName: 'changed' },
      });
      assert.equal(updateAdmin.statusCode, 403);
      const resetAdmin = await app.inject({
        method: 'POST',
        url: `/api/accounts/${adminAccount.id}/reset-password`,
        headers,
        payload: { password: 'Different-password-2026!' },
      });
      assert.equal(resetAdmin.statusCode, 403);
      const grantMissingMenu = await app.inject({
        method: 'PUT',
        url: `/api/roles/${teacherRole.id}/resources`,
        headers,
        payload: { resourceIds: grantsForPages(['roles']) },
      });
      assert.equal(grantMissingMenu.statusCode, 403);
      const modifyHigherRole = await app.inject({
        method: 'PUT',
        url: `/api/roles/${powerfulRole.id}/resources`,
        headers,
        payload: { resourceIds: grantsForPages([]) },
      });
      assert.equal(modifyHigherRole.statusCode, 403);
      const modifyAdminRole = await app.inject({
        method: 'PUT',
        url: `/api/roles/${adminRole.id}/resources`,
        headers,
        payload: { resourceIds: grantsForPages([]) },
      });
      assert.equal(modifyAdminRole.statusCode, 403);
    });

    it('serializes concurrent demotions and preserves one active administrator', async () => {
      const secondAdmin = await makeAccount('second-admin', [adminRole.id]);
      const secondLogin = await login('second-admin');
      const results = await Promise.all([
        app.inject({
          method: 'PUT',
          url: `/api/accounts/${adminAccount.id}/status`,
          headers: { ...writeHeaders, cookie: adminCookie },
          payload: { status: 'disabled' },
        }),
        app.inject({
          method: 'PUT',
          url: `/api/accounts/${secondAdmin.id}/status`,
          headers: { ...writeHeaders, cookie: secondLogin.cookie },
          payload: { status: 'disabled' },
        }),
      ]);
      assert.deepEqual(results.map((result) => result.statusCode).sort(), [200, 409]);
      assert.equal(
        results.find((result) => result.statusCode === 409)!.json<{ code: string }>().code,
        'LAST_ADMIN',
      );
      const remaining = await pool.query<{ count: string }>(
        "SELECT count(*) FROM accounts a JOIN account_roles ar ON a.id = ar.account_id JOIN roles r ON r.id = ar.role_id WHERE a.status = 'active' AND r.code = 'admin'",
      );
      assert.equal(remaining.rows[0]!.count, '1');
    });

    it('rolls back a last-administrator role removal', async () => {
      const result = await app.inject({
        method: 'PUT',
        url: `/api/accounts/${adminAccount.id}/roles`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { roleIds: [teacherRole.id] },
      });
      assert.equal(result.statusCode, 409);
      const me = await app.inject({ url: '/api/auth/me', headers: { cookie: adminCookie } });
      assert.equal(me.json<SessionSnapshot>().user.isAdmin, true);
    });

    it('revokes logout and disabled-account sessions without resurrecting them on re-enable', async () => {
      const account = await makeAccount('teacher');
      const first = await login('teacher');
      const second = await login('teacher');
      const logout = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { ...writeHeaders, cookie: first.cookie },
      });
      assert.equal(logout.statusCode, 200);
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: first.cookie } })).statusCode,
        401,
      );
      const update = (status: 'disabled' | 'active') =>
        app.inject({
          method: 'PUT',
          url: `/api/accounts/${account.id}/status`,
          headers: { ...writeHeaders, cookie: adminCookie },
          payload: { status: status },
        });
      assert.equal((await update('disabled')).statusCode, 200);
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: second.cookie } })).statusCode,
        401,
      );
      const disabledLogin = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: writeHeaders,
        payload: { username: 'teacher', password },
      });
      assert.equal(disabledLogin.statusCode, 401);
      assert.equal((await update('active')).statusCode, 200);
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: second.cookie } })).statusCode,
        401,
      );
    });

    it('password changes and administrator resets revoke every session', async () => {
      const account = await makeAccount('teacher');
      const first = await login('teacher');
      const second = await login('teacher');
      const wrong = await app.inject({
        method: 'POST',
        url: '/api/auth/change-password',
        headers: { ...writeHeaders, cookie: first.cookie },
        payload: { currentPassword: 'wrong', newPassword: 'New-password-2026!' },
      });
      assert.equal(wrong.statusCode, 400);
      const changed = await app.inject({
        method: 'POST',
        url: '/api/auth/change-password',
        headers: { ...writeHeaders, cookie: first.cookie },
        payload: { currentPassword: password, newPassword: 'New-password-2026!' },
      });
      assert.equal(changed.statusCode, 200, changed.body);
      for (const cookie of [first.cookie, second.cookie])
        assert.equal(
          (await app.inject({ url: '/api/auth/me', headers: { cookie } })).statusCode,
          401,
        );
      const third = await login('teacher', 'New-password-2026!');
      const reset = await app.inject({
        method: 'POST',
        url: `/api/accounts/${account.id}/reset-password`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { password: 'Reset-password-2026!' },
      });
      assert.equal(reset.statusCode, 200);
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: third.cookie } })).statusCode,
        401,
      );
      await login('teacher', 'Reset-password-2026!');
    });

    it('HTTP dual-token refresh enforces origin, credential purpose, idempotency and expected terminal without clearing failed cookies', async () => {
      const authenticated = await login('admin');
      const snapshot = authenticated.snapshot;
      const cookiePart = (cookie: string, name: string) =>
        cookie.split('; ').find((part) => part.startsWith(`${name}=`))!;
      const refreshCookie = cookiePart(authenticated.cookie, 'hm_refresh');
      const accessCookie = cookiePart(authenticated.cookie, 'hm_access');
      const rotationId = randomUUID();
      const noCookieClearing = (response: { headers: Record<string, unknown> }) =>
        assert.equal(response.headers['set-cookie'], undefined);
      const csrf = await app.inject({
        method: 'POST',
        url: '/api/auth/refresh',
        headers: {
          cookie: refreshCookie,
          'x-requested-with': 'HalfacreMirror',
          origin: 'https://untrusted.invalid',
        },
        payload: { rotationId },
      });
      assert.equal(csrf.statusCode, 403, csrf.body);
      noCookieClearing(csrf);
      const wrongPurpose = await app.inject({
        method: 'POST',
        url: '/api/auth/refresh',
        headers: { ...writeHeaders, cookie: accessCookie },
        payload: { rotationId },
      });
      assert.equal(wrongPurpose.statusCode, 401, wrongPurpose.body);
      assert.equal(wrongPurpose.json().code, 'REFRESH_TOKEN_INVALID');
      noCookieClearing(wrongPurpose);
      const switched = await app.inject({
        method: 'POST',
        url: '/api/auth/refresh',
        headers: {
          ...writeHeaders,
          cookie: refreshCookie,
          'x-expected-session': '900000000000000001',
        },
        payload: { rotationId },
      });
      assert.equal(switched.statusCode, 409, switched.body);
      assert.equal(switched.json().code, 'SESSION_CHANGED');
      noCookieClearing(switched);
      const renew = (cookie: string, id = rotationId) =>
        app.inject({
          method: 'POST',
          url: '/api/auth/refresh',
          headers: { ...writeHeaders, cookie, 'x-expected-session': snapshot.session.id },
          payload: { rotationId: id },
        });
      const renewed = await renew(refreshCookie);
      assert.equal(renewed.statusCode, 200, renewed.body);
      const next = renewed.json<SessionSnapshot>();
      assert.equal(next.session.id, snapshot.session.id);
      assert.equal(next.session.tokenRevision, snapshot.session.tokenRevision + 1);
      const nextCookie = cookieHeader(renewed.headers['set-cookie']);
      assert.notEqual(nextCookie, authenticated.cookie);
      for (const replayCookie of [refreshCookie, cookiePart(nextCookie, 'hm_refresh')]) {
        const replay = await renew(replayCookie);
        assert.equal(replay.statusCode, 200, replay.body);
        assert.equal(cookieHeader(replay.headers['set-cookie']), nextCookie);
        assert.equal(
          replay.json<SessionSnapshot>().session.tokenRevision,
          next.session.tokenRevision,
        );
      }
      const stale = await renew(refreshCookie, randomUUID());
      assert.equal(stale.statusCode, 409, stale.body);
      assert.equal(stale.json().code, 'REFRESH_STALE');
      noCookieClearing(stale);
      const oldMe = await app.inject({
        url: '/api/auth/me',
        headers: { cookie: authenticated.cookie },
      });
      assert.equal(oldMe.statusCode, 401, oldMe.body);
      noCookieClearing(oldMe);
      const wrongTerminal = await app.inject({
        url: '/api/auth/me',
        headers: { cookie: nextCookie, 'x-expected-session': '900000000000000001' },
      });
      assert.equal(wrongTerminal.statusCode, 409, wrongTerminal.body);
      noCookieClearing(wrongTerminal);
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: nextCookie } })).statusCode,
        200,
      );
    });

    it('HTTP managed terminals require separate resources and target scope, revoke one or all, and audit operation IDs', async () => {
      const targetRole = await makeRole('terminal-target', []);
      const target = await makeAccount('terminal-target-user', [targetRole.id]);
      const first = await login(target.username);
      const second = await login(target.username);
      const managerRole = await makeRole('terminal-manager', ['accounts']);
      await makeAccount('terminal-manager-user', [managerRole.id]);
      const manager = await login('terminal-manager-user');
      const readerRole = await makeRole('terminal-reader', []);
      const { resourceSelectionDependencies } = await import('@halfacre/contracts');
      const readAction = catalog.find((resource) => resource.actionKey === 'accounts.sessions')!;
      const grants = await app.inject({
        method: 'PUT',
        url: `/api/roles/${readerRole.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: {
          resourceIds: resourceSelectionDependencies(catalog, [readAction.id]).requiredIds,
        },
      });
      assert.equal(grants.statusCode, 200, grants.body);
      await makeAccount('terminal-reader-user', [readerRole.id]);
      const reader = await login('terminal-reader-user');
      const url = `/api/accounts/${target.id}/sessions`;
      const listed = await app.inject({ url, headers: { cookie: reader.cookie } });
      assert.equal(listed.statusCode, 200, listed.body);
      assert.deepEqual(
        listed
          .json<{ id: string }[]>()
          .map((row) => row.id)
          .sort(),
        [first.snapshot.session.id, second.snapshot.session.id].sort(),
      );
      for (const request of [
        { method: 'DELETE' as const, url: `${url}/${first.snapshot.session.id}` },
        { method: 'POST' as const, url: `/api/accounts/${target.id}/logout-all` },
      ])
        assert.equal(
          (await app.inject({ ...request, headers: { ...writeHeaders, cookie: reader.cookie } }))
            .statusCode,
          403,
        );
      const adminSession = (
        await app.inject({ url: '/api/auth/me', headers: { cookie: adminCookie } })
      ).json<SessionSnapshot>();
      for (const request of [
        { method: 'GET' as const, url: `/api/accounts/${adminAccount.id}/sessions` },
        {
          method: 'DELETE' as const,
          url: `/api/accounts/${adminAccount.id}/sessions/${adminSession.session.id}`,
        },
        { method: 'POST' as const, url: `/api/accounts/${adminAccount.id}/logout-all` },
      ])
        assert.equal(
          (await app.inject({ ...request, headers: { ...writeHeaders, cookie: manager.cookie } }))
            .statusCode,
          403,
        );
      const commandsBeforeForeign = (
        await pool.query('SELECT count(*)::int AS count FROM identity_outbox')
      ).rows[0]!.count;
      const foreignSession = await app.inject({
        method: 'DELETE',
        url: `${url}/${adminSession.session.id}`,
        headers: { ...writeHeaders, cookie: manager.cookie },
      });
      assert.equal(foreignSession.statusCode, 404, foreignSession.body);
      assert.equal(
        (await pool.query('SELECT count(*)::int AS count FROM identity_outbox')).rows[0]!.count,
        commandsBeforeForeign,
      );
      const single = await app.inject({
        method: 'DELETE',
        url: `${url}/${first.snapshot.session.id}`,
        headers: { ...writeHeaders, cookie: manager.cookie },
      });
      assert.equal(single.statusCode, 200, single.body);
      assert.deepEqual(single.json(), { ok: true });
      assert.equal(single.headers['x-identity-sync'], 'applied');
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: first.cookie } })).statusCode,
        401,
      );
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: second.cookie } })).statusCode,
        200,
      );
      const all = await app.inject({
        method: 'POST',
        url: `/api/accounts/${target.id}/logout-all`,
        headers: { ...writeHeaders, cookie: manager.cookie },
      });
      assert.equal(all.statusCode, 200, all.body);
      assert.deepEqual(all.json(), { ok: true });
      assert.equal(all.headers['x-identity-sync'], 'applied');
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: second.cookie } })).statusCode,
        401,
      );
      const events = (
        await pool.query<{ changes: { operationId: string; scope: string; sessionId?: string } }>(
          "SELECT changes FROM audit_events WHERE action='account.sessions_revocation_requested' AND target_id=$1 ORDER BY id",
          [target.id],
        )
      ).rows;
      assert.equal(events.length, 2);
      assert.deepEqual(
        events.map((event) => event.changes.scope),
        ['terminal', 'all'],
      );
      assert.equal(events[0]!.changes.sessionId, first.snapshot.session.id);
      for (const event of events) assert.match(event.changes.operationId, /^[1-9]\d*$/);
      assert.notEqual(events[0]!.changes.operationId, events[1]!.changes.operationId);
    });

    it('HTTP terminal revocation keeps committed pending commands retryable and rolls back commands when audit fails', async () => {
      const target = await makeAccount('pending-terminal-user');
      const terminal = await login(target.username);
      const { IdentityProjection } = await import('../src/modules/identity/projection/index.js');
      const original = IdentityProjection.prototype.publishPending;
      let captured: InstanceType<typeof IdentityProjection> | undefined;
      IdentityProjection.prototype.publishPending = async function () {
        captured = this;
        throw new Error('SIMULATED_REDIS_PUBLISH_FAILURE');
      };
      try {
        const response = await app.inject({
          method: 'POST',
          url: `/api/accounts/${target.id}/logout-all`,
          headers: { ...writeHeaders, cookie: adminCookie },
        });
        assert.equal(response.statusCode, 202, response.body);
        const result = response.json<{ operationId: string; status: string }>();
        assert.equal(result.status, 'pending');
        assert.match(result.operationId, /^[1-9]\d*$/);
        assert.equal(response.headers['x-identity-sync'], 'pending');
        const revision = String(response.headers['x-identity-revision']);
        const rows = await pool.query<{
          published_at: Date | null;
          payload: { revocations: { accountId: string }[] };
        }>('SELECT published_at,payload FROM identity_outbox WHERE revision=$1', [revision]);
        assert.equal(rows.rowCount, 1);
        assert.equal(rows.rows[0]!.published_at, null);
        assert.deepEqual(rows.rows[0]!.payload.revocations, [{ accountId: target.id }]);
        const events = await pool.query<{ changes: { operationId: string } }>(
          "SELECT changes FROM audit_events WHERE action='account.sessions_revocation_requested' AND target_id=$1",
          [target.id],
        );
        assert.equal(events.rowCount, 1);
        assert.equal(events.rows[0]!.changes.operationId, result.operationId);
        assert.equal(
          (await app.inject({ url: '/api/auth/me', headers: { cookie: terminal.cookie } }))
            .statusCode,
          200,
        );
      } finally {
        IdentityProjection.prototype.publishPending = original;
      }
      assert.ok(captured);
      await original.call(captured);
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: terminal.cookie } }))
          .statusCode,
        401,
      );
      const next = await login(target.username);
      await original.call(captured);
      assert.equal(
        (await app.inject({ url: '/api/auth/me', headers: { cookie: next.cookie } })).statusCode,
        200,
      );
      const before = (
        await pool.query('SELECT id,revision,payload,published_at FROM identity_outbox ORDER BY id')
      ).rows;
      const version = (await pool.query('SELECT revision FROM identity_projection_state')).rows;
      await pool.query(
        "ALTER TABLE audit_events ADD CONSTRAINT test_session_audit_failure CHECK (action <> 'account.sessions_revocation_requested') NOT VALID",
      );
      try {
        const failed = await app.inject({
          method: 'DELETE',
          url: `/api/accounts/${target.id}/sessions/${next.snapshot.session.id}`,
          headers: { ...writeHeaders, cookie: adminCookie },
        });
        assert.equal(failed.statusCode, 500, failed.body);
        assert.deepEqual(
          (
            await pool.query(
              'SELECT id,revision,payload,published_at FROM identity_outbox ORDER BY id',
            )
          ).rows,
          before,
        );
        assert.deepEqual(
          (await pool.query('SELECT revision FROM identity_projection_state')).rows,
          version,
        );
        assert.equal(
          (
            await pool.query(
              "SELECT id FROM audit_events WHERE action='account.sessions_revocation_requested' AND target_id=$1",
              [target.id],
            )
          ).rowCount,
          1,
        );
        assert.equal(
          (await app.inject({ url: '/api/auth/me', headers: { cookie: next.cookie } })).statusCode,
          200,
        );
      } finally {
        await pool.query('ALTER TABLE audit_events DROP CONSTRAINT test_session_audit_failure');
      }
    });

    it('HTTP expected terminals stay optional and reject stale reads and writes before business execution', async () => {
      const recovered = await app.inject({ url: '/api/auth/me', headers: { cookie: adminCookie } });
      assert.equal(recovered.statusCode, 200, recovered.body);
      const sid = recovered.json<SessionSnapshot>().session.id;
      for (const expected of [undefined, sid, '1']) {
        const headers = {
          cookie: adminCookie,
          ...(expected ? { 'x-expected-session': expected } : {}),
        };
        const response = await app.inject({ url: '/api/auth/me', headers });
        assert.equal(response.statusCode, expected === '1' ? 409 : 200, response.body);
        if (expected === '1') assert.equal(response.json<ApiError>().code, 'SESSION_CHANGED');
        assert.equal(response.headers['x-identity-revision'], undefined);
        assert.equal(response.headers['x-identity-sync'], undefined);
      }
      const staleWrite = await app.inject({
        method: 'POST',
        url: '/api/classes',
        headers: { ...writeHeaders, cookie: adminCookie, 'x-expected-session': '1' },
        payload: { name: 'must-not-create-stale-terminal' },
      });
      assert.equal(staleWrite.statusCode, 409, staleWrite.body);
      assert.equal(staleWrite.json<ApiError>().code, 'SESSION_CHANGED');
      assert.equal(
        (await pool.query("SELECT id FROM classes WHERE name='must-not-create-stale-terminal'"))
          .rowCount,
        0,
      );
      const classroom = await app.inject({
        method: 'POST',
        url: '/api/classes',
        headers: { ...writeHeaders, cookie: adminCookie, 'x-expected-session': sid },
        payload: { name: 'current-terminal' },
      });
      assert.equal(classroom.statusCode, 201, classroom.body);
      assert.equal(classroom.headers['x-identity-revision'], undefined);
      assert.equal(classroom.headers['x-identity-sync'], undefined);
      const role = await app.inject({
        method: 'POST',
        url: '/api/roles',
        headers: { ...writeHeaders, cookie: adminCookie, 'x-expected-session': sid },
        payload: { code: 'protocol-role', name: 'Protocol role', description: '' },
      });
      assert.equal(role.statusCode, 201, role.body);
      assert.equal(role.headers['x-identity-sync'], 'applied');
      assert.match(String(role.headers['x-identity-revision']), /^[0-9]+$/);
    });

    it('HTTP management scope uses current PostgreSQL grants while Redis still projects a demoted administrator', async () => {
      const formerAdmin = await makeAccount('stale-admin-user', [adminRole.id]);
      const terminal = await login(formerAdmin.username);
      assert.equal(terminal.user.isAdmin, true);
      const { IdentityProjection } = await import('../src/modules/identity/projection/index.js');
      const publish = IdentityProjection.prototype.publishPending;
      let projection: InstanceType<typeof IdentityProjection> | undefined;
      IdentityProjection.prototype.publishPending = async function () {
        projection = this;
        throw new Error('SIMULATED_PROJECTION_DELAY');
      };
      try {
        const demoted = await app.inject({
          method: 'PUT',
          url: `/api/accounts/${formerAdmin.id}/roles`,
          headers: { ...writeHeaders, cookie: adminCookie },
          payload: { roleIds: [teacherRole.id] },
        });
        assert.equal(demoted.statusCode, 200, demoted.body);
        assert.equal(demoted.headers['x-identity-sync'], 'pending');
        assert.match(String(demoted.headers['x-identity-revision']), /^[0-9]+$/);
        assert.deepEqual(demoted.json<Account>().roleIds, [teacherRole.id]);
        const oldSnapshot = await app.inject({
          url: '/api/auth/me',
          headers: { cookie: terminal.cookie },
        });
        assert.equal(oldSnapshot.statusCode, 200, oldSnapshot.body);
        assert.equal(oldSnapshot.json<SessionSnapshot>().user.isAdmin, true);
        const deniedRead = await app.inject({
          url: `/api/accounts/${adminAccount.id}/sessions`,
          headers: { cookie: terminal.cookie },
        });
        assert.equal(deniedRead.statusCode, 403, deniedRead.body);
        const deniedWrite = await app.inject({
          method: 'PATCH',
          url: `/api/accounts/${adminAccount.id}`,
          headers: { ...writeHeaders, cookie: terminal.cookie },
          payload: { displayName: 'must-not-change-admin' },
        });
        assert.equal(deniedWrite.statusCode, 403, deniedWrite.body);
        assert.equal(
          (
            await pool.query<{ display_name: string }>(
              'SELECT display_name FROM accounts WHERE id=$1',
              [adminAccount.id],
            )
          ).rows[0]!.display_name,
          adminAccount.displayName,
        );
        const listedAccounts = await app.inject({
          url: '/api/accounts',
          headers: { cookie: terminal.cookie },
        });
        assert.equal(listedAccounts.statusCode, 200, listedAccounts.body);
        const accounts = listedAccounts.json<Account[]>();
        assert.equal(accounts.find((account) => account.id === adminAccount.id)!.manageable, false);
        assert.equal(accounts.find((account) => account.id === formerAdmin.id)!.manageable, true);
        const listedResources = await app.inject({
          url: '/api/resources',
          headers: { cookie: terminal.cookie },
        });
        assert.equal(listedResources.statusCode, 200, listedResources.body);
        const nodes = flattenResources(
          listedResources.json<import('@halfacre/contracts').ResourceNode[]>(),
        );
        const accountMenu = nodes.find((resource) => resource.pageKey === 'accounts')!;
        assert.equal(accountMenu.manageable, false);
        assert.equal(accountMenu.grantable, false);
        const classMenu = nodes.find((resource) => resource.pageKey === 'classes')!;
        assert.equal(classMenu.manageable, true);
        assert.equal(classMenu.grantable, true);
        const listedRoles = await app.inject({
          url: '/api/roles',
          headers: { cookie: terminal.cookie },
        });
        assert.equal(listedRoles.statusCode, 200, listedRoles.body);
        const currentAdmin = listedRoles.json<Role[]>().find((role) => role.id === adminRole.id)!;
        assert.equal(currentAdmin.manageable, false);
        assert.equal(currentAdmin.assignable, false);
      } finally {
        IdentityProjection.prototype.publishPending = publish;
      }
      assert.ok(projection);
      await publish.call(projection);
      const current = await app.inject({
        url: '/api/auth/me',
        headers: { cookie: terminal.cookie },
      });
      assert.equal(current.statusCode, 200, current.body);
      assert.equal(current.json<SessionSnapshot>().user.isAdmin, false);
      assert.equal(
        (await app.inject({ url: '/api/resources', headers: { cookie: terminal.cookie } }))
          .statusCode,
        403,
      );
    });

    it('protects builtin and in-use roles', async () => {
      const adminSession = await login('admin');
      adminCookie = adminSession.cookie;
      catalog = flattenResources(
        (await app.inject({ url: '/api/resources', headers: { cookie: adminCookie } })).json<
          import('@halfacre/contracts').ResourceNode[]
        >(),
      ).map((resource) => resourceSchema.parse(resource));
      const builtin = await app.inject({
        method: 'DELETE',
        url: `/api/roles/${teacherRole.id}`,
        headers: { ...writeHeaders, cookie: adminCookie },
      });
      assert.equal(builtin.statusCode, 403);
      const renameBuiltin = await app.inject({
        method: 'PATCH',
        url: `/api/roles/${teacherRole.id}`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { name: 'changed', description: '' },
      });
      assert.equal(renameBuiltin.statusCode, 403);
      const role = await makeRole('assigned');
      await makeAccount('assigned-teacher', [role.id]);
      const inUse = await app.inject({
        method: 'DELETE',
        url: `/api/roles/${role.id}`,
        headers: { ...writeHeaders, cookie: adminCookie },
      });
      assert.equal(inUse.statusCode, 409);
      const unused = await makeRole('unused');
      assert.equal(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/roles/${unused.id}`,
            headers: { ...writeHeaders, cookie: adminCookie },
          })
        ).statusCode,
        200,
      );
    });

    it('keeps initialization idempotent without overwriting credentials or memberships', async () => {
      assert.equal(await seedDatabase(databaseUrl!, 'admin', 'Ignored-password-2026!'), 'existing');
      await login('admin');
      const rolesResponse = await app.inject({
        url: '/api/roles',
        headers: { cookie: adminCookie },
      });
      assert.equal(rolesResponse.json<Role[]>().length, 2);
    });

    it('isolates every class and student operation by account, including administrators', async () => {
      await makeAccount('class-owner');
      await makeAccount('class-other');
      const owner = (await login('class-owner')).cookie;
      const other = (await login('class-other')).cookie;
      const target = await makeClass(owner);
      const otherClass = await makeClass(other);
      const adminClass = await makeClass(adminCookie);
      const student = await makeStudent(owner, target.id);
      for (const [cookie, expectedId] of [
        [owner, target.id],
        [other, otherClass.id],
        [adminCookie, adminClass.id],
      ] as const) {
        for (const query of ['', '?search=三年级']) {
          const response = await app.inject({ url: `/api/classes${query}`, headers: { cookie } });
          assert.equal(response.statusCode, 200);
          assert.deepEqual(
            response.json<Classroom[]>().map((item) => item.id),
            [expectedId],
          );
          assert.equal(response.json<Classroom[]>()[0]!.studentCount, cookie === owner ? 1 : 0);
        }
      }
      const url = `/api/classes/${target.id}`;
      const attempts = [
        { method: 'GET', url },
        { method: 'PATCH', url, payload: { name: '被篡改' } },
        { method: 'DELETE', url },
        { method: 'GET', url: `${url}/students` },
        { method: 'POST', url: `${url}/students`, payload: { name: '非法添加' } },
        { method: 'GET', url: `${url}/students/${student.id}` },
        { method: 'PATCH', url: `${url}/students/${student.id}`, payload: { name: '被篡改' } },
        { method: 'DELETE', url: `${url}/students/${student.id}` },
      ] as const;
      for (const attempt of attempts) {
        for (const cookie of [other, adminCookie]) {
          const response = await app.inject({ ...attempt, headers: { ...writeHeaders, cookie } });
          assert.equal(
            response.statusCode,
            404,
            `${attempt.method} ${attempt.url}: ${response.body}`,
          );
          assert.equal(response.json<{ code: string }>().code, 'NOT_FOUND');
        }
        const anonymous = await app.inject({ ...attempt, headers: writeHeaders });
        assert.equal(anonymous.statusCode, 401);
      }
      const wrongParent = await makeClass(owner, '同账户的另一个班');
      for (const method of ['GET', 'PATCH', 'DELETE'] as const) {
        const response = await app.inject({
          method,
          url: `/api/classes/${wrongParent.id}/students/${student.id}`,
          headers: { ...writeHeaders, cookie: owner },
          ...(method === 'PATCH' ? { payload: { name: '非法移动' } } : {}),
        });
        assert.equal(response.statusCode, 404, response.body);
      }
      const intact = await app.inject({
        url: `${url}/students/${student.id}`,
        headers: { cookie: owner },
      });
      assert.deepEqual(intact.json<Student>(), student);
      const unchanged = await app.inject({ url, headers: { cookie: owner } });
      assert.equal(unchanged.json<Classroom>().name, target.name);
      assert.equal(unchanged.json<Classroom>().studentCount, 1);
      assert.equal((await app.inject({ url: '/api/classes' })).statusCode, 401);
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/classes',
            headers: writeHeaders,
            payload: { name: '未登录' },
          })
        ).statusCode,
        401,
      );
    });

    it('supports class/student CRUD, optional fields, literal search, counts and transactional deletion', async () => {
      const cookie = adminCookie;
      const headers = { ...writeHeaders, cookie };
      const classroom = await makeClass(cookie, '  Class 100%_!\\  ');
      assert.equal(classroom.name, 'Class 100%_!\\');
      const unaffected = await makeClass(cookie, 'Other class');
      const blank = await makeStudent(cookie, classroom.id, { name: '  小明  ' });
      assert.equal(blank.name, '小明');
      assert.equal(blank.studentNumber, '');
      assert.equal(blank.notes, '');
      const full = await makeStudent(cookie, classroom.id, {
        name: '小红',
        studentNumber: '  001  ',
        notes: 'Math 100%_!\\',
      });
      assert.equal(full.studentNumber, '001');
      const survivor = await makeStudent(cookie, unaffected.id, { name: '其他班学生' });
      for (const literal of ['%', '_', '!', '\\']) {
        const query = new URLSearchParams({ search: literal });
        const foundClass = await app.inject({ url: `/api/classes?${query}`, headers });
        assert.deepEqual(
          foundClass.json<Classroom[]>().map((item) => item.id),
          [classroom.id],
        );
        const foundStudent = await app.inject({
          url: `/api/classes/${classroom.id}/students?${query}`,
          headers,
        });
        assert.deepEqual(
          foundStudent.json<Student[]>().map((item) => item.id),
          [full.id],
        );
      }
      for (const search of ['001', '小红', 'mAtH']) {
        const response = await app.inject({
          url: `/api/classes/${classroom.id}/students?${new URLSearchParams({ search })}`,
          headers,
        });
        assert.deepEqual(
          response.json<Student[]>().map((item) => item.id),
          [full.id],
        );
      }
      const updated = await app.inject({
        method: 'PATCH',
        url: `/api/classes/${classroom.id}/students/${full.id}`,
        headers,
        payload: { name: '新姓名', studentNumber: '', notes: '' },
      });
      assert.equal(updated.statusCode, 200, updated.body);
      assert.equal(updated.json<Student>().studentNumber, '');
      assert.equal(updated.json<Student>().notes, '');
      assert.equal(updated.json<Student>().name, '新姓名');
      const renamed = await app.inject({
        method: 'PATCH',
        url: `/api/classes/${classroom.id}`,
        headers,
        payload: { name: '新班名' },
      });
      assert.equal(renamed.statusCode, 200, renamed.body);
      assert.equal(renamed.json<Classroom>().name, '新班名');
      assert.equal(renamed.json<Classroom>().studentCount, 2);
      const removed = await app.inject({
        method: 'DELETE',
        url: `/api/classes/${classroom.id}/students/${blank.id}`,
        headers,
      });
      assert.equal(removed.statusCode, 200, removed.body);
      const remaining = await app.inject({ url: `/api/classes/${classroom.id}`, headers });
      assert.equal(remaining.json<Classroom>().studentCount, 1);
      const deleted = await app.inject({
        method: 'DELETE',
        url: `/api/classes/${classroom.id}`,
        headers,
      });
      assert.equal(deleted.statusCode, 200, deleted.body);
      assert.equal(
        (await app.inject({ url: `/api/classes/${classroom.id}`, headers })).statusCode,
        404,
      );
      const stored = await pool.query<{ id: string }>('SELECT id FROM students ORDER BY id');
      assert.deepEqual(
        stored.rows.map((row) => row.id),
        [survivor.id],
      );
    });

    it('rejects invalid names, oversized fields, forged ownership and malformed class/student queries', async () => {
      const headers = { ...writeHeaders, cookie: adminCookie };
      const classroom = await makeClass(adminCookie);
      const student = await makeStudent(adminCookie, classroom.id);
      for (const payload of [
        {},
        { name: '' },
        { name: ' \n ' },
        { name: 'x'.repeat(61) },
        { name: '\0' },
        { name: '班级', ownerId: adminAccount.id },
      ]) {
        for (const method of ['POST', 'PATCH'] as const) {
          const response = await app.inject({
            method,
            url: method === 'POST' ? '/api/classes' : `/api/classes/${classroom.id}`,
            headers,
            payload,
          });
          assert.equal(response.statusCode, 400, response.body);
        }
      }
      for (const payload of [
        {},
        { name: '' },
        { name: '  ' },
        { name: 'x'.repeat(61) },
        { name: '小明', studentNumber: 'x'.repeat(41) },
        { name: '小明', notes: 'x'.repeat(501) },
        { name: '小明', notes: '\0' },
        { name: '小明', classId: classroom.id },
        { name: '小明', ownerId: adminAccount.id },
      ]) {
        for (const method of ['POST', 'PATCH'] as const) {
          const response = await app.inject({
            method,
            url: `/api/classes/${classroom.id}/students${method === 'PATCH' ? `/${student.id}` : ''}`,
            headers,
            payload,
          });
          assert.equal(response.statusCode, 400, response.body);
        }
      }
      for (const path of ['/api/classes', `/api/classes/${classroom.id}/students`]) {
        for (const query of [
          'ownerId=other',
          'search=a&search=b',
          'search=%00',
          `search=${'x'.repeat(201)}`,
        ]) {
          assert.equal((await app.inject({ url: `${path}?${query}`, headers })).statusCode, 400);
        }
      }
      for (const url of [
        '/api/classes/not-a-uuid',
        `/api/classes/${classroom.id}/students/not-a-uuid`,
      ]) {
        assert.equal((await app.inject({ url, headers })).statusCode, 400);
      }
    });

    it('applies class menu grants/revocations immediately and preserves revocations when reseeding', async () => {
      await makeAccount('class-teacher');
      const cookie = (await login('class-teacher')).cookie;
      const classroom = await makeClass(cookie);
      const student = await makeStudent(cookie, classroom.id);
      const revoked = await app.inject({
        method: 'PUT',
        url: `/api/roles/${teacherRole.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: grantsForPages(['workspace']) },
      });
      assert.equal(revoked.statusCode, 200);
      await seedDatabase(databaseUrl!, 'admin', password);
      for (const url of [
        '/api/classes',
        `/api/classes/${classroom.id}`,
        `/api/classes/${classroom.id}/students`,
        `/api/classes/${classroom.id}/students/${student.id}`,
      ]) {
        assert.equal((await app.inject({ url, headers: { cookie } })).statusCode, 403);
      }
      for (const url of ['/api/classes', `/api/classes/${classroom.id}/students`]) {
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url,
              headers: { ...writeHeaders, cookie },
              payload: { name: '未授权' },
            })
          ).statusCode,
          403,
        );
      }
      for (const url of [
        `/api/classes/${classroom.id}`,
        `/api/classes/${classroom.id}/students/${student.id}`,
      ]) {
        for (const method of ['PATCH', 'DELETE'] as const) {
          assert.equal(
            (
              await app.inject({
                method,
                url,
                headers: { ...writeHeaders, cookie },
                ...(method === 'PATCH' ? { payload: { name: '未授权' } } : {}),
              })
            ).statusCode,
            403,
          );
        }
      }
      const granted = await app.inject({
        method: 'PUT',
        url: `/api/roles/${teacherRole.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: grantsForPages(['workspace', 'classes']) },
      });
      assert.equal(granted.statusCode, 200);
      const visible = await app.inject({ url: '/api/classes', headers: { cookie } });
      assert.deepEqual(
        visible.json<Classroom[]>().map((item) => item.id),
        [classroom.id],
      );
    });

    it('imports students atomically, appends namesakes and keeps the supplied row order', async () => {
      const classroom = await makeClass(adminCookie);
      const headers = { ...writeHeaders, cookie: adminCookie };
      await makeStudent(adminCookie, classroom.id, { name: '原有学生' });
      const url = `/api/classes/${classroom.id}/students`;
      const invalid = await app.inject({
        method: 'POST',
        url: `${url}/import`,
        headers,
        payload: {
          students: [{ name: '不得部分写入' }, { name: ' ' }],
        },
      });
      assert.equal(invalid.statusCode, 400);
      assert.equal(
        invalid.json<{ issues: { path: (string | number)[] }[] }>().issues[0]?.path[1],
        1,
      );
      const before = await app.inject({ url, headers });
      assert.deepEqual(
        before.json<Student[]>().map((student) => student.name),
        ['原有学生'],
      );
      const imported = await app.inject({
        method: 'POST',
        url: `${url}/import`,
        headers,
        payload: {
          students: [
            { name: ' 张三 ' },
            { name: '李四', studentNumber: '001', notes: '阅读\n小组' },
            { name: '张三', studentNumber: '001' },
          ],
        },
      });
      assert.equal(imported.statusCode, 201, imported.body);
      assert.deepEqual(imported.json(), { importedCount: 3 });
      const after = await app.inject({ url, headers });
      const roster = after.json<Student[]>();
      assert.deepEqual(
        roster.map((student) => student.name),
        ['原有学生', '张三', '李四', '张三'],
      );
      assert.equal(roster[1]!.studentNumber, '');
      assert.equal(roster[1]!.notes, '');
      assert.equal(roster[2]!.studentNumber, '001');
      assert.equal(roster[2]!.notes, '阅读\n小组');
      assert.ok(!after.body.includes('sortOrder'));
      const detail = await app.inject({ url: `/api/classes/${classroom.id}`, headers });
      assert.equal(detail.json<Classroom>().studentCount, 4);
    });

    it('checks import ownership, permission and session without allowing forged targets', async () => {
      await makeAccount('import-owner');
      await makeAccount('import-other');
      await makeAccount('import-denied', []);
      const owner = (await login('import-owner')).cookie;
      const other = (await login('import-other')).cookie;
      const denied = (await login('import-denied')).cookie;
      const classroom = await makeClass(owner);
      const url = `/api/classes/${classroom.id}/students/import`;
      const payload = { students: [{ name: '张三' }] };
      for (const [cookie, expected] of [
        [adminCookie, 404],
        [other, 404],
        [denied, 403],
        ['', 401],
      ] as const) {
        const response = await app.inject({
          method: 'POST',
          url,
          headers: { ...writeHeaders, cookie },
          payload,
        });
        assert.equal(response.statusCode, expected, response.body);
      }
      const headers = { ...writeHeaders, cookie: owner };
      for (const forged of [
        { ...payload, ownerId: adminAccount.id },
        { students: [{ name: '张三', classId: classroom.id }] },
        { students: [{ name: '张三', ownerId: adminAccount.id }] },
      ])
        assert.equal(
          (await app.inject({ method: 'POST', url, headers, payload: forged })).statusCode,
          400,
        );
      assert.equal(
        (await app.inject({ method: 'POST', url, headers: { cookie: owner }, payload })).statusCode,
        403,
      );
      const roster = await app.inject({ url: `/api/classes/${classroom.id}/students`, headers });
      assert.deepEqual(roster.json(), []);
    });

    it('accepts bounded large imports and rejects empty or excessive batches', async () => {
      const classroom = await makeClass(adminCookie);
      const headers = { ...writeHeaders, cookie: adminCookie };
      const url = `/api/classes/${classroom.id}/students/import`;
      for (const students of [[], Array.from({ length: 1001 }, () => ({ name: '张三' }))]) {
        const response = await app.inject({ method: 'POST', url, headers, payload: { students } });
        assert.equal(response.statusCode, 400, response.body);
      }
      const students = Array.from({ length: 1000 }, (_, index) => ({
        name: `学生${index}`,
        studentNumber: String(index).padStart(4, '0'),
        notes: '备注'.repeat(250),
      }));
      const response = await app.inject({ method: 'POST', url, headers, payload: { students } });
      assert.equal(response.statusCode, 201, response.body);
      assert.deepEqual(response.json(), { importedCount: 1000 });
      const roster = await app.inject({ url: `/api/classes/${classroom.id}/students`, headers });
      assert.deepEqual(
        roster.json<Student[]>().map((student) => student.name),
        students.map((student) => student.name),
      );
      const requestId = randomUUID();
      const attendance = await startAttendance(adminCookie, classroom.id, requestId);
      assert.equal(attendance.entries.length, 1000);
      assert.deepEqual(
        attendance.entries.map((entry) => entry.name),
        students.map((student) => student.name),
      );
      assert.equal((await startAttendance(adminCookie, classroom.id, requestId)).id, attendance.id);
      const tooLarge = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { students: [{ name: '张三', notes: 'a'.repeat(2 * 1024 * 1024) }] },
      });
      assert.equal(tooLarge.statusCode, 413);
    });

    it('checks whole-import capacity under the write lock and serializes competing additions', async () => {
      const classroom = await makeClass(adminCookie);
      const headers = { ...writeHeaders, cookie: adminCookie };
      const url = `/api/classes/${classroom.id}/students`;
      const batch = (length: number) =>
        Array.from({ length }, (_, index) => ({ name: `学生${index}` }));
      const imported = await app.inject({
        method: 'POST',
        url: `${url}/import`,
        headers,
        payload: { students: batch(600) },
      });
      assert.equal(imported.statusCode, 201, imported.body);
      const overflow = await app.inject({
        method: 'POST',
        url: `${url}/import`,
        headers,
        payload: { students: batch(500) },
      });
      assert.equal(overflow.statusCode, 409, overflow.body);
      assert.equal(overflow.json<ApiError>().code, 'CLASS_STUDENT_LIMIT_EXCEEDED');
      assert.deepEqual(overflow.json<ApiError>().params, { max: 1000 });
      assert.equal((await app.inject({ url, headers })).json<Student[]>().length, 600);
      const filled = await app.inject({
        method: 'POST',
        url: `${url}/import`,
        headers,
        payload: { students: batch(399) },
      });
      assert.equal(filled.statusCode, 201, filled.body);
      const competing = await Promise.all([
        app.inject({ method: 'POST', url, headers, payload: { name: '单个新增' } }),
        app.inject({
          method: 'POST',
          url: `${url}/import`,
          headers,
          payload: { students: [{ name: '并发导入' }] },
        }),
      ]);
      assert.deepEqual(competing.map((response) => response.statusCode).sort(), [201, 409]);
      const full = (await app.inject({ url, headers })).json<Student[]>();
      assert.equal(full.length, 1000);
      const rejected = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { name: '超额新增' },
      });
      assert.equal(rejected.statusCode, 409, rejected.body);
      assert.equal(rejected.json<ApiError>().code, 'CLASS_STUDENT_LIMIT_EXCEEDED');
      const edited = await app.inject({
        method: 'PATCH',
        url: `${url}/${full[0]!.id}`,
        headers,
        payload: { name: '满员仍可编辑' },
      });
      assert.equal(edited.statusCode, 200, edited.body);
      const deleted = await app.inject({ method: 'DELETE', url: `${url}/${full[0]!.id}`, headers });
      assert.equal(deleted.statusCode, 200, deleted.body);
      assert.equal(
        (await app.inject({ method: 'POST', url, headers, payload: { name: '空位恢复' } }))
          .statusCode,
        201,
      );
      assert.equal((await app.inject({ url, headers })).json<Student[]>().length, 1000);

      const other = await makeClass(adminCookie, '并发批量导入');
      const otherUrl = `/api/classes/${other.id}/students`;
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: `${otherUrl}/import`,
            headers,
            payload: { students: batch(900) },
          })
        ).statusCode,
        201,
      );
      const imports = await Promise.all(
        [1, 2].map(() =>
          app.inject({
            method: 'POST',
            url: `${otherUrl}/import`,
            headers,
            payload: { students: batch(100) },
          }),
        ),
      );
      assert.deepEqual(imports.map((response) => response.statusCode).sort(), [201, 409]);
      assert.equal((await app.inject({ url: otherUrl, headers })).json<Student[]>().length, 1000);
    });

    it('preserves oversized legacy rosters and creates complete snapshots across the old bind limit', async () => {
      const classroom = await makeClass(adminCookie);
      const headers = { ...writeHeaders, cookie: adminCookie };
      const url = `/api/classes/${classroom.id}/students`;
      // A legacy-data fixture only; current HTTP creation must enforce the new capacity limit.
      await pool.query(
        "INSERT INTO students (id, class_id, name, student_number) SELECT 7000000+i, $1, '历史学生'||i, i::text FROM generate_series(1,10923) i ORDER BY i",
        [classroom.id],
      );
      const original = (await app.inject({ url, headers })).json<Student[]>();
      assert.equal(original.length, 10923);
      for (const [path, payload] of [
        [url, { name: '超限新增' }],
        [`${url}/import`, { students: [{ name: '超限导入' }] }],
      ] as const) {
        const rejected = await app.inject({ method: 'POST', url: path, headers, payload });
        assert.equal(rejected.statusCode, 409, rejected.body);
        assert.equal(rejected.json<ApiError>().code, 'CLASS_STUDENT_LIMIT_EXCEEDED');
      }
      const record = await startAttendance(adminCookie, classroom.id);
      assert.equal(record.entries.length, original.length);
      assert.deepEqual(
        record.entries.map((entry) => entry.studentId),
        original.map((student) => student.id),
      );
      assert.deepEqual(
        record.entries.map((entry) => entry.name),
        original.map((student) => student.name),
      );
      assert.equal((await app.inject({ url, headers })).json<Student[]>().length, 10923);
    });

    it('rolls back earlier student and snapshot batches when a later insert fails', async () => {
      const classroom = await makeClass(adminCookie);
      const db = drizzle(pool);
      const duplicate = (error: unknown) =>
        (error as { cause?: { code?: string } }).cause?.code === '23505';
      let index = 0;
      await assert.rejects(
        db.transaction((tx) =>
          insertStudents(
            tx,
            classroom.id,
            Array.from({ length: 501 }, () => ({ name: '回滚学生', studentNumber: '', notes: '' })),
            { next: async () => String(8000000 + (index++ % 500)) },
          ),
        ),
        duplicate,
      );
      assert.equal(
        (await pool.query('SELECT id FROM students WHERE class_id=$1', [classroom.id])).rowCount,
        0,
      );

      const sessionId = '8100000';
      const entries = Array.from({ length: 501 }, (_, position) => ({
        id: String(8200000 + (position % 500)),
        sessionId,
        studentId: null,
        name: '回滚快照',
        studentNumber: String(position),
        sortOrder: position,
      }));
      await assert.rejects(
        db.transaction((tx) =>
          insertSnapshot(
            tx,
            {
              id: sessionId,
              ownerId: adminAccount.id,
              classId: classroom.id,
              className: classroom.name,
            },
            entries,
          ),
        ),
        duplicate,
      );
      assert.equal(
        (await pool.query('SELECT id FROM attendance_sessions WHERE id=$1', [sessionId])).rowCount,
        0,
      );
      assert.equal(
        (await pool.query('SELECT id FROM attendance_entries WHERE session_id=$1', [sessionId]))
          .rowCount,
        0,
      );
    });

    it('keeps a repeatable all-snowflake baseline without database foreign keys', async () => {
      await migrateDatabase(databaseUrl!);
      const foreignKeys = await pool.query(
        "SELECT 1 FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace",
      );
      assert.equal(foreignKeys.rows.length, 0);
      const primaryKeys = await pool.query<{ data_type: string }>(
        "SELECT c.data_type FROM information_schema.table_constraints t JOIN information_schema.key_column_usage k USING(constraint_catalog,constraint_schema,constraint_name) JOIN information_schema.columns c ON c.table_schema=k.table_schema AND c.table_name=k.table_name AND c.column_name=k.column_name WHERE t.constraint_type='PRIMARY KEY' AND t.table_schema='public'",
      );
      assert.equal(primaryKeys.rows.length, 15);
      assert.ok(primaryKeys.rows.every((row) => row.data_type === 'bigint'));
    });

    it('reads only the authenticated account random roll-call roster without creating attendance records', async () => {
      await makeAccount('random-owner');
      await makeAccount('random-other');
      await makeAccount('random-denied', []);
      const owner = (await login('random-owner')).cookie;
      const other = (await login('random-other')).cookie;
      const denied = (await login('random-denied')).cookie;
      const classroom = await makeClass(owner);
      const emptyClass = await makeClass(owner, '尚无学生');
      const student = await makeStudent(owner, classroom.id, {
        name: '同名学生',
        studentNumber: '001',
        notes: '只供班级管理使用的备注',
      });
      const second = await makeStudent(owner, classroom.id, { name: '同名学生' });
      const classesPath = '/api/random-roll-call/classes';
      const rosterPath = `${classesPath}/${classroom.id}/students`;
      const headers = { cookie: owner };
      const choices = await app.inject({ url: classesPath, headers });
      assert.equal(choices.statusCode, 200, choices.body);
      assert.deepEqual(
        choices.json<Classroom[]>().map(({ id }) => id),
        [classroom.id, emptyClass.id],
      );
      const roster = await app.inject({ url: rosterPath, headers });
      assert.equal(roster.statusCode, 200, roster.body);
      assert.deepEqual(roster.json<RandomRollCallStudent[]>(), [
        { id: student.id, name: student.name, studentNumber: student.studentNumber },
        { id: second.id, name: second.name, studentNumber: second.studentNumber },
      ]);
      assert.equal(roster.headers['cache-control'], 'no-store');
      const emptyRoster = await app.inject({
        url: `${classesPath}/${emptyClass.id}/students`,
        headers,
      });
      assert.equal(emptyRoster.statusCode, 200, emptyRoster.body);
      assert.deepEqual(emptyRoster.json(), []);
      for (const cookie of [other, adminCookie]) {
        const classes = await app.inject({ url: classesPath, headers: { cookie } });
        assert.equal(classes.statusCode, 200, classes.body);
        assert.deepEqual(classes.json(), []);
        assert.equal((await app.inject({ url: rosterPath, headers: { cookie } })).statusCode, 404);
      }
      for (const url of [classesPath, rosterPath]) {
        assert.equal((await app.inject({ url })).statusCode, 401);
        assert.equal((await app.inject({ url, headers: { cookie: denied } })).statusCode, 403);
      }
      for (const url of [
        `${classesPath}/not-a-uuid/students`,
        `${classesPath}?ownerId=${adminAccount.id}`,
        `${rosterPath}?search=同名学生`,
        `${rosterPath}?ownerId=${adminAccount.id}`,
      ])
        assert.equal((await app.inject({ url, headers })).statusCode, 400);
      assert.equal((await pool.query('SELECT id FROM attendance_sessions')).rowCount, 0);
      assert.equal((await pool.query('SELECT id FROM attendance_entries')).rowCount, 0);
      assert.equal(
        (await pool.query('SELECT request_id FROM attendance_start_requests')).rowCount,
        0,
      );
    });

    it('supports random roll-call alone and preserves its revoked grants through seed and migration reruns', async () => {
      await makeAccount('random-teacher');
      const cookie = (await login('random-teacher')).cookie;
      const classroom = await makeClass(cookie);
      await makeStudent(cookie, classroom.id);
      async function grant(menuIds: string[]) {
        const response = await app.inject({
          method: 'PUT',
          url: `/api/roles/${teacherRole.id}/resources`,
          headers: { ...writeHeaders, cookie: adminCookie },
          payload: { resourceIds: grantsForPages(menuIds) },
        });
        assert.equal(response.statusCode, 200, response.body);
      }
      const headers = { cookie };
      const paths = [
        '/api/random-roll-call/classes',
        `/api/random-roll-call/classes/${classroom.id}/students`,
      ];
      await grant(['random-roll-call']);
      for (const url of paths) assert.equal((await app.inject({ url, headers })).statusCode, 200);
      const me = await app.inject({ url: '/api/auth/me', headers });
      assert.deepEqual(me.json<SessionSnapshot>().user.actionKeys, [
        'random-roll-call.draw',
        'random-roll-call.reset',
      ]);
      for (const url of ['/api/classes', '/api/attendance/classes', '/api/attendance'])
        assert.equal((await app.inject({ url, headers })).statusCode, 403);
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/classes',
            headers: { ...writeHeaders, cookie },
            payload: { name: '不能修改名册' },
          })
        ).statusCode,
        403,
      );
      await grant([]);
      await seedDatabase(databaseUrl!, 'admin', password);
      await migrateDatabase(databaseUrl!);
      for (const url of paths) assert.equal((await app.inject({ url, headers })).statusCode, 403);
      await grant(['random-roll-call']);
      for (const url of paths) assert.equal((await app.inject({ url, headers })).statusCode, 200);
    });

    it('persists attendance progress, completion, later reasons and corrections with server times', async () => {
      const classroom = await makeClass(adminCookie);
      await makeStudent(adminCookie, classroom.id, { name: '小明', studentNumber: '001' });
      await makeStudent(adminCookie, classroom.id, { name: '小红', studentNumber: '002' });
      const headers = { ...writeHeaders, cookie: adminCookie };
      // The timestamp is generated by PostgreSQL; compare within that clock domain.
      const before = (
        await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')
      ).rows[0]!.now.getTime();
      let record = await startAttendance(adminCookie, classroom.id);
      const after = (
        await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')
      ).rows[0]!.now.getTime();
      assert.ok(Date.parse(record.startedAt) >= before && Date.parse(record.startedAt) <= after);
      assert.equal(record.completedAt, null);
      assert.equal(record.totalCount, 2);
      assert.equal(record.pendingCount, 2);
      assert.deepEqual(
        record.entries.map((entry) => entry.name),
        ['小明', '小红'],
      );
      assert.ok(
        record.entries.every((entry) => entry.status === 'pending' && entry.absenceReason === ''),
      );
      const base = `/api/attendance/${record.id}`;
      const incomplete = await app.inject({ method: 'POST', url: `${base}/complete`, headers });
      assert.equal(incomplete.statusCode, 409);
      assert.equal(incomplete.json<{ code: string }>().code, 'ATTENDANCE_INCOMPLETE');
      const present = await app.inject({
        method: 'PATCH',
        url: `${base}/entries/${record.entries[0]!.id}`,
        headers,
        payload: { status: 'present' },
      });
      assert.equal(present.statusCode, 200, present.body);
      const restored = await app.inject({ url: base, headers });
      assert.equal(restored.json<AttendanceDetail>().presentCount, 1);
      assert.equal(restored.json<AttendanceDetail>().pendingCount, 1);
      assert.equal(restored.json<AttendanceDetail>().startedAt, record.startedAt);
      const absentEntry = record.entries[1]!.id;
      const absent = await app.inject({
        method: 'PATCH',
        url: `${base}/entries/${absentEntry}`,
        headers,
        payload: { status: 'absent' },
      });
      assert.equal(absent.statusCode, 200, absent.body);
      const completed = await app.inject({ method: 'POST', url: `${base}/complete`, headers });
      assert.equal(completed.statusCode, 200, completed.body);
      record = completed.json<AttendanceDetail>();
      assert.ok(
        record.completedAt && Date.parse(record.completedAt) >= Date.parse(record.startedAt),
      );
      assert.equal(record.pendingCount, 0);
      assert.equal(record.presentCount, 1);
      assert.equal(record.absentCount, 1);
      const repeated = await app.inject({
        method: 'POST',
        url: `${base}/complete`,
        headers,
        payload: {},
      });
      assert.equal(repeated.statusCode, 200, repeated.body);
      assert.equal(repeated.json<AttendanceDetail>().completedAt, record.completedAt);
      const reason = await app.inject({
        method: 'PATCH',
        url: `${base}/entries/${absentEntry}`,
        headers,
        payload: { absenceReason: '  病假，家长已说明  ' },
      });
      assert.equal(reason.statusCode, 200, reason.body);
      assert.equal(reason.json<AttendanceDetail>().entries[1]!.absenceReason, '病假，家长已说明');
      assert.equal(reason.json<AttendanceDetail>().completedAt, record.completedAt);
      const corrected = await app.inject({
        method: 'PATCH',
        url: `${base}/entries/${absentEntry}`,
        headers,
        payload: { status: 'present' },
      });
      assert.equal(corrected.statusCode, 200, corrected.body);
      assert.equal(corrected.json<AttendanceDetail>().entries[1]!.absenceReason, '');
      assert.equal(corrected.json<AttendanceDetail>().presentCount, 2);
      assert.equal(corrected.json<AttendanceDetail>().completedAt, record.completedAt);
      const history = await app.inject({
        url: `/api/attendance?classId=${classroom.id}&status=completed`,
        headers,
      });
      assert.deepEqual(
        history.json<AttendanceRecord[]>().map((item) => item.id),
        [record.id],
      );
      assert.equal(history.json<AttendanceRecord[]>()[0]!.absentCount, 0);
      assert.ok(!history.body.includes('entries'));
      const ongoing = await app.inject({ url: '/api/attendance?status=in_progress', headers });
      assert.deepEqual(ongoing.json(), []);
    });

    it('starts atomically, resumes active sessions and retains every request key across completion', async () => {
      const classroom = await makeClass(adminCookie);
      const headers = { ...writeHeaders, cookie: adminCookie };
      const empty = await app.inject({
        method: 'POST',
        url: '/api/attendance',
        headers,
        payload: { classId: classroom.id, requestId: randomUUID() },
      });
      assert.equal(empty.statusCode, 400);
      assert.equal(empty.json<{ code: string }>().code, 'EMPTY_CLASS');
      await makeStudent(adminCookie, classroom.id);
      const requestIds = [randomUUID(), randomUUID(), randomUUID()];
      const records = await Promise.all(
        requestIds.map((requestId) => startAttendance(adminCookie, classroom.id, requestId)),
      );
      const record = records[0]!;
      assert.ok(
        records.every((item) => item.id === record.id && item.startedAt === record.startedAt),
      );
      assert.equal((await pool.query('SELECT id FROM attendance_sessions')).rowCount, 1);
      assert.equal(
        (await pool.query('SELECT request_id FROM attendance_start_requests')).rowCount,
        3,
      );
      const marked = await app.inject({
        method: 'PATCH',
        url: `/api/attendance/${record.id}/entries/${record.entries[0]!.id}`,
        headers,
        payload: { status: 'present' },
      });
      assert.equal(marked.statusCode, 200);
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: `/api/attendance/${record.id}/complete`,
            headers,
          })
        ).statusCode,
        200,
      );
      for (const requestId of requestIds)
        assert.equal((await startAttendance(adminCookie, classroom.id, requestId)).id, record.id);
      const next = await startAttendance(adminCookie, classroom.id);
      assert.notEqual(next.id, record.id);
      const secondClass = await makeClass(adminCookie, '另一个班级');
      const conflict = await app.inject({
        method: 'POST',
        url: '/api/attendance',
        headers,
        payload: { classId: secondClass.id, requestId: requestIds[1] },
      });
      assert.equal(conflict.statusCode, 409);
      const listed = await app.inject({ url: '/api/attendance', headers });
      assert.deepEqual(
        listed.json<AttendanceRecord[]>().map((item) => item.id),
        [next.id, record.id],
      );
      const ongoing = await app.inject({
        url: `/api/attendance?classId=${classroom.id}&status=in_progress`,
        headers,
      });
      assert.deepEqual(
        ongoing.json<AttendanceRecord[]>().map((item) => item.id),
        [next.id],
      );
    });

    it('preserves attendance snapshots and unfinished work when classes and students change or disappear', async () => {
      const classroom = await makeClass(adminCookie, '开始时班名');
      const student = await makeStudent(adminCookie, classroom.id, {
        name: '开始时姓名',
        studentNumber: '0007',
      });
      const requestId = randomUUID();
      const record = await startAttendance(adminCookie, classroom.id, requestId);
      const headers = { ...writeHeaders, cookie: adminCookie };
      assert.equal(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/classes/${classroom.id}`,
            headers,
            payload: { name: '新班名' },
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/classes/${classroom.id}/students/${student.id}`,
            headers,
            payload: { name: '新姓名', studentNumber: '0088' },
          })
        ).statusCode,
        200,
      );
      await makeStudent(adminCookie, classroom.id, { name: '后来加入的学生' });
      const beforeDeletion = await app.inject({ url: `/api/attendance/${record.id}`, headers });
      assert.equal(beforeDeletion.json<AttendanceDetail>().className, '开始时班名');
      assert.equal(beforeDeletion.json<AttendanceDetail>().totalCount, 1);
      assert.equal(beforeDeletion.json<AttendanceDetail>().entries[0]!.name, '开始时姓名');
      assert.equal(beforeDeletion.json<AttendanceDetail>().entries[0]!.studentNumber, '0007');
      assert.equal(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/classes/${classroom.id}/students/${student.id}`,
            headers,
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (await app.inject({ method: 'DELETE', url: `/api/classes/${classroom.id}`, headers }))
          .statusCode,
        200,
      );
      const afterDeletion = await app.inject({ url: `/api/attendance/${record.id}`, headers });
      const retained = afterDeletion.json<AttendanceDetail>();
      assert.equal(retained.classId, null);
      assert.equal(retained.className, '开始时班名');
      assert.equal(retained.entries[0]!.studentId, null);
      assert.equal(retained.entries[0]!.name, '开始时姓名');
      assert.equal(retained.entries[0]!.studentNumber, '0007');
      assert.equal((await startAttendance(adminCookie, classroom.id, requestId)).id, record.id);
      const updated = await app.inject({
        method: 'PATCH',
        url: `/api/attendance/${record.id}/entries/${record.entries[0]!.id}`,
        headers,
        payload: { status: 'absent', absenceReason: '事后补录' },
      });
      assert.equal(updated.statusCode, 200, updated.body);
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: `/api/attendance/${record.id}/complete`,
            headers,
          })
        ).statusCode,
        200,
      );
      const history = await app.inject({ url: '/api/attendance', headers });
      assert.deepEqual(
        history.json<AttendanceRecord[]>().map((item) => item.id),
        [record.id],
      );
    });

    it('isolates all attendance operations by account and rejects wrong-session entries', async () => {
      await makeAccount('attendance-owner');
      await makeAccount('attendance-other');
      await makeAccount('attendance-denied', []);
      const owner = (await login('attendance-owner')).cookie;
      const other = (await login('attendance-other')).cookie;
      const denied = (await login('attendance-denied')).cookie;
      const classroom = await makeClass(owner);
      await makeStudent(owner, classroom.id);
      const record = await startAttendance(owner, classroom.id);
      const path = `/api/attendance/${record.id}`;
      for (const cookie of [other, adminCookie]) {
        for (const url of [
          '/api/attendance',
          `/api/attendance?classId=${classroom.id}`,
          '/api/attendance/classes',
        ]) {
          const list = await app.inject({ url, headers: { cookie } });
          assert.equal(list.statusCode, 200, list.body);
          assert.deepEqual(list.json(), []);
        }
      }
      for (const [cookie, expected] of [
        [other, 404],
        [adminCookie, 404],
        [denied, 403],
        ['', 401],
      ] as const) {
        const headers = { ...writeHeaders, cookie };
        assert.equal((await app.inject({ url: path, headers })).statusCode, expected);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/attendance',
              headers,
              payload: { classId: classroom.id, requestId: randomUUID() },
            })
          ).statusCode,
          expected,
        );
        assert.equal(
          (await app.inject({ method: 'POST', url: `${path}/complete`, headers })).statusCode,
          expected,
        );
        assert.equal(
          (
            await app.inject({
              method: 'PATCH',
              url: `${path}/entries/${record.entries[0]!.id}`,
              headers,
              payload: { status: 'present' },
            })
          ).statusCode,
          expected,
        );
      }
      for (const [cookie, expected] of [
        [denied, 403],
        ['', 401],
      ] as const)
        for (const url of ['/api/attendance', '/api/attendance/classes'])
          assert.equal((await app.inject({ url, headers: { cookie } })).statusCode, expected);
      const secondClass = await makeClass(owner, '其他班级');
      await makeStudent(owner, secondClass.id);
      const secondRecord = await startAttendance(owner, secondClass.id);
      const wrongParent = await app.inject({
        method: 'PATCH',
        url: `/api/attendance/${secondRecord.id}/entries/${record.entries[0]!.id}`,
        headers: { ...writeHeaders, cookie: owner },
        payload: { status: 'absent' },
      });
      assert.equal(wrongParent.statusCode, 404);
      const unchanged = await app.inject({ url: path, headers: { cookie: owner } });
      assert.equal(unchanged.json<AttendanceDetail>().pendingCount, 1);
    });

    it('supports attendance-only roles and applies grant revocations immediately without reseeding them', async () => {
      await makeAccount('attendance-teacher');
      const cookie = (await login('attendance-teacher')).cookie;
      const classroom = await makeClass(cookie);
      await makeStudent(cookie, classroom.id);
      async function grant(menuIds: string[]) {
        const result = await app.inject({
          method: 'PUT',
          url: `/api/roles/${teacherRole.id}/resources`,
          headers: { ...writeHeaders, cookie: adminCookie },
          payload: { resourceIds: grantsForPages(menuIds) },
        });
        assert.equal(result.statusCode, 200, result.body);
      }
      await grant(['attendance']);
      assert.equal(
        (await app.inject({ url: '/api/classes', headers: { cookie } })).statusCode,
        403,
      );
      const choices = await app.inject({ url: '/api/attendance/classes', headers: { cookie } });
      assert.equal(choices.statusCode, 200, choices.body);
      assert.deepEqual(
        choices.json<Classroom[]>().map((item) => item.id),
        [classroom.id],
      );
      const record = await startAttendance(cookie, classroom.id);
      const headers = { ...writeHeaders, cookie };
      await grant([]);
      await seedDatabase(databaseUrl!, 'admin', password);
      await migrateDatabase(databaseUrl!);
      for (const url of [
        '/api/attendance',
        '/api/attendance/classes',
        `/api/attendance/${record.id}`,
      ])
        assert.equal((await app.inject({ url, headers })).statusCode, 403);
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/attendance',
            headers,
            payload: { classId: classroom.id, requestId: randomUUID() },
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/attendance/${record.id}/entries/${record.entries[0]!.id}`,
            headers,
            payload: { status: 'present' },
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: `/api/attendance/${record.id}/complete`,
            headers,
          })
        ).statusCode,
        403,
      );
      await grant(['attendance']);
      const restored = await app.inject({ url: `/api/attendance/${record.id}`, headers });
      assert.equal(restored.statusCode, 200);
      assert.equal(restored.json<AttendanceDetail>().pendingCount, 1);
    });

    it('rejects forged attendance metadata, invalid states, non-absence reasons and malformed queries', async () => {
      const classroom = await makeClass(adminCookie);
      await makeStudent(adminCookie, classroom.id);
      const headers = { ...writeHeaders, cookie: adminCookie };
      const startPayload = { classId: classroom.id, requestId: randomUUID() };
      for (const payload of [
        { classId: classroom.id },
        { ...startPayload, classId: 'invalid' },
        { ...startPayload, requestId: 'invalid' },
        { ...startPayload, ownerId: adminAccount.id },
        { ...startPayload, startedAt: '2000-01-01T00:00:00.000Z' },
        { ...startPayload, entries: [] },
      ]) {
        const response = await app.inject({
          method: 'POST',
          url: '/api/attendance',
          headers,
          payload,
        });
        assert.equal(response.statusCode, 400, response.body);
      }
      const record = await startAttendance(adminCookie, classroom.id);
      const entryPath = `/api/attendance/${record.id}/entries/${record.entries[0]!.id}`;
      for (const payload of [
        {},
        { status: 'pending' },
        { status: 'late' },
        { status: null },
        { absenceReason: '不能给待点名学生填原因' },
        { absenceReason: 'x'.repeat(501) },
        { absenceReason: '\0' },
        { absenceReason: null },
        { status: 'present', absenceReason: '病假' },
        { status: 'present', studentId: randomUUID() },
        { status: 'present', ownerId: adminAccount.id },
      ]) {
        const response = await app.inject({ method: 'PATCH', url: entryPath, headers, payload });
        assert.equal(response.statusCode, 400, JSON.stringify(payload));
      }
      for (const query of [
        'classId=invalid',
        'status=invalid',
        'status=completed&status=in_progress',
        'unknown=value',
        `classId=${classroom.id}&classId=${classroom.id}`,
      ]) {
        const response = await app.inject({ url: `/api/attendance?${query}`, headers });
        assert.equal(response.statusCode, 400, response.body);
      }
      assert.equal(
        (await app.inject({ url: '/api/attendance/not-a-uuid', headers })).statusCode,
        400,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/attendance/${record.id}/entries/invalid`,
            headers,
            payload: { status: 'present' },
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: `/api/attendance/${record.id}/complete`,
            headers,
            payload: { completedAt: 'forged' },
          })
        ).statusCode,
        400,
      );
      const read = await app.inject({ url: `/api/attendance/${record.id}`, headers });
      assert.equal(read.json<AttendanceDetail>().pendingCount, 1);
      assert.equal(read.json<AttendanceDetail>().entries[0]!.absenceReason, '');
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/attendance',
            headers: { cookie: adminCookie },
            payload: startPayload,
          })
        ).statusCode,
        403,
      );
    });

    it('audits organization writes atomically and delegates audit access explicitly', async () => {
      const role = await makeRole('audit-target', ['classes']);
      const target = await makeAccount('audit-account', [role.id]);
      const query = await app.inject({
        url: `/api/audit/events?targetId=${target.id}&page=1&pageSize=1`,
        headers: { cookie: adminCookie },
      });
      assert.equal(query.statusCode, 200, query.body);
      const result = query.json<{
        total: number;
        items: { action: string; traceId: string; changes: Record<string, unknown> }[];
      }>();
      assert.equal(result.total, 1);
      assert.equal(result.items[0]?.action, 'account.created');
      assert.ok(result.items[0]?.traceId);
      assert.ok(!query.body.includes(password));
      assert.ok(!query.body.includes('passwordHash'));
      const teacher = await login('audit-account');
      assert.equal(
        (await app.inject({ url: '/api/audit/events', headers: { cookie: teacher.cookie } }))
          .statusCode,
        403,
      );
      const invalidGrant = await app.inject({
        method: 'PUT',
        url: `/api/roles/${role.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: grantsForPages(['audit']) },
      });
      assert.equal(invalidGrant.statusCode, 200, invalidGrant.body);
      assert.equal(
        (await app.inject({ url: '/api/audit/events', headers: { cookie: teacher.cookie } }))
          .statusCode,
        200,
      );
      await pool.query(
        "ALTER TABLE audit_events ADD CONSTRAINT test_audit_failure CHECK (action <> 'role.created') NOT VALID",
      );
      try {
        const failed = await app.inject({
          method: 'POST',
          url: '/api/roles',
          headers: { ...writeHeaders, cookie: adminCookie },
          payload: { code: 'rollback-audit', name: 'rollback', description: '' },
        });
        assert.equal(failed.statusCode, 500);
        assert.equal(
          (await pool.query("SELECT id FROM roles WHERE code='rollback-audit'")).rowCount,
          0,
        );
        assert.equal(failed.json<{ message?: string }>().message, undefined);
        assert.ok(failed.json<{ traceId: string }>().traceId);
      } finally {
        await pool.query('ALTER TABLE audit_events DROP CONSTRAINT test_audit_failure');
      }
    });

    it('serializes class deletion against student creation without database cascading', async () => {
      const classroom = await makeClass(adminCookie);
      const existing = await makeStudent(adminCookie, classroom.id);
      const attendance = await startAttendance(adminCookie, classroom.id);
      const headers = { ...writeHeaders, cookie: adminCookie };
      const [removed, created] = await Promise.all([
        app.inject({ method: 'DELETE', url: `/api/classes/${classroom.id}`, headers }),
        app.inject({
          method: 'POST',
          url: `/api/classes/${classroom.id}/students`,
          headers,
          payload: { name: 'concurrent' },
        }),
      ]);
      assert.equal(removed.statusCode, 200);
      assert.ok([201, 404].includes(created.statusCode));
      assert.equal(
        (await pool.query('SELECT id FROM students WHERE class_id=$1', [classroom.id])).rowCount,
        0,
      );
      const history = (
        await app.inject({ url: `/api/attendance/${attendance.id}`, headers })
      ).json<AttendanceDetail>();
      assert.equal(history.classId, null);
      assert.equal(history.entries[0]?.studentId, null);
      assert.equal(history.entries[0]?.name, existing.name);
    });

    it('authorizes from Redis while the SQL resource table is locked and publishes revocation with rebinding atomically', async () => {
      const role = await makeRole('snapshot-reader', ['classes']);
      await makeAccount('snapshot-reader-account', [role.id]);
      const reader = await login('snapshot-reader-account');
      const resource = catalog.find(
        (item) => item.type === 'api' && item.method === 'GET' && item.url === '/api/classes',
      )!;
      const connection = await pool.connect();
      let pending: Promise<unknown> | undefined;
      try {
        await connection.query('BEGIN');
        await connection.query('LOCK TABLE resources IN ACCESS EXCLUSIVE MODE');
        pending = Promise.all([
          app.inject({ url: '/api/accounts', headers: { cookie: reader.cookie } }),
          app.inject({ url: '/api/classes', headers: { cookie: reader.cookie } }),
          app.inject({ url: '/api/auth/me', headers: { cookie: reader.cookie } }),
        ]).then(([denied, allowed, me]) => {
          assert.equal(denied!.statusCode, 403, denied!.body);
          assert.equal(allowed!.statusCode, 200, allowed!.body);
          assert.equal(me!.statusCode, 200, me!.body);
        });
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            pending,
            new Promise((_, reject) => {
              timer = setTimeout(
                () => reject(new Error('Authentication must not query the locked resource table')),
                1_000,
              );
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      } finally {
        await connection.query('ROLLBACK');
        connection.release();
        await pending;
      }
      await projectFixture(
        config,
        { roleIds: [role.id], resourceIds: [resource.id], previousResources: [resource] },
        async (tx) => {
          await tx
            .delete(roleResources)
            .where(
              and(
                eq(roleResources.roleId, role.id),
                eq(roleResources.resourceId, resource.parentId!),
              ),
            );
          await tx
            .update(resourceTable)
            .set({ url: '/api/accounts' })
            .where(eq(resourceTable.id, resource.id));
        },
      );
      assert.equal(
        (await app.inject({ url: '/api/accounts', headers: { cookie: reader.cookie } })).statusCode,
        403,
      );
      const me = await app.inject({ url: '/api/auth/me', headers: { cookie: reader.cookie } });
      assert.equal(
        flattenResources(me.json<SessionSnapshot>().user.resources).some(
          (node) => node.id === resource.id,
        ),
        false,
      );
    });

    it('rechecks permission after a waiting writer obtains the global security lock', async () => {
      const role = await makeRole('waiting-writer', ['classes']);
      await makeAccount('waiting-account', [role.id]);
      const teacher = await login('waiting-account');
      const connection = await pool.connect();
      let pending: Promise<{ statusCode: number }> | undefined;
      try {
        // Keep a session-level lock across the revocation transaction commit and Redis publish.
        await connection.query('SELECT pg_advisory_lock(184371, 1)');
        pending = app.inject({
          method: 'POST',
          url: '/api/classes',
          headers: { ...writeHeaders, cookie: teacher.cookie },
          payload: { name: 'must-not-exist' },
        });
        // inject starts when observed; retain the eventual result while PostgreSQL reports waiting.
        const result = pending;
        let waiting = false;
        for (let attempt = 0; attempt < 100; attempt++) {
          const locks = await connection.query(
            "SELECT 1 FROM pg_locks WHERE locktype='advisory' AND classid=184371 AND objid=1 AND NOT granted",
          );
          if (locks.rowCount) {
            waiting = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.equal(waiting, true);
        const createAction = catalog.find((resource) => resource.actionKey === 'classes.create')!;
        await projectFixture(
          config,
          { roleIds: [role.id] },
          async (tx) => {
            await tx
              .delete(roleResources)
              .where(
                and(
                  eq(roleResources.roleId, role.id),
                  eq(roleResources.resourceId, createAction.id),
                ),
              );
          },
          connection,
        );
        await connection.query('SELECT pg_advisory_unlock(184371, 1)');
        assert.equal((await result).statusCode, 403);
        assert.equal(
          (await pool.query("SELECT id FROM classes WHERE name='must-not-exist'")).rowCount,
          0,
        );
      } finally {
        await connection.query('SELECT pg_advisory_unlock(184371, 1)');
        connection.release();
        await pending;
      }
    });

    it('rejects duplicate active nodes and never reuses a reserved range after restart', async () => {
      const first = await DatabaseIdGenerator.open(databaseUrl!, 21);
      let last = '';
      try {
        const values = await Promise.all(Array.from({ length: 100 }, () => first.next()));
        assert.equal(new Set(values).size, 100);
        last = values.at(-1)!;
        await assert.rejects(DatabaseIdGenerator.open(databaseUrl!, 21), /ID_NODE_OCCUPIED/);
      } finally {
        await first.close();
      }
      const restarted = await DatabaseIdGenerator.open(databaseUrl!, 21);
      try {
        assert.ok(BigInt(await restarted.next()) > BigInt(last));
      } finally {
        await restarted.close();
      }
      const lost = await DatabaseIdGenerator.open(databaseUrl!, 22);
      try {
        await lost.next();
        const owner = await pool.query<{ pid: number }>(
          "SELECT pid FROM pg_locks WHERE locktype='advisory' AND classid=184372 AND objid=22 AND granted",
        );
        await pool.query('SELECT pg_terminate_backend($1)', [owner.rows[0]!.pid]);
        for (let count = 0; count < 100 && lost.ready; count++)
          await new Promise((resolve) => setTimeout(resolve, 5));
        await assert.rejects(lost.next(), /ID_NODE_UNAVAILABLE/);
      } finally {
        await lost.close();
      }
    });

    it('upgrades an existing RBAC catalog with presentation and normalized blank bindings without rewriting raw role links', async () => {
      const { API_NAMES, endpointKey, RESOURCE_PAGE_ICONS, RESOURCE_ACTION_ICONS } =
        await import('@halfacre/contracts');
      const name = `hm_presentation_${randomUUID().replaceAll('-', '')}_test`;
      const url = new URL(databaseUrl!);
      url.pathname = `/${name}`;
      await pool.query(`CREATE DATABASE "${name}"`);
      const fixture = new pg.Client({ connectionString: url.href });
      const directory = await mkdtemp(join(tmpdir(), 'hm-presentation-'));
      let ids: DatabaseIdGenerator | undefined;
      try {
        for (const filename of ['0001_platform.sql', '0002_business.sql', '0003_audit.sql'])
          await writeFile(
            join(directory, filename),
            await readFile(new URL(`../migrations/${filename}`, import.meta.url), 'utf8'),
          );
        await migrateDatabase(url.href, directory);
        await fixture.connect();
        await assert.rejects(
          seedDatabase(url.href, 'admin', password),
          /DATABASE_BASELINE_REQUIRED/,
        );
        ids = await DatabaseIdGenerator.open(url.href, 24);
        const [
          groupId,
          menuId,
          buttonId,
          apiId,
          customId,
          roleId,
          menuLinkId,
          apiLinkId,
          groupLinkId,
        ] = await Promise.all(Array.from({ length: 9 }, () => ids!.next()));
        await ids.close();
        ids = undefined;
        await fixture.query(
          `INSERT INTO resources(id,code,name,type,parent_id,page_key,path,action_key,method,url) VALUES
          ($1,'group.workspace','Workspace','group',NULL,NULL,'',NULL,NULL,''),
          ($2,'page.classes','Classes','menu',$1,'classes','/classes',NULL,NULL,NULL),
          ($3,'action.classes.create','Create','button',$2,NULL,NULL,'classes.create',NULL,NULL),
          ($4,'old.protocol.label','GET /api/classes','api',$2,NULL,NULL,NULL,'GET','/api/classes'),
          ($5,'custom.label','Custom class creation','api',$3,NULL,NULL,NULL,'POST','/api/classes')`,
          [groupId, menuId, buttonId, apiId, customId],
        );
        await fixture.query(
          "INSERT INTO roles(id,code,name) VALUES($1,'legacy-role','Legacy role')",
          [roleId],
        );
        await fixture.query(
          'INSERT INTO role_resources(id,role_id,resource_id) VALUES($1,$4,$5),($2,$4,$6),($3,$4,$7)',
          [menuLinkId, apiLinkId, groupLinkId, roleId, menuId, apiId, groupId],
        );
        const before = (
          await fixture.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id')
        ).rows;
        for (const filename of ['0004_resource_presentation.sql', '0005_redis_sessions.sql'])
          await writeFile(
            join(directory, filename),
            await readFile(new URL(`../migrations/${filename}`, import.meta.url), 'utf8'),
          );
        await migrateDatabase(url.href, directory);
        await assert.rejects(
          seedDatabase(url.href, 'admin', password),
          /DATABASE_BASELINE_REQUIRED/,
        );
        const bindingsBefore = (
          await fixture.query(
            'SELECT id,parent_id,page_key,path,action_key,method,url FROM resources ORDER BY id',
          )
        ).rows;
        await migrateDatabase(url.href);
        assert.deepEqual(
          (
            await fixture.query(
              'SELECT id,parent_id,page_key,path,action_key,method,url FROM resources ORDER BY id',
            )
          ).rows,
          bindingsBefore.map((resource) => ({
            ...resource,
            path: resource.path === '' ? null : resource.path,
            url: resource.url === '' ? null : resource.url,
          })),
        );
        const rows = (
          await fixture.query<{ id: string; name: string; icon_key: string | null }>(
            'SELECT id,name,icon_key FROM resources ORDER BY id',
          )
        ).rows;
        assert.equal(
          rows.find((row) => row.id === apiId)?.name,
          API_NAMES[endpointKey('GET', '/api/classes')],
        );
        assert.equal(rows.find((row) => row.id === customId)?.name, 'Custom class creation');
        assert.equal(rows.find((row) => row.id === groupId)?.icon_key, 'layout-grid');
        assert.equal(rows.find((row) => row.id === menuId)?.icon_key, RESOURCE_PAGE_ICONS.classes);
        assert.equal(
          rows.find((row) => row.id === buttonId)?.icon_key,
          RESOURCE_ACTION_ICONS['classes.create'],
        );
        assert.equal(rows.find((row) => row.id === apiId)?.icon_key, null);
        assert.deepEqual(
          (await fixture.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id'))
            .rows,
          before,
        );
        await assert.rejects(
          fixture.query("UPDATE resources SET icon_key='folder' WHERE id=$1", [apiId]),
          { code: '23514' },
        );
        await fixture.query(
          "UPDATE resources SET name='Edited after upgrade',icon_key='search' WHERE id=$1",
          [menuId],
        );
        const afterEdit = (
          await fixture.query('SELECT id,name,icon_key,path,url FROM resources ORDER BY id')
        ).rows;
        await migrateDatabase(url.href);
        assert.deepEqual(
          (await fixture.query('SELECT id,name,icon_key,path,url FROM resources ORDER BY id')).rows,
          afterEdit,
        );
        assert.deepEqual(
          (await fixture.query('SELECT id,role_id,resource_id FROM role_resources ORDER BY id'))
            .rows,
          before,
        );
      } finally {
        await ids?.close();
        await fixture.end();
        await pool.query(`DROP DATABASE "${name}"`);
        await rm(directory, { recursive: true, force: true });
      }
    });

    it('rejects unknown nonempty databases and rolls back bootstrap failures without touching their objects', async () => {
      const name = `hm_fixture_${randomUUID().replaceAll('-', '')}_test`;
      const url = new URL(databaseUrl!);
      url.pathname = `/${name}`;
      await pool.query(`CREATE DATABASE "${name}"`);
      const fixture = new pg.Client({ connectionString: url.href });
      const directory = await mkdtemp(join(tmpdir(), 'hm-baseline-'));
      try {
        await fixture.connect();
        await fixture.query('CREATE VIEW preserved_view AS SELECT 42 AS value');
        await assert.rejects(migrateDatabase(url.href), /OLD_DATABASE_REQUIRES_NEW_DATABASE/);
        assert.equal((await fixture.query('SELECT value FROM preserved_view')).rows[0]?.value, 42);
        await fixture.query('DROP VIEW preserved_view');
        await fixture.query('CREATE TABLE accounts(id uuid PRIMARY KEY)');
        await assert.rejects(migrateDatabase(url.href), /OLD_DATABASE_REQUIRES_NEW_DATABASE/);
        await assert.rejects(
          seedDatabase(url.href, 'admin', password),
          /DATABASE_BASELINE_REQUIRED/,
        );
        await assert.rejects(
          buildApp({
            ...isolatedConfig(databaseUrl!),
            databaseUrl: url.href,
            appOrigin: origin,
            production: false,
            port: 3001,
            host: '127.0.0.1',
          }),
          /DATABASE_BASELINE_REQUIRED/,
        );
        assert.equal(
          (
            await fixture.query(
              "SELECT data_type FROM information_schema.columns WHERE table_name='accounts' AND column_name='id'",
            )
          ).rows[0]?.data_type,
          'uuid',
        );
        await fixture.query('DROP TABLE accounts');
        const first = await readFile(
          new URL('../migrations/0001_platform.sql', import.meta.url),
          'utf8',
        );
        await writeFile(join(directory, '0001_platform.sql'), `${first}\nSELECT 1/0;`);
        await assert.rejects(migrateDatabase(url.href, directory));
        assert.equal(
          (
            await fixture.query(
              "SELECT 1 FROM information_schema.tables WHERE table_schema='public'",
            )
          ).rowCount,
          0,
        );
        await migrateDatabase(url.href);
        await migrateDatabase(url.href);
        await fixture.query(
          "UPDATE schema_migrations SET checksum='wrong-lineage' WHERE name='0001_platform.sql'",
        );
        await assert.rejects(
          seedDatabase(url.href, 'admin', password),
          /DATABASE_BASELINE_MISMATCH/,
        );
        await assert.rejects(
          buildApp({
            ...isolatedConfig(databaseUrl!),
            databaseUrl: url.href,
            appOrigin: origin,
            production: false,
            port: 3001,
            host: '127.0.0.1',
          }),
          /DATABASE_BASELINE_MISMATCH/,
        );
      } finally {
        await fixture.end();
        await pool.query(`DROP DATABASE "${name}"`);
        await rm(directory, { recursive: true, force: true });
      }
    });

    it('releases startup resources when asynchronous route registration fails', async () => {
      const count = async () =>
        Number(
          (
            await pool.query(
              'SELECT count(*) AS count FROM pg_stat_activity WHERE datname=current_database()',
            )
          ).rows[0]?.count,
        );
      const before = await count();
      const removed = routeContracts.pop();
      try {
        await assert.rejects(
          buildApp({
            ...isolatedConfig(databaseUrl!),
            databaseUrl: databaseUrl!,
            appOrigin: origin,
            production: false,
            port: 3001,
            host: '127.0.0.1',
            nodeId: 31,
          }),
          /UNKNOWN_ROUTE_CONTRACT/,
        );
      } finally {
        if (removed) routeContracts.push(removed);
      }
      const reclaimed = await DatabaseIdGenerator.open(databaseUrl!, 31);
      await reclaimed.close();
      assert.equal(await count(), before);
    });

    it('rate-limits password guessing', async () => {
      let response;
      for (let index = 0; index < 11; index++)
        response = await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          headers: writeHeaders,
          payload: { username: 'nobody', password: 'bad-password' },
        });
      assert.equal(response?.statusCode, 429);
      assert.equal(response?.json<{ code: string }>().code, 'RATE_LIMITED');
    });
  },
);
