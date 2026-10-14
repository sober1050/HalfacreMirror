import { entityId } from '../../../platform/database/columns.js';
import { sql } from 'drizzle-orm';
import type { AttendanceStatus } from '@halfacre/contracts';
import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  index,
  check,
  integer,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: entityId('id').primaryKey(),
    ownerId: entityId('owner_id').notNull(),
    classId: entityId('class_id'),
    className: varchar('class_name', { length: 60 }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('attendance_sessions_owner_started_idx').on(table.ownerId, table.startedAt),
    uniqueIndex('attendance_sessions_active_class_idx')
      .on(table.classId)
      .where(sql`${table.completedAt} IS NULL`),
  ],
);

// Historical names and numbers remain intact when the source roster changes.
export const attendanceEntries = pgTable(
  'attendance_entries',
  {
    id: entityId('id').primaryKey(),
    sessionId: entityId('session_id').notNull(),
    studentId: entityId('student_id'),
    studentNumber: varchar('student_number', { length: 40 }).notNull(),
    name: varchar('name', { length: 60 }).notNull(),
    sortOrder: integer('sort_order').notNull(),
    status: varchar('status', { length: 7 }).$type<AttendanceStatus>().notNull().default('pending'),
    absenceReason: varchar('absence_reason', { length: 500 }).notNull().default(''),
  },
  (table) => [
    uniqueIndex('attendance_entries_session_order_idx').on(table.sessionId, table.sortOrder),
    index('attendance_entries_student_idx').on(table.studentId),
    check(
      'attendance_entries_status_check',
      sql`${table.status} IN ('pending', 'present', 'absent')`,
    ),
    check(
      'attendance_entries_reason_check',
      sql`${table.status} = 'absent' OR ${table.absenceReason} = ''`,
    ),
  ],
);

// Every retry key is retained, including keys that resume the same active session.
export const attendanceStartRequests = pgTable(
  'attendance_start_requests',
  {
    id: entityId('id').primaryKey(),
    ownerId: entityId('owner_id').notNull(),
    requestId: uuid('request_id').notNull(),
    classId: entityId('class_id').notNull(),
    sessionId: entityId('session_id').notNull(),
  },
  (table) => [uniqueIndex('attendance_start_requests_pair_idx').on(table.ownerId, table.requestId)],
);
