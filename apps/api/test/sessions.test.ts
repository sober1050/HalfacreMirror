import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import type { FrontendResourceNode, Resource } from '@halfacre/contracts';
import { readConfig } from '../src/platform/config/index.js';
import { createDatabase } from '../src/platform/database/client.js';
import { Transactions } from '../src/platform/database/transactions.js';
import type { Runtime } from '../src/platform/database/runtime.js';
import type { IssuedSession } from '../src/platform/http/actor.js';
import { createRedis, closeRedis, type RedisConnection } from '../src/platform/redis/index.js';
import { migrateDatabase } from '../src/platform/database/migrate.js';
import { hashToken } from '../src/platform/security/password.js';
import { seedIdentity } from '../src/modules/identity/repositories/seed.js';
import { lockSecurity } from '../src/modules/identity/repositories/repository.js';
import {
  accounts,
  accountRoles,
  roles,
  resources,
  roleResources,
} from '../src/modules/identity/models/schema.js';
import { IdentityProjection } from '../src/modules/identity/projection/index.js';
import { SessionStore, type SessionRecord } from '../src/modules/identity/sessions/store.js';
import { LOGOUT, ROTATE_SESSION } from '../src/modules/identity/sessions/scripts.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL;
const access = (session: IssuedSession) => hashToken(session.accessToken);
const refresh = (session: IssuedSession) => hashToken(session.refreshToken);
const sid = (session: IssuedSession) => session.snapshot.session.id;
const flatten = (nodes: FrontendResourceNode[]): FrontendResourceNode[] =>
  nodes.flatMap((node) => [node, ...flatten(node.children)]);

describe(
  'Redis terminal sessions and dual-token rotation',
  {
    skip: !databaseUrl || !redisUrl ? 'TEST_DATABASE_URL and TEST_REDIS_URL are required' : false,
  },
  () => {
    let database: ReturnType<typeof createDatabase>;
    let redis: RedisConnection;
    let runtime: Runtime;
    let projection: IdentityProjection;
    let store: SessionStore;
    let accountId: string;
    let epoch: string;
    let now: number;
    let sequence = 870000000000000000n;
    const nextId = () => String(sequence++);
    const key = (suffix: string) => `${runtime.config.redisKeyPrefix}:${epoch}:${suffix}`;
    const create = (previous: IssuedSession | undefined = undefined, userAgent = 'Test browser') =>
      store.create(
        accountId,
        0,
        nextId(),
        previous ? { access: access(previous), refresh: refresh(previous) } : {},
        userAgent,
      );
    const record = async (id: string) =>
      JSON.parse((await redis.get(key(`session:${id}`)))!) as SessionRecord;
    const failure = (code: string, statusCode?: number) => (error: unknown) => {
      assert.equal((error as { code?: string }).code, code);
      if (statusCode) assert.equal((error as { status?: number }).status, statusCode);
      return true;
    };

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
      now = Date.now() + 1000;
      runtime = {
        config: readConfig({
          DATABASE_URL: databaseUrl!,
          REDIS_URL: redisUrl!,
          REDIS_KEY_PREFIX: `sessions-test:${randomUUID()}`,
          AUTH_ROTATION_RECEIPT_KEY: randomBytes(32).toString('base64'),
        }),
        transactions: new Transactions(database.db),
        clock: {
          now: () => new Date(now),
          sleep: async (milliseconds) => {
            now += milliseconds;
          },
        },
        ids: { next: async () => nextId() },
      };
      await seedIdentity(runtime, 'admin', 'Session-test-2026!');
      projection = new IdentityProjection(runtime, redis);
      await projection.initialize();
      store = new SessionStore(runtime, redis, projection);
      accountId = (await database.db.select().from(accounts))[0]!.id;
      epoch = (await projection.getStatus()).epoch;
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

    it('independent terminals use different opaque token pairs and snapshots contain no API facts', async () => {
      const first = await create(undefined, 'Chrome');
      const second = await create(undefined, 'Edge');
      assert.notEqual(sid(first), sid(second));
      assert.notEqual(first.accessToken, second.accessToken);
      assert.notEqual(first.refreshToken, second.refreshToken);
      assert.notEqual(first.accessToken, first.refreshToken);
      assert.match(first.accessToken, /^[a-f0-9]{64}$/);
      for (const snapshot of [first.snapshot, await store.snapshot(access(second))]) {
        assert.equal('resourceIds' in snapshot.user, false);
        for (const resource of flatten(snapshot.user.resources)) {
          assert.ok(['group', 'menu', 'button'].includes(resource.type));
          assert.equal('method' in resource, false);
          assert.equal('url' in resource, false);
        }
        assert.ok(snapshot.user.resources.length > 0);
      }
      const list = await store.list(accountId, sid(first));
      assert.equal(list.length, 2);
      assert.equal(list[0]!.current, true);
      assert.equal(list[0]!.userAgent, 'Chrome');
      assert.ok(!JSON.stringify(list).includes(first.accessToken));
      assert.ok(!JSON.stringify(await record(sid(first))).includes(first.refreshToken));
    });

    it('same-browser login replaces only its proven old terminal', async () => {
      const first = await create();
      const other = await create();
      const replacement = await create(first);
      await assert.rejects(store.read(access(first)), failure('SESSION_REVOKED'));
      await assert.rejects(store.refresh(refresh(first), randomUUID()), failure('SESSION_REVOKED'));
      await store.read(access(other));
      await store.read(access(replacement));
      assert.deepEqual(
        (await store.list(accountId)).map((item) => item.id).sort(),
        [sid(other), sid(replacement)].sort(),
      );
    });

    it('concurrent old-token rotation with the same operation ID produces one generation and replays from old or new refresh', async () => {
      const original = await create();
      const rotationId = randomUUID();
      let arrivals = 0;
      let release!: () => void;
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      const coordinated = new Proxy(redis, {
        get(target, property) {
          if (property === 'eval')
            return async (...args: Parameters<RedisConnection['eval']>) => {
              if (args[0] === ROTATE_SESSION && ++arrivals <= 2) {
                if (arrivals === 2) release();
                await barrier;
              }
              return target.eval(...args);
            };
          const value = Reflect.get(target, property);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const concurrentStore = new SessionStore(runtime, coordinated, projection);
      const [first, second] = await Promise.all([
        concurrentStore.refresh(refresh(original), rotationId, sid(original)),
        concurrentStore.refresh(refresh(original), rotationId, sid(original)),
      ]);
      assert.equal(arrivals, 2);
      assert.equal(first.accessToken, second.accessToken);
      assert.equal(first.refreshToken, second.refreshToken);
      assert.equal(first.snapshot.session.tokenRevision, 2);
      assert.equal((await record(sid(original))).tokenRevision, 2);
      const oldReplay = await store.refresh(refresh(original), rotationId);
      const newReplay = await store.refresh(refresh(first), rotationId);
      assert.equal(oldReplay.accessToken, first.accessToken);
      assert.equal(newReplay.refreshToken, first.refreshToken);
      await assert.rejects(store.read(access(original)), failure('ACCESS_TOKEN_INVALID'));
      const receipt = (await redis.get(key(`rotation:${sid(original)}:${rotationId}`)))!;
      assert.ok(!receipt.includes(first.accessToken));
      assert.ok(!receipt.includes(first.refreshToken));
    });

    it('old refresh with another operation ID or an older completed generation cannot kill or replace current tokens', async () => {
      const original = await create();
      const firstOperation = randomUUID();
      const first = await store.refresh(refresh(original), firstOperation);
      await assert.rejects(
        store.refresh(refresh(original), randomUUID()),
        failure('REFRESH_STALE', 409),
      );
      await store.read(access(first));
      const second = await store.refresh(refresh(first), randomUUID());
      await assert.rejects(
        store.refresh(refresh(original), firstOperation),
        failure('REFRESH_STALE', 409),
      );
      await assert.rejects(
        store.refresh(refresh(first), firstOperation),
        failure('REFRESH_STALE', 409),
      );
      assert.equal((await record(sid(original))).tokenRevision, 3);
      await store.read(access(second));
    });

    it('single-terminal and all-terminal logout revoke access, refresh and receipt recovery independently', async () => {
      const original = await create();
      const other = await create();
      const rotationId = randomUUID();
      const rotated = await store.refresh(refresh(original), rotationId);
      await store.revokeOwn(access(other), sid(original), sid(other));
      await assert.rejects(store.read(access(rotated)), failure('SESSION_REVOKED'));
      await assert.rejects(
        store.refresh(refresh(original), rotationId),
        failure('SESSION_REVOKED'),
      );
      await assert.rejects(store.refresh(refresh(rotated), rotationId), failure('SESSION_REVOKED'));
      await store.read(access(other));
      const third = await create();
      await store.revokeOwn(access(other), 'all', sid(other));
      for (const session of [other, third]) {
        await assert.rejects(store.read(access(session)), failure('SESSION_REVOKED'));
        await assert.rejects(
          store.refresh(refresh(session), randomUUID()),
          failure('SESSION_REVOKED'),
        );
      }
      assert.deepEqual(await store.list(accountId), []);
      await store.read(access(await create()));
    });

    it('logout issued with a retired refresh revokes the terminal after one or several rotations', async () => {
      const original = await create();
      const unrelated = await create();
      const first = await store.refresh(refresh(original), randomUUID());
      const current = await store.refresh(refresh(first), randomUUID());
      await store.logout({ access: access(original), refresh: refresh(original) }, sid(original));
      await assert.rejects(store.read(access(current)), failure('SESSION_REVOKED'));
      await assert.rejects(
        store.refresh(refresh(current), randomUUID()),
        failure('SESSION_REVOKED'),
      );
      await store.read(access(unrelated));
    });

    it('logout rechecks retired proof atomically when refresh wins after preliminary token lookup', async () => {
      const original = await create();
      let arrived!: () => void;
      let release!: () => void;
      const entered = new Promise<void>((resolve) => {
        arrived = resolve;
      });
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      const coordinated = new Proxy(redis, {
        get(target, property) {
          if (property === 'eval')
            return async (...args: Parameters<RedisConnection['eval']>) => {
              if (args[0] === LOGOUT) {
                arrived();
                await barrier;
              }
              return target.eval(...args);
            };
          const value = Reflect.get(target, property);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const pausedStore = new SessionStore(runtime, coordinated, projection);
      const logout = pausedStore.logout(
        { access: access(original), refresh: refresh(original) },
        sid(original),
      );
      await entered;
      let current: IssuedSession;
      try {
        current = await store.refresh(refresh(original), randomUUID());
      } finally {
        release();
      }
      await logout;
      await assert.rejects(store.read(access(current!)), failure('SESSION_REVOKED'));
    });

    it('expired or forged retired proofs cannot revoke a live or unrelated terminal', async () => {
      const original = await create();
      const unrelated = await create();
      const rotationId = randomUUID();
      const current = await store.refresh(refresh(original), rotationId);
      const retiredKey = key(`retired-refresh:${refresh(original)}`);
      const receiptKey = key(`rotation:${sid(original)}:${rotationId}`);
      const retiredRaw = (await redis.get(retiredKey))!;
      const receiptRaw = (await redis.get(receiptKey))!;
      await redis.set(
        retiredKey,
        JSON.stringify({ ...JSON.parse(retiredRaw), sid: sid(unrelated) }),
        { KEEPTTL: true },
      );
      await assert.rejects(
        store.logout({ refresh: refresh(original) }),
        failure('REFRESH_TOKEN_INVALID'),
      );
      await store.read(access(unrelated));
      await redis.set(retiredKey, retiredRaw, { KEEPTTL: true });
      await redis.set(
        receiptKey,
        JSON.stringify({ ...JSON.parse(receiptRaw), oldHash: hashToken('wrong-token') }),
        { KEEPTTL: true },
      );
      await assert.rejects(
        store.logout({ refresh: refresh(original) }, sid(original)),
        failure('REFRESH_TOKEN_INVALID'),
      );
      await store.read(access(current));
      await redis.del(receiptKey);
      await assert.rejects(
        store.logout({ refresh: refresh(original) }, sid(original)),
        failure('REFRESH_TOKEN_INVALID'),
      );
      await redis.del(retiredKey);
      await store.logout({ refresh: refresh(original) }, sid(original));
      await store.read(access(current));
      await store.read(access(unrelated));
    });

    it('terminal rotation limits count only new generations and preserve receipt recovery', async () => {
      const original = await create();
      let current = original;
      let previous = original;
      let operation = '';
      for (let index = 0; index < 30; index++) {
        operation = randomUUID();
        previous = current;
        current = await store.refresh(refresh(current), operation);
      }
      const limitKey = key(`refresh-limit:${sid(original)}`);
      assert.equal(await redis.get(limitKey), '30');
      assert.ok((await redis.pTTL(limitKey)) > 0);
      await assert.rejects(
        store.refresh(refresh(current), randomUUID()),
        failure('RATE_LIMITED', 429),
      );
      assert.equal((await record(sid(original))).tokenRevision, 31);
      assert.equal(
        (await store.refresh(refresh(previous), operation)).accessToken,
        current.accessToken,
      );
      assert.equal(
        (await store.refresh(refresh(current), operation)).refreshToken,
        current.refreshToken,
      );
      assert.equal(await redis.get(limitKey), '30');
      await store.read(access(current));
      const other = await create();
      await store.refresh(refresh(other), randomUUID());
      await redis.del(limitKey);
      const next = await store.refresh(refresh(current), randomUUID());
      assert.equal(next.snapshot.session.tokenRevision, 32);
    });

    it('a corrupt rotation limit cannot partially rotate or invalidate credentials', async () => {
      const original = await create();
      const before = await redis.get(key(`session:${sid(original)}`));
      const limitKey = key(`refresh-limit:${sid(original)}`);
      await redis.hSet(limitKey, 'bad', 'type');
      await assert.rejects(
        store.refresh(refresh(original), randomUUID()),
        failure('SERVICE_UNAVAILABLE', 503),
      );
      assert.equal(await redis.get(key(`session:${sid(original)}`)), before);
      await redis.del(limitKey);
      await redis.set(limitKey, 'invalid-integer', { EX: 60 });
      await assert.rejects(
        store.refresh(refresh(original), randomUUID()),
        failure('SERVICE_UNAVAILABLE', 503),
      );
      assert.equal(await redis.get(key(`session:${sid(original)}`)), before);
      await store.read(access(original));
    });

    it('a credential change keeps old sessions until its projection applies, including a concurrent refresh', async () => {
      const original = await create();
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx
          .update(accounts)
          .set({ credentialRevision: sql`${accounts.credentialRevision} + 1` })
          .where(eq(accounts.id, accountId));
        await projection.enqueue(context, { accountIds: [accountId] });
      });
      await store.read(access(original));
      const rotated = await store.refresh(refresh(original), randomUUID());
      await projection.publishPending();
      await assert.rejects(store.read(access(rotated)), failure('SESSION_REVOKED'));
      await assert.rejects(
        store.refresh(refresh(rotated), randomUUID()),
        failure('SESSION_REVOKED'),
      );
      assert.deepEqual(await store.list(accountId), []);
      const current = await store.create(accountId, 1, nextId(), {}, 'Reauthenticated');
      await store.read(access(current));
    });

    it('late account-profile projection cannot overwrite logout generations or restore revoked sessions', async () => {
      const original = await create();
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx
          .update(accounts)
          .set({ displayName: 'Changed profile' })
          .where(eq(accounts.id, accountId));
        await projection.enqueue(context, { accountIds: [accountId] });
      });
      await store.revokeOwn(access(original), 'all');
      const current = await create();
      await projection.publishPending();
      assert.equal(await redis.hGet(projection.keys.logoutGenerations, accountId), '1');
      await assert.rejects(store.read(access(original)), failure('SESSION_REVOKED'));
      assert.equal((await store.snapshot(access(current))).user.displayName, 'Changed profile');
    });

    it('a stale expected terminal cannot read, renew, revoke or log out a different browser session', async () => {
      const first = await create();
      const second = await create();
      await assert.rejects(
        store.read(access(second), null, sid(first)),
        failure('SESSION_CHANGED', 409),
      );
      await assert.rejects(
        store.refresh(refresh(second), randomUUID(), sid(first)),
        failure('SESSION_CHANGED', 409),
      );
      await assert.rejects(
        store.revokeOwn(access(second), 'all', sid(first)),
        failure('SESSION_CHANGED', 409),
      );
      await assert.rejects(
        store.logout({ access: access(second), refresh: refresh(second) }, sid(first)),
        failure('SESSION_CHANGED', 409),
      );
      await store.read(access(first));
      await store.read(access(second));
    });

    it('configured token deadlines expire by the clock and never extend a terminal absolute deadline', async () => {
      Object.assign(runtime.config, {
        accessTokenTtlSeconds: 60,
        refreshTokenTtlSeconds: 120,
        sessionAbsoluteTtlSeconds: 180,
        rotationReceiptTtlSeconds: 10,
      });
      const issuedAt = now;
      const original = await create();
      assert.equal(Date.parse(original.snapshot.session.accessExpiresAt), issuedAt + 60000);
      assert.equal(Date.parse(original.snapshot.session.refreshExpiresAt), issuedAt + 120000);
      assert.equal(Date.parse(original.snapshot.session.absoluteExpiresAt), issuedAt + 180000);
      const expiresAt = await redis.pExpireTime(key(`access:${access(original)}`));
      assert.equal(expiresAt, issuedAt + 60000);
      now += 61000;
      await assert.rejects(store.read(access(original)), failure('ACCESS_TOKEN_EXPIRED'));
      const rotated = await store.refresh(refresh(original), randomUUID());
      assert.equal(Date.parse(rotated.snapshot.session.refreshExpiresAt), issuedAt + 180000);
      assert.equal(
        rotated.snapshot.session.absoluteExpiresAt,
        original.snapshot.session.absoluteExpiresAt,
      );
      Object.assign(runtime.config, {
        accessTokenTtlSeconds: 90,
        refreshTokenTtlSeconds: 240,
        sessionAbsoluteTtlSeconds: 360,
      });
      now += 1000;
      const next = await store.refresh(refresh(rotated), randomUUID());
      assert.equal(Date.parse(next.snapshot.session.accessExpiresAt), now + 90000);
      assert.equal(Date.parse(next.snapshot.session.refreshExpiresAt), issuedAt + 180000);
      now = issuedAt + 180000;
      await assert.rejects(
        store.refresh(refresh(next), randomUUID()),
        failure('REFRESH_TOKEN_EXPIRED'),
      );
    });

    it('receipt recovery survives the old refresh expiry but never reissues a newer generation', async () => {
      Object.assign(runtime.config, {
        accessTokenTtlSeconds: 60,
        refreshTokenTtlSeconds: 120,
        sessionAbsoluteTtlSeconds: 300,
        rotationReceiptTtlSeconds: 10,
      });
      const original = await create();
      const originalExpiry = Date.parse(original.snapshot.session.refreshExpiresAt);
      now = originalExpiry - 1000;
      const rotationId = randomUUID();
      const rotated = await store.refresh(refresh(original), rotationId);
      const retiredDeadline = await redis.pExpireTime(key(`retired-refresh:${refresh(original)}`));
      assert.equal(retiredDeadline, now + 10000);
      now += 2000;
      assert.ok(now > originalExpiry);
      const recovered = await store.refresh(refresh(original), rotationId);
      assert.equal(recovered.accessToken, rotated.accessToken);
      assert.equal(recovered.snapshot.session.tokenRevision, 2);
    });

    it('reading and listing update activity at most once a minute without renewing credential deadlines', async () => {
      const original = await create();
      const initial = await record(sid(original));
      now += 59000;
      await store.snapshot(access(original));
      assert.equal((await record(sid(original))).lastSeenAt, initial.lastSeenAt);
      now += 1000;
      await store.read(access(original));
      const after = await record(sid(original));
      assert.equal(after.lastSeenAt, now);
      assert.equal(after.accessExpiresAt, initial.accessExpiresAt);
      assert.equal(after.refreshExpiresAt, initial.refreshExpiresAt);
      assert.equal(after.absoluteExpiresAt, initial.absoluteExpiresAt);
      await store.list(accountId);
      assert.equal((await record(sid(original))).refreshExpiresAt, initial.refreshExpiresAt);
    });

    it('bad account-session index types cannot partially create, rotate or revoke terminals', async () => {
      const original = await create();
      const other = await create();
      const originalRecord = await redis.get(key(`session:${sid(original)}`));
      const otherRecord = await redis.get(key(`session:${sid(other)}`));
      await redis.del(key(`account-sessions:${accountId}`));
      await redis.set(key(`account-sessions:${accountId}`), 'wrong-type');
      const attemptedId = nextId();
      await assert.rejects(
        store.create(
          accountId,
          0,
          attemptedId,
          { access: access(original), refresh: refresh(original) },
          'Failed login',
        ),
        failure('SERVICE_UNAVAILABLE', 503),
      );
      assert.equal(await redis.get(key(`session:${attemptedId}`)), null);
      assert.equal(await redis.get(key(`session:${sid(original)}`)), originalRecord);
      await assert.rejects(
        store.refresh(refresh(original), randomUUID()),
        failure('SERVICE_UNAVAILABLE', 503),
      );
      assert.equal(await redis.get(key(`session:${sid(original)}`)), originalRecord);
      await assert.rejects(
        store.revokeOwn(access(original), sid(other)),
        failure('SERVICE_UNAVAILABLE', 503),
      );
      assert.equal(await redis.get(key(`session:${sid(other)}`)), otherRecord);
      await store.read(access(original));
      await store.read(access(other));
    });

    it('read, uncached me and refresh use no PostgreSQL connection, transaction or identifier allocation', async (test) => {
      const original = await create();
      const version = (await projection.getStatus()).revision;
      await redis.del(key(`view:${accountId}:${version}`));
      let forbiddenCalls = 0;
      const forbidden = () => {
        forbiddenCalls++;
        throw new Error('DATABASE_ACCESS_ON_REDIS_AUTH_PATH');
      };
      test.mock.method(database.pool, 'query', forbidden);
      test.mock.method(runtime.transactions, 'connection', forbidden);
      test.mock.method(runtime.transactions, 'run', forbidden);
      test.mock.method(runtime.transactions, 'readSnapshot', forbidden);
      test.mock.method(runtime.ids, 'next', forbidden);
      try {
        await store.read(access(original), { method: 'GET', url: '/api/classes' });
        await store.snapshot(access(original));
        const rotated = await store.refresh(refresh(original), randomUUID());
        await store.snapshot(access(rotated));
        assert.equal(forbiddenCalls, 0);
      } finally {
        test.mock.restoreAll();
      }
    });

    it('ordinary roles authorize API endpoints through direct parent grants while frontend stays independent', async () => {
      const catalog: Resource[] = await database.db.select().from(resources);
      const api = catalog.find(
        (resource) =>
          resource.type === 'api' && resource.method === 'GET' && resource.url === '/api/classes',
      )!;
      const teacher = (await database.db.select().from(roles).where(eq(roles.code, 'teacher')))[0]!;
      const teacherId = nextId();
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx.insert(accounts).values({
          id: teacherId,
          username: 'teacher',
          displayName: 'Teacher',
          passwordHash: 'unused-for-store-test',
        });
        await tx
          .insert(accountRoles)
          .values({ id: nextId(), accountId: teacherId, roleId: teacher.id });
        await projection.enqueue(context, { accountIds: [teacherId] });
      });
      await projection.publishPending();
      const session = await store.create(teacherId, 0, nextId(), {}, 'Teacher browser');
      await store.read(access(session), { method: 'GET', url: '/api/classes' });
      const admin = await create();
      await assert.rejects(store.revokeOwn(access(admin), sid(session)), failure('NOT_FOUND', 404));
      await store.read(access(session));
      await store.assertOwned(teacherId, sid(session));
      await assert.rejects(store.assertOwned(accountId, sid(session)), failure('NOT_FOUND', 404));
      await store.assertOwned(accountId, nextId());
      await assert.rejects(
        store.read(access(session), { method: 'GET', url: '/api/accounts' }),
        failure('FORBIDDEN', 403),
      );
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx.delete(resources).where(eq(resources.id, api.id));
        await projection.enqueue(context, { resourceIds: [api.id], previousResources: [api] });
      });
      await store.read(access(session), { method: 'GET', url: '/api/classes' });
      await projection.publishPending();
      await assert.rejects(
        store.read(access(session), { method: 'GET', url: '/api/classes' }),
        failure('FORBIDDEN', 403),
      );
      assert.ok(
        flatten((await store.snapshot(access(session))).user.resources).some(
          (node) => node.id === api.parentId && node.granted,
        ),
      );
      // A historical literal API grant cannot manufacture the deleted endpoint permission.
      await runtime.transactions.run(async (context) => {
        const tx = runtime.transactions.connection(context);
        await lockSecurity(tx);
        await tx
          .insert(roleResources)
          .values({ id: nextId(), roleId: teacher.id, resourceId: api.id });
        await projection.enqueue(context, { roleIds: [teacher.id] });
      });
      await projection.publishPending();
      await assert.rejects(
        store.read(access(session), { method: 'GET', url: '/api/classes' }),
        failure('FORBIDDEN', 403),
      );
    });
  },
);
