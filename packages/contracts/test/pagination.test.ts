import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import {
  listAccountsPageQuerySchema,
  listRolesPageQuerySchema,
  listStudentsPageQuerySchema,
  listAttendancePageQuerySchema,
  listAttendanceEntriesQuerySchema,
  listAuditEventsQuerySchema,
  paginationQueryShape,
  sortQuerySchema,
  parseSort,
  pageResultSchema,
  validationIssues,
} from '../src/index.js';

const queries = [
  ['accounts', listAccountsPageQuerySchema, 'teacher', 'createdAt', 10],
  ['roles', listRolesPageQuerySchema, 'role', 'accounts', 10],
  ['students', listStudentsPageQuerySchema, 'name', 'studentNumber', 10],
  ['attendance', listAttendancePageQuerySchema, 'className', 'startedAt', 10],
  ['entries', listAttendanceEntriesQuerySchema, 'name', 'status', 10],
  ['audit', listAuditEventsQuerySchema, 'actor', 'occurredAt', 20],
] as const;

for (const [name, schema, first, second, defaultSize] of queries) {
  test(`${name} pagination accepts ordered SQL sort fields and rejects unsafe query inputs`, () => {
    assert.deepEqual(schema.parse({}), { page: 1, pageSize: defaultSize });
    const sort = `${first}:asc,${second}:desc`;
    assert.deepEqual(schema.parse({ page: '2', pageSize: '100', sort }), {
      page: 2,
      pageSize: 100,
      sort,
    });
    for (const input of [
      { page: '0' },
      { page: '-1' },
      { page: '1.5' },
      { page: '1000001' },
      { pageSize: '0' },
      { pageSize: '101' },
      { sort: 'unknown:asc' },
      { sort: `${first}:up` },
      { sort: `${first}:ASC` },
      { sort: `${first}:asc,${first}:desc` },
      { sort: `${first}:asc,` },
      { sort: `${first}:asc;select 1` },
      { sort: [`${first}:asc`, `${second}:desc`] },
      { unexpected: 'ignored' },
    ]) {
      assert.equal(schema.safeParse(input).success, false, JSON.stringify(input));
    }
    assert.equal(schema.parse({ page: '1000000', pageSize: '1' }).page, 1_000_000);
    assert.equal(schema.parse({ sort: '' }).sort, '');
    for (const sort of [
      'unknown:asc',
      `${first}:up`,
      `${first}:asc,${first}:desc`,
      `${first}:asc,`,
    ]) {
      const result = schema.safeParse({ sort });
      assert.equal(result.success, false);
      if (!result.success)
        assert.deepEqual(validationIssues(result.error), [
          { path: ['sort'], code: 'INVALID_SORT' },
        ]);
    }
  });
}

test('sort parsing preserves priority and the shared schema limits unique conditions to five', () => {
  const schema = sortQuerySchema(['a', 'b', 'c', 'd', 'e', 'f'] as const);
  assert.equal(schema.parse(undefined), undefined);
  assert.deepEqual(parseSort(undefined), []);
  assert.deepEqual(parseSort(''), []);
  assert.deepEqual(parseSort('b:desc,a:asc'), [
    { field: 'b', direction: 'desc' },
    { field: 'a', direction: 'asc' },
  ]);
  assert.equal(schema.parse('a:asc,b:desc,c:asc,d:desc,e:asc'), 'a:asc,b:desc,c:asc,d:desc,e:asc');
  const excessive = schema.safeParse('a:asc,b:desc,c:asc,d:desc,e:asc,f:desc');
  assert.equal(excessive.success, false);
  if (!excessive.success)
    assert.deepEqual(validationIssues(excessive.error), [{ path: [], code: 'INVALID_SORT' }]);
  assert.deepEqual(z.strictObject(paginationQueryShape).parse({}), { page: 1, pageSize: 10 });
});

test('page responses validate totals and preserve declared item data without internal fields', () => {
  const schema = pageResultSchema(z.object({ id: z.string() }));
  assert.deepEqual(
    schema.parse({
      items: [{ id: '900719925474099312', internal: 'secret' }],
      total: 1,
      page: 1,
      pageSize: 10,
    }),
    { items: [{ id: '900719925474099312' }], total: 1, page: 1, pageSize: 10 },
  );
  for (const invalid of [
    { total: -1 },
    { total: 0.5 },
    { page: 0 },
    { pageSize: 0 },
    { pageSize: 101 },
  ])
    assert.equal(
      schema.safeParse({ items: [], total: 0, page: 1, pageSize: 10, ...invalid }).success,
      false,
    );
});
