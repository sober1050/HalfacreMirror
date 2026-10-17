import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root, run, unusedPort, waitUntilReady } from './test-environment.mjs';

const directory = await mkdtemp(join(tmpdir(), 'halfacre-release-'));
const abort = new AbortController();
const interrupt = () => abort.abort(new Error('发布验收收到停止信号。'));
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);
const project = `halfacre-release-${randomUUID().slice(0, 12)}`;
const database = `hm_${randomUUID().replaceAll('-', '')}_test`;
const restored = `hm_${randomUUID().replaceAll('-', '')}_test`;
const password = randomUUID().replaceAll('-', '');
const adminPassword = `Test-${randomUUID()}!`;
const httpsPort = await unusedPort();
let httpPort = await unusedPort();
while (httpPort === httpsPort) httpPort = await unusedPort();
const origin = `https://localhost:${httpsPort}`;
const envFile = join(directory, '.env');
const values = {
  COMPOSE_PROJECT_NAME: project,
  POSTGRES_USER: 'halfacre',
  POSTGRES_PASSWORD: password,
  POSTGRES_DB: database,
  DATABASE_URL: `postgresql://halfacre:${password}@postgres:5432/${database}`,
  REDIS_URL: 'redis://redis:6379',
  TEST_REDIS_OWNED: '1',
  REDIS_KEY_PREFIX: project,
  AUTH_ROTATION_RECEIPT_KEY: randomBytes(32).toString('base64'),
  AUTH_ACCESS_TOKEN_TTL_SECONDS: '900',
  AUTH_REFRESH_TOKEN_TTL_SECONDS: '604800',
  AUTH_SESSION_ABSOLUTE_TTL_SECONDS: '2592000',
  AUTH_ROTATION_RECEIPT_TTL_SECONDS: '30',
  APP_ORIGIN: origin,
  SITE_ADDRESS: 'localhost',
  TLS_CONFIG: 'tls internal',
  HTTP_BIND: '127.0.0.1',
  HTTPS_BIND: '127.0.0.1',
  HTTP_PORT: String(httpPort),
  HTTPS_PORT: String(httpsPort),
  ADMIN_USERNAME: 'admin',
  ADMIN_PASSWORD: adminPassword,
  SNOWFLAKE_NODE_ID: '10',
  SNOWFLAKE_MIGRATION_NODE_ID: '1',
  SNOWFLAKE_SEED_NODE_ID: '2',
  API_IMAGE: `${project}-api:acceptance`,
  WEB_IMAGE: `${project}-web:acceptance`,
};
const saveEnvironment = () =>
  writeFile(
    envFile,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n'),
    { mode: 0o600 },
  );
const compose = (args, options = {}) =>
  run(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '--env-file',
      envFile,
      '-f',
      'compose.production.yaml',
      ...args,
    ],
    // Shell environment outranks --env-file in Compose, so owned values must win here too.
    { signal: abort.signal, env: { ...process.env, ...values }, ...options },
  );
const sql = (name, query) =>
  compose(
    [
      'exec',
      '-T',
      'postgres',
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'halfacre',
      '-d',
      name,
      '-At',
      '-c',
      query,
    ],
    { capture: true },
  );

function http(path, { method = 'GET', cookie, body, requestOrigin = origin, forwardedFor } = {}) {
  return new Promise((resolve, reject) => {
    // This fixed loopback acceptance target uses Caddy's temporary internal CA.
    const req = request(
      `${origin}${path}`,
      {
        method,
        rejectUnauthorized: false,
        headers: {
          Origin: requestOrigin,
          'X-Requested-With': 'HalfacreMirror',
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
          ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}),
        },
      },
      (res) => {
        let content = '';
        res.setEncoding('utf8');
        res.on('data', (part) => {
          content += part;
        });
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, body: content }),
        );
      },
    );
    req.setTimeout(3_000, () => req.destroy(new Error('HTTPS smoke request timed out')));
    req.once('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

async function snapshot(name) {
  const tables = (
    await sql(name, "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")
  )
    .split('\n')
    .filter(Boolean);
  const rows = {};
  for (const table of tables) {
    assert.match(table, /^[a-z_][a-z\d_]*$/);
    rows[table] = await sql(
      name,
      `SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text), '[]'::jsonb) FROM "${table}" t`,
    );
  }
  return rows;
}

let started = false;
let verification;
let cleanupError;
try {
  await mkdir(join(root, 'test-results/release'), { recursive: true });
  await rm(join(root, 'test-results/release/compose.log'), { force: true });
  await writeFile(
    join(root, 'test-results/release/result.json'),
    JSON.stringify(
      { passed: false, running: true, runId: project, startedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
  await saveEnvironment();
  await compose(['build']);
  started = true;
  await compose(['up', '--detach', '--wait', 'postgres', 'redis']);
  await compose(['run', '--rm', '--no-deps', 'api', 'node', 'dist/migrate.js']);
  await compose(['run', '--rm', '--no-deps', 'api', 'node', 'dist/migrate.js']);
  await compose(['run', '--rm', '--no-deps', 'api', 'node', 'dist/seed.js']);
  await compose(['up', '--detach', '--wait']);
  await waitUntilReady(async () => (await http('/api/health/ready')).status === 200);
  assert.equal(
    (await http('/classes')).status,
    200,
    'SPA routes must return the static application',
  );
  assert.equal((await http('/api/classes')).status, 401, 'anonymous reads must be rejected');
  assert.equal(
    (await http('/api/metrics')).status,
    404,
    'metrics must remain private to the container network',
  );
  const login = await http('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: adminPassword },
  });
  assert.equal(login.status, 200, login.body);
  const cookieHeader = (response) =>
    (response.headers['set-cookie'] ?? [])
      .filter((value) => value.startsWith('hm_access=') || value.startsWith('hm_refresh='))
      .map((value) => value.split(';')[0])
      .join('; ');
  const tokenCookies = login.headers['set-cookie'].filter((value) =>
    /^hm_(access|refresh)=/.test(value),
  );
  assert.equal(tokenCookies.length, 2);
  for (const cookie of tokenCookies) {
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Max-Age=\d+/i);
  }
  assert.match(
    tokenCookies.find((value) => value.startsWith('hm_access=')),
    /Path=\/api(?:;|$)/,
  );
  assert.match(
    tokenCookies.find((value) => value.startsWith('hm_refresh=')),
    /Path=\/api\/auth(?:;|$)/,
  );
  let cookie = cookieHeader(login);
  // Exercise the shipped maintenance entry with only Redis configuration, while API writers stop.
  const redis = (...args) =>
    compose(['exec', '-T', 'redis', 'redis-cli', '--raw', ...args], { capture: true });
  const epoch = await redis('HGET', `${project}:projection:meta`, 'epoch');
  const index = `${project}:${epoch}:account-sessions:${JSON.parse(login.body).user.id}`;
  await redis('PERSIST', index);
  await redis('ZADD', index, String(Date.now() + 60_000), '999999999');
  await compose(['stop', 'api']);
  const repair = async (apply = false) =>
    JSON.parse(
      await compose(
        [
          'run',
          '--rm',
          '--no-deps',
          '-e',
          'DATABASE_URL=',
          '-e',
          'AUTH_ROTATION_RECEIPT_KEY=',
          'api',
          'node',
          'dist/repair-sessions.js',
          ...(apply ? ['--apply'] : []),
        ],
        { capture: true },
      ),
    );
  const dry = await repair();
  assert.equal(dry.apply, false);
  assert.equal(dry.removed, 1);
  assert.equal(dry.expiryChanged, 1);
  assert.equal(await redis('ZCARD', index), '2');
  assert.equal(await redis('PTTL', index), '-1');
  const applied = await repair(true);
  assert.equal(applied.skipped, 0);
  assert.equal(applied.removed, 1);
  assert.equal(await redis('ZCARD', index), '1');
  assert.ok(Number(await redis('PTTL', index)) > 0);
  const repeated = await repair(true);
  assert.equal(repeated.removed + repeated.corrected + repeated.expiryChanged, 0);
  await compose(['up', '--detach', '--wait', 'api']);
  assert.equal((await http('/api/auth/me', { cookie })).status, 200);

  const renewed = await http('/api/auth/refresh', {
    method: 'POST',
    cookie,
    body: { rotationId: randomUUID() },
  });
  assert.equal(renewed.status, 200, renewed.body);
  assert.notEqual(cookieHeader(renewed), cookie);
  assert.equal((await http('/api/auth/me', { cookie })).status, 401);
  cookie = cookieHeader(renewed);
  assert.equal(
    (
      await http('/api/classes', {
        method: 'POST',
        cookie,
        requestOrigin: 'https://untrusted.invalid',
        body: { name: '拒绝跨站写入' },
      })
    ).status,
    403,
  );
  const loginStatuses = [];
  for (let index = 0; index < 11; index += 1) {
    loginStatuses.push(
      (
        await http('/api/auth/login', {
          method: 'POST',
          forwardedFor: `198.51.100.${index + 1}`,
          body: { username: 'unknown-user', password: 'invalid-password' },
        })
      ).status,
    );
  }
  assert.ok(loginStatuses.every((status) => status === 401 || status === 429));
  assert.ok(
    loginStatuses.includes(429),
    'forged forwarding headers must not bypass the shared source-IP login limit',
  );
  await compose(['restart', 'api']);
  await waitUntilReady(async () => (await http('/api/health/ready')).status === 200);
  const roleResponse = await http('/api/roles', { cookie });
  assert.equal(roleResponse.status, 200, roleResponse.body);
  const teacherRole = JSON.parse(roleResponse.body).find((role) => role.code === 'teacher');
  assert.ok(teacherRole);
  const teacherPassword = `Test-${randomUUID()}!`;
  const account = await http('/api/accounts', {
    method: 'POST',
    cookie,
    body: {
      username: 'restore-teacher',
      displayName: '恢复验收教师',
      password: teacherPassword,
      roleIds: [teacherRole.id],
    },
  });
  assert.equal(account.status, 201, account.body);
  const teacherLogin = await http('/api/auth/login', {
    method: 'POST',
    body: { username: 'restore-teacher', password: teacherPassword },
  });
  assert.equal(teacherLogin.status, 200, teacherLogin.body);
  let teacherCookie = cookieHeader(teacherLogin);
  assert.equal(
    (
      await http('/api/classes', {
        method: 'POST',
        cookie: teacherCookie,
        body: { name: '另一账户的班级' },
      })
    ).status,
    201,
  );
  const created = await http('/api/classes', {
    method: 'POST',
    cookie,
    body: { name: '发布恢复验收班' },
  });
  assert.equal(created.status, 201, created.body);
  const classroom = JSON.parse(created.body);
  assert.match(classroom.id, /^[1-9]\d*$/);
  const student = await http(`/api/classes/${classroom.id}/students`, {
    method: 'POST',
    cookie,
    body: { name: '恢复验收学生', studentNumber: '001', notes: '快照保留' },
  });
  assert.equal(student.status, 201, student.body);
  const attendance = await http('/api/attendance', {
    method: 'POST',
    cookie,
    body: { classId: classroom.id, requestId: randomUUID() },
  });
  assert.equal(attendance.status, 201, attendance.body);
  await compose(['stop', 'api']);
  const before = await snapshot(database);
  assert.ok(
    JSON.parse(before.audit_events).length > 0,
    'organization writes must produce restorable audit events',
  );
  assert.equal(
    await sql(
      database,
      "SELECT count(*) FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace",
    ),
    '0',
  );
  await compose([
    'exec',
    '-T',
    'postgres',
    'pg_dump',
    '-U',
    'halfacre',
    '-d',
    database,
    '--format=custom',
    '--file=/tmp/acceptance.dump',
  ]);
  await compose(['exec', '-T', 'postgres', 'createdb', '-U', 'halfacre', restored]);
  await compose([
    'exec',
    '-T',
    'postgres',
    'pg_restore',
    '--exit-on-error',
    '-U',
    'halfacre',
    '-d',
    restored,
    '/tmp/acceptance.dump',
  ]);
  assert.deepEqual(
    await snapshot(restored),
    before,
    'restoration must preserve every public table row',
  );
  values.DATABASE_URL = `postgresql://halfacre:${password}@postgres:5432/${restored}`;
  await saveEnvironment();
  await compose(['restart', 'redis']);
  await compose(['up', '--detach', '--no-deps', '--force-recreate', '--wait', 'api']);
  await waitUntilReady(async () => (await http('/api/health/ready')).status === 200);
  assert.equal(
    (await http('/api/auth/me', { cookie })).status,
    401,
    'Redis restart must not restore old access',
  );
  assert.equal(
    (
      await http('/api/auth/refresh', {
        method: 'POST',
        cookie,
        body: { rotationId: randomUUID() },
      })
    ).status,
    401,
    'Redis restart must not restore old refresh',
  );
  const restoredLogin = await http('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: adminPassword },
  });
  assert.equal(restoredLogin.status, 200, restoredLogin.body);
  cookie = cookieHeader(restoredLogin);
  const restoredTeacher = await http('/api/auth/login', {
    method: 'POST',
    body: { username: 'restore-teacher', password: teacherPassword },
  });
  assert.equal(restoredTeacher.status, 200, restoredTeacher.body);
  teacherCookie = cookieHeader(restoredTeacher);
  assert.equal(
    (await http(`/api/classes/${classroom.id}/students`, { cookie })).status,
    200,
    'restored roster must remain usable after a fresh login',
  );
  const teacherClasses = await http('/api/classes', { cookie: teacherCookie });
  assert.equal(teacherClasses.status, 200, teacherClasses.body);
  assert.deepEqual(
    JSON.parse(teacherClasses.body).map((item) => item.name),
    ['另一账户的班级'],
    'restored ownership must not expose another account roster',
  );
  const next = await http('/api/classes', {
    method: 'POST',
    cookie,
    body: { name: '恢复后新班级' },
  });
  assert.equal(next.status, 201, next.body);
  assert.ok(
    BigInt(JSON.parse(next.body).id) > BigInt(classroom.id),
    'restored generator must advance',
  );
  verification = {
    passed: true,
    runId: project,
    checkedAt: new Date().toISOString(),
    tableCount: Object.keys(before).length,
    checks: [
      'fresh-install',
      'redis-only-session-repair-dry-apply-replay',
      'repair-preserves-live-session',
      'repeat-migration',
      'https-proxy',
      'persistent-dual-secure-cookie',
      'refresh-rotation',
      'api-restart-keeps-session',
      'forwarded-header-rate-limit',
      'private-metrics',
      'authorization',
      'no-foreign-keys',
      'backup-restore-all-rows',
      'redis-restart-invalidates-old-session',
      'fresh-login-after-restore',
      'restored-account-isolation',
      'restored-audit',
      'generator-after-restore',
      'owned-resources-cleaned',
    ],
  };
} catch (error) {
  await mkdir(join(root, 'test-results/release'), { recursive: true });
  await writeFile(
    join(root, 'test-results/release/result.json'),
    JSON.stringify({ passed: false, runId: project, checkedAt: new Date().toISOString() }, null, 2),
  );
  if (started) {
    await mkdir(join(root, 'test-results/release'), { recursive: true });
    const logs = await compose(['logs', '--no-color'], { capture: true, signal: undefined }).catch(
      () => '无法读取容器日志',
    );
    await writeFile(
      join(root, 'test-results/release/compose.log'),
      logs
        .replaceAll(password, '[REDACTED]')
        .replaceAll(adminPassword, '[REDACTED]')
        .replaceAll(values.AUTH_ROTATION_RECEIPT_KEY, '[REDACTED]'),
    );
  }
  throw error;
} finally {
  try {
    if (started) await compose(['down', '--volumes', '--remove-orphans'], { signal: undefined });
    for (const image of [values.API_IMAGE, values.WEB_IMAGE]) {
      const exists = await run('docker', ['image', 'inspect', image], { capture: true }).then(
        () => true,
        () => false,
      );
      if (exists) await run('docker', ['image', 'rm', image], { capture: true });
    }
  } catch (error) {
    cleanupError = error;
    console.error('本次发布验收资源清理失败。');
    await writeFile(
      join(root, 'test-results/release/result.json'),
      JSON.stringify(
        { passed: false, runId: project, stage: 'cleanup', checkedAt: new Date().toISOString() },
        null,
        2,
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}
if (cleanupError) throw cleanupError;
await writeFile(
  join(root, 'test-results/release/result.json'),
  JSON.stringify(verification, null, 2),
);
console.log('生产制品、HTTPS 代理、全表备份恢复和恢复后发号验收通过，本次资源已清理。');
