import { requestActor } from '../../platform/http/authorization.js';
import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import { listAuditEventsQuerySchema } from '@halfacre/contracts';
import type { Runtime } from '../../platform/database/runtime.js';
import type { IdentityCapability } from '../identity/public.js';
import { AuditCapability } from './capabilities/AuditCapability.js';
import { listEvents } from './repositories/repository.js';
export function createAuditModule(runtime: Runtime) {
  return {
    capability: new AuditCapability(runtime),
    register(app: FastifyInstance, _identity: IdentityCapability) {
      registerRoute(app, 'get__api_audit_events', async (request) => {
        requestActor(request);
        return listEvents(
          runtime.transactions.connection(),
          listAuditEventsQuerySchema.parse(request.query),
        );
      });
    },
  };
}
