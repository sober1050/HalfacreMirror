import { z } from 'zod';
import { entityIdSchema, instantSchema, utcInstantSchema } from './common.js';

export const auditActions = [
  'account.created',
  'account.updated',
  'account.password_reset',
  'account.password_changed',
  'role.created',
  'role.updated',
  'role.deleted',
  'role.menus_changed',
] as const;
export type AuditAction = (typeof auditActions)[number];
const pageNumber = z.coerce.number().int().min(1);
export const listAuditEventsQuerySchema = z
  .strictObject({
    actorId: entityIdSchema.optional(),
    action: z.enum(auditActions).optional(),
    targetId: entityIdSchema.optional(),
    from: instantSchema.optional(),
    to: instantSchema.optional(),
    page: pageNumber.default(1),
    pageSize: pageNumber.max(100).default(20),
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
  targetType: z.enum(['account', 'role']),
  targetId: entityIdSchema,
  occurredAt: utcInstantSchema,
  traceId: z.string(),
  changes: z.record(z.string(), z.unknown()),
});
export const auditEventsResultSchema = z.object({
  items: z.array(auditEventSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().min(1).max(100),
});
export type ListAuditEventsQuery = z.infer<typeof listAuditEventsQuerySchema>;
export type AuditEvent = z.infer<typeof auditEventSchema>;
export type AuditEventsResult = z.infer<typeof auditEventsResultSchema>;
