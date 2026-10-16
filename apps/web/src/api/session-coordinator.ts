import { refreshSessionSchema, type SessionSnapshot, type Success } from '@halfacre/contracts';
import { rawRequest, RequestError } from './transport';

const LOCK = 'halfacre:auth';
const ROTATION = 'halfacre:auth:rotation';
let snapshot: SessionSnapshot | null = null;
let generation = 0;
let recovery: Promise<SessionSnapshot> | null = null;
const listeners = new Set<(value: SessionSnapshot | null) => void>();
let channel: BroadcastChannel | null = null;
let pendingRotation: { id: string; stored: boolean } | null = null;

export const getSessionSnapshot = () => snapshot;
export const getSessionGeneration = () => generation;
export const advanceSessionGeneration = () => {
  generation += 1;
};
export function subscribeSession(listener: (value: SessionSnapshot | null) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function acceptSession(next: SessionSnapshot | null, broadcast = true) {
  const previous = snapshot;
  if (previous?.session.id !== next?.session.id) generation += 1;
  snapshot = next;
  listeners.forEach((listener) => listener(next));
  if (
    broadcast &&
    (previous?.session.id !== next?.session.id ||
      previous?.session.tokenRevision !== next?.session.tokenRevision ||
      previous?.authorizationRevision !== next?.authorizationRevision)
  ) {
    channel?.postMessage({
      sessionId: next?.session.id ?? null,
      tokenRevision: next?.session.tokenRevision ?? null,
    });
  }
}
export function startSessionNotifications(onChange: () => void) {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  channel = new BroadcastChannel(LOCK);
  const activeChannel = channel;
  activeChannel.onmessage = () => onChange();
  return () => {
    activeChannel.close();
    if (channel === activeChannel) channel = null;
  };
}
export const isAuthenticationFailure = (cause: unknown): cause is RequestError =>
  cause instanceof RequestError &&
  cause.status === 401 &&
  [
    'ACCESS_TOKEN_EXPIRED',
    'ACCESS_TOKEN_MISSING',
    'ACCESS_TOKEN_INVALID',
    'SESSION_REVOKED',
    'REFRESH_TOKEN_EXPIRED',
    'REFRESH_TOKEN_INVALID',
    'ACCOUNT_DISABLED',
  ].includes(cause.code);

export async function withAuthenticationLock<T>(operation: () => Promise<T>): Promise<T> {
  if (!globalThis.navigator?.locks) throw new RequestError({ code: 'SERVICE_UNAVAILABLE' }, 503);
  return navigator.locks.request(LOCK, operation);
}
function clearRotation() {
  pendingRotation = null;
  try {
    localStorage.removeItem(ROTATION);
  } catch {
    /* Storage may be disabled. */
  }
}
function rotationId() {
  try {
    const saved = JSON.parse(localStorage.getItem(ROTATION) ?? 'null') as { id?: unknown } | null;
    const parsed = refreshSessionSchema.safeParse({ rotationId: saved?.id });
    // Only the server knows the configured receipt window. Keep uncertain attempts until resolved.
    if (parsed.success) {
      pendingRotation = { id: parsed.data.rotationId, stored: true };
      return pendingRotation.id;
    }
    // Another page may have completed a persisted attempt. Do not revive its removed record.
    if (pendingRotation?.stored) pendingRotation = null;
  } catch {
    // A denied read must not discard this page's uncertain attempt.
  }
  if (pendingRotation) return pendingRotation.id;
  const id = crypto.randomUUID();
  pendingRotation = { id, stored: false };
  try {
    localStorage.setItem(ROTATION, JSON.stringify({ id }));
    pendingRotation.stored = true;
  } catch {
    // Memory preserves same-page recovery; cross-page recovery requires persistent storage.
  }
  return id;
}

function checkExpected(next: SessionSnapshot, expected?: string) {
  acceptSession(next);
  if (expected && next.session.id !== expected)
    throw new RequestError({ code: 'SESSION_CHANGED' }, 409);
  return next;
}
/** Called only while holding the browser lock. Never recursively uses request(). */
async function resolveSession(expected?: string, allowRefresh = true): Promise<SessionSnapshot> {
  try {
    const next = await rawRequest<SessionSnapshot>('/auth/me');
    clearRotation();
    return checkExpected(next, expected);
  } catch (cause) {
    if (!isAuthenticationFailure(cause)) throw cause;
    if (!allowRefresh) {
      if (!expected || snapshot?.session.id === expected) acceptSession(null);
      throw cause;
    }
  }
  try {
    const next = await rawRequest<SessionSnapshot>('/auth/refresh', {
      method: 'POST',
      body: { rotationId: rotationId() },
      expectedSession: expected,
    });
    clearRotation();
    return checkExpected(next, expected);
  } catch (cause) {
    if (
      !isAuthenticationFailure(cause) &&
      !(
        cause instanceof RequestError &&
        (cause.code === 'REFRESH_STALE' || cause.code === 'SESSION_CHANGED')
      )
    )
      throw cause;
    // A failed old request must not clear a newer Cookie installed by another page.
    try {
      const current = await rawRequest<SessionSnapshot>('/auth/me');
      clearRotation();
      return checkExpected(current, expected);
    } catch (verification) {
      if (!isAuthenticationFailure(verification)) throw verification;
      clearRotation();
      if (!expected || snapshot?.session.id === expected) acceptSession(null);
      throw cause;
    }
  }
}
export async function recoverSession(expected?: string) {
  recovery ??= withAuthenticationLock(() => resolveSession()).finally(() => {
    recovery = null;
  });
  const next = await recovery;
  if (expected && next.session.id !== expected)
    throw new RequestError({ code: 'SESSION_CHANGED' }, 409);
  return next;
}
export function verifySession(expected?: string) {
  return withAuthenticationLock(() => resolveSession(expected, false));
}
export async function login(body: { username: string; password: string }) {
  return withAuthenticationLock(async () => {
    const next = await rawRequest<SessionSnapshot>('/auth/login', { method: 'POST', body });
    clearRotation();
    acceptSession(next);
    return next;
  });
}
/** No refresh is necessary for logout: the server also accepts the refresh Cookie. */
async function verifyLogoutIdentity(expected?: string) {
  try {
    checkExpected(await rawRequest<SessionSnapshot>('/auth/me'), expected);
  } catch (cause) {
    if (!isAuthenticationFailure(cause)) throw cause;
  }
}
export function logout() {
  const expected = snapshot?.session.id;
  return withAuthenticationLock(async () => {
    await verifyLogoutIdentity(expected);
    const result = await rawRequest<Success>('/auth/logout', {
      method: 'POST',
      expectedSession: expected,
    });
    clearRotation();
    acceptSession(null);
    return result;
  });
}
export function revokeOwnSession(id?: string) {
  const expected = snapshot?.session.id;
  return withAuthenticationLock(async () => {
    await resolveSession(expected);
    const result = await rawRequest<Success>(
      id ? `/auth/sessions/${encodeURIComponent(id)}` : '/auth/logout-all',
      {
        method: id ? 'DELETE' : 'POST',
        expectedSession: expected,
      },
    );
    if (!id || id === expected) {
      // Explicit logout clears Cookie paths after a current-session DELETE as well.
      if (id)
        await rawRequest<Success>('/auth/logout', { method: 'POST', expectedSession: expected });
      clearRotation();
      acceptSession(null);
    }
    return result;
  });
}
export class PasswordLogoutError extends Error {
  constructor(public cause: unknown) {
    super('PASSWORD_UPDATED_LOGOUT_FAILED');
  }
}
export function changePassword(body: { currentPassword: string; newPassword: string }) {
  const expected = snapshot?.session.id;
  return withAuthenticationLock(async () => {
    await resolveSession(expected);
    await rawRequest('/auth/change-password', { method: 'POST', body, expectedSession: expected });
    try {
      await rawRequest('/auth/logout', { method: 'POST', expectedSession: expected });
      clearRotation();
      acceptSession(null);
    } catch (cause) {
      throw new PasswordLogoutError(cause);
    }
  });
}
