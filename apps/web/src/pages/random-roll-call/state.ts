import { entityIdSchema } from '@halfacre/contracts';
import { ApplicationError } from '../../common/errors.ts';
import type { RandomRollCallStudent } from '@halfacre/contracts';

export type { RandomRollCallStudent } from '@halfacre/contracts';

export type RandomRollCallMode = 'unique' | 'random';
export type RandomRollCallTheme = 'default' | 'cosmos' | 'apple';

export interface RandomRollCallDraw extends RandomRollCallStudent {
  drawId: string;
  drawnAt: string;
}

export interface RandomRollCallState {
  version: 2;
  mode: RandomRollCallMode;
  theme: RandomRollCallTheme;
  history: RandomRollCallDraw[];
}

interface DrawOptions {
  randomUint32?: () => number;
  drawId?: string;
  drawnAt?: string;
}

const UINT32_RANGE = 2 ** 32;

export function createRandomRollCallState(): RandomRollCallState {
  return { version: 2, mode: 'unique', theme: 'default', history: [] };
}

export function randomRollCallStorageKey(accountId: string, classId: string): string {
  if (!entityIdSchema.safeParse(accountId).success || !entityIdSchema.safeParse(classId).success)
    throw new ApplicationError({ code: 'RANDOM_INVALID_SCOPE' });
  return `halfacre:random-roll-call:v2:${encodeURIComponent(accountId)}:${encodeURIComponent(classId)}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return (
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
  );
}

function isNonemptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function isDraw(value: unknown): value is RandomRollCallDraw {
  return (
    isObject(value) &&
    hasExactKeys(value, ['id', 'name', 'studentNumber', 'drawId', 'drawnAt']) &&
    entityIdSchema.safeParse(value.id).success &&
    isNonemptyString(value.name) &&
    typeof value.studentNumber === 'string' &&
    isNonemptyString(value.drawId) &&
    isTimestamp(value.drawnAt)
  );
}

function isState(value: unknown): value is RandomRollCallState {
  if (
    !isObject(value) ||
    !hasExactKeys(value, ['version', 'mode', 'theme', 'history']) ||
    value.version !== 2 ||
    (value.mode !== 'unique' && value.mode !== 'random') ||
    (value.theme !== 'default' && value.theme !== 'cosmos' && value.theme !== 'apple') ||
    !Array.isArray(value.history) ||
    !value.history.every(isDraw)
  ) {
    return false;
  }
  return new Set(value.history.map((draw) => draw.drawId)).size === value.history.length;
}

export function readRandomRollCallState(
  storage: Pick<Storage, 'getItem'>,
  accountId: string,
  classId: string,
): RandomRollCallState {
  const key = randomRollCallStorageKey(accountId, classId);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch (cause) {
    throw new ApplicationError({ code: 'STORAGE_READ_FAILED' }, { cause });
  }
  if (raw === null) return createRandomRollCallState();

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new ApplicationError({ code: 'STORAGE_CORRUPTED' }, { cause });
  }
  if (!isState(parsed)) {
    throw new ApplicationError({ code: 'STORAGE_UNSUPPORTED' });
  }
  return parsed;
}

export function saveRandomRollCallState(
  storage: Pick<Storage, 'setItem'>,
  accountId: string,
  classId: string,
  state: RandomRollCallState,
): void {
  const key = randomRollCallStorageKey(accountId, classId);
  if (!isState(state)) throw new ApplicationError({ code: 'RANDOM_INVALID_STATE' });
  try {
    storage.setItem(key, JSON.stringify(state));
  } catch (cause) {
    throw new ApplicationError(
      { code: 'STORAGE_WRITE_FAILED' },
      {
        cause,
      },
    );
  }
}

export function getEligibleStudents(
  state: RandomRollCallState,
  roster: readonly RandomRollCallStudent[],
): RandomRollCallStudent[] {
  if (state.mode === 'random') return [...roster];
  const drawnIds = new Set(state.history.map((draw) => draw.id));
  return roster.filter((student) => !drawnIds.has(student.id));
}

function randomUint32(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

function chooseIndex(count: number, nextUint32: () => number): number {
  // Reject the short remainder before modulo so every student has equal probability.
  const limit = Math.floor(UINT32_RANGE / count) * count;
  let value: number;
  do {
    value = nextUint32();
    if (!Number.isInteger(value) || value < 0 || value >= UINT32_RANGE) {
      throw new ApplicationError({ code: 'RANDOM_INVALID_SOURCE' });
    }
  } while (value >= limit);
  return value % count;
}

export function drawRandomStudent(
  state: RandomRollCallState,
  roster: readonly RandomRollCallStudent[],
  options: DrawOptions = {},
): RandomRollCallState | null {
  const eligible = getEligibleStudents(state, roster);
  if (eligible.length === 0) return null;
  const student = eligible[chooseIndex(eligible.length, options.randomUint32 ?? randomUint32)];
  const draw: RandomRollCallDraw = {
    id: student.id,
    name: student.name,
    studentNumber: student.studentNumber,
    drawId: options.drawId ?? crypto.randomUUID(),
    drawnAt: options.drawnAt ?? new Date().toISOString(),
  };
  if (!isDraw(draw) || state.history.some((previous) => previous.drawId === draw.drawId)) {
    throw new ApplicationError({ code: 'RANDOM_INVALID_RESULT' });
  }
  return { ...state, history: [...state.history, draw] };
}
