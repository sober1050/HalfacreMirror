import { requestActor } from '../../platform/http/authorization.js';
import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import { listAuditEventsQuerySchema } from '@halfacre/contracts';
import type { AuditService } from './services/service.js';

export function registerRoutes(app: FastifyInstance, service: AuditService) {
  registerRoute(app, 'get__api_audit_events', async (request) => {
    requestActor(request);
    return service.listEvents(listAuditEventsQuerySchema.parse(request.query));
  });
}
