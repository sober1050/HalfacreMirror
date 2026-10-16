import assert from 'node:assert/strict';
import { test } from 'node:test';
import { request, RequestError, advanceSessionGeneration } from '../src/api/client.ts';

test('request enforces machine errors, valid JSON and session-generation isolation', async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const events = new EventTarget();
  let expired = 0;
  let accessChanges = 0;
  events.addEventListener('session-expired', () => expired++);
  events.addEventListener('access-changed', () => accessChanges++);
  Object.defineProperty(globalThis, 'window', { configurable: true, value: events });
  try {
    let resolve!: (value: Response) => void;
    globalThis.fetch = () =>
      new Promise<Response>((next) => {
        resolve = next;
      });
    const old = request('/classes');
    advanceSessionGeneration();
    resolve(Response.json({ code: 'UNAUTHENTICATED', traceId: 'old' }, { status: 401 }));
    await assert.rejects(
      old,
      (error: unknown) => error instanceof RequestError && error.code === 'UNAUTHENTICATED',
    );
    assert.equal(expired, 0);
    globalThis.fetch = async () =>
      Response.json({ code: 'UNAUTHENTICATED', traceId: 'current' }, { status: 401 });
    await assert.rejects(request('/classes'), RequestError);
    assert.equal(expired, 1);
    await assert.rejects(request('/auth/login'), RequestError);
    assert.equal(expired, 1);
    globalThis.fetch = async () => Response.json({ code: 'FORBIDDEN' }, { status: 403 });
    await assert.rejects(request('/roles'), RequestError);
    assert.equal(accessChanges, 1);
    assert.equal(expired, 1);
    await assert.rejects(request('/auth/me'), RequestError);
    assert.equal(accessChanges, 1);
    globalThis.fetch = () =>
      new Promise<Response>((next) => {
        resolve = next;
      });
    const oldForbidden = request('/resources');
    advanceSessionGeneration();
    resolve(Response.json({ code: 'FORBIDDEN' }, { status: 403 }));
    await assert.rejects(oldForbidden, RequestError);
    assert.equal(accessChanges, 1);
    globalThis.fetch = async () =>
      Response.json(
        { code: 'VALIDATION_FAILED', issues: [{ path: null }], traceId: 'malformed' },
        { status: 400 },
      );
    await assert.rejects(
      request('/classes'),
      (error: unknown) =>
        error instanceof RequestError && error.code === 'INVALID_RESPONSE' && !error.issues,
    );
    globalThis.fetch = async () => new Response('<html>proxy failure</html>', { status: 200 });
    await assert.rejects(
      request('/classes'),
      (error: unknown) => error instanceof RequestError && error.code === 'INVALID_RESPONSE',
    );
    globalThis.fetch = async () => {
      throw new TypeError('private network details');
    };
    await assert.rejects(
      request('/classes'),
      (error: unknown) =>
        error instanceof RequestError &&
        error.code === 'NETWORK_ERROR' &&
        !error.message.includes('private'),
    );
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(request('/classes', { signal: abort.signal }), TypeError);
    globalThis.fetch = async (_url, init) => {
      assert.equal(init?.credentials, 'same-origin');
      assert.equal(new Headers(init?.headers).get('X-Requested-With'), 'HalfacreMirror');
      assert.equal(init?.body, '{"id":"9223372036854775807"}');
      return Response.json({ id: '9223372036854775807' });
    };
    assert.deepEqual(
      await request('/classes', { method: 'POST', body: { id: '9223372036854775807' } }),
      { id: '9223372036854775807' },
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
