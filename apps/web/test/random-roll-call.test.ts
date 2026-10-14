import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createRandomRollCallState,
  drawRandomStudent,
  getEligibleStudents,
  randomRollCallStorageKey,
  readRandomRollCallState,
  saveRandomRollCallState,
  type RandomRollCallState,
} from '../src/pages/random-roll-call/state.ts';

const roster = [
  { id: '910000000000000016', name: '张三', studentNumber: '001' },
  { id: '910000000000000017', name: '张三', studentNumber: '002' },
  { id: '910000000000000018', name: '李四', studentNumber: '' },
];
const drawnAt = '2026-10-01T03:00:00.000Z';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function draw(state: RandomRollCallState, value = 0, drawId = `draw-${state.history.length}`) {
  const next = drawRandomStudent(state, roster, { randomUint32: () => value, drawId, drawnAt });
  assert.ok(next);
  return next;
}

test('a new class defaults to unique mode and the default theme without writing storage', () => {
  const storage = memoryStorage();
  const state = readRandomRollCallState(storage, '910000000000000000', '910000000000000014');
  assert.deepEqual(state, { version: 2, mode: 'unique', theme: 'default', history: [] });
  assert.equal(
    storage.getItem(randomRollCallStorageKey('910000000000000000', '910000000000000014')),
    null,
  );
  assert.notEqual(createRandomRollCallState().history, createRandomRollCallState().history);
});

test('saved draws, mode and theme survive new reads and stay isolated by account and class', () => {
  const storage = memoryStorage();
  const state = { ...draw(createRandomRollCallState()), theme: 'cosmos' as const };
  saveRandomRollCallState(storage, '910000000000000000', '910000000000000014', state);
  const restored = readRandomRollCallState(storage, '910000000000000000', '910000000000000014');
  assert.deepEqual(restored, state);
  assert.notEqual(restored, state);
  assert.deepEqual(
    readRandomRollCallState(storage, '910000000000000001', '910000000000000014').history,
    [],
  );
  assert.deepEqual(
    readRandomRollCallState(storage, '910000000000000000', '910000000000000015').history,
    [],
  );
  assert.throws(() => randomRollCallStorageKey('a:b', 'c'), /RANDOM_INVALID_SCOPE/);
  assert.throws(() => randomRollCallStorageKey('', '910000000000000014'), /RANDOM_INVALID_SCOPE/);
});

test('unique mode exhausts student identities while allowing students with the same name', () => {
  let state = createRandomRollCallState();
  state = draw(state);
  state = draw(state);
  state = draw(state);
  assert.deepEqual(
    state.history.map((item) => item.id),
    roster.map((student) => student.id),
  );
  assert.deepEqual(
    state.history.map((item) => item.name),
    ['张三', '张三', '李四'],
  );
  assert.equal(
    drawRandomStudent(state, roster, {
      randomUint32: () => assert.fail('an exhausted roster must not request randomness'),
    }),
    null,
  );
  assert.equal(drawRandomStudent(createRandomRollCallState(), []), null);
});

test('random mode can repeat and switching back to unique retains every previous exclusion', () => {
  let state: RandomRollCallState = { ...createRandomRollCallState(), mode: 'random' };
  state = draw(state);
  state = draw(state);
  state = draw(state, 1);
  assert.deepEqual(
    state.history.map((item) => item.id),
    ['910000000000000016', '910000000000000016', '910000000000000017'],
  );
  assert.deepEqual(getEligibleStudents(state, roster), roster);
  state = { ...state, mode: 'unique' };
  assert.deepEqual(getEligibleStudents(state, roster), [roster[2]]);
  const completed = draw(state);
  assert.equal(completed.history.length, 4);
  assert.deepEqual(getEligibleStudents(completed, roster), []);
});

test('draws are immutable snapshots; roster edits, removals and additions only affect future candidates', () => {
  const source = roster.map((student) => ({ ...student }));
  const original = createRandomRollCallState();
  const state = drawRandomStudent(original, source, {
    randomUint32: () => 0,
    drawId: 'one',
    drawnAt,
  });
  assert.ok(state);
  source[0].name = '新姓名';
  source[0].studentNumber = '新学号';
  assert.deepEqual(original.history, []);
  assert.deepEqual(state.history[0], { ...roster[0], drawId: 'one', drawnAt });
  assert.deepEqual(getEligibleStudents(state, source), source.slice(1));
  const newcomer = { id: '910000000000000019', name: '新同学', studentNumber: '004' };
  assert.deepEqual(getEligibleStudents(state, [source[0], newcomer]), [newcomer]);
  assert.deepEqual(getEligibleStudents(state, []), []);
  assert.equal(state.history.length, 1);
});

test('rejection sampling discards the biased uint32 remainder before selecting a student', () => {
  const values = [2 ** 32 - 1, 2];
  const state = drawRandomStudent(createRandomRollCallState(), roster, {
    randomUint32: () => {
      const value = values.shift();
      assert.notEqual(value, undefined);
      return value!;
    },
    drawId: 'unbiased-draw',
    drawnAt,
  });
  assert.deepEqual(values, []);
  assert.equal(state?.history[0].id, '910000000000000018');
});

test('the last uint32 value remains usable when the candidate count divides the uint32 range', () => {
  const state = drawRandomStudent(createRandomRollCallState(), roster.slice(0, 2), {
    randomUint32: () => 2 ** 32 - 1,
    drawId: 'last-value',
    drawnAt,
  });
  assert.equal(state?.history[0].id, '910000000000000017');
});

test('invalid randomness, metadata and duplicate draw IDs fail without changing state', () => {
  const state = draw(createRandomRollCallState());
  const before = structuredClone(state);
  for (const value of [-1, 2 ** 32, NaN, 0.25, Infinity]) {
    assert.throws(() => draw(state, value), /RANDOM_INVALID_SOURCE/);
  }
  assert.throws(() => draw(state, 0, state.history[0].drawId), /RANDOM_INVALID_RESULT/);
  assert.throws(
    () => drawRandomStudent(state, roster, { randomUint32: () => 0, drawnAt: 'yesterday' }),
    /RANDOM_INVALID_RESULT/,
  );
  assert.deepEqual(state, before);
});

test('the production entropy path creates a valid persistent snapshot', () => {
  const storage = memoryStorage();
  const state = drawRandomStudent(createRandomRollCallState(), roster);
  assert.ok(state);
  assert.ok(roster.some((student) => student.id === state.history[0].id));
  assert.match(state.history[0].drawId, /^[0-9a-f-]{36}$/);
  saveRandomRollCallState(storage, '910000000000000000', '910000000000000014', state);
  assert.deepEqual(
    readRandomRollCallState(storage, '910000000000000000', '910000000000000014'),
    state,
  );
});

test('malformed or unsupported stored state throws and never clears the original content', () => {
  const storage = memoryStorage();
  const key = randomRollCallStorageKey('910000000000000000', '910000000000000014');
  const good = draw(createRandomRollCallState());
  const invalidValues = [
    '{broken',
    'null',
    '[]',
    JSON.stringify({ ...good, version: 1 }),
    JSON.stringify({ ...good, mode: 'unknown' }),
    JSON.stringify({ ...good, theme: 'unknown' }),
    JSON.stringify({ ...good, history: {} }),
    JSON.stringify({ ...good, unexpected: true }),
    JSON.stringify({ ...good, history: [null] }),
    JSON.stringify({ ...good, history: [{ ...good.history[0], id: '' }] }),
    JSON.stringify({ ...good, history: [{ ...good.history[0], name: ' ' }] }),
    JSON.stringify({ ...good, history: [{ ...good.history[0], studentNumber: 1 }] }),
    JSON.stringify({ ...good, history: [{ ...good.history[0], drawnAt: '2026-02-30' }] }),
    JSON.stringify({ ...good, history: [{ ...good.history[0], unexpected: true }] }),
    JSON.stringify({ ...good, history: [good.history[0], good.history[0]] }),
  ];
  for (const raw of invalidValues) {
    storage.setItem(key, raw);
    assert.throws(
      () => readRandomRollCallState(storage, '910000000000000000', '910000000000000014'),
      /STORAGE_CORRUPTED|STORAGE_UNSUPPORTED/,
    );
    assert.equal(storage.getItem(key), raw);
  }
});

test('storage denial and quota failures are visible and leave the last saved draw unchanged', () => {
  const storage = memoryStorage();
  const state = draw(createRandomRollCallState());
  saveRandomRollCallState(storage, '910000000000000000', '910000000000000014', state);
  const failure = new Error('quota');
  assert.throws(
    () =>
      saveRandomRollCallState(
        {
          setItem: () => {
            throw failure;
          },
        },
        '910000000000000000',
        '910000000000000014',
        draw(state),
      ),
    (error: unknown) =>
      error instanceof Error &&
      /STORAGE_WRITE_FAILED/.test(error.message) &&
      error.cause === failure,
  );
  assert.deepEqual(
    readRandomRollCallState(storage, '910000000000000000', '910000000000000014'),
    state,
  );
  assert.throws(
    () =>
      readRandomRollCallState(
        {
          getItem: () => {
            throw failure;
          },
        },
        '910000000000000000',
        '910000000000000014',
      ),
    (error: unknown) =>
      error instanceof Error &&
      /STORAGE_READ_FAILED/.test(error.message) &&
      error.cause === failure,
  );
});

test('history is neither expired nor silently truncated, even after many draws', () => {
  const storage = memoryStorage();
  const state: RandomRollCallState = {
    ...createRandomRollCallState(),
    mode: 'random',
    theme: 'apple',
    history: Array.from({ length: 2000 }, (_, index) => ({
      ...roster[index % roster.length],
      drawId: `old-${index}`,
      drawnAt: '2001-01-01T00:00:00.000Z',
    })),
  };
  saveRandomRollCallState(storage, '910000000000000000', '910000000000000014', state);
  const restored = readRandomRollCallState(storage, '910000000000000000', '910000000000000014');
  const next = draw(restored);
  saveRandomRollCallState(storage, '910000000000000000', '910000000000000014', next);
  const final = readRandomRollCallState(storage, '910000000000000000', '910000000000000014');
  assert.equal(final.history.length, 2001);
  assert.deepEqual(final.history[0], state.history[0]);
  assert.deepEqual(final.history.at(-1), { ...roster[0], drawId: 'draw-2000', drawnAt });
});

test('an explicit reset can replace damaged content and resets only the targeted class', () => {
  const storage = memoryStorage();
  const state = { ...draw(createRandomRollCallState()), theme: 'apple' as const };
  saveRandomRollCallState(storage, '910000000000000000', '910000000000000015', state);
  storage.setItem(randomRollCallStorageKey('910000000000000000', '910000000000000014'), '{broken');
  saveRandomRollCallState(
    storage,
    '910000000000000000',
    '910000000000000014',
    createRandomRollCallState(),
  );
  assert.deepEqual(
    readRandomRollCallState(storage, '910000000000000000', '910000000000000014').history,
    [],
  );
  assert.deepEqual(
    readRandomRollCallState(storage, '910000000000000000', '910000000000000015'),
    state,
  );
  saveRandomRollCallState(storage, '910000000000000000', '910000000000000015', {
    ...state,
    history: [],
  });
  assert.deepEqual(readRandomRollCallState(storage, '910000000000000000', '910000000000000015'), {
    ...state,
    history: [],
  });
});
