import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { readConfig, readDatabaseUrl } from '../src/platform/config/index.js';
import { createRedis } from '../src/platform/redis/index.js';

const base = {
  DATABASE_URL: 'postgresql://example/test',
  REDIS_URL: 'redis://127.0.0.1:6379',
  AUTH_ROTATION_RECEIPT_KEY: randomBytes(32).toString('base64'),
};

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
