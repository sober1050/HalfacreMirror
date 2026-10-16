import { randomBytes, randomUUID } from 'node:crypto';
import { readConfig } from '../src/platform/config/index.js';

export function isolatedConfig(databaseUrl: string) {
  return readConfig({
    DATABASE_URL: databaseUrl,
    REDIS_URL: process.env.TEST_REDIS_URL,
    REDIS_KEY_PREFIX: `${process.env.REDIS_KEY_PREFIX ?? 'halfacre-test'}:${randomUUID()}`,
    AUTH_ROTATION_RECEIPT_KEY: randomBytes(32).toString('base64'),
    NODE_ENV: 'test',
  });
}

export function cookieHeader(value: string | string[] | undefined) {
  if (!value) throw new Error('Expected authentication cookies');
  return (Array.isArray(value) ? value : [value])
    .filter((cookie) => cookie.startsWith('hm_access=') || cookie.startsWith('hm_refresh='))
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}

/** Persist legacy/bulk fixtures with the same outbox boundary as production identity writes. */
export async function projectFixture(
  config: import('../src/platform/config/index.js').AppConfig,
  change: import('../src/modules/identity/projection/index.js').ProjectionChange,
  action: (
    connection: import('../src/platform/database/client.js').Connection,
    nextId: () => Promise<string>,
  ) => Promise<void>,
  existingClient?: import('pg').PoolClient,
) {
  const { createDatabase } = await import('../src/platform/database/client.js');
  const { Transactions } = await import('../src/platform/database/transactions.js');
  const { systemClock } = await import('../src/platform/clock/index.js');
  const { DatabaseIdGenerator } = await import('../src/platform/identifiers/index.js');
  const { createRedis, closeRedis } = await import('../src/platform/redis/index.js');
  const { IdentityProjection } = await import('../src/modules/identity/projection/index.js');
  const { lockSecurity } = await import('../src/modules/identity/repositories/repository.js');
  const { drizzle } = await import('drizzle-orm/node-postgres');
  const database = existingClient
    ? { db: drizzle(existingClient), pool: undefined }
    : createDatabase(config.databaseUrl);
  let ids: Awaited<ReturnType<typeof DatabaseIdGenerator.open>> | undefined;
  let redis: Awaited<ReturnType<typeof createRedis>> | undefined;
  let projection: InstanceType<typeof IdentityProjection> | undefined;
  try {
    ids = await DatabaseIdGenerator.open(config.databaseUrl, 24);
    redis = await createRedis(config.redisUrl);
    const transactions = new Transactions(
      database.db as import('../src/platform/database/client.js').Database,
    );
    const current = new IdentityProjection(
      { config, transactions, clock: systemClock, ids },
      redis,
    );
    projection = current;
    await transactions.run(async (context) => {
      const connection = transactions.connection(context);
      await lockSecurity(connection);
      await action(connection, () => ids!.next());
      await current.enqueue(context, change);
    });
    await current.publishPending();
  } finally {
    await projection?.close();
    if (redis) await closeRedis(redis);
    await ids?.close();
    await database.pool?.end();
  }
}
