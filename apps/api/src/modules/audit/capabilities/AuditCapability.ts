import type { AuditCapability as Contract, AuditInput } from '../public.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { AuditService } from '../services/service.js';
export class AuditCapability implements Contract {
  constructor(private readonly service: AuditService) {}
  record(context: OperationContext, event: AuditInput) {
    return this.service.record(context, event);
  }
}
