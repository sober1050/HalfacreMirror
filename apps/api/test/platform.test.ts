import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { entityIdSchema } from '@halfacre/contracts';
import { Snowflake, ID_EPOCH, snowflake, slot } from '../src/platform/identifiers/index.js';
import { readConfig } from '../src/platform/config/index.js';
import { openApiDocument, routeContracts } from '../src/platform/http/contracts.js';
import { BASELINE_CHECKSUM } from '../src/platform/database/baseline.js';
import { safeDiagnostics, cliFailure } from '../src/platform/observability/diagnostics.js';
import { createDatabase } from '../src/platform/database/client.js';
import type { Clock } from '../src/platform/clock/index.js';
function fixture() {
  let time = Date.parse('2026-10-14T00:00:00Z');
  const waits: number[] = [];
  const clock: Clock = {
    now: () => new Date(time),
    sleep: async (milliseconds) => {
      waits.push(milliseconds);
      time += milliseconds;
    },
  };
  return {
    clock,
    waits,
    move: (milliseconds: number) => {
      time += milliseconds;
    },
  };
}
test('snowflakes serialize exact positive 63-bit decimal strings', () => {
  const value = snowflake(Date.parse('2026-10-14T00:00:00Z'), 1023, 4095);
  assert.ok(BigInt(value) > BigInt(Number.MAX_SAFE_INTEGER));
  assert.equal(entityIdSchema.parse(JSON.parse(JSON.stringify(value))), value);
  for (const invalid of [1, '01', '-1', '+1', ' 1', '1.0', '1e20', '9223372036854775808'])
    assert.equal(entityIdSchema.safeParse(invalid).success, false);
  assert.throws(() => snowflake(ID_EPOCH, 0, 0));
  assert.throws(() => snowflake(ID_EPOCH - 1, 0, 0));
  assert.throws(() => snowflake(ID_EPOCH, 1024, 0));
});
test('concurrent allocation reserves before use and waits on sequence exhaustion', async () => {
  const { clock, waits } = fixture();
  const reservations: bigint[] = [];
  const generator = new Snowflake(
    10,
    async (through) => {
      reservations.push(through);
    },
    () => true,
    clock,
  );
  const ids = await Promise.all(Array.from({ length: 4100 }, () => generator.next()));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(reservations.length, 1);
  assert.equal(waits[0], 1);
  assert.ok(reservations[0]! > slot(clock.now().getTime()));
  assert.ok(ids.every((id, index) => index === 0 || BigInt(id) > BigInt(ids[index - 1]!)));
});
test('clock rollback, reservation failure and ownership loss stop allocation', async () => {
  const state = fixture();
  let healthy = true;
  let rejectReservation = false;
  const generator = new Snowflake(
    10,
    async () => {
      if (rejectReservation) throw new Error('database down');
    },
    () => healthy,
    state.clock,
  );
  const first = await generator.next();
  state.move(-3);
  assert.ok(BigInt(await generator.next()) > BigInt(first));
  assert.deepEqual(state.waits, [3]);
  state.move(-6);
  await assert.rejects(generator.next(), /ID_CLOCK_ROLLBACK/);
  state.move(1010);
  rejectReservation = true;
  await assert.rejects(generator.next(), /database down/);
  rejectReservation = false;
  healthy = false;
  await assert.rejects(generator.next(), /ID_NODE_UNAVAILABLE/);
});
test('configuration is pure and refuses invalid API node ownership', () => {
  const config = readConfig({ DATABASE_URL: 'postgresql://example/test', SNOWFLAKE_NODE_ID: '10' });
  assert.equal(config.nodeId, 10);
  assert.equal(config.appOrigin, 'http://localhost:5173');
  for (const node of ['0', '1', '1024', 'x'])
    assert.throws(() =>
      readConfig({ DATABASE_URL: 'postgresql://example/test', SNOWFLAKE_NODE_ID: node }),
    );
  assert.throws(() =>
    readConfig({
      DATABASE_URL: 'postgresql://example/test',
      NODE_ENV: 'production',
      APP_ORIGIN: 'http://example.com',
    }),
  );
});
test('OpenAPI derives every public HTTP response and input from the live route contracts', () => {
  const document = openApiDocument();
  assert.equal(
    Object.values(document.paths).reduce((sum, methods) => sum + Object.keys(methods).length, 0),
    routeContracts.length,
  );
  const serialized = JSON.stringify(document);
  assert.ok(serialized.includes('traceId'));
  assert.ok(serialized.includes('/api/audit/events'));
  assert.ok(serialized.includes('hm_session'));
});
test('fixed baseline identity matches the SQL and prohibits database reference constraints', async () => {
  const first = await readFile(new URL('../migrations/0001_platform.sql', import.meta.url), 'utf8');
  assert.equal(createHash('sha256').update(first).digest('hex'), BASELINE_CHECKSUM);
  for (const name of ['0001_platform.sql', '0002_business.sql', '0003_audit.sql']) {
    const sql = await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(sql, /\bREFERENCES\b|\bFOREIGN\s+KEY\b|\bCREATE\s+TRIGGER\b/i);
  }
});

test('diagnostic and CLI output omit secret messages, SQL and bindings', () => {
  const secret = 'scrypt:do-not-log-this-password-hash';
  const failure = Object.assign(new Error(`Failed query INSERT INTO accounts VALUES (${secret})`), {
    query: secret,
    params: [secret],
    cause: { code: '23514', message: secret },
  });
  const log = JSON.stringify(safeDiagnostics(failure, 'trace-123'));
  assert.ok(log.includes('23514'));
  assert.ok(log.includes('trace-123'));
  assert.ok(!log.includes(secret));
  assert.ok(!log.includes('INSERT'));
  const previous = console.error;
  const exitCode = process.exitCode;
  const lines: string[] = [];
  try {
    console.error = (...values: unknown[]) => {
      lines.push(values.map(String).join(' '));
    };
    cliFailure(failure);
    assert.ok(!lines.join('').includes(secret));
    assert.ok(lines.join('').includes('COMMAND_FAILED'));
  } finally {
    console.error = previous;
    process.exitCode = exitCode;
  }
});

test('idle pool errors are observed without exposing query or connection data and pools still close', async () => {
  const secret = 'pool-password-and-query-parameter';
  const diagnosticOutput: unknown[] = [];
  const databaseUrl = `postgresql://test:${secret}@127.0.0.1:1/unreachable_test`;
  const reported = createDatabase(databaseUrl, (diagnostics) => diagnosticOutput.push(diagnostics));
  const silent = createDatabase(databaseUrl);
  const failure = Object.assign(new Error(`Failed query ${secret}`), {
    code: '57P01',
    query: `SELECT '${secret}'`,
    params: [secret],
    connectionString: databaseUrl,
  });
  try {
    assert.doesNotThrow(() =>
      reported.pool.emit('error', failure, { connectionString: databaseUrl }),
    );
    assert.doesNotThrow(() => silent.pool.emit('error', failure));
    assert.equal(diagnosticOutput.length, 1);
    const output = JSON.stringify(diagnosticOutput);
    assert.ok(output.includes('57P01'));
    assert.ok(!output.includes(secret));
    assert.ok(!output.includes('connectionString'));
    assert.ok(!output.includes('SELECT'));
  } finally {
    await Promise.all([reported.pool.end(), silent.pool.end()]);
  }
  assert.equal(reported.pool.ended, true);
  assert.equal(silent.pool.ended, true);
});
