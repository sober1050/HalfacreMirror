import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

export const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { Pool } = require('pg');

export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const { signal, capture, ...spawnOptions } = options;
    signal?.throwIfAborted();
    const child = spawn(command, args, {
      cwd: root,
      detached: process.platform !== 'win32',
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      ...spawnOptions,
    });
    let error;
    let deadline;
    const terminate = (force = false) => {
      if (!child.pid) return;
      try {
        if (process.platform === 'win32') child.kill(force ? 'SIGKILL' : 'SIGTERM');
        else process.kill(-child.pid, force ? 'SIGKILL' : 'SIGTERM');
      } catch (cause) {
        if (cause.code !== 'ESRCH') error ??= cause;
      }
    };
    const stop = () => {
      terminate();
      deadline = setTimeout(() => terminate(true), 6_000);
      deadline.unref();
    };
    signal?.addEventListener('abort', stop, { once: true });
    let output = '';
    let errorOutput = '';
    child.stdout?.on('data', (data) => {
      output += data;
    });
    child.stderr?.on('data', (data) => {
      errorOutput += data;
    });
    child.once('error', (cause) => {
      error = cause;
    });
    child.once('close', (code, exitSignal) => {
      clearTimeout(deadline);
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) {
        terminate(true);
        reject(signal.reason);
      } else if (error) reject(error);
      else if (code === 0) resolve(output.trim());
      else
        reject(
          new Error(
            `${command} 执行失败（${exitSignal ?? code}）。${capture ? `\n${errorOutput}` : ''}`,
          ),
        );
    });
  });
}

export async function unusedPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

export async function waitUntilReady(check, { signal, timeout = 30_000 } = {}) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    try {
      if (await check()) return;
    } catch (error) {
      last = error;
    }
    await delay(200, undefined, { signal });
  }
  throw new Error('等待独立验收环境就绪超时。', { cause: last });
}

/** Always creates its own database. Never truncates or drops the admin connection's database. */
export async function withOwnedDatabase(admin, adminUrl, action) {
  const name = `hm_${randomUUID().replaceAll('-', '')}_test`;
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${name}`;
  await admin.query(`CREATE DATABASE "${name}"`);
  try {
    return await action(databaseUrl.href, name);
  } finally {
    await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  }
}

export async function withTestDatabase(action, { signal } = {}) {
  let adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
  const container = `halfacre-test-${randomUUID()}`;
  let ownedContainer = false;
  let admin;
  try {
    if (!adminUrl) {
      const password = randomUUID();
      await run(
        'docker',
        [
          'create',
          '--name',
          container,
          '--publish',
          '127.0.0.1::5432',
          '--env',
          'POSTGRES_PASSWORD',
          '--env',
          'TZ=UTC',
          'postgres:17-alpine@sha256:b0f9560a2de083e2cc7382e75f808c7381a32852a7ec49117deedb300e552b24',
          '-c',
          'timezone=UTC',
        ],
        {
          env: { ...process.env, POSTGRES_PASSWORD: password },
          capture: true,
        },
      );
      ownedContainer = true;
      await run('docker', ['start', container], { capture: true, signal });
      const mapping = await run('docker', ['port', container, '5432/tcp'], {
        capture: true,
        signal,
      });
      const port = mapping.match(/127\.0\.0\.1:(\d+)/)?.[1];
      if (!port) throw new Error('临时 PostgreSQL 未绑定预期的回环端口。');
      adminUrl = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
    }
    admin = new Pool({
      connectionString: adminUrl,
      max: 1,
      connectionTimeoutMillis: 1_000,
      query_timeout: 5_000,
    });
    await waitUntilReady(
      async () => {
        await admin.query('SELECT 1');
        return true;
      },
      { signal },
    );
    return await withOwnedDatabase(admin, adminUrl, action);
  } finally {
    try {
      await admin?.end();
    } finally {
      if (ownedContainer)
        await run('docker', ['rm', '--force', '--volumes', container], { capture: true });
    }
  }
}

export function startService(command, args, env) {
  const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' });
  let error;
  let closed = false;
  const completion = new Promise((resolve) => {
    child.once('error', (cause) => {
      error = cause;
    });
    child.once('close', (code, signal) => {
      closed = true;
      if (code !== 0 && signal !== 'SIGTERM')
        error ??= new Error(`服务退出（${signal ?? code}）。`);
      resolve();
    });
  });
  return {
    check() {
      if (error) throw error;
      if (closed) throw new Error('服务在验收前退出。');
    },
    async stop() {
      if (!closed) child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), 6_000);
      timer.unref();
      try {
        await completion;
      } finally {
        clearTimeout(timer);
      }
      if (error) throw error;
    },
  };
}

/** A private disposable server: no shared Redis URL, persisted dump, or broad key deletion. */
export async function withTestRedis(action, { signal } = {}) {
  const container = `halfacre-test-redis-${randomUUID()}`;
  let owned = false;
  try {
    await run(
      'docker',
      [
        'create',
        '--name',
        container,
        '--publish',
        '127.0.0.1::6379',
        '--tmpfs',
        '/data',
        'redis:8-alpine@sha256:ba6e394f6acc2a695ef1b6944f161b9ca813711739be68319fa0db3470673f1d',
        'redis-server',
        '--save',
        '',
        '--appendonly',
        'no',
      ],
      { capture: true },
    );
    owned = true;
    await run('docker', ['start', container], { capture: true, signal });
    const mapping = await run('docker', ['port', container, '6379/tcp'], { capture: true, signal });
    const port = mapping.match(/127\.0\.0\.1:(\d+)/)?.[1];
    if (!port) throw new Error('临时 Redis 未绑定预期的回环端口。');
    const redisUrl = `redis://127.0.0.1:${port}`;
    await waitUntilReady(
      async () =>
        (await run('docker', ['exec', container, 'redis-cli', 'ping'], {
          capture: true,
          signal,
        })) === 'PONG',
      { signal },
    );
    return await action(redisUrl, `halfacre-test-${randomUUID()}`);
  } finally {
    if (owned) await run('docker', ['rm', '--force', '--volumes', container], { capture: true });
  }
}
