import type { RandomRollCallStudent } from '@halfacre/contracts';

export type { RandomRollCallStudent } from '@halfacre/contracts';

export type RandomRollCallMode = 'unique' | 'random';
export type RandomRollCallTheme = 'default' | 'cosmos' | 'apple';

export interface RandomRollCallDraw extends RandomRollCallStudent {
  drawId: string;
  drawnAt: string;
}

export interface RandomRollCallState {
  version: 1;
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
  return { version: 1, mode: 'unique', theme: 'default', history: [] };
}

export function randomRollCallStorageKey(accountId: string, classId: string): string {
  if (!accountId.trim() || !classId.trim()) throw new Error('保存随机点名需要账户和班级。');
  return `halfacre:random-roll-call:v1:${encodeURIComponent(accountId)}:${encodeURIComponent(classId)}`;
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
    isNonemptyString(value.id) &&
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
    value.version !== 1 ||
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
    throw new Error('无法读取浏览器中的随机点名记录，请检查浏览器存储权限后重试。', { cause });
  }
  if (raw === null) return createRandomRollCallState();

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new Error('本班随机点名记录已损坏，未自动清空；可手动重新开始本班点名。', { cause });
  }
  if (!isState(parsed)) {
    throw new Error('本班随机点名记录格式不受支持或已损坏，未自动清空；可手动重新开始本班点名。');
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
  if (!isState(state)) throw new Error('随机点名记录格式无效，未保存。');
  try {
    storage.setItem(key, JSON.stringify(state));
  } catch (cause) {
    throw new Error('随机点名记录未能保存，可能是浏览器存储已满或被禁用；本次操作未完成。', {
      cause,
    });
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
      throw new Error('随机数来源无效，本次点名未完成。');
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
    throw new Error('随机点名结果格式无效，本次点名未完成。');
  }
  return { ...state, history: [...state.history, draw] };
}
