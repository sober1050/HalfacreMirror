import type { AuditCapability as Contract, AuditInput } from '../public.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { Runtime } from '../../../platform/database/runtime.js';
import { insertEvent } from '../repositories/repository.js';
export class AuditCapability implements Contract {
  constructor(private readonly runtime: Runtime) {}
  async record(context: OperationContext, event: AuditInput) {
    await insertEvent(this.runtime.transactions.connection(context), {
      ...event,
      id: await this.runtime.ids.next(),
      occurredAt: this.runtime.clock.now(),
    });
  }
}
