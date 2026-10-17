import type { ListAuditEventsQuery } from '@halfacre/contracts';
import type { OperationContext } from '../../../platform/database/context.js';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { AuditInput } from '../public.js';
import { insertEvent, listEvents } from '../repositories/repository.js';

export class AuditService {
  constructor(private readonly runtime: Runtime) {}
  listEvents(query: ListAuditEventsQuery) {
    return listEvents(this.runtime.transactions.connection(), query);
  }
  async record(context: OperationContext, event: AuditInput) {
    await insertEvent(this.runtime.transactions.connection(context), {
      ...event,
      id: await this.runtime.ids.next(),
      occurredAt: this.runtime.clock.now(),
    });
  }
}
