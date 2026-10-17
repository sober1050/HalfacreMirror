import type { FastifyInstance } from 'fastify';
import type { Runtime } from '../../platform/database/runtime.js';
import { AuditCapability } from './capabilities/AuditCapability.js';
import { AuditService } from './services/service.js';
import { registerRoutes } from './routes.js';
export function createAuditModule(runtime: Runtime) {
  const service = new AuditService(runtime);
  return {
    capability: new AuditCapability(service),
    register: (app: FastifyInstance) => registerRoutes(app, service),
  };
}
