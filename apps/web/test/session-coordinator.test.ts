import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SessionSnapshot } from '@halfacre/contracts';
import { request, RequestError } from '../src/api/client.ts';
import {
  acceptSession,
  getSessionSnapshot,
  recoverSession,
  login,
  logout,
} from '../src/api/session-coordinator.ts';

const state = (id = '1', tokenRevision = 1): SessionSnapshot => ({
  user: {
    id,
    username: 'teacher',
    displayName: 'Teacher',
    roles: [],
    isAdmin: false,
    resources: [],
    actionKeys: [],
  },
  authorizationRevision: '1',
  session: {
    id,
    tokenRevision,
    accessExpiresAt: '2030-01-01T00:00:00.000Z',
    refreshExpiresAt: '2030-01-02T00:00:00.000Z',
    absoluteExpiresAt: '2030-02-01T00:00:00.000Z',
  },
});
const failed = (code: string, status = 401) => Response.json({ code, traceId: 'test' }, { status });

async function environment(run: () => Promise<void>) {
  const fetch = globalThis.fetch;
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const window = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let tail = Promise.resolve();
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      locks: {
        request: (_name: string, callback: () => Promise<unknown>) => {
          const next = tail.then(callback);
          tail = next.then(
            () => undefined,
            () => undefined,
          );
          return next;
        },
      },
    },
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
  });
  acceptSession(state());
  try {
    await run();
  } finally {
    acceptSession(null);
    globalThis.fetch = fetch;
    for (const [name, descriptor] of [
      ['navigator', navigator],
      ['window', window],
      ['localStorage', storage],
    ] as const)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
  }
}

test('concurrent expired writes share one rotation and retry once with the expected session', async () => {
  await environment(async () => {
    let refreshes = 0;
    let writes = 0;
    let renewed = false;
    globalThis.fetch = async (url, init) => {
      if (url === '/api/auth/me')
        return renewed ? Response.json(state('1', 2)) : failed('ACCESS_TOKEN_EXPIRED');
      if (url === '/api/auth/refresh') {
        refreshes++;
        renewed = true;
        return Response.json(state('1', 2));
      }
      writes++;
      assert.equal(new Headers(init?.headers).get('X-Expected-Session'), '1');
      return renewed ? Response.json({ ok: true }) : failed('ACCESS_TOKEN_EXPIRED');
    };
    await Promise.all([
      request('/classes', { method: 'POST' }),
      request('/roles', { method: 'POST' }),
    ]);
    assert.equal(refreshes, 1);
    assert.equal(writes, 4);
    assert.equal(getSessionSnapshot()?.session.tokenRevision, 2);
  });
});

test('refresh network failure preserves identity and reuses the pending rotation ID', async () => {
  await environment(async () => {
    const ids: string[] = [];
    let fail = true;
    globalThis.fetch = async (url, init) => {
      if (url === '/api/auth/me') return failed('ACCESS_TOKEN_MISSING');
      ids.push(JSON.parse(String(init?.body)).rotationId as string);
      if (fail) throw new TypeError('offline');
      return Response.json(state('1', 2));
    };
    await assert.rejects(recoverSession('1'), RequestError);
    assert.equal(getSessionSnapshot()?.session.id, '1');
    fail = false;
    await recoverSession('1');
    assert.equal(ids.length, 2);
    assert.equal(ids[0], ids[1]);
  });
});

test('a different session discovered under the lock cancels the original write', async () => {
  await environment(async () => {
    let writes = 0;
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/me') return Response.json(state('2'));
      writes++;
      return failed('ACCESS_TOKEN_INVALID');
    };
    await assert.rejects(
      request('/classes', { method: 'POST' }),
      (error: unknown) => error instanceof RequestError && error.code === 'SESSION_CHANGED',
    );
    assert.equal(writes, 1);
    assert.equal(getSessionSnapshot()?.session.id, '2');
  });
});

test('a second rejected request is not retried again and a valid newer session is preserved', async () => {
  await environment(async () => {
    let writes = 0;
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/me') return Response.json(state('1', 2));
      writes++;
      return failed('ACCESS_TOKEN_INVALID');
    };
    await assert.rejects(request('/classes', { method: 'POST' }), RequestError);
    assert.equal(writes, 2);
    assert.equal(getSessionSnapshot()?.session.id, '1');
  });
});

test('login waits for an in-flight logout; cookie-writing requests do not overlap', async () => {
  await environment(async () => {
    let finish!: () => void;
    let started!: () => void;
    const began = new Promise<void>((resolve) => {
      started = resolve;
    });
    const calls: string[] = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (url === '/api/auth/me') return Response.json(state());
      if (url === '/api/auth/logout') {
        started();
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return Response.json({ ok: true });
      }
      return Response.json(state('2'));
    };
    const exiting = logout();
    await began;
    const signingIn = login({ username: 'new', password: 'new-password' });
    await Promise.resolve();
    assert.equal(calls.includes('/api/auth/login'), false);
    finish();
    await Promise.all([exiting, signingIn]);
    assert.equal(getSessionSnapshot()?.session.id, '2');
  });
});

test('permission errors and unknown write outcomes never trigger authentication replay', async () => {
  await environment(async () => {
    for (const response of [failed('FORBIDDEN', 403), failed('SERVICE_UNAVAILABLE', 503)]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return response.clone();
      };
      await assert.rejects(request('/classes', { method: 'POST' }), RequestError);
      assert.equal(calls, 1);
      assert.equal(getSessionSnapshot()?.session.id, '1');
    }
  });
});

test('a late old 401 cannot refresh or clear a later login', async () => {
  await environment(async () => {
    let finish!: (response: Response) => void;
    let calls = 0;
    globalThis.fetch = () => {
      calls++;
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    };
    const old = request('/classes', { method: 'POST' });
    acceptSession(state('2'));
    finish(failed('ACCESS_TOKEN_INVALID'));
    await assert.rejects(old, RequestError);
    assert.equal(calls, 1);
    assert.equal(getSessionSnapshot()?.session.id, '2');
  });
});

test('a stale refresh conflict verifies current cookies and preserves a successful rotation', async () => {
  await environment(async () => {
    let probes = 0;
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/me')
        return ++probes === 1 ? failed('ACCESS_TOKEN_INVALID') : Response.json(state('1', 2));
      return failed('REFRESH_STALE', 409);
    };
    await recoverSession('1');
    assert.equal(getSessionSnapshot()?.session.tokenRevision, 2);
  });
});

test('only a confirmed invalid refresh and rechecked invalid access clears local identity', async () => {
  await environment(async () => {
    let probes = 0;
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/me') {
        probes++;
        return failed('ACCESS_TOKEN_INVALID');
      }
      return failed('REFRESH_TOKEN_EXPIRED');
    };
    await assert.rejects(recoverSession('1'), RequestError);
    assert.equal(probes, 2);
    assert.equal(getSessionSnapshot(), null);
  });
});

test('unknown write network outcomes are not replayed and do not sign out', async () => {
  await environment(async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      throw new TypeError('connection reset');
    };
    await assert.rejects(request('/classes', { method: 'POST' }), RequestError);
    assert.equal(calls, 1);
    assert.equal(getSessionSnapshot()?.session.id, '1');
  });
});

test('successful pending projection exposes one scoped notification; applied success stays quiet', async () => {
  await environment(async () => {
    const notifications: unknown[] = [];
    window.addEventListener('identity-sync-pending', (event) => {
      notifications.push((event as CustomEvent).detail);
    });
    for (const sync of ['applied', 'pending']) {
      globalThis.fetch = async () =>
        Response.json(
          { ok: true },
          {
            headers: {
              'X-Identity-Revision': '8',
              'X-Identity-Sync': sync,
            },
          },
        );
      assert.deepEqual(await request('/roles/1/resources', { method: 'PUT' }), { ok: true });
    }
    assert.deepEqual(notifications, [{ revision: '8', sessionId: '1' }]);
  });
});

test('a lost response keeps the same rotation ID beyond 120 seconds for a longer server receipt window', async () => {
  await environment(async () => {
    const ids: string[] = [];
    const originalNow = Date.now;
    let elapsed = 0;
    Date.now = () => originalNow() + elapsed;
    try {
      globalThis.fetch = async (url, init) => {
        if (url === '/api/auth/me') return failed('ACCESS_TOKEN_INVALID');
        const id = JSON.parse(String(init?.body)).rotationId as string;
        ids.push(id);
        if (ids.length === 1) throw new TypeError('rotation response lost');
        // A server configured with a 300-second receipt still accepts the original attempt.
        return elapsed < 300_000 && id === ids[0]
          ? Response.json(state('1', 2))
          : failed('REFRESH_STALE', 409);
      };
      await assert.rejects(recoverSession('1'), RequestError);
      const pending = JSON.parse(localStorage.getItem('halfacre:auth:rotation')!) as { id: string };
      // An older deployed client may have saved createdAt. Its age must not override server TTL.
      localStorage.setItem(
        'halfacre:auth:rotation',
        JSON.stringify({ ...pending, createdAt: Date.now() }),
      );
      elapsed = 180_000;
      await recoverSession('1');
      assert.equal(ids[1], ids[0]);
      assert.equal(getSessionSnapshot()?.session.tokenRevision, 2);
      assert.equal(localStorage.getItem('halfacre:auth:rotation'), null);
    } finally {
      Date.now = originalNow;
    }
  });
});

test('corrupt or non-UUID pending rotation records cannot trap refresh in validation failures', async () => {
  await environment(async () => {
    const { refreshSessionSchema } = await import('@halfacre/contracts');
    for (const saved of [
      'bad-json',
      JSON.stringify({ id: 'bad-id' }),
      JSON.stringify({ id: 4 }),
      'null',
    ]) {
      localStorage.setItem('halfacre:auth:rotation', saved);
      globalThis.fetch = async (url, init) => {
        if (url === '/api/auth/me') return failed('ACCESS_TOKEN_INVALID');
        assert.equal(refreshSessionSchema.safeParse(JSON.parse(String(init?.body))).success, true);
        return Response.json(state('1', 2));
      };
      await recoverSession('1');
      assert.equal(localStorage.getItem('halfacre:auth:rotation'), null);
    }
  });
});

test('denied storage retains an uncertain rotation ID in memory for same-page recovery', async () => {
  await environment(async () => {
    const ids: string[] = [];
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem() {
          throw new Error('storage blocked');
        },
        setItem() {
          throw new Error('storage blocked');
        },
        removeItem() {
          throw new Error('storage blocked');
        },
      },
    });
    globalThis.fetch = async (url, init) => {
      if (url === '/api/auth/me') return failed('ACCESS_TOKEN_INVALID');
      ids.push(JSON.parse(String(init?.body)).rotationId as string);
      if (ids.length === 1) throw new TypeError('response lost');
      return ids[1] === ids[0] ? Response.json(state('1', 2)) : failed('REFRESH_STALE', 409);
    };
    await assert.rejects(recoverSession('1'), RequestError);
    await recoverSession('1');
    assert.equal(ids[1], ids[0]);
    assert.equal(getSessionSnapshot()?.session.tokenRevision, 2);
  });
});

test('write-only storage failure also preserves the same-page rotation attempt', async () => {
  await environment(async () => {
    const ids: string[] = [];
    const originalSet = localStorage.setItem;
    localStorage.setItem = () => {
      throw new Error('quota exceeded');
    };
    globalThis.fetch = async (url, init) => {
      if (url === '/api/auth/me') return failed('ACCESS_TOKEN_INVALID');
      ids.push(JSON.parse(String(init?.body)).rotationId as string);
      if (ids.length === 1) throw new TypeError('response lost');
      return Response.json(state('1', 2));
    };
    try {
      await assert.rejects(recoverSession('1'), RequestError);
      await recoverSession('1');
      assert.equal(ids[1], ids[0]);
    } finally {
      localStorage.setItem = originalSet;
    }
  });
});

test('SESSION_CHANGED on the one permitted replay synchronizes identity without a third write', async () => {
  await environment(async () => {
    let writes = 0;
    let probes = 0;
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/me') return Response.json(state(++probes === 1 ? '1' : '2'));
      writes++;
      return writes === 1 ? failed('ACCESS_TOKEN_INVALID') : failed('SESSION_CHANGED', 409);
    };
    await assert.rejects(
      request('/classes', { method: 'POST' }),
      (cause: unknown) => cause instanceof RequestError && cause.code === 'SESSION_CHANGED',
    );
    assert.equal(writes, 2);
    assert.equal(probes, 2);
    assert.equal(getSessionSnapshot()?.session.id, '2');
  });
});

test('a replayed business 403 requests one permission refresh without a third write', async () => {
  await environment(async () => {
    let writes = 0;
    let probes = 0;
    let notifications = 0;
    window.addEventListener('access-changed', () => notifications++);
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/me') {
        probes++;
        return Response.json(state('1', 2));
      }
      writes++;
      return writes === 1 ? failed('ACCESS_TOKEN_EXPIRED') : failed('FORBIDDEN', 403);
    };
    await assert.rejects(
      request('/classes', { method: 'POST' }),
      (cause: unknown) => cause instanceof RequestError && cause.status === 403,
    );
    assert.equal(writes, 2);
    assert.equal(probes, 1);
    assert.equal(notifications, 1);
  });
});

test('cancelled, old-identity and authentication replay failures do not refresh permissions', async () => {
  for (const scenario of ['cancelled', 'old-identity', 'authentication']) {
    await environment(async () => {
      const abort = new AbortController();
      let calls = 0;
      let notifications = 0;
      window.addEventListener('access-changed', () => notifications++);
      globalThis.fetch = async (url) => {
        if (url === '/api/auth/me') return Response.json(state('1', 2));
        calls++;
        if (calls === 1) return failed('ACCESS_TOKEN_EXPIRED');
        if (scenario === 'cancelled') abort.abort();
        if (scenario === 'old-identity') acceptSession(state('2'));
        return failed('FORBIDDEN', 403);
      };
      await assert.rejects(
        request(scenario === 'authentication' ? '/auth/sessions' : '/classes', {
          signal: abort.signal,
        }),
        (cause: unknown) => cause instanceof RequestError && cause.status === 403,
      );
      assert.equal(calls, 2, scenario);
      assert.equal(notifications, 0, scenario);
    });
  }
});
