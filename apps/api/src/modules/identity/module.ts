import type { RedisConnection } from '../../platform/redis/index.js';
import { IdentityProjection } from './projection/index.js';
import { SessionStore } from './sessions/store.js';
import type { FastifyInstance } from 'fastify';
import type { Runtime } from '../../platform/database/runtime.js';
import type { safeDiagnostics } from '../../platform/observability/diagnostics.js';
import type { AuditCapability } from '../audit/public.js';
import { IdentityCapability } from './capabilities/IdentityCapability.js';
import { IdentityService } from './services/service.js';
import { registerRoutes } from './routes.js';
export function createIdentityModule(
  runtime: Runtime,
  audit: AuditCapability,
  redis: RedisConnection,
  reportError?: (diagnostics: ReturnType<typeof safeDiagnostics>) => void,
) {
  const projection = new IdentityProjection(runtime, redis, reportError);
  const sessions = new SessionStore(runtime, redis, projection);
  const capability = new IdentityCapability(runtime, sessions, projection);
  const service = new IdentityService(runtime, audit, projection, sessions);
  return {
    capability,
    initialize: () => projection.initialize(),
    start: () => projection.start(),
    close: () => projection.close(),
    checkReady: () => projection.checkReady(),
    getBacklog: () => projection.getBacklog(),
    register: (app: FastifyInstance) => registerRoutes(app, runtime.config.production, service),
  };
}
export { seedIdentity } from './repositories/seed.js';
export { repairSessionIndexes } from './sessions/maintenance.js';
