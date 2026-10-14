import {
  auditEventsResultSchema,
  type ListAuditEventsQuery,
  type AuditEventsResult,
} from '@halfacre/contracts';
import { request } from './client';
import { ApplicationError } from '../common/errors';
export async function listAuditEvents(
  query: ListAuditEventsQuery,
  signal: AbortSignal,
): Promise<AuditEventsResult> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined) params.set(key, String(value));
  const data = await request<unknown>(`/audit/events?${params}`, { signal });
  const parsed = auditEventsResultSchema.safeParse(data);
  if (!parsed.success) throw new ApplicationError({ code: 'INVALID_RESPONSE' });
  return parsed.data;
}
