import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import type { Resource } from '@halfacre/contracts';
import { readConfig } from '../src/platform/config/index.js';
import { createDatabase } from '../src/platform/database/client.js';
import { Transactions } from '../src/platform/database/transactions.js';
import type { Runtime } from '../src/platform/database/runtime.js';
import { systemClock } from '../src/platform/clock/index.js';
import { createRedis, closeRedis, type RedisConnection } from '../src/platform/redis/index.js';
import { migrateDatabase } from '../src/platform/database/migrate.js';
import { seedIdentity } from '../src/modules/identity/repositories/seed.js';
import { lockSecurity } from '../src/modules/identity/repositories/repository.js';
import {
  accounts,
  roles,
  roleResources,
  resources,
  identityOutbox,
  identityProjectionState,
} from '../src/modules/identity/models/schema.js';
import { IdentityProjection } from '../src/modules/identity/projection/index.js';
import {
  APPLY_PROJECTION,
  serializeProjectionDelta,
} from '../src/modules/identity/projection/scripts.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL;

describe(
  'durable identity projection against PostgreSQL and Redis',
  {
    skip: !databaseUrl || !redisUrl ? 'TEST_DATABASE_URL and TEST_REDIS_URL are required' : false,
  },
  () => {
    let database: ReturnType<typeof createDatabase>;
    let redis: RedisConnection;
    let runtime: Runtime;
    let projection: IdentityProjection;
    let sequence = 880000000000000000n;
    let catalog: Resource[];
    let roleId: string;
    let accountId: string;
    const keys = () => [
      projection.keys.meta,
      projection.keys.accounts,
      projection.keys.roles,
      projection.keys.resources,
      projection.keys.endpoints,
      projection.keys.logoutGenerations,
    ];

    before(async () => {
      assert.ok(new URL(databaseUrl!).pathname.endsWith('_test'));
      await migrateDatabase(databaseUrl!);
      database = createDatabase(databaseUrl!);
      redis = await createRedis(redisUrl!);
    });
    beforeEach(async () => {
      await database.pool.query(
        'TRUNCATE identity_outbox, identity_projection_state, role_resources, account_roles, resources, accounts, roles',
      );
      runtime = {
        config: readConfig({
          DATABASE_URL: databaseUrl!,
          REDIS_URL: redisUrl!,
          REDIS_KEY_PREFIX: `projection-test:${randomUUID()}`,
          AUTH_ROTATION_RECEIPT_KEY: randomBytes(32).toString('base64'),
        }),
        transactions: new Transactions(database.db),
        clock: systemClock,
        ids: { next: async () => String(sequence++) },
      };
      await seedIdentity(runtime, 'admin', 'Projection-test-2026!');
      projection = new IdentityProjection(runtime, redis);
      await projection.initialize();
      catalog = await database.db.select().from(resources);
      roleId = (await database.db.select().from(roles).where(eq(roles.code, 'teacher')))[0]!.id;
      accountId = (await database.db.select().from(accounts))[0]!.id;
    });
    afterEach(async () => {
      await projection.close();
      const owned: string[] = [];
      for await (const batch of redis.scanIterator({
        MATCH: `${runtime.config.redisKeyPrefix}:*`,
        COUNT: 100,
      }))
        owned.push(...batch);
      if (owned.length) await redis.del(owned);
    });
    after(async () => {
      await closeRedis(redis);
      await database.pool.end();
    });

    it('rollbacks retain revision and publish nothing; role changes do not fan out to accounts or sessions', async () => {
      const before = await projection.getStatus();
      await assert.rejects(
        runtime.transactions.run(async (context) => {
          const tx = runtime.transactions.connection(context);
          await lockSecurity(tx);
          await tx.delete(roleResources).where(eq(roleResources.roleId, roleId));
          await projection.enqueue(context, { roleIds: [roleId] });
          throw new Error('ROLLBACK_TEST');
        }),
        /ROLLBACK_TEST/,
      );
      assert.equal(
        (await database.db.select().from(identityProjectionState))[0]!.revision,
        before.revision,
      );
      assert.equal((await database.db.select().from(identityOutbox)).length, 1);
      const oldRole = await redis.hGet(projection.keys.roles, roleId);
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx.delete(roleResources).where(eq(roleResources.roleId, roleId));
        await projection.enqueue(context, { roleIds: [roleId] });
      });
      const events = await database.db
        .select()
        .from(identityOutbox)
        .orderBy(identityOutbox.revision);
      assert.deepEqual(Object.keys(events[1]!.payload.roles), [roleId]);
      assert.deepEqual(events[1]!.payload.accounts, {});
      assert.deepEqual(events[1]!.payload.resources, {});
      assert.deepEqual(events[1]!.payload.revocations, []);
      assert.equal(await redis.hGet(projection.keys.roles, roleId), oldRole);
      assert.equal((await projection.getStatus()).initialized, true);
      await projection.publishPending();
      assert.deepEqual(
        JSON.parse((await redis.hGet(projection.keys.roles, roleId))!).resourceIds,
        [],
      );
    });

    it('resource rebind publishes old and new endpoint sets together and preserves shared branches', async () => {
      const source = catalog.find(
        (resource) =>
          resource.type === 'api' && resource.method === 'GET' && resource.url === '/api/classes',
      )!;
      const otherParent = catalog.find((resource) => resource.type === 'button')!;
      const alias: Resource = {
        ...source,
        id: await runtime.ids.next(),
        code: 'test.shared-endpoint',
        parentId: otherParent.id,
      };
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx.insert(resources).values(alias);
        await projection.enqueue(context, { resourceIds: [alias.id] });
      });
      await projection.publishPending();
      assert.deepEqual(
        JSON.parse((await redis.hGet(projection.keys.endpoints, 'GET /api/classes'))!).sort(),
        [source.parentId, otherParent.id].sort(),
      );
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx
          .update(resources)
          .set({ method: 'POST', url: '/api/classes' })
          .where(eq(resources.id, source.id));
        await projection.enqueue(context, {
          resourceIds: [source.id],
          previousResources: [source],
        });
      });
      assert.ok(
        JSON.parse((await redis.hGet(projection.keys.endpoints, 'GET /api/classes'))!).includes(
          source.parentId,
        ),
      );
      await projection.publishPending();
      assert.deepEqual(
        JSON.parse((await redis.hGet(projection.keys.endpoints, 'GET /api/classes'))!),
        [otherParent.id],
      );
      assert.ok(
        JSON.parse((await redis.hGet(projection.keys.endpoints, 'POST /api/classes'))!).includes(
          source.parentId,
        ),
      );
      const applied = JSON.parse(
        (await redis.hGet(projection.keys.resources, source.id))!,
      ) as Resource;
      assert.equal(applied.method, 'POST');
    });

    it('out-of-order events cannot advance and duplicate acknowledgements never revoke twice', async () => {
      const before = await projection.getStatus();
      await runtime.transactions.run(async (context) =>
        projection.enqueue(context, { revocations: [{ accountId }] }),
      );
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx
          .update(accounts)
          .set({ displayName: 'Updated account' })
          .where(eq(accounts.id, accountId));
        await projection.enqueue(context, { accountIds: [accountId] });
      });
      const events = await database.db
        .select()
        .from(identityOutbox)
        .orderBy(identityOutbox.revision);
      const future = events[2]!;
      await assert.rejects(
        redis.eval(APPLY_PROJECTION, {
          keys: keys(),
          arguments: [
            'delta',
            before.epoch,
            future.revision,
            serializeProjectionDelta(future.payload),
            runtime.config.redisKeyPrefix,
          ],
        }),
        /IDENTITY_PROJECTION_GAP/,
      );
      assert.equal(await redis.hGet(projection.keys.logoutGenerations, accountId), '0');
      await projection.publishPending();
      assert.equal(await redis.hGet(projection.keys.logoutGenerations, accountId), '1');
      const revocation = events[1]!;
      assert.equal(
        await redis.eval(APPLY_PROJECTION, {
          keys: keys(),
          arguments: [
            'delta',
            before.epoch,
            revocation.revision,
            serializeProjectionDelta(revocation.payload),
            runtime.config.redisKeyPrefix,
          ],
        }),
        'duplicate',
      );
      assert.equal(await redis.hGet(projection.keys.logoutGenerations, accountId), '1');
      // Simulate a lost database acknowledgement after successful Redis publication.
      await database.db.update(identityOutbox).set({ publishedAt: null });
      await projection.publishPending();
      assert.ok(
        (await database.db.select().from(identityOutbox)).every((event) => event.publishedAt),
      );
      assert.equal(await redis.hGet(projection.keys.logoutGenerations, accountId), '1');
      assert.equal(
        JSON.parse((await redis.hGet(projection.keys.accounts, accountId))!).displayName,
        'Updated account',
      );
    });

    it('wrong Redis key types fail before writes; repair retries the same durable delta', async () => {
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx.update(roles).set({ name: 'New teacher name' }).where(eq(roles.id, roleId));
        await projection.enqueue(context, { roleIds: [roleId] });
      });
      const before = await projection.getStatus();
      const oldRole = await redis.hGet(projection.keys.roles, roleId);
      const endpoints = await redis.hGetAll(projection.keys.endpoints);
      await redis.del(projection.keys.endpoints);
      await redis.set(projection.keys.endpoints, 'wrong-type');
      await assert.rejects(projection.publishPending(), /IDENTITY_PROJECTION_INVALID/);
      assert.equal((await projection.getStatus()).revision, before.revision);
      assert.equal(await redis.hGet(projection.keys.roles, roleId), oldRole);
      const [event] = await database.db
        .select()
        .from(identityOutbox)
        .where(eq(identityOutbox.revision, String(BigInt(before.revision) + 1n)));
      assert.equal(event!.attempts, 1);
      assert.equal(event!.publishedAt, null);
      await redis.del(projection.keys.endpoints);
      await redis.hSet(projection.keys.endpoints, endpoints);
      await projection.publishPending();
      assert.equal(
        JSON.parse((await redis.hGet(projection.keys.roles, roleId))!).name,
        'New teacher name',
      );
    });

    it(
      'out-of-memory rejects the whole delta and can recover without advancing version',
      {
        skip:
          process.env.TEST_REDIS_OWNED !== '1'
            ? 'OOM injection requires an owned disposable Redis server'
            : false,
      },
      async () => {
        await runtime.transactions.run(async (context) => {
          const tx = runtime.transactions.connection(context);
          await lockSecurity(tx);
          await tx.update(roles).set({ name: 'After memory recovery' }).where(eq(roles.id, roleId));
          await projection.enqueue(context, { roleIds: [roleId] });
        });
        const before = await projection.getStatus();
        const oldRole = await redis.hGet(projection.keys.roles, roleId);
        const previous = await redis.configGet(['maxmemory', 'maxmemory-policy']);
        try {
          await redis.configSet({ maxmemory: '1', 'maxmemory-policy': 'noeviction' });
          await assert.rejects(projection.publishPending(), /OOM|memory/i);
          assert.equal((await projection.getStatus()).revision, before.revision);
          assert.equal(await redis.hGet(projection.keys.roles, roleId), oldRole);
        } finally {
          await redis.configSet(previous);
        }
        await projection.publishPending();
        assert.equal(
          JSON.parse((await redis.hGet(projection.keys.roles, roleId))!).name,
          'After memory recovery',
        );
      },
    );

    it('restart reuses live epoch; lost metadata creates a new epoch and seed reruns preserve grants', async () => {
      const before = await projection.getStatus();
      await redis.hSet(projection.keys.logoutGenerations, accountId, '9');
      const second = new IdentityProjection(runtime, redis);
      await second.initialize();
      assert.equal((await second.getStatus()).epoch, before.epoch);
      assert.equal(await redis.hGet(projection.keys.logoutGenerations, accountId), '9');
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx.delete(roleResources).where(eq(roleResources.roleId, roleId));
        await projection.enqueue(context, { roleIds: [roleId] });
      });
      await projection.publishPending();
      const revision = (await projection.getStatus()).revision;
      assert.equal(await seedIdentity(runtime, 'admin', 'Different-password-2026!'), 'existing');
      assert.equal(
        (await database.db.select().from(identityProjectionState))[0]!.revision,
        revision,
      );
      await redis.del(projection.keys.meta);
      await second.initialize();
      assert.notEqual((await second.getStatus()).epoch, before.epoch);
      assert.deepEqual(
        JSON.parse((await redis.hGet(projection.keys.roles, roleId))!).resourceIds,
        [],
      );
      assert.equal(await redis.hGet(projection.keys.logoutGenerations, accountId), '0');
      await second.close();
    });

    it('revision arithmetic remains exact beyond the JavaScript integer range', async () => {
      const revision = '9007199254740992';
      await database.db.update(identityProjectionState).set({ revision });
      await redis.hSet(projection.keys.meta, 'revision', revision);
      await runtime.transactions.run(async (context) =>
        projection.enqueue(context, { roleIds: [roleId] }),
      );
      assert.equal(await projection.publishPending(), '9007199254740993');
      assert.equal((await projection.getStatus()).revision, '9007199254740993');
    });
  },
);
