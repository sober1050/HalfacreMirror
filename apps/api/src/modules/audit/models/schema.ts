import { pgTable, varchar, timestamp, jsonb, index } from 'drizzle-orm/pg-core';
import type { AuditAction } from '@halfacre/contracts';
import { entityId } from '../../../platform/database/columns.js';
export const auditEvents = pgTable(
  'audit_events',
  {
    id: entityId('id').primaryKey(),
    actorId: entityId('actor_id').notNull(),
    actorName: varchar('actor_name', { length: 60 }).notNull(),
    action: varchar('action', { length: 80 }).$type<AuditAction>().notNull(),
    targetType: varchar('target_type', { length: 30 })
      .$type<'account' | 'role' | 'resource'>()
      .notNull(),
    targetId: entityId('target_id').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    traceId: varchar('trace_id', { length: 100 }).notNull(),
    changes: jsonb('changes').$type<Record<string, unknown>>().notNull(),
  },
  (table) => [
    index('audit_events_time_idx').on(table.occurredAt, table.id),
    index('audit_events_actor_idx').on(table.actorId, table.occurredAt),
    index('audit_events_target_idx').on(table.targetId, table.occurredAt),
  ],
);
