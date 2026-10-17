import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  MAX_ENTITY_ID,
  MAX_CLASS_STUDENTS,
  MAX_STUDENT_IMPORT_ROWS,
  accountSchema,
  apiErrorSchema,
  auditEventsResultSchema,
  classSchema,
  createAccountSchema,
  createResourceSchema,
  createRoleSchema,
  entityIdSchema,
  grantResourcesSchema,
  instantSchema,
  importStudentsSchema,
  listAuditEventsQuerySchema,
  listSearchSchema,
  loginSchema,
  passwordSchema,
  sessionUserSchema,
  startAttendanceSchema,
  studentSchema,
  updateAccountSchema,
  updateAttendanceEntrySchema,
  updateResourceSchema,
  updateRoleSchema,
  utcInstantSchema,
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

test('student imports and class capacity share a 1000-student limit', () => {
  assert.equal(MAX_CLASS_STUDENTS, 1000);
  assert.equal(MAX_STUDENT_IMPORT_ROWS, MAX_CLASS_STUDENTS);
  const students = Array.from({ length: 1000 }, () => ({ name: ' 学生 ' }));
  const parsed = importStudentsSchema.parse({ students });
  assert.equal(parsed.students.length, 1000);
  assert.deepEqual(parsed.students[0], { name: '学生', studentNumber: '', notes: '' });
  assert.equal(importStudentsSchema.safeParse({ students: [] }).success, false);
  const excessive = importStudentsSchema.safeParse({ students: [...students, { name: '超限' }] });
  assert.equal(excessive.success, false);
  if (!excessive.success)
    assert.deepEqual(validationIssues(excessive.error), [
      { path: ['students'], code: 'ARRAY_TOO_LONG', params: { max: 1000 } },
    ]);
});

test('business text preserves input JSON Schema limits and normalized runtime boundaries', () => {
  for (const [schema, minimum, maximum] of [
    [classSchema.shape.name, 1, 60],
    [studentSchema.shape.name, 1, 60],
    [studentSchema.shape.studentNumber, undefined, 40],
    [studentSchema.shape.notes, undefined, 500],
    [updateAttendanceEntrySchema.shape.absenceReason, undefined, 500],
    [listSearchSchema, undefined, 200],
  ] as const) {
    const input = z.toJSONSchema(schema, { io: 'input' });
    assert.equal(input.minLength, minimum);
    assert.equal(input.maxLength, maximum);
    const longest = 'x'.repeat(maximum);
    assert.equal(schema.parse(` ${longest} `), longest);
    assert.equal(schema.safeParse(`${longest}x`).success, false);
    assert.equal(schema.safeParse('   ').success, minimum === undefined);
    const invalid = schema.safeParse('a\0b');
    assert.equal(invalid.success, false);
    if (!invalid.success)
      assert.deepEqual(validationIssues(invalid.error), [{ path: [], code: 'INVALID_CHARACTERS' }]);
  }
  assert.equal(listSearchSchema.parse(undefined), undefined);
  assert.deepEqual(updateAttendanceEntrySchema.parse({ status: 'present' }), { status: 'present' });
});

test('management text rejects NUL on create and update without changing normalization or wire limits', () => {
  const password = '  Keep spaces 123!  ';
  const account = {
    username: ' TEACHER ',
    displayName: ' Teacher ',
    password,
    roleIds: [],
  };
  const role = { code: 'teacher-role', name: ' Teacher role ' };
  const resource = { code: 'group.custom', name: ' Custom ', type: 'group' };
  for (const [schema, input, fields] of [
    [createAccountSchema, account, ['displayName']],
    [updateAccountSchema, { displayName: account.displayName }, ['displayName']],
    [createRoleSchema, role, ['name', 'description']],
    [updateRoleSchema, { name: role.name }, ['name', 'description']],
    [createResourceSchema, resource, ['name']],
    [updateResourceSchema, resource, ['name']],
  ] as const) {
    for (const field of fields) {
      const result = schema.safeParse({ ...input, [field]: 'A\0B' });
      assert.equal(result.success, false, field);
      if (!result.success)
        assert.deepEqual(validationIssues(result.error), [
          { path: [field], code: 'INVALID_CHARACTERS' },
        ]);
    }
  }
  assert.deepEqual(createAccountSchema.parse(account), {
    ...account,
    username: 'teacher',
    displayName: 'Teacher',
  });
  assert.deepEqual(updateAccountSchema.parse({ displayName: ' Teacher ' }), {
    displayName: 'Teacher',
  });
  assert.deepEqual(createRoleSchema.parse(role), {
    ...role,
    name: 'Teacher role',
    description: '',
  });
  assert.deepEqual(updateRoleSchema.parse({ name: ' Role ', description: ' Notes ' }), {
    name: 'Role',
    description: 'Notes',
  });
  const parsedResource = createResourceSchema.parse(resource);
  assert.equal(parsedResource.name, 'Custom');
  assert.equal(parsedResource.parentId, null);
  assert.equal(parsedResource.iconKey, null);
  assert.equal(parsedResource.sortOrder, 0);
  assert.deepEqual(updateResourceSchema.parse(resource), parsedResource);
  assert.equal(passwordSchema.parse(password), password);
  assert.equal(loginSchema.parse({ username: 'teacher', password }).password, password);
  for (const [schema, field, minimum, maximum] of [
    [createAccountSchema, 'displayName', 1, 60],
    [createRoleSchema, 'name', 1, 40],
    [createRoleSchema, 'description', undefined, 200],
    [createResourceSchema, 'name', 1, 100],
  ] as const) {
    const property = z.toJSONSchema(schema, { io: 'input' }).properties?.[field];
    assert.ok(property && typeof property === 'object');
    assert.equal(property.minLength, minimum);
    assert.equal(property.maxLength, maximum);
  }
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
  const unknown = z
    .string()
    .refine(() => false, { params: { rule: 'UNREGISTERED_RULE' } })
    .safeParse('never-leak');
  assert.equal(unknown.success, false);
  if (!unknown.success)
    assert.deepEqual(validationIssues(unknown.error), [{ path: [], code: 'INVALID_VALUE' }]);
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

test('instants preserve up to millisecond precision and reject finer fractions on the wire', () => {
  for (const schema of [instantSchema, utcInstantSchema]) {
    const json = z.toJSONSchema(schema);
    assert.equal(json.format, 'date-time');
    const patterns = [json, ...(json.allOf ?? [])]
      .filter((part) => typeof part === 'object' && typeof part.pattern === 'string')
      .map((part) => new RegExp((part as { pattern: string }).pattern));
    for (const fraction of ['', '.1', '.12', '.123', '.000']) {
      const value = `2026-10-17T00:00:00${fraction}Z`;
      assert.equal(schema.parse(value), value);
      assert.ok(patterns.every((pattern) => pattern.test(value)));
    }
    for (const fraction of ['.1234', '.123001', '.0000']) {
      const value = `2026-10-17T00:00:00${fraction}Z`;
      const result = schema.safeParse(value);
      assert.equal(result.success, false);
      assert.ok(patterns.some((pattern) => !pattern.test(value)));
      if (!result.success) assert.equal(validationIssues(result.error)[0]?.code, 'INVALID_FORMAT');
    }
  }
  const from = '2026-10-17T08:00:00.123+08:00';
  const to = '2026-10-17T00:00:00.124Z';
  assert.equal(instantSchema.parse(from), from);
  assert.equal(utcInstantSchema.safeParse(from).success, false);
  assert.equal(listAuditEventsQuerySchema.parse({ from, to }).from, from);
  for (const field of ['from', 'to']) {
    const result = listAuditEventsQuerySchema.safeParse({
      [field]: '2026-10-17T00:00:00.123001Z',
    });
    assert.equal(result.success, false);
    if (!result.success)
      assert.deepEqual(validationIssues(result.error), [{ path: [field], code: 'INVALID_FORMAT' }]);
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
