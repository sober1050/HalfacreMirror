import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import type { Resource } from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { RedisConnection } from '../../../platform/redis/index.js';
import { safeDiagnostics } from '../../../platform/observability/diagnostics.js';
import {
  accounts,
  accountRoles,
  roles,
  roleResources,
  resources,
  identityOutbox,
} from '../models/schema.js';
import { lockSecurity } from '../repositories/repository.js';
import { ensureProjectionState, enqueueProjection } from './outbox.js';
import {
  endpointKey,
  endpointParents,
  type ProjectionChange,
  type ProjectionDelta,
} from './payload.js';
import { APPLY_PROJECTION, serializeProjectionDelta } from './scripts.js';

export type {
  ProjectionAccount,
  ProjectionRole,
  ProjectionChange,
  ProjectionDelta,
} from './payload.js';

/** PostgreSQL owns durable facts; Redis owns live sessions and logout generations. */
export class IdentityProjection {
  readonly keys: {
    meta: string;
    accounts: string;
    roles: string;
    resources: string;
    endpoints: string;
    logoutGenerations: string;
  };
  private readonly enqueued = new WeakMap<OperationContext, string>();
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<string>;
  private closed = false;
  private retryDelay = 250;

  constructor(
    private readonly runtime: Runtime,
    private readonly redis: RedisConnection,
    private readonly reportError?: (diagnostics: ReturnType<typeof safeDiagnostics>) => void,
  ) {
    const prefix = `${runtime.config.redisKeyPrefix}:projection`;
    this.keys = {
      meta: `${prefix}:meta`,
      accounts: `${prefix}:accounts`,
      roles: `${prefix}:roles`,
      resources: `${prefix}:resources`,
      endpoints: `${prefix}:endpoints`,
      logoutGenerations: `${prefix}:logout-generations`,
    };
  }

  async getStatus(): Promise<{ epoch: string; revision: string; initialized: boolean }> {
    const meta = await this.redis.hGetAll(this.keys.meta);
    return {
      epoch: meta.epoch ?? '',
      revision: meta.revision ?? '0',
      initialized:
        meta.initialized === '1' &&
        meta.protocol === '1' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(meta.epoch ?? '') &&
        /^(0|[1-9]\d*)$/.test(meta.revision ?? ''),
    };
  }

  async checkReady(): Promise<void> {
    if (!(await this.getStatus()).initialized) throw new Error('IDENTITY_PROJECTION_UNINITIALIZED');
    for (const key of this.keyList().slice(1))
      if ((await this.redis.hGet(key, '_initialized')) !== '1')
        throw new Error('IDENTITY_PROJECTION_INVALID');
  }

  /** Monitoring only; the request authentication path never calls this database query. */
  async getBacklog(): Promise<{ pending: number; oldestAgeMs: number; retryAttempts: number }> {
    const [row] = await this.runtime.transactions
      .connection()
      .select({
        pending: sql<number>`count(*)`.mapWith(Number),
        oldest: sql<
          number | null
        >`extract(epoch from min(${identityOutbox.createdAt})) * 1000`.mapWith(Number),
        retries: sql<number>`coalesce(sum(${identityOutbox.attempts}), 0)`.mapWith(Number),
      })
      .from(identityOutbox)
      .where(isNull(identityOutbox.publishedAt));
    return {
      pending: row?.pending ?? 0,
      oldestAgeMs: row?.oldest ? Math.max(0, this.runtime.clock.now().getTime() - row.oldest) : 0,
      retryAttempts: row?.retries ?? 0,
    };
  }

  private keyList(): string[] {
    return [
      this.keys.meta,
      this.keys.accounts,
      this.keys.roles,
      this.keys.resources,
      this.keys.endpoints,
      this.keys.logoutGenerations,
    ];
  }

  /** Only initialization takes publisher then security locks. Ordinary writers never wait on publisher. */
  async initialize(): Promise<void> {
    await this.runtime.transactions.run(async (context) => {
      const connection = this.runtime.transactions.connection(context);
      await connection.execute(sql`SELECT pg_advisory_xact_lock(184371, 3)`);
      await lockSecurity(connection);
      const state = await ensureProjectionState(this.runtime, context);
      const status = await this.getStatus();
      if (status.initialized) {
        if (
          !/^(0|[1-9]\d*)$/.test(status.revision) ||
          BigInt(status.revision) > BigInt(state.revision)
        )
          throw new Error('IDENTITY_PROJECTION_DATABASE_REVISION');
        for (const key of this.keyList().slice(1))
          if ((await this.redis.hGet(key, '_initialized')) !== '1')
            throw new Error('IDENTITY_PROJECTION_INVALID');
        return;
      }
      const accountRows = await connection
        .select({
          id: accounts.id,
          username: accounts.username,
          displayName: accounts.displayName,
          status: accounts.status,
          credentialRevision: accounts.credentialRevision,
        })
        .from(accounts);
      const accountLinks = await connection.select().from(accountRoles);
      const roleRows = await connection
        .select({ id: roles.id, code: roles.code, name: roles.name, builtIn: roles.builtIn })
        .from(roles);
      const roleLinks = await connection.select().from(roleResources);
      const catalog: Resource[] = await connection.select().from(resources);
      const delta: ProjectionDelta = {
        accounts: Object.fromEntries(
          accountRows.map((row) => [
            row.id,
            {
              ...row,
              roleIds: accountLinks
                .filter((link) => link.accountId === row.id)
                .map((link) => link.roleId),
            },
          ]),
        ),
        roles: Object.fromEntries(
          roleRows.map((row) => [
            row.id,
            {
              ...row,
              resourceIds: roleLinks
                .filter((link) => link.roleId === row.id)
                .map((link) => link.resourceId),
            },
          ]),
        ),
        resources: Object.fromEntries(catalog.map((resource) => [resource.id, resource])),
        endpoints: {},
        revocations: [],
      };
      for (const resource of catalog) {
        const key = endpointKey(resource);
        if (resource.type === 'api' && key) delta.endpoints[key] = endpointParents(catalog, key);
      }
      await this.redis.eval(APPLY_PROJECTION, {
        keys: this.keyList(),
        arguments: [
          'initialize',
          randomUUID(),
          state.revision,
          serializeProjectionDelta(delta),
          this.runtime.config.redisKeyPrefix,
        ],
      });
      await connection
        .update(identityOutbox)
        .set({ publishedAt: this.runtime.clock.now(), errorCode: null })
        .where(isNull(identityOutbox.publishedAt));
    });
    await this.publishPending();
  }

  async enqueue(context: OperationContext, change: ProjectionChange): Promise<string> {
    const revision = await enqueueProjection(this.runtime, context, change);
    this.enqueued.set(context, revision);
    return revision;
  }

  enqueuedRevision(context: OperationContext): string | undefined {
    return this.enqueued.get(context);
  }

  publishPending(): Promise<string> {
    if (this.pending) return this.pending;
    const operation = this.publish().finally(() => {
      this.pending = undefined;
    });
    this.pending = operation;
    return operation;
  }

  private async publish(): Promise<string> {
    let failedId: string | undefined;
    try {
      return await this.runtime.transactions.run(async (context) => {
        const connection = this.runtime.transactions.connection(context);
        await connection.execute(sql`SELECT pg_advisory_xact_lock(184371, 3)`);
        const status = await this.getStatus();
        if (!status.initialized) throw new Error('IDENTITY_PROJECTION_UNINITIALIZED');
        // Reconcile acknowledgements lost after a successful Redis application, without replaying commands.
        await connection
          .update(identityOutbox)
          .set({ publishedAt: this.runtime.clock.now(), errorCode: null })
          .where(
            and(isNull(identityOutbox.publishedAt), lte(identityOutbox.revision, status.revision)),
          );
        const batch = await connection
          .select()
          .from(identityOutbox)
          .where(gt(identityOutbox.revision, status.revision))
          .orderBy(asc(identityOutbox.revision))
          .limit(100);
        let revision = status.revision;
        for (const event of batch) {
          failedId = event.id;
          await this.redis.eval(APPLY_PROJECTION, {
            keys: this.keyList(),
            arguments: [
              'delta',
              status.epoch,
              event.revision,
              serializeProjectionDelta(event.payload),
              this.runtime.config.redisKeyPrefix,
            ],
          });
          await connection
            .update(identityOutbox)
            .set({ publishedAt: this.runtime.clock.now(), errorCode: null })
            .where(eq(identityOutbox.id, event.id));
          revision = event.revision;
        }
        return revision;
      });
    } catch (error) {
      if (failedId) {
        try {
          await this.runtime.transactions
            .connection()
            .update(identityOutbox)
            .set({
              attempts: sql`${identityOutbox.attempts} + 1`,
              errorCode: 'PROJECTION_PUBLISH_FAILED',
            })
            .where(eq(identityOutbox.id, failedId));
        } catch {
          /* The durable outbox remains available for the next attempt. */
        }
      }
      throw error;
    }
  }

  start(): void {
    if (this.timer || this.closed) return;
    const tick = async () => {
      try {
        await this.publishPending();
        this.retryDelay = 250;
      } catch (error) {
        this.reportError?.(safeDiagnostics(error));
        this.retryDelay = Math.min(this.retryDelay * 2, 10000);
      }
      if (!this.closed) {
        this.timer = setTimeout(() => void tick(), this.retryDelay);
        this.timer.unref();
      }
    };
    this.timer = setTimeout(() => void tick(), 250);
    this.timer.unref();
  }

  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.timer);
    await this.pending?.catch(() => undefined);
  }
}
