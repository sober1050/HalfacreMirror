import type { AuditAction } from '@halfacre/contracts';
import type { OperationContext } from '../../platform/database/context.js';
export interface AuditInput {
  actorId: string;
  actorName: string;
  action: AuditAction;
  targetType: 'account' | 'role' | 'resource';
  targetId: string;
  traceId: string;
  changes: Record<string, unknown>;
}
export interface AuditCapability {
  record(context: OperationContext, event: AuditInput): Promise<void>;
}
