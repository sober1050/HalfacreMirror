import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  parseSort,
  type AttendanceDetail,
  type AttendanceEntry,
  type AttendanceRecord,
  type ListAttendanceQuery,
  type ListAttendancePageQuery,
  type ListAttendanceEntriesQuery,
  type PageResult,
} from '@halfacre/contracts';
import type { Connection } from '../../../platform/database/client.js';
import { insertInBatches } from '../../../platform/database/batch-insert.js';
import {
  attendanceEntries,
  attendanceSessions,
  attendanceStartRequests,
} from '../models/schema.js';
import { notFound } from '../../../platform/http/errors.js';

const ownedSession = (ownerId: string, id?: string) =>
  and(eq(attendanceSessions.ownerId, ownerId), id ? eq(attendanceSessions.id, id) : undefined);
const literalPattern = (value: string) => `%${value.replace(/[!%_]/g, '!$&')}%`;
const entryFields = {
  id: attendanceEntries.id,
  studentId: attendanceEntries.studentId,
  studentNumber: attendanceEntries.studentNumber,
  name: attendanceEntries.name,
  status: attendanceEntries.status,
  absenceReason: attendanceEntries.absenceReason,
};
const recordFields = {
  id: attendanceSessions.id,
  classId: attendanceSessions.classId,
  className: attendanceSessions.className,
  startedAt: attendanceSessions.startedAt,
  completedAt: attendanceSessions.completedAt,
  totalCount: count(attendanceEntries.id),
  presentCount:
    sql<number>`count(*) FILTER (WHERE ${attendanceEntries.status} = 'present')`.mapWith(Number),
  absentCount: sql<number>`count(*) FILTER (WHERE ${attendanceEntries.status} = 'absent')`.mapWith(
    Number,
  ),
  pendingCount:
    sql<number>`count(*) FILTER (WHERE ${attendanceEntries.status} = 'pending')`.mapWith(Number),
};
const presentRecord = (
  row: Omit<AttendanceRecord, 'startedAt' | 'completedAt'> & {
    startedAt: Date;
    completedAt: Date | null;
  },
): AttendanceRecord => ({
  ...row,
  startedAt: row.startedAt.toISOString(),
  completedAt: row.completedAt?.toISOString() ?? null,
});

export async function listAttendance(
  connection: Connection,
  ownerId: string,
  query: ListAttendanceQuery,
): Promise<AttendanceRecord[]> {
  const rows = await connection
    .select(recordFields)
    .from(attendanceSessions)
    .leftJoin(attendanceEntries, eq(attendanceEntries.sessionId, attendanceSessions.id))
    .where(
      and(
        ownedSession(ownerId),
        query.classId ? eq(attendanceSessions.classId, query.classId) : undefined,
        query.status === 'in_progress' ? isNull(attendanceSessions.completedAt) : undefined,
        query.status === 'completed' ? isNotNull(attendanceSessions.completedAt) : undefined,
      ),
    )
    .groupBy(attendanceSessions.id)
    .orderBy(desc(attendanceSessions.startedAt), desc(attendanceSessions.id));
  return rows.map(presentRecord);
}

export async function listAttendancePage(
  connection: Connection,
  ownerId: string,
  query: ListAttendancePageQuery,
): Promise<PageResult<AttendanceRecord>> {
  const where = and(
    ownedSession(ownerId),
    query.classId ? eq(attendanceSessions.classId, query.classId) : undefined,
    query.status === 'in_progress' ? isNull(attendanceSessions.completedAt) : undefined,
    query.status === 'completed' ? isNotNull(attendanceSessions.completedAt) : undefined,
    query.search
      ? sql`${attendanceSessions.className} ILIKE ${literalPattern(query.search)} ESCAPE '!'`
      : undefined,
  );
  const [rowCount] = await connection
    .select({ count: count() })
    .from(attendanceSessions)
    .where(where);
  const total = rowCount?.count ?? 0;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const sortColumns = {
    className: attendanceSessions.className,
    startedAt: attendanceSessions.startedAt,
    status: sql`${attendanceSessions.completedAt} IS NOT NULL`,
  };
  const order = parseSort(query.sort).map(({ field, direction }) => {
    const column = sortColumns[field as keyof typeof sortColumns];
    return direction === 'desc' ? desc(column) : asc(column);
  });
  const rows = await connection
    .select(recordFields)
    .from(attendanceSessions)
    .leftJoin(attendanceEntries, eq(attendanceEntries.sessionId, attendanceSessions.id))
    .where(where)
    .groupBy(attendanceSessions.id)
    .orderBy(
      ...(order.length ? order : [desc(attendanceSessions.startedAt)]),
      desc(attendanceSessions.id),
    )
    .limit(query.pageSize)
    .offset((page - 1) * query.pageSize);
  return { items: rows.map(presentRecord), total, page, pageSize: query.pageSize };
}

export async function listAttendanceEntries(
  connection: Connection,
  ownerId: string,
  id: string,
  query: ListAttendanceEntriesQuery,
): Promise<PageResult<AttendanceEntry>> {
  const [session] = await connection
    .select({ id: attendanceSessions.id })
    .from(attendanceSessions)
    .where(ownedSession(ownerId, id));
  if (!session) notFound('attendance');
  const where = and(
    entryScope(connection, ownerId, id),
    query.status ? eq(attendanceEntries.status, query.status) : undefined,
    query.search
      ? sql`concat_ws(' ', ${attendanceEntries.studentNumber}, ${attendanceEntries.name}, ${attendanceEntries.absenceReason}) ILIKE ${literalPattern(query.search)} ESCAPE '!'`
      : undefined,
  );
  const [rowCount] = await connection
    .select({ count: count() })
    .from(attendanceEntries)
    .where(where);
  const total = rowCount?.count ?? 0;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const sortColumns = {
    studentNumber: attendanceEntries.studentNumber,
    name: attendanceEntries.name,
    status: attendanceEntries.status,
    absenceReason: attendanceEntries.absenceReason,
  };
  const order = parseSort(query.sort).map(({ field, direction }) => {
    const column = sortColumns[field as keyof typeof sortColumns];
    return direction === 'desc' ? desc(column) : asc(column);
  });
  const items = await connection
    .select(entryFields)
    .from(attendanceEntries)
    .where(where)
    .orderBy(
      ...(order.length ? order : [asc(attendanceEntries.sortOrder)]),
      asc(attendanceEntries.id),
    )
    .limit(query.pageSize)
    .offset((page - 1) * query.pageSize);
  return { items, total, page, pageSize: query.pageSize };
}

export async function findAttendance(
  connection: Connection,
  ownerId: string,
  id: string,
): Promise<AttendanceDetail> {
  const [session] = await connection
    .select()
    .from(attendanceSessions)
    .where(ownedSession(ownerId, id));
  if (!session) notFound('attendance');
  const entries: AttendanceEntry[] = await connection
    .select(entryFields)
    .from(attendanceEntries)
    .where(eq(attendanceEntries.sessionId, id))
    .orderBy(asc(attendanceEntries.sortOrder));
  return {
    id: session.id,
    classId: session.classId,
    className: session.className,
    startedAt: session.startedAt.toISOString(),
    completedAt: session.completedAt?.toISOString() ?? null,
    totalCount: entries.length,
    presentCount: entries.filter((entry) => entry.status === 'present').length,
    absentCount: entries.filter((entry) => entry.status === 'absent').length,
    pendingCount: entries.filter((entry) => entry.status === 'pending').length,
    entries,
  };
}

export async function findStartRequest(connection: Connection, ownerId: string, requestId: string) {
  return (
    await connection
      .select()
      .from(attendanceStartRequests)
      .where(
        and(
          eq(attendanceStartRequests.ownerId, ownerId),
          eq(attendanceStartRequests.requestId, requestId),
        ),
      )
  )[0];
}
export async function findActiveSession(connection: Connection, ownerId: string, classId: string) {
  return (
    await connection
      .select({ id: attendanceSessions.id })
      .from(attendanceSessions)
      .where(
        and(
          ownedSession(ownerId),
          eq(attendanceSessions.classId, classId),
          isNull(attendanceSessions.completedAt),
        ),
      )
  )[0];
}
export async function insertSnapshot(
  connection: Connection,
  session: typeof attendanceSessions.$inferInsert,
  entries: (typeof attendanceEntries.$inferInsert)[],
) {
  await connection.insert(attendanceSessions).values(session);
  await insertInBatches(connection, attendanceEntries, entries, 500);
}
export async function saveStartRequest(
  connection: Connection,
  request: typeof attendanceStartRequests.$inferInsert,
) {
  await connection.insert(attendanceStartRequests).values(request);
}
function entryScope(connection: Connection, ownerId: string, sessionId: string, entryId?: string) {
  return and(
    entryId ? eq(attendanceEntries.id, entryId) : undefined,
    eq(attendanceEntries.sessionId, sessionId),
    inArray(
      attendanceEntries.sessionId,
      connection
        .select({ id: attendanceSessions.id })
        .from(attendanceSessions)
        .where(ownedSession(ownerId)),
    ),
  );
}
export async function findOwnedEntry(
  connection: Connection,
  ownerId: string,
  sessionId: string,
  entryId: string,
) {
  const [entry] = await connection
    .select()
    .from(attendanceEntries)
    .where(entryScope(connection, ownerId, sessionId, entryId));
  return entry ?? notFound('attendanceEntry');
}
export async function updateEntry(
  connection: Connection,
  ownerId: string,
  sessionId: string,
  entryId: string,
  input: Pick<typeof attendanceEntries.$inferInsert, 'status' | 'absenceReason'>,
) {
  await connection
    .update(attendanceEntries)
    .set(input)
    .where(entryScope(connection, ownerId, sessionId, entryId));
}
export async function markComplete(
  connection: Connection,
  ownerId: string,
  id: string,
  completedAt: Date,
) {
  await connection.update(attendanceSessions).set({ completedAt }).where(ownedSession(ownerId, id));
}

export async function detachClass(connection: Connection, ownerId: string, classId: string) {
  await connection
    .update(attendanceEntries)
    .set({ studentId: null })
    .where(
      inArray(
        attendanceEntries.sessionId,
        connection
          .select({ id: attendanceSessions.id })
          .from(attendanceSessions)
          .where(and(ownedSession(ownerId), eq(attendanceSessions.classId, classId))),
      ),
    );
  await connection
    .update(attendanceSessions)
    .set({ classId: null })
    .where(and(ownedSession(ownerId), eq(attendanceSessions.classId, classId)));
}
export async function detachStudent(connection: Connection, ownerId: string, studentId: string) {
  await connection
    .update(attendanceEntries)
    .set({ studentId: null })
    .where(
      and(
        eq(attendanceEntries.studentId, studentId),
        inArray(
          attendanceEntries.sessionId,
          connection
            .select({ id: attendanceSessions.id })
            .from(attendanceSessions)
            .where(ownedSession(ownerId)),
        ),
      ),
    );
}
