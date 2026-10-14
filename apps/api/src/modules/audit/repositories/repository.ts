import { and, count, desc, eq, gte, lt } from 'drizzle-orm';
import type { ListAuditEventsQuery, AuditEventsResult } from '@halfacre/contracts';
import type { Connection } from '../../../platform/database/client.js';
import { auditEvents } from '../models/schema.js';
export async function insertEvent(connection: Connection, event: typeof auditEvents.$inferInsert) {
  await connection.insert(auditEvents).values(event);
}
export async function listEvents(
  connection: Connection,
  query: ListAuditEventsQuery,
): Promise<AuditEventsResult> {
  const where = and(
    query.actorId ? eq(auditEvents.actorId, query.actorId) : undefined,
    query.action ? eq(auditEvents.action, query.action) : undefined,
    query.targetId ? eq(auditEvents.targetId, query.targetId) : undefined,
    query.from ? gte(auditEvents.occurredAt, new Date(query.from)) : undefined,
    query.to ? lt(auditEvents.occurredAt, new Date(query.to)) : undefined,
  );
  const [total] = await connection.select({ count: count() }).from(auditEvents).where(where);
  const rows = await connection
    .select()
    .from(auditEvents)
    .where(where)
    .orderBy(desc(auditEvents.occurredAt), desc(auditEvents.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return {
    items: rows.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() })),
    total: total?.count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  };
}
