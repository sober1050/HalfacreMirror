import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  MAX_ENTITY_ID,
  accountSchema,
  apiErrorSchema,
  auditEventsResultSchema,
  entityIdSchema,
  grantResourcesSchema,
  listAuditEventsQuerySchema,
  loginSchema,
  sessionUserSchema,
  startAttendanceSchema,
  studentSchema,
  updateAttendanceEntrySchema,
  validationIssues,
} from '../src/index.js';

test('entity IDs preserve all 63 bits and reject alternate numeric representations', () => {
  for (const id of ['1', '9007199254740993', MAX_ENTITY_ID]) {
    assert.equal(entityIdSchema.parse(id), id);
    assert.equal(JSON.parse(JSON.stringify({ id })).id, id);
  }
  for (const id of [
    '',
    '0',
    '01',
    ' 1',
    '1 ',
    '+1',
    '-1',
    '1.0',
    '1e3',
    '9223372036854775808',
    '12345678901234567890',
    '550e8400-e29b-41d4-a716-446655440000',
    1,
    9007199254740993n,
  ]) {
    assert.equal(entityIdSchema.safeParse(id).success, false, String(id));
  }
});

test('entity IDs change without changing the attendance retry UUID contract', () => {
  const requestId = '550e8400-e29b-41d4-a716-446655440000';
  assert.deepEqual(startAttendanceSchema.parse({ classId: '9007199254740993', requestId }), {
    classId: '9007199254740993',
    requestId,
  });
  assert.equal(startAttendanceSchema.safeParse({ classId: requestId, requestId }).success, false);
  assert.equal(startAttendanceSchema.safeParse({ classId: '1', requestId: '2' }).success, false);
});

test('student input retains trimming, defaults, strict fields and NUL protection', () => {
  assert.deepEqual(studentSchema.parse({ name: ' 小明 ' }), {
    name: '小明',
    studentNumber: '',
    notes: '',
  });
  assert.equal(studentSchema.parse({ name: '学生', studentNumber: '0012' }).studentNumber, '0012');
  assert.equal(studentSchema.safeParse({ name: '学生', ownerId: '1' }).success, false);
  const invalid = studentSchema.safeParse({ name: 'a\0b' });
  assert.equal(invalid.success, false);
  if (!invalid.success)
    assert.equal(validationIssues(invalid.error)[0]?.code, 'INVALID_CHARACTERS');
});

test('validation issues are machine data and never contain Zod messages or submitted secrets', () => {
  const invalid = studentSchema.safeParse({ name: 'x'.repeat(61), unknownSecret: 'never-leak' });
  assert.equal(invalid.success, false);
  if (!invalid.success) {
    const issues = validationIssues(invalid.error);
    assert.ok(issues.some((issue) => issue.code === 'STRING_TOO_LONG' && issue.params?.max === 60));
    assert.ok(issues.some((issue) => issue.code === 'UNKNOWN_FIELDS'));
    assert.doesNotMatch(JSON.stringify(issues), /message|never-leak|unknownSecret/);
    assert.deepEqual(
      apiErrorSchema.parse({
        code: 'VALIDATION_FAILED',
        issues,
        traceId: 'test-trace',
        message: 'not part of protocol',
      }),
      { code: 'VALIDATION_FAILED', issues, traceId: 'test-trace' },
    );
  }
  const empty = updateAttendanceEntrySchema.safeParse({});
  if (!empty.success) assert.equal(validationIssues(empty.error)[0]?.code, 'EMPTY_UPDATE');
});

test('resource grants use explicit entity IDs and reject duplicate or legacy menu grants', () => {
  assert.deepEqual(grantResourcesSchema.parse({ resourceIds: ['1', '2'] }), {
    resourceIds: ['1', '2'],
  });
  assert.equal(grantResourcesSchema.safeParse({ resourceIds: ['1', '1'] }).success, false);
  assert.equal(grantResourcesSchema.safeParse({ menuIds: ['audit'] }).success, false);
});

test('audit queries have bounded pagination and require ordered timezone-qualified instants', () => {
  assert.deepEqual(listAuditEventsQuerySchema.parse({}), { page: 1, pageSize: 20 });
  const query = {
    from: '2026-10-14T08:00:00+08:00',
    to: '2026-10-14T01:00:00Z',
    page: '2',
    pageSize: '100',
  };
  assert.equal(listAuditEventsQuerySchema.parse(query).page, 2);
  for (const input of [
    { page: '0' },
    { pageSize: '101' },
    { from: '2026-10-14T08:00:00' },
    { from: query.to, to: query.from },
    { action: 'unknown' },
    { actorId: '01' },
  ]) {
    assert.equal(listAuditEventsQuerySchema.safeParse(input).success, false);
  }
});

test('response schemas enforce stable role identity and UTC while stripping internal fields', () => {
  const role = { id: '2', code: 'admin', name: '管理员', builtIn: true };
  const account = {
    id: '1',
    username: 'admin',
    displayName: 'Admin',
    status: 'active',
    roleIds: ['2'],
    roles: [role],
    createdAt: '2026-10-14T00:00:00.000Z',
    manageable: true,
  };
  assert.deepEqual(accountSchema.parse({ ...account, passwordHash: 'secret' }), account);
  assert.equal(
    accountSchema.safeParse({ ...account, createdAt: '2026-10-14T08:00:00+08:00' }).success,
    false,
  );
  assert.equal(
    sessionUserSchema.safeParse({
      id: '1',
      username: 'a',
      displayName: 'A',
      roles: [{ id: '2', code: 'admin', name: '管理员' }],
      resources: [],
      actionKeys: [],
      isAdmin: true,
    }).success,
    false,
  );
});

test('JSON Schema generation distinguishes wire input from transformed output', () => {
  const schema = z.toJSONSchema(loginSchema, { io: 'input' });
  assert.equal(schema.type, 'object');
  assert.deepEqual(loginSchema.parse({ username: ' ADMIN ', password: 'test' }), {
    username: 'admin',
    password: 'test',
  });
  for (const response of [accountSchema, apiErrorSchema, auditEventsResultSchema]) {
    assert.equal(z.toJSONSchema(response).type, 'object');
  }
});
