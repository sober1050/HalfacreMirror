import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readConfig, readDatabaseUrl } from '../src/platform/config/index.js';
import { createRedis } from '../src/platform/redis/index.js';

const base = {
  DATABASE_URL: 'postgresql://example/test',
  REDIS_URL: 'redis://127.0.0.1:6379',
  AUTH_ROTATION_RECEIPT_KEY: randomBytes(32).toString('base64'),
};

test('environment loading preserves explicit and local precedence and skips missing files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'halfacre-env-'));
  const cwd = join(directory, 'apps/api');
  const source = `
    import { loadEnvironment } from ${JSON.stringify(new URL('../src/platform/config/environment.ts', import.meta.url).href)};
    loadEnvironment();
    console.log(JSON.stringify([
      process.env.TZ, process.env.HM_ENV_EXPLICIT,
      process.env.HM_ENV_LOCAL, process.env.HM_ENV_ROOT,
    ]));
  `;
  const load = () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
      cwd,
      env: { HM_ENV_EXPLICIT: 'provided', TZ: 'Asia/Shanghai' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout) as unknown;
  };
  try {
    await mkdir(cwd, { recursive: true });
    assert.deepEqual(load(), ['UTC', 'provided', null, null]);
    await writeFile(
      join(directory, '.env'),
      'HM_ENV_EXPLICIT=root\nHM_ENV_LOCAL=root\nHM_ENV_ROOT="root # value"\nTZ=Europe/London\n',
    );
    await writeFile(join(cwd, '.env'), 'HM_ENV_EXPLICIT=local\nHM_ENV_LOCAL=local\n');
    assert.deepEqual(load(), ['UTC', 'provided', 'local', 'root # value']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('API startup reports an unreadable environment file through stable CLI diagnostics', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'halfacre-env-failure-'));
  try {
    await mkdir(join(directory, '.env'));
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        import.meta.resolve('tsx'),
        '--input-type=module',
        '--eval',
        `await import(${JSON.stringify(new URL('../src/index.ts', import.meta.url).href)});`,
      ],
      { cwd: directory, env: {}, encoding: 'utf8', timeout: 10_000 },
    );
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    const diagnostic = JSON.parse(result.stderr) as { code: string; frames: unknown };
    assert.equal(diagnostic.code, 'COMMAND_FAILED');
    assert.ok(Array.isArray(diagnostic.frames));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('database maintenance configuration remains independent from Redis and token secrets', () => {
  assert.equal(readDatabaseUrl({ DATABASE_URL: base.DATABASE_URL }), base.DATABASE_URL);
  assert.throws(() => readConfig({ DATABASE_URL: base.DATABASE_URL }), /REDIS_URL_REQUIRED/);
  assert.throws(() => readDatabaseUrl({}), /DATABASE_URL_REQUIRED/);
});

test('authentication TTLs have one validated source with bounded positive ordered deadlines', () => {
  const config = readConfig(base);
  assert.equal(config.accessTokenTtlSeconds, 900);
  assert.equal(config.refreshTokenTtlSeconds, 604800);
  assert.equal(config.sessionAbsoluteTtlSeconds, 2592000);
  assert.equal(config.rotationReceiptTtlSeconds, 30);
  const custom = readConfig({
    ...base,
    AUTH_ACCESS_TOKEN_TTL_SECONDS: '60',
    AUTH_REFRESH_TOKEN_TTL_SECONDS: '3600',
    AUTH_SESSION_ABSOLUTE_TTL_SECONDS: '7200',
    AUTH_ROTATION_RECEIPT_TTL_SECONDS: '10',
  });
  assert.equal(custom.accessTokenTtlSeconds, 60);
  assert.equal(custom.sessionAbsoluteTtlSeconds, 7200);
  for (const value of ['0', '-1', '1.5', '1e3', 'Infinity', '9007199254740993', '315360001'])
    assert.throws(
      () => readConfig({ ...base, AUTH_ACCESS_TOKEN_TTL_SECONDS: value }),
      /INVALID_AUTH_TTL/,
    );
  for (const override of [
    { AUTH_ACCESS_TOKEN_TTL_SECONDS: '604800' },
    { AUTH_REFRESH_TOKEN_TTL_SECONDS: '2592001' },
    { AUTH_ROTATION_RECEIPT_TTL_SECONDS: '900' },
  ])
    assert.throws(() => readConfig({ ...base, ...override }), /INVALID_AUTH_TTL_ORDER/);
});

test('Redis configuration validates its namespace and 32-byte receipt key without logging credentials', () => {
  for (const key of [
    '',
    'plain-text-secret',
    randomBytes(16).toString('base64'),
    `${base.AUTH_ROTATION_RECEIPT_KEY}\n`,
  ])
    assert.throws(
      () => readConfig({ ...base, AUTH_ROTATION_RECEIPT_KEY: key }),
      /AUTH_ROTATION_RECEIPT_KEY/,
    );
  for (const prefix of ['a b', '*', 'x'.repeat(101), '{other}:x'])
    assert.throws(
      () => readConfig({ ...base, REDIS_KEY_PREFIX: prefix }),
      /INVALID_REDIS_KEY_PREFIX/,
    );
  assert.throws(
    () => readConfig({ ...base, REDIS_URL: 'https://example.test' }),
    /INVALID_REDIS_URL/,
  );
  assert.equal(
    readConfig({ ...base, REDIS_KEY_PREFIX: 'owned:test_1' }).redisKeyPrefix,
    'owned:test_1',
  );
});

test('failed Redis startup terminates and only emits safe diagnostics', async () => {
  const diagnostics: unknown[] = [];
  await assert.rejects(
    createRedis('redis://private-password@127.0.0.1:1', (value) => diagnostics.push(value)),
  );
  assert.ok(diagnostics.length > 0);
  assert.ok(!JSON.stringify(diagnostics).includes('private-password'));
});
