import { and, asc, count, desc, eq, gte, lt } from 'drizzle-orm';
import { parseSort, type ListAuditEventsQuery, type AuditEventsResult } from '@halfacre/contracts';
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
  const totalCount = total?.count ?? 0;
  const page = Math.min(query.page, Math.max(1, Math.ceil(totalCount / query.pageSize)));
  const fields = {
    occurredAt: [auditEvents.occurredAt],
    actor: [auditEvents.actorName],
    action: [auditEvents.action],
    target: [auditEvents.targetType, auditEvents.targetId],
  };
  const sorts = parseSort(query.sort);
  const order = sorts.flatMap(({ field, direction }) =>
    fields[field as keyof typeof fields].map((column) =>
      direction === 'asc' ? asc(column) : desc(column),
    ),
  );
  if (!order.length) order.push(desc(auditEvents.occurredAt));
  order.push(desc(auditEvents.id));
  const rows = await connection
    .select()
    .from(auditEvents)
    .where(where)
    .orderBy(...order)
    .limit(query.pageSize)
    .offset((page - 1) * query.pageSize);
  return {
    items: rows.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() })),
    total: totalCount,
    page,
    pageSize: query.pageSize,
  };
}
