import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import { listAuditEventsQuerySchema } from '@halfacre/contracts';
import type { Runtime } from '../../platform/database/runtime.js';
import type { IdentityCapability } from '../identity/public.js';
import { requestToken } from '../../platform/http/session.js';
import { AuditCapability } from './capabilities/AuditCapability.js';
import { listEvents } from './repositories/repository.js';
export function createAuditModule(runtime: Runtime) {
  return {
    capability: new AuditCapability(runtime),
    register(app: FastifyInstance, identity: IdentityCapability) {
      registerRoute(app, 'get__api_audit_events', async (request) => {
        await identity.read(requestToken(request), { administrator: true });
        return listEvents(
          runtime.transactions.connection(),
          listAuditEventsQuerySchema.parse(request.query),
        );
      });
    },
  };
}
