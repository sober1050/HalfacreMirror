import { isolatedConfig, cookieHeader } from './session-fixtures.js';
import { flattenResources, type Resource } from '@halfacre/contracts';
import { pageResourceIds } from './resource-fixtures.js';
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import type {
  Account,
  ApiError,
  Role,
  Classroom,
  Student,
  AttendanceRecord,
  AttendanceEntry,
  AttendanceDetail,
  AuditEvent,
  PageResult,
  SessionSnapshot,
} from '@halfacre/contracts';
import { buildApp } from '../src/app.js';
import { migrateDatabase } from '../src/platform/database/migrate.js';
import { seedDatabase } from '../src/bootstrap/seed.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const origin = 'http://localhost:5173';
const password = 'Test-pagination-2026!';
const writeHeaders = { origin, 'x-requested-with': 'HalfacreMirror' };

describe(
  'PostgreSQL paginated list contracts and SQL ordering',
  {
    skip: !databaseUrl ? 'TEST_DATABASE_URL 未设置，真实 PostgreSQL 分页验证未执行。' : false,
  },
  () => {
    let app: FastifyInstance;
    let pool: pg.Pool;
    let adminCookie: string;
    let adminId: string;
    let catalog: Resource[];
    let teacherRoleId: string;
    let sequence = 810000000000000000n;
    const nextId = () => String(sequence++);
    const idOrder = (rows: { id: string }[]) => rows.map((row) => row.id);

    async function login(username: string) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: writeHeaders,
        payload: { username, password },
      });
      assert.equal(response.statusCode, 200, response.body);
      return {
        cookie: cookieHeader(response.headers['set-cookie']),
        user: response.json<SessionSnapshot>().user,
      };
    }
    async function get<T>(path: string, cookie = adminCookie) {
      const response = await app.inject({ url: path, headers: { cookie } });
      assert.equal(response.statusCode, 200, response.body);
      return response.json<T>();
    }
    async function page<T>(path: string, query: Record<string, string> = {}, cookie = adminCookie) {
      return get<PageResult<T>>(`${path}?${new URLSearchParams(query)}`, cookie);
    }
    async function createAccount(
      username: string,
      displayName = username,
      roleIds = [teacherRoleId],
    ) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/accounts',
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { username, displayName, password, roleIds },
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json<Account>();
    }
    async function createRole(code: string, name: string, description = '') {
      const response = await app.inject({
        method: 'POST',
        url: '/api/roles',
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { code, name, description },
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json<Role>();
    }
    async function createClass(cookie: string, name = 'Pagination class') {
      const response = await app.inject({
        method: 'POST',
        url: '/api/classes',
        headers: { ...writeHeaders, cookie },
        payload: { name },
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json<Classroom>();
    }
    async function createStudent(
      cookie: string,
      classId: string,
      name: string,
      studentNumber: string,
      notes: string,
    ) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/classes/${classId}/students`,
        headers: { ...writeHeaders, cookie },
        payload: { name, studentNumber, notes },
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json<Student>();
    }
    async function seedSession(
      ownerId: string,
      classId: string,
      className: string,
      day: number,
      completed = true,
    ) {
      const id = nextId();
      const startedAt = `2026-10-${String(day).padStart(2, '0')}T00:00:00.000Z`;
      await pool.query(
        'INSERT INTO attendance_sessions (id, owner_id, class_id, class_name, started_at, completed_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, ownerId, classId, className, startedAt, completed ? startedAt : null],
      );
      return { id, classId, className, startedAt, completedAt: completed ? startedAt : null };
    }
    async function seedEntry(
      sessionId: string,
      order: number,
      name: string,
      number: string,
      status: AttendanceEntry['status'],
      reason = '',
    ) {
      const id = nextId();
      await pool.query(
        'INSERT INTO attendance_entries (id, session_id, student_id, student_number, name, sort_order, status, absence_reason) VALUES ($1,$2,NULL,$3,$4,$5,$6,$7)',
        [id, sessionId, number, name, order, status, reason],
      );
      return { id, name, studentNumber: number, status, absenceReason: reason };
    }
    async function allPages<T>(path: string, query: Record<string, string>, cookie = adminCookie) {
      const first = await page<T>(path, { ...query, page: '1', pageSize: '2' }, cookie);
      const items = [...first.items];
      for (let number = 2; number <= Math.ceil(first.total / 2); number++) {
        const next = await page<T>(path, { ...query, page: String(number), pageSize: '2' }, cookie);
        assert.equal(next.total, first.total);
        assert.equal(next.page, number);
        items.push(...next.items);
      }
      return { items, total: first.total };
    }

    before(async () => {
      assert.ok(databaseUrl);
      assert.ok(
        new URL(databaseUrl).pathname.endsWith('_test'),
        'Only an independent *_test database may be cleaned.',
      );
      await migrateDatabase(databaseUrl);
      pool = new pg.Pool({ connectionString: databaseUrl });
    });
    beforeEach(async () => {
      await pool.query(
        'TRUNCATE audit_events, attendance_start_requests, attendance_entries, attendance_sessions, students, classes, identity_outbox, identity_projection_state, account_roles, role_resources, resources, accounts, roles',
      );
      await seedDatabase(databaseUrl!, 'admin', password);
      app = await buildApp({
        ...isolatedConfig(databaseUrl!),
        databaseUrl: databaseUrl!,
        appOrigin: origin,
        production: false,
        port: 3001,
        host: '127.0.0.1',
      });
      await app.ready();
      const admin = await login('admin');
      adminCookie = admin.cookie;
      adminId = admin.user.id;
      catalog = flattenResources(
        (await app.inject({ url: '/api/resources', headers: { cookie: adminCookie } })).json<
          import('@halfacre/contracts').ResourceNode[]
        >(),
      );
      teacherRoleId = (
        await pool.query<{ id: string }>("SELECT id FROM roles WHERE code='teacher'")
      ).rows[0]!.id;
      sequence = 810000000000000000n;
    });
    afterEach(async () => {
      await app?.close();
    });
    after(async () => {
      await pool?.end();
    });

    it('accounts sort full SQL results before slicing and count the same filtered rows', async () => {
      const roleA = await createRole('page_ra', 'Role A');
      const roleB = await createRole('page_rb', 'Role B');
      const data = [
        await createAccount('page_a0', 'Anna', [teacherRoleId]),
        await createAccount('page_a1', 'Anna', [roleA.id, roleB.id]),
        await createAccount('page_a2', 'Bert', []),
        await createAccount('page_a3', 'Anna', []),
        await createAccount('page_a4', 'Bert', [roleA.id]),
      ];
      for (const [index, account] of data.entries())
        await pool.query('UPDATE accounts SET created_at=$2, status=$3 WHERE id=$1', [
          account.id,
          `2026-10-0${index === 1 || index === 3 ? 2 : 1}T00:00:00Z`,
          index === 2 ? 'disabled' : 'active',
        ]);
      const ordered = await allPages<Account>('/api/accounts/page', {
        search: 'page_a',
        sort: 'teacher:asc,createdAt:desc',
      });
      assert.equal(ordered.total, 5);
      assert.deepEqual(
        idOrder(ordered.items),
        [data[1], data[3], data[0], data[2], data[4]].map((row) => row!.id),
      );
      const roles = await allPages<Account>('/api/accounts/page', {
        search: 'page_a',
        sort: 'roles:desc,teacher:asc',
      });
      assert.deepEqual(
        idOrder(roles.items),
        [data[1], data[0], data[4], data[3], data[2]].map((row) => row!.id),
      );
      const active = await page<Account>('/api/accounts/page', {
        search: 'page_a',
        status: 'active',
        sort: 'teacher:desc,createdAt:asc',
        pageSize: '2',
        page: '1000000',
      });
      assert.equal(active.total, 4);
      assert.equal(active.page, 2);
      assert.deepEqual(idOrder(active.items), [data[1]!.id, data[3]!.id]);
      const empty = await page<Account>('/api/accounts/page', {
        search: 'never-matches',
        page: '999',
      });
      assert.deepEqual(empty, { items: [], total: 0, page: 1, pageSize: 10 });
      const teacher = await login('page_a0');
      assert.equal(
        (await app.inject({ url: '/api/accounts/page', headers: { cookie: teacher.cookie } }))
          .statusCode,
        403,
      );
    });

    it('roles order derived account counts and descriptions before page boundaries', async () => {
      const data = [
        await createRole('page_r0', 'Beta', 'zeta'),
        await createRole('page_r1', 'Alpha', 'alpha'),
        await createRole('page_r2', 'Alpha', 'zeta'),
        await createRole('page_r3', 'Beta', 'alpha'),
      ];
      await createAccount('role_count_1', 'One', [data[1]!.id, data[2]!.id]);
      await createAccount('role_count_2', 'Two', [data[1]!.id, data[3]!.id]);
      const names = await allPages<Role>('/api/roles/page', {
        search: 'page_r',
        sort: 'role:asc,description:desc',
      });
      assert.equal(names.total, 4);
      assert.deepEqual(
        idOrder(names.items),
        [data[2], data[1], data[0], data[3]].map((row) => row!.id),
      );
      const counts = await allPages<Role>('/api/roles/page', {
        search: 'page_r',
        sort: 'accounts:desc,role:asc',
      });
      assert.deepEqual(
        idOrder(counts.items),
        [data[1], data[2], data[3], data[0]].map((row) => row!.id),
      );
      assert.deepEqual(
        counts.items.map((role) => role.accountCount),
        [2, 1, 1, 0],
      );
      const bounded = await page<Role>('/api/roles/page', {
        search: 'page_r',
        sort: 'role:asc,description:desc',
        pageSize: '3',
        page: '99',
      });
      assert.equal(bounded.page, 2);
      assert.deepEqual(idOrder(bounded.items), [data[3]!.id]);
      const descriptions = await page<Role>('/api/roles/page', {
        sort: 'description:asc',
        pageSize: '100',
      });
      const builtInCount = descriptions.items.filter((role) => role.builtIn).length;
      assert.ok(descriptions.items.slice(0, builtInCount).every((role) => role.builtIn));
      const teacher = await createAccount('role_viewer');
      const teacherCookie = (await login(teacher.username)).cookie;
      assert.equal(
        (await app.inject({ url: '/api/roles/page', headers: { cookie: teacherCookie } }))
          .statusCode,
        403,
      );
      const managerRole = await createRole('accounts_only', 'Account manager');
      const grant = await app.inject({
        method: 'PUT',
        url: `/api/roles/${managerRole.id}/resources`,
        headers: { ...writeHeaders, cookie: adminCookie },
        payload: { resourceIds: pageResourceIds(catalog, ['accounts']) },
      });
      assert.equal(grant.statusCode, 200, grant.body);
      const manager = await createAccount('role_manager', 'Manager', [managerRole.id]);
      const managerCookie = (await login(manager.username)).cookie;
      assert.ok((await get<Role[]>('/api/roles', managerCookie)).length > 0);
      assert.equal(
        (await app.inject({ url: '/api/roles/page', headers: { cookie: managerCookie } }))
          .statusCode,
        403,
      );
      for (const cookie of [teacherCookie, managerCookie])
        assert.equal(
          (await app.inject({ url: '/api/audit/events?sort=actor:asc', headers: { cookie } }))
            .statusCode,
          403,
        );
    });

    it('student paging preserves complete roster compatibility and checks parent ownership', async () => {
      const owner = await createAccount('student_owner');
      const other = await createAccount('student_other');
      const ownerCookie = (await login(owner.username)).cookie;
      const otherCookie = (await login(other.username)).cookie;
      const classroom = await createClass(ownerCookie);
      const otherClass = await createClass(otherCookie);
      await createStudent(otherCookie, otherClass.id, 'Private', '99', 'blue');
      const data = [
        await createStudent(ownerCookie, classroom.id, 'Beta', '03', 'red'),
        await createStudent(ownerCookie, classroom.id, 'Alpha', '02', 'red'),
        await createStudent(ownerCookie, classroom.id, 'Alpha', '01', 'blue'),
        await createStudent(ownerCookie, classroom.id, 'Beta', '01', 'blue'),
        await createStudent(ownerCookie, classroom.id, 'Alpha', '01', 'blue'),
      ];
      const path = `/api/classes/${classroom.id}/students/page`;
      const sorted = await allPages<Student>(
        path,
        { sort: 'name:asc,studentNumber:desc' },
        ownerCookie,
      );
      assert.equal(sorted.total, 5);
      assert.deepEqual(
        idOrder(sorted.items),
        [data[1], data[2], data[4], data[0], data[3]].map((row) => row!.id),
      );
      const filtered = await page<Student>(
        path,
        { search: 'blue', sort: 'name:asc', pageSize: '2', page: '1000000' },
        ownerCookie,
      );
      assert.equal(filtered.total, 3);
      assert.equal(filtered.page, 2);
      assert.deepEqual(idOrder(filtered.items), [data[3]!.id]);
      const legacy = await get<Student[]>(`/api/classes/${classroom.id}/students`, ownerCookie);
      assert.deepEqual(idOrder(legacy), idOrder(data));
      for (const cookie of [adminCookie, otherCookie])
        assert.equal((await app.inject({ url: path, headers: { cookie } })).statusCode, 404);
    });

    it('attendance history sorts complete owner-scoped results with stable descending ID ties', async () => {
      const owner = await createAccount('history_owner');
      const other = await createAccount('history_other');
      const ownerCookie = (await login(owner.username)).cookie;
      const otherCookie = (await login(other.username)).cookie;
      const classroom = await createClass(ownerCookie);
      const otherClass = await createClass(otherCookie);
      const data = [
        await seedSession(owner.id, classroom.id, 'Alpha', 1),
        await seedSession(owner.id, classroom.id, 'Beta', 2, false),
        await seedSession(owner.id, classroom.id, 'Alpha', 3),
        await seedSession(owner.id, classroom.id, 'Beta', 1),
        await seedSession(owner.id, classroom.id, 'Alpha', 3),
      ];
      await seedSession(other.id, otherClass.id, 'Alpha', 4);
      const sorted = await allPages<AttendanceRecord>(
        '/api/attendance/page',
        { sort: 'className:asc,startedAt:desc' },
        ownerCookie,
      );
      assert.equal(sorted.total, 5);
      assert.deepEqual(
        idOrder(sorted.items),
        [data[4], data[2], data[0], data[1], data[3]].map((row) => row!.id),
      );
      const statuses = await allPages<AttendanceRecord>(
        '/api/attendance/page',
        { sort: 'status:asc,startedAt:asc' },
        ownerCookie,
      );
      assert.deepEqual(
        idOrder(statuses.items),
        [data[1], data[3], data[0], data[4], data[2]].map((row) => row!.id),
      );
      const filtered = await page<AttendanceRecord>(
        '/api/attendance/page',
        {
          search: 'Alpha',
          status: 'completed',
          classId: classroom.id,
          sort: 'startedAt:desc',
          page: '99',
          pageSize: '2',
        },
        ownerCookie,
      );
      assert.equal(filtered.total, 3);
      assert.equal(filtered.page, 2);
      assert.deepEqual(idOrder(filtered.items), [data[0]!.id]);
      assert.equal((await page<AttendanceRecord>('/api/attendance/page')).total, 0);
      assert.equal(
        (await page<AttendanceRecord>('/api/attendance/page', {}, otherCookie)).total,
        1,
      );
      assert.equal((await get<AttendanceRecord[]>('/api/attendance', ownerCookie)).length, 5);
    });

    it('attendance entries sort snapshot values, filter and count consistently without leaking sessions', async () => {
      const owner = await createAccount('entry_owner');
      const other = await createAccount('entry_other');
      const ownerCookie = (await login(owner.username)).cookie;
      const otherCookie = (await login(other.username)).cookie;
      const classroom = await createClass(ownerCookie);
      const session = await seedSession(owner.id, classroom.id, classroom.name, 1);
      const data = [
        await seedEntry(session.id, 1, 'Beta', '03', 'present'),
        await seedEntry(session.id, 2, 'Alpha', '02', 'absent', 'ill'),
        await seedEntry(session.id, 3, 'Alpha', '01', 'absent', 'late'),
        await seedEntry(session.id, 4, 'Beta', '01', 'pending'),
        await seedEntry(session.id, 5, 'Alpha', '01', 'present'),
      ];
      const path = `/api/attendance/${session.id}/entries/page`;
      const sorted = await allPages<AttendanceEntry>(
        path,
        { sort: 'name:asc,studentNumber:desc' },
        ownerCookie,
      );
      assert.equal(sorted.total, 5);
      assert.deepEqual(
        idOrder(sorted.items),
        [data[1], data[2], data[4], data[0], data[3]].map((row) => row!.id),
      );
      const statuses = await allPages<AttendanceEntry>(
        path,
        { sort: 'status:asc,name:asc' },
        ownerCookie,
      );
      assert.deepEqual(
        idOrder(statuses.items),
        [data[1], data[2], data[3], data[4], data[0]].map((row) => row!.id),
      );
      const filtered = await page<AttendanceEntry>(
        path,
        { status: 'absent', search: 'ill', page: '99', pageSize: '2' },
        ownerCookie,
      );
      assert.equal(filtered.total, 1);
      assert.equal(filtered.page, 1);
      assert.deepEqual(idOrder(filtered.items), [data[1]!.id]);
      assert.deepEqual(
        idOrder(
          (await get<AttendanceDetail>(`/api/attendance/${session.id}`, ownerCookie)).entries,
        ),
        idOrder(data),
      );
      for (const cookie of [adminCookie, otherCookie])
        assert.equal((await app.inject({ url: path, headers: { cookie } })).statusCode, 404);
    });

    it('audit ordering is SQL based, deterministic across pages and keeps filter/time boundaries', async () => {
      await pool.query('TRUNCATE audit_events');
      const values = [
        ['Beta', 'account.updated', 'account', '9', '2026-10-01T00:00:00Z'],
        ['Alpha', 'role.updated', 'role', '2', '2026-10-02T00:00:00Z'],
        ['Alpha', 'account.updated', 'account', '10', '2026-10-02T00:00:00Z'],
        ['Alpha', 'account.updated', 'account', '2', '2026-10-02T00:00:00Z'],
        ['Beta', 'role.created', 'role', '1', '2026-10-03T00:00:00Z'],
      ];
      const ids: string[] = [];
      for (const [actor, action, targetType, targetId, occurredAt] of values) {
        const id = nextId();
        ids.push(id);
        await pool.query(
          'INSERT INTO audit_events (id,actor_id,actor_name,action,target_type,target_id,occurred_at,trace_id,changes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [id, adminId, actor, action, targetType, targetId, occurredAt, 'pagination-test', {}],
        );
      }
      const defaults = await allPages<AuditEvent>('/api/audit/events', {});
      assert.deepEqual(idOrder(defaults.items), [ids[4], ids[3], ids[2], ids[1], ids[0]]);
      const actors = await allPages<AuditEvent>('/api/audit/events', {
        sort: 'actor:asc,occurredAt:desc',
      });
      assert.deepEqual(idOrder(actors.items), [ids[3], ids[2], ids[1], ids[4], ids[0]]);
      const targets = await allPages<AuditEvent>('/api/audit/events', {
        sort: 'target:asc,actor:desc',
      });
      assert.deepEqual(idOrder(targets.items), [ids[3], ids[0], ids[2], ids[4], ids[1]]);
      const actions = await allPages<AuditEvent>('/api/audit/events', {
        sort: 'action:desc,actor:asc',
      });
      assert.deepEqual(idOrder(actions.items), [ids[1], ids[4], ids[3], ids[2], ids[0]]);
      const filtered = await page<AuditEvent>('/api/audit/events', {
        actorId: adminId,
        action: 'account.updated',
        from: '2026-10-02T00:00:00Z',
        to: '2026-10-03T00:00:00Z',
        sort: 'target:desc',
        pageSize: '1',
        page: '999',
      });
      assert.equal(filtered.total, 2);
      assert.equal(filtered.page, 2);
      assert.deepEqual(idOrder(filtered.items), [ids[3]]);
      assert.equal(
        (
          await page<AuditEvent>('/api/audit/events', {
            targetId: '9',
            from: '2026-10-02T00:00:00Z',
          })
        ).total,
        0,
      );
      assert.equal((await page<AuditEvent>('/api/audit/events')).pageSize, 20);
    });

    it('audit time filters retain millisecond half-open boundaries and reject finer input', async () => {
      await pool.query('TRUNCATE audit_events');
      const ids: string[] = [];
      for (const milliseconds of ['122', '123', '124']) {
        const id = nextId();
        ids.push(id);
        await pool.query(
          'INSERT INTO audit_events (id,actor_id,actor_name,action,target_type,target_id,occurred_at,trace_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            id,
            adminId,
            'Admin',
            'account.updated',
            'account',
            adminId,
            `2026-10-17T00:00:00.${milliseconds}Z`,
            'millisecond-test',
          ],
        );
      }
      const result = await page<AuditEvent>('/api/audit/events', {
        from: '2026-10-17T08:00:00.123+08:00',
        to: '2026-10-17T00:00:00.124Z',
      });
      assert.equal(result.total, 1);
      assert.deepEqual(idOrder(result.items), [ids[1]]);
      assert.equal(result.items[0]?.occurredAt, '2026-10-17T00:00:00.123Z');
      for (const field of ['from', 'to']) {
        for (const fraction of ['1234', '123001']) {
          const response = await app.inject({
            url: `/api/audit/events?${new URLSearchParams({
              [field]: `2026-10-17T00:00:00.${fraction}Z`,
            })}`,
            headers: { cookie: adminCookie },
          });
          assert.equal(response.statusCode, 400, response.body);
          assert.equal(response.json<ApiError>().code, 'VALIDATION_FAILED');
          assert.deepEqual(response.json<ApiError>().issues, [
            { path: [field], code: 'INVALID_FORMAT' },
          ]);
        }
      }
    });

    it('all paged routes reject invalid order and page inputs before exposing data', async () => {
      const classroom = await createClass(adminCookie);
      const session = await seedSession(adminId, classroom.id, classroom.name, 1);
      const paths = [
        ['/api/accounts/page', 'teacher'],
        ['/api/roles/page', 'role'],
        [`/api/classes/${classroom.id}/students/page`, 'name'],
        ['/api/attendance/page', 'className'],
        [`/api/attendance/${session.id}/entries/page`, 'name'],
        ['/api/audit/events', 'actor'],
      ];
      for (const [path, field] of paths) {
        const invalidQueries: Record<string, string>[] = [
          { sort: 'unknown:asc' },
          { sort: `${field}:asc,${field}:desc` },
          { sort: `${field}:up` },
          { page: '0' },
          { page: '1000001' },
          { pageSize: '101' },
        ];
        for (const query of invalidQueries) {
          const response = await app.inject({
            url: `${path}?${new URLSearchParams(query)}`,
            headers: { cookie: adminCookie },
          });
          assert.equal(response.statusCode, 400, `${path}: ${response.body}`);
          assert.equal(response.json<{ code: string }>().code, 'VALIDATION_FAILED');
          if (query.sort)
            assert.deepEqual(response.json<ApiError>().issues, [
              { path: ['sort'], code: 'INVALID_SORT' },
            ]);
        }
        const repeated = await app.inject({
          url: `${path}?sort=${field}:asc&sort=${field}:desc`,
          headers: { cookie: adminCookie },
        });
        assert.equal(repeated.statusCode, 400, repeated.body);
        assert.equal((await app.inject({ url: path })).statusCode, 401);
      }
    });

    it('legacy selector and full-roster endpoints remain complete arrays beyond the default page size', async () => {
      const classroom = await createClass(adminCookie);
      const session = await seedSession(adminId, classroom.id, classroom.name, 1);
      const hash = (
        await pool.query<{ password_hash: string }>(
          'SELECT password_hash FROM accounts WHERE id=$1',
          [adminId],
        )
      ).rows[0]!.password_hash;
      for (let index = 0; index < 15; index++) {
        await pool.query(
          'INSERT INTO accounts (id,username,display_name,password_hash) VALUES ($1,$2,$3,$4)',
          [nextId(), `complete_${index}`, `Complete ${index}`, hash],
        );
        await pool.query('INSERT INTO roles (id,code,name) VALUES ($1,$2,$3)', [
          nextId(),
          `complete_${index}`,
          `Complete ${index}`,
        ]);
        await pool.query(
          'INSERT INTO students (id,class_id,name,student_number,notes) VALUES ($1,$2,$3,$4,$5)',
          [nextId(), classroom.id, `Student ${index}`, String(index), ''],
        );
        await seedEntry(session.id, index, `Student ${index}`, String(index), 'present');
        await seedSession(adminId, classroom.id, classroom.name, 2);
      }
      for (const path of [
        '/api/accounts',
        '/api/roles',
        `/api/classes/${classroom.id}/students`,
        '/api/attendance',
      ]) {
        const result = await get<unknown[]>(path);
        assert.ok(Array.isArray(result));
        assert.ok(result.length >= 15);
      }
      assert.equal(
        (await get<AttendanceDetail>(`/api/attendance/${session.id}`)).entries.length,
        15,
      );
      assert.equal(
        (await get<Student[]>(`/api/random-roll-call/classes/${classroom.id}/students`)).length,
        15,
      );
      for (const path of [
        '/api/accounts/page',
        '/api/roles/page',
        `/api/classes/${classroom.id}/students/page`,
        '/api/attendance/page',
        `/api/attendance/${session.id}/entries/page`,
      ]) {
        const result = await page<{ id: string }>(path);
        assert.equal(result.items.length, 10);
        assert.ok(result.total >= 15);
      }
    });
  },
);
