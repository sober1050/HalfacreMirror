import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type {
  AttendanceDetail,
  AttendanceEntry,
  AttendanceRecord,
  ListAttendanceQuery,
  StartAttendanceInput,
  UpdateAttendanceEntryInput,
} from '@halfacre/contracts';
import type { Connection, Transaction } from './db/client.js';
import { attendanceEntries, attendanceSessions, attendanceStartRequests } from './db/schema.js';
import { findClass, listStudents } from './classes.js';
import { ApiFailure, notFound } from './errors.js';

const ownedSession = (ownerId: string, id?: string) =>
  and(eq(attendanceSessions.ownerId, ownerId), id ? eq(attendanceSessions.id, id) : undefined);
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

export async function findAttendance(
  connection: Connection,
  ownerId: string,
  id: string,
): Promise<AttendanceDetail> {
  const [session] = await connection
    .select()
    .from(attendanceSessions)
    .where(ownedSession(ownerId, id));
  if (!session) notFound('点名记录');
  const entries: AttendanceEntry[] = await connection
    .select({
      id: attendanceEntries.id,
      studentId: attendanceEntries.studentId,
      studentNumber: attendanceEntries.studentNumber,
      name: attendanceEntries.name,
      status: attendanceEntries.status,
      absenceReason: attendanceEntries.absenceReason,
    })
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

// The caller holds the security mutation lock for this entire transaction.
export async function startAttendance(
  connection: Transaction,
  ownerId: string,
  input: StartAttendanceInput,
): Promise<AttendanceDetail> {
  const [previous] = await connection
    .select()
    .from(attendanceStartRequests)
    .where(
      and(
        eq(attendanceStartRequests.ownerId, ownerId),
        eq(attendanceStartRequests.requestId, input.requestId),
      ),
    );
  if (previous) {
    if (previous.classId !== input.classId)
      throw new ApiFailure(
        409,
        'ATTENDANCE_REQUEST_CONFLICT',
        '该点名请求已用于其他班级，请重新开始。',
      );
    return findAttendance(connection, ownerId, previous.sessionId);
  }
  const classroom = await findClass(connection, ownerId, input.classId);
  const [active] = await connection
    .select({ id: attendanceSessions.id })
    .from(attendanceSessions)
    .where(
      and(
        ownedSession(ownerId),
        eq(attendanceSessions.classId, input.classId),
        isNull(attendanceSessions.completedAt),
      ),
    );
  let sessionId = active?.id;
  if (!sessionId) {
    const roster = await listStudents(connection, ownerId, input.classId, {});
    if (!roster.length)
      throw new ApiFailure(400, 'EMPTY_CLASS', '班级暂无学生，请先添加学生再开始点名。');
    const [created] = await connection
      .insert(attendanceSessions)
      .values({
        ownerId,
        classId: classroom.id,
        className: classroom.name,
      })
      .returning({ id: attendanceSessions.id });
    sessionId = created!.id;
    await connection.insert(attendanceEntries).values(
      roster.map((student, sortOrder) => ({
        sessionId: sessionId!,
        studentId: student.id,
        studentNumber: student.studentNumber,
        name: student.name,
        sortOrder,
      })),
    );
  }
  await connection.insert(attendanceStartRequests).values({
    ownerId,
    requestId: input.requestId,
    classId: input.classId,
    sessionId,
  });
  return findAttendance(connection, ownerId, sessionId);
}

export async function updateAttendanceEntry(
  connection: Transaction,
  ownerId: string,
  sessionId: string,
  entryId: string,
  input: UpdateAttendanceEntryInput,
): Promise<AttendanceDetail> {
  const scope = and(
    eq(attendanceEntries.id, entryId),
    eq(attendanceEntries.sessionId, sessionId),
    inArray(
      attendanceEntries.sessionId,
      connection
        .select({ id: attendanceSessions.id })
        .from(attendanceSessions)
        .where(ownedSession(ownerId)),
    ),
  );
  const [entry] = await connection.select().from(attendanceEntries).where(scope);
  if (!entry) notFound('点名学生');
  const status = input.status ?? entry.status;
  if (status !== 'absent' && input.absenceReason)
    throw new ApiFailure(400, 'INVALID_ABSENCE_REASON', '只有缺勤学生可以填写缺勤原因。');
  const absenceReason = status === 'absent' ? (input.absenceReason ?? entry.absenceReason) : '';
  await connection.update(attendanceEntries).set({ status, absenceReason }).where(scope);
  return findAttendance(connection, ownerId, sessionId);
}

export async function completeAttendance(
  connection: Transaction,
  ownerId: string,
  id: string,
): Promise<AttendanceDetail> {
  const record = await findAttendance(connection, ownerId, id);
  if (record.pendingCount)
    throw new ApiFailure(409, 'ATTENDANCE_INCOMPLETE', '还有学生未点名，请全部记录后再完成。');
  if (!record.completedAt)
    await connection
      .update(attendanceSessions)
      .set({ completedAt: sql`clock_timestamp()` })
      .where(ownedSession(ownerId, id));
  return findAttendance(connection, ownerId, id);
}
