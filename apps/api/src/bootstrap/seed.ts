import { createDatabase } from '../platform/database/client.js';
import { Transactions } from '../platform/database/transactions.js';
import { assertCurrentDatabase } from '../platform/database/baseline.js';
import { DatabaseIdGenerator } from '../platform/identifiers/index.js';
import { systemClock } from '../platform/clock/index.js';
import { seedIdentity } from '../modules/identity/module.js';
export async function seedDatabase(databaseUrl: string, username = 'admin', password?: string) {
  const { db, pool } = createDatabase(databaseUrl);
  let ids: DatabaseIdGenerator | undefined;
  try {
    await assertCurrentDatabase(pool);
    ids = await DatabaseIdGenerator.open(
      databaseUrl,
      Number(process.env.SNOWFLAKE_SEED_NODE_ID ?? 2),
    );
    return await seedIdentity(
      {
        config: {
          databaseUrl,
          // Seed only enqueues durable projection deltas; it never connects to Redis.
          redisUrl: '',
          redisKeyPrefix: 'halfacre',
          accessTokenTtlSeconds: 900,
          refreshTokenTtlSeconds: 604800,
          sessionAbsoluteTtlSeconds: 2592000,
          rotationReceiptTtlSeconds: 30,
          rotationReceiptKey: '',
          appOrigin: 'http://localhost',
          production: false,
          port: 3001,
          host: '127.0.0.1',
        },
        ids,
        clock: systemClock,
        transactions: new Transactions(db),
      },
      username,
      password,
    );
  } finally {
    await ids?.close();
    await pool.end();
  }
}
