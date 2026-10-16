import { z } from 'zod';
import {
  entityIdSchema,
  instantSchema,
  pageResultSchema,
  paginationQueryShape,
  sortQuerySchema,
  utcInstantSchema,
} from './common.js';

export const auditActions = [
  'account.created',
  'account.updated',
  'account.password_reset',
  'account.password_changed',
  'account.sessions_revocation_requested',
  'role.created',
  'role.updated',
  'role.deleted',
  'role.resources_changed',
  'resource.created',
  'resource.updated',
  'resource.deleted',
] as const;
export type AuditAction = (typeof auditActions)[number];
export const auditSortFields = ['occurredAt', 'actor', 'action', 'target'] as const;
export const listAuditEventsQuerySchema = z
  .strictObject({
    ...paginationQueryShape,
    actorId: entityIdSchema.optional(),
    action: z.enum(auditActions).optional(),
    targetId: entityIdSchema.optional(),
    from: instantSchema.optional(),
    to: instantSchema.optional(),
    pageSize: paginationQueryShape.pageSize.default(20),
    sort: sortQuerySchema(auditSortFields),
  })
  .refine((value) => !value.from || !value.to || Date.parse(value.from) < Date.parse(value.to), {
    path: ['to'],
    params: { rule: 'INVALID_TIME_RANGE' },
  });
export const auditEventSchema = z.object({
  id: entityIdSchema,
  actorId: entityIdSchema,
  actorName: z.string(),
  action: z.enum(auditActions),
  targetType: z.enum(['account', 'role', 'resource']),
  targetId: entityIdSchema,
  occurredAt: utcInstantSchema,
  traceId: z.string(),
  changes: z.record(z.string(), z.unknown()),
});
export const auditEventsResultSchema = pageResultSchema(auditEventSchema);
export type ListAuditEventsQuery = z.infer<typeof listAuditEventsQuerySchema>;
export type AuditEvent = z.infer<typeof auditEventSchema>;
export type AuditEventsResult = z.infer<typeof auditEventsResultSchema>;
