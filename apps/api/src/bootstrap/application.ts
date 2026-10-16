import { registerAuthorization } from '../platform/http/authorization.js';
import Fastify from 'fastify';
import { safeDiagnostics } from '../platform/observability/diagnostics.js';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { validationIssues } from '@halfacre/contracts';
import type { AppConfig } from '../platform/config/index.js';
import { createDatabase } from '../platform/database/client.js';
import { assertCurrentDatabase } from '../platform/database/baseline.js';
import { Transactions } from '../platform/database/transactions.js';
import { DatabaseIdGenerator } from '../platform/identifiers/index.js';
import { systemClock } from '../platform/clock/index.js';
import { ApiFailure, forbidden } from '../platform/http/errors.js';
import { registerResponseContracts, registerRoute } from '../platform/http/contracts.js';
import { createAuditModule } from '../modules/audit/module.js';
import { createIdentityModule } from '../modules/identity/module.js';
import { createClassesModule } from '../modules/classes/module.js';
import { createAttendanceModule } from '../modules/attendance/module.js';
import { createRandomRollCallModule } from '../modules/random-roll-call/module.js';
import type { AttendanceCapability } from '../modules/attendance/public.js';
import { createRedis, closeRedis, type RedisConnection } from '../platform/redis/index.js';

export async function buildApp(config: AppConfig, options: { logger?: boolean } = {}) {
  let reportPoolError = (diagnostics: ReturnType<typeof safeDiagnostics>) => {
    if (options.logger)
      console.error(JSON.stringify({ event: 'database_pool_error', ...diagnostics }));
  };
  const { db, pool } = createDatabase(config.databaseUrl, (diagnostics) =>
    reportPoolError(diagnostics),
  );
  let ids: DatabaseIdGenerator | undefined;
  let redis: RedisConnection | undefined;
  let closeIdentity: (() => Promise<void>) | undefined;
  try {
    await assertCurrentDatabase(pool);
    ids = await DatabaseIdGenerator.open(config.databaseUrl, config.nodeId ?? 10);
    const generator = ids;
    redis = await createRedis(config.redisUrl, (diagnostics) => {
      if (options.logger) console.error(JSON.stringify({ event: 'redis_error', ...diagnostics }));
    });
    const cache = redis;
    const runtime = {
      config,
      clock: systemClock,
      ids: generator,
      transactions: new Transactions(db),
    };
    const app = Fastify({
      logger: options.logger
        ? {
            redact: [
              'req.headers.cookie',
              'req.headers.authorization',
              'res.headers.set-cookie',
              '*.password',
              '*.passwordHash',
              '*.currentPassword',
              '*.newPassword',
            ],
          }
        : false,
      trustProxy: config.trustedProxyCidrs?.length ? config.trustedProxyCidrs : false,
      bodyLimit: 16 * 1024,
      requestTimeout: 15_000,
      genReqId: () => randomUUID(),
      requestIdHeader: false,
    });
    reportPoolError = (diagnostics) => app.log.error(diagnostics, 'database_pool_error');
    app.register(cookie);
    app.register(rateLimit, { global: false });
    registerResponseContracts(app);
    let requests = 0,
      failures = 0,
      duration = 0;
    app.addHook('onClose', async () => {
      await closeIdentity?.();
      await closeRedis(cache);
      await generator.close();
      await pool.end();
    });
    app.addHook('onRequest', async (request, reply) => {
      reply
        .header('Cache-Control', 'no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .header('X-Frame-Options', 'DENY')
        .header('X-Trace-Id', request.id);
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)) {
        if (
          request.headers['x-requested-with'] !== 'HalfacreMirror' ||
          request.headers.origin !== config.appOrigin
        )
          forbidden();
      }
    });
    app.addHook('onResponse', async (_request, reply) => {
      requests++;
      if (reply.statusCode >= 500) failures++;
      duration += reply.elapsedTime / 1000;
    });
    app.setErrorHandler((error, request, reply) => {
      const traceId = request.id;
      if (error instanceof ApiFailure)
        return reply
          .status(error.status)
          .send({ code: error.code, ...(error.params ? { params: error.params } : {}), traceId });
      if (error instanceof z.ZodError)
        return reply
          .status(400)
          .send({ code: 'VALIDATION_FAILED', issues: validationIssues(error), traceId });
      const known = error as {
        code?: string;
        statusCode?: number;
        message?: string;
        cause?: { code?: string };
      };
      if (known.code === '23505' || known.cause?.code === '23505')
        return reply.status(409).send({ code: 'ALREADY_EXISTS', traceId });
      if (known.statusCode === 429)
        return reply.status(429).send({ code: 'RATE_LIMITED', traceId });
      if (known.statusCode && known.statusCode >= 400 && known.statusCode < 500)
        return reply.status(known.statusCode).send({ code: 'INVALID_REQUEST', traceId });
      request.log.error(safeDiagnostics(error, traceId), 'request_failed');
      const unavailable = known.message?.startsWith('ID_');
      return reply
        .status(unavailable ? 503 : 500)
        .send({ code: unavailable ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR', traceId });
    });
    app.setNotFoundHandler((request, reply) =>
      reply.status(404).send({ code: 'NOT_FOUND', traceId: request.id }),
    );
    const audit = createAuditModule(runtime);
    const identity = createIdentityModule(runtime, audit.capability, cache, (diagnostics) =>
      app.log.error(diagnostics, 'identity_projection_failed'),
    );
    closeIdentity = () => identity.projection.close();
    await identity.projection.initialize();
    registerAuthorization(app, identity.capability);
    let attendanceCapability: AttendanceCapability;
    const classes = createClassesModule(runtime, {
      classDeleted: (...args) => attendanceCapability.classDeleted(...args),
      studentDeleted: (...args) => attendanceCapability.studentDeleted(...args),
    });
    const attendance = createAttendanceModule(runtime, classes.capability);
    attendanceCapability = attendance.capability;
    const random = createRandomRollCallModule(classes.capability);
    app.register(async function registerBusinessRoutes(app) {
      registerRoute(app, 'get__api_health_live', async () => ({ ok: true }));
      const ready = async () => {
        try {
          await pool.query('SELECT 1');
          await generator.check();
          await cache.ping();
          if (!(await identity.projection.getStatus()).initialized)
            throw new Error('IDENTITY_PROJECTION_UNINITIALIZED');
          for (const key of Object.values(identity.projection.keys).filter(
            (key) => key !== identity.projection.keys.meta,
          ))
            if ((await cache.hGet(key, '_initialized')) !== '1')
              throw new Error('IDENTITY_PROJECTION_INVALID');
        } catch {
          throw new ApiFailure(503, 'SERVICE_UNAVAILABLE');
        }
        return { ok: true };
      };
      registerRoute(app, 'get__api_health_ready', ready);
      registerRoute(app, 'get__api_health', ready);
      app.get('/api/metrics', async (_request, reply) => {
        const backlog = await identity.projection.getBacklog();
        return reply
          .type('text/plain; version=0.0.4')
          .send(
            `# TYPE halfacre_http_requests_total counter\nhalfacre_http_requests_total ${requests}\n# TYPE halfacre_http_failures_total counter\nhalfacre_http_failures_total ${failures}\n# TYPE halfacre_http_duration_seconds_total counter\nhalfacre_http_duration_seconds_total ${duration}\n# TYPE halfacre_id_ready gauge\nhalfacre_id_ready ${generator.ready ? 1 : 0}\n# TYPE halfacre_identity_outbox_pending gauge\nhalfacre_identity_outbox_pending ${backlog.pending}\n# TYPE halfacre_identity_outbox_oldest_age_ms gauge\nhalfacre_identity_outbox_oldest_age_ms ${backlog.oldestAgeMs}\n# TYPE halfacre_identity_outbox_retry_attempts gauge\nhalfacre_identity_outbox_retry_attempts ${backlog.retryAttempts}\n`,
          );
      });
      identity.register(app);
      classes.register(app, identity.capability);
      attendance.register(app, identity.capability);
      random.register(app, identity.capability);
      audit.register(app, identity.capability);
    });
    await app.ready();
    identity.projection.start();
    return app;
  } catch (error) {
    await closeIdentity?.();
    if (redis) await closeRedis(redis);
    await ids?.close();
    await pool.end();
    throw error;
  }
}
