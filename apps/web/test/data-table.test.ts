import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  columnStorageKey,
  defaultPreferences,
  orderPreferences,
  parsePreferences,
  pinColumn,
  projectRows,
  queryColumns,
  readPreferences,
  reconcilePreferences,
  reorderColumn,
  savePreferences,
  type ColumnPreference,
  type DataTableColumn,
} from '../src/components/DataTable/model.ts';

type Row = { id: number; name: string; active: boolean };
const columns: DataTableColumn<Row>[] = [
  { key: 'name', title: 'Name', sorter: (a, b) => a.name.localeCompare(b.name) },
  { key: 'active', title: 'Active', onFilter: (value, row) => row.active === value },
  { key: 'id', title: 'ID', fixed: 'right', width: 120 },
];

test('local filters and sorting apply to the full result before pagination without mutating rows', () => {
  const rows: Row[] = Array.from({ length: 25 }, (_, id) => ({
    id,
    name: String(id).padStart(2, '0'),
    active: id % 2 === 0,
  }));
  const configured = queryColumns(columns, {
    filters: { active: [true] },
    sorts: [{ key: 'name', order: 'descend' }],
  });
  const projected = projectRows(rows, configured);
  assert.equal(projected.length, 13);
  assert.deepEqual(
    projected.slice(0, 10).map((row) => row.id),
    [24, 22, 20, 18, 16, 14, 12, 10, 8, 6],
  );
  assert.deepEqual(
    projected.slice(10).map((row) => row.id),
    [4, 2, 0],
  );
  assert.equal(rows[0].id, 0);
  const changed = rows.map((row) => (row.id === 24 ? { ...row, active: false } : row));
  assert.equal(projectRows(changed, configured).length, 12);
});

test('clearing defaults and controlled filter/sort values preserve caller ownership', () => {
  const defaults = columns.map((column) => ({
    ...column,
    defaultFilteredValue: [true],
    defaultSortOrder: 'ascend' as const,
  }));
  const cleared = queryColumns(defaults, { filters: { name: null, active: [] }, sorts: [] });
  assert.equal(cleared[0].filteredValue, null);
  assert.deepEqual(cleared[1].filteredValue, []);
  assert.equal(cleared[0].sortOrder, null);
  const controlled = queryColumns([{ ...columns[0], sortOrder: 'descend', filteredValue: null }], {
    filters: { name: ['ignored'] },
    sorts: [],
  });
  assert.equal(controlled[0].sortOrder, 'descend');
  assert.equal(controlled[0].filteredValue, null);
});

test('multiple sort priority and stable ties retain row identity', () => {
  const rows: Row[] = [
    { id: 1, name: 'B', active: true },
    { id: 2, name: 'A', active: false },
    { id: 3, name: 'A', active: true },
    { id: 4, name: 'A', active: true },
  ];
  const sorted = projectRows(rows, [
    {
      key: 'name',
      sorter: { multiple: 1, compare: (a, b) => a.name.localeCompare(b.name) },
      sortOrder: 'ascend',
    },
    {
      key: 'active',
      sorter: { multiple: 2, compare: (a, b) => Number(a.active) - Number(b.active) },
      sortOrder: 'descend',
    },
  ]);
  assert.deepEqual(
    sorted.map((row) => row.id),
    [3, 4, 1, 2],
  );
});

test('explicit sort condition order overrides column multiple weights and clearing restores input order', () => {
  const rows: Row[] = [
    { id: 1, name: 'B', active: false },
    { id: 2, name: 'A', active: false },
    { id: 3, name: 'B', active: true },
    { id: 4, name: 'A', active: true },
  ];
  const sortable: DataTableColumn<Row>[] = [
    { key: 'name', sorter: { multiple: 1, compare: (a, b) => a.name.localeCompare(b.name) } },
    {
      key: 'active',
      sorter: { multiple: 100, compare: (a, b) => Number(a.active) - Number(b.active) },
    },
  ];
  const byName = queryColumns(sortable, {
    filters: {},
    sorts: [
      { key: 'name', order: 'ascend' },
      { key: 'active', order: 'descend' },
    ],
  });
  assert.deepEqual(
    projectRows(rows, byName).map((row) => row.id),
    [4, 2, 3, 1],
  );
  const byActive = queryColumns(sortable, {
    filters: {},
    sorts: [
      { key: 'active', order: 'descend' },
      { key: 'name', order: 'ascend' },
    ],
  });
  assert.deepEqual(
    projectRows(rows, byActive).map((row) => row.id),
    [4, 3, 2, 1],
  );
  const reversed = queryColumns(sortable, {
    filters: {},
    sorts: [
      { key: 'name', order: 'descend' },
      { key: 'active', order: 'ascend' },
    ],
  });
  assert.deepEqual(
    projectRows(rows, reversed).map((row) => row.id),
    [1, 3, 2, 4],
  );
  assert.deepEqual(projectRows(rows, queryColumns(sortable, { filters: {}, sorts: [] })), rows);
});

test('native menu string keys resolve back to numeric and boolean filter option values', () => {
  const rows: Row[] = [
    { id: 1, name: 'A', active: true },
    { id: 2, name: 'B', active: false },
  ];
  const columns: DataTableColumn<Row>[] = [
    {
      key: 'active',
      filters: [{ text: 'Group', value: 'group', children: [{ text: 'Yes', value: true }] }],
      filteredValue: ['true'],
      onFilter: (value, row) => row.active === value,
    },
    {
      key: 'id',
      filters: [{ text: 'One', value: 1 }],
      filteredValue: ['1'],
      onFilter: (value, row) => row.id === value,
    },
  ];
  assert.deepEqual(
    projectRows(rows, columns).map((row) => row.id),
    [1],
  );
});

test('column cache reconciles reordered, added, removed and hidden columns by stable key', () => {
  const original = defaultPreferences(columns);
  const saved = [
    { ...original[2], width: 240 },
    { ...original[0], visible: false },
    { key: 'removed', visible: true, fixed: false as const, width: null },
  ];
  const restored = reconcilePreferences(
    columns,
    parsePreferences(JSON.stringify({ version: 1, columns: saved })),
  );
  assert.deepEqual(
    restored.map((column) => column.key),
    ['name', 'active', 'id'],
  );
  assert.equal(restored[2].fixed, 'right');
  assert.equal(restored[2].width, 240);
  assert.equal(restored[0].visible, false);
  assert.ok(
    reconcilePreferences(
      columns,
      original.map((column) => ({ ...column, visible: false })),
    ).some((column) => column.visible),
  );
  assert.deepEqual(defaultPreferences(columns), original);
});

const grouped: ColumnPreference[] = [
  { key: 'left-a', fixed: 'left', visible: true, width: 120 },
  { key: 'left-b', fixed: 'left', visible: false, width: null },
  { key: 'middle-a', fixed: false, visible: true, width: 180 },
  { key: 'middle-b', fixed: false, visible: false, width: null },
  { key: 'right-a', fixed: 'right', visible: true, width: 96 },
  { key: 'right-b', fixed: 'right', visible: true, width: null },
];
const preferenceKeys = (value: ColumnPreference[]) => value.map((column) => column.key);

test('column groups preserve within-group order, hidden entries and widths without changing input', () => {
  const mixed = [grouped[5], grouped[3], grouped[1], grouped[4], grouped[0], grouped[2]];
  const before = structuredClone(mixed);
  const ordered = orderPreferences(mixed);
  assert.deepEqual(preferenceKeys(ordered), [
    'left-b',
    'left-a',
    'middle-b',
    'middle-a',
    'right-b',
    'right-a',
  ]);
  assert.equal(ordered[0].visible, false);
  assert.equal(ordered[1].width, 120);
  assert.deepEqual(mixed, before);
  assert.deepEqual(orderPreferences(ordered), ordered);
});

test('pinning, switching sides and unpinning append to the target group', () => {
  const pinned = pinColumn(grouped, 'middle-a', 'left');
  assert.deepEqual(preferenceKeys(pinned), [
    'left-a',
    'left-b',
    'middle-a',
    'middle-b',
    'right-a',
    'right-b',
  ]);
  assert.deepEqual(pinned[2], { ...grouped[2], fixed: 'left' });
  const switched = pinColumn(grouped, 'left-a', 'right');
  assert.deepEqual(preferenceKeys(switched), [
    'left-b',
    'middle-a',
    'middle-b',
    'right-a',
    'right-b',
    'left-a',
  ]);
  assert.equal(switched.at(-1)!.fixed, 'right');
  const unpinned = pinColumn(grouped, 'right-a', false);
  assert.deepEqual(preferenceKeys(unpinned), [
    'left-a',
    'left-b',
    'middle-a',
    'middle-b',
    'right-a',
    'right-b',
  ]);
  assert.equal(unpinned[4].fixed, false);
  const hidden = pinColumn(grouped, 'middle-b', 'right');
  assert.deepEqual(hidden.at(-1), { ...grouped[3], fixed: 'right' });
  assert.deepEqual(preferenceKeys(grouped), [
    'left-a',
    'left-b',
    'middle-a',
    'middle-b',
    'right-a',
    'right-b',
  ]);
  assert.equal(grouped[2].fixed, false);
});

test('reorder clamps both ends of every fixed group and keeps fixed states and hidden columns', () => {
  for (const [key, target, expected] of [
    ['left-a', 99, ['left-b', 'left-a', 'middle-a', 'middle-b', 'right-a', 'right-b']],
    ['left-b', 0, ['left-b', 'left-a', 'middle-a', 'middle-b', 'right-a', 'right-b']],
    ['middle-b', -10, ['left-a', 'left-b', 'middle-b', 'middle-a', 'right-a', 'right-b']],
    ['middle-a', 99, ['left-a', 'left-b', 'middle-b', 'middle-a', 'right-a', 'right-b']],
    ['right-b', 0, ['left-a', 'left-b', 'middle-a', 'middle-b', 'right-b', 'right-a']],
    ['right-a', 99, ['left-a', 'left-b', 'middle-a', 'middle-b', 'right-b', 'right-a']],
  ] as const) {
    const next = reorderColumn(grouped, key, target);
    assert.deepEqual(preferenceKeys(next), expected);
    for (const column of next) {
      assert.deepEqual(
        column,
        grouped.find((original) => original.key === column.key),
      );
    }
  }
  assert.deepEqual(preferenceKeys(grouped), [
    'left-a',
    'left-b',
    'middle-a',
    'middle-b',
    'right-a',
    'right-b',
  ]);
});

test('legacy mixed caches normalize into groups while retaining hidden preferences and new columns', () => {
  const schema: DataTableColumn<Row>[] = [
    { key: 'name', fixed: 'left' },
    { key: 'active' },
    { key: 'id', fixed: 'right' },
    { key: 'new-left', fixed: 'left' },
  ];
  const mixed: ColumnPreference[] = [
    { key: 'id', fixed: 'right', visible: true, width: 200 },
    { key: 'active', fixed: false, visible: false, width: 90 },
    { key: 'name', fixed: 'left', visible: true, width: 160 },
  ];
  const restored = reconcilePreferences(
    schema,
    parsePreferences(JSON.stringify({ version: 1, columns: mixed })),
  );
  assert.deepEqual(preferenceKeys(restored), ['name', 'new-left', 'active', 'id']);
  assert.deepEqual(restored[2], mixed[1]);
  assert.deepEqual(restored[3], mixed[0]);
  assert.deepEqual(preferenceKeys(reconcilePreferences(schema, [])), [
    'name',
    'new-left',
    'active',
    'id',
  ]);
});

test('corrupt, duplicate, unsupported and unsafe width caches are rejected', () => {
  const preference = defaultPreferences(columns)[0];
  for (const raw of [
    '{',
    'null',
    '{}',
    JSON.stringify({ version: 2, columns: [] }),
    JSON.stringify({ version: 1, columns: [preference, preference] }),
    ...[0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '100', null].map((width) =>
      JSON.stringify({ version: 1, columns: [{ ...preference, width, fixed: 'invalid' }] }),
    ),
  ]) {
    assert.deepEqual(parsePreferences(raw), [], raw);
  }
  for (const width of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '100']) {
    assert.deepEqual(
      parsePreferences(JSON.stringify({ version: 1, columns: [{ ...preference, width }] })),
      [],
    );
  }
});

test('measured automatic widths outside manual drag limits survive cache restore', () => {
  const preference = defaultPreferences(columns)[0];
  for (const width of [32, 1601, 2400, Number.MAX_SAFE_INTEGER]) {
    const saved = { ...preference, width };
    assert.deepEqual(parsePreferences(JSON.stringify({ version: 1, columns: [saved] })), [saved]);
  }
});

test('cache keys isolate accounts; reset only removes its own key; denied storage is recoverable', () => {
  const stored = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  });
  try {
    const settings = defaultPreferences(columns);
    assert.equal(savePreferences('accounts:one', settings), true);
    assert.equal(savePreferences('accounts:two', settings), true);
    assert.deepEqual(readPreferences('accounts:one'), settings);
    assert.equal(savePreferences('accounts:one', null), true);
    assert.equal(stored.has(columnStorageKey('accounts:one')), false);
    assert.equal(stored.has(columnStorageKey('accounts:two')), true);
    assert.deepEqual(readPreferences(), []);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    assert.deepEqual(readPreferences('denied'), []);
    assert.equal(savePreferences('denied', settings), false);
    assert.equal(savePreferences('denied', null), false);
    assert.equal(savePreferences(undefined, settings), true);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('unsorted resource tree rows retain their children for the native table expansion', () => {
  const leaf = { id: 'api', children: [] };
  const rows = [{ id: 'group', children: [{ id: 'menu', children: [leaf] }] }];
  const projected = projectRows(rows, [{ key: 'name', title: 'Name' }]);
  assert.equal(projected[0]?.children[0]?.children[0], leaf);
  assert.equal(projected[0], rows[0]);
});
