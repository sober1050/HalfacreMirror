import type { FastifyInstance } from 'fastify';
import type { Runtime } from '../../platform/database/runtime.js';
import type { AuditCapability } from '../audit/public.js';
import { IdentityCapability } from './capabilities/IdentityCapability.js';
import { IdentityService } from './services/service.js';
import { registerRoutes } from './routes.js';
export function createIdentityModule(runtime: Runtime, audit: AuditCapability) {
  const capability = new IdentityCapability(runtime);
  const service = new IdentityService(runtime, audit);
  return {
    capability,
    register: (app: FastifyInstance) => registerRoutes(app, runtime, capability, service),
  };
}
export { seedIdentity } from './repositories/seed.js';
