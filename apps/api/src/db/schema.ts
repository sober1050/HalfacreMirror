import { sql } from 'drizzle-orm';
import type { AttendanceStatus, MenuId } from '@halfacre/contracts';
import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  primaryKey,
  boolean,
  index,
  check,
  integer,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    username: varchar('username', { length: 40 }).notNull().unique(),
    displayName: varchar('display_name', { length: 60 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    status: varchar('status', { length: 8 })
      .$type<'active' | 'disabled'>()
      .notNull()
      .default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('accounts_username_check', sql`${table.username} = lower(${table.username})`),
    check('accounts_status_check', sql`${table.status} IN ('active', 'disabled')`),
  ],
);
export const roles = pgTable('roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 40 }).notNull(),
  description: varchar('description', { length: 200 }).notNull().default(''),
  builtIn: boolean('built_in').notNull().default(false),
});
export const accountRoles = pgTable(
  'account_roles',
  {
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.roleId] }),
    index('account_roles_role_idx').on(table.roleId),
  ],
);
export const roleMenus = pgTable(
  'role_menus',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    menuId: varchar('menu_id', { length: 40 }).$type<MenuId>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.menuId] }),
    check(
      'role_menus_menu_id_check',
      sql`${table.menuId} IN ('workspace', 'classes', 'attendance', 'random-roll-call', 'accounts', 'roles', 'authorization')`,
    ),
  ],
);
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sessions_account_idx').on(table.accountId),
    index('sessions_expiration_idx').on(table.expiresAt),
  ],
);

export const classes = pgTable(
  'classes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 60 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('classes_owner_idx').on(table.ownerId),
    check('classes_name_check', sql`length(trim(${table.name})) > 0`),
  ],
);

// Students inherit account ownership exclusively through their class.
export const students = pgTable(
  'students',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sortOrder: integer('sort_order').generatedAlwaysAsIdentity(),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    studentNumber: varchar('student_number', { length: 40 }).notNull().default(''),
    name: varchar('name', { length: 60 }).notNull(),
    notes: varchar('notes', { length: 500 }).notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('students_class_idx').on(table.classId),
    check('students_name_check', sql`length(trim(${table.name})) > 0`),
  ],
);

export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'set null' }),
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
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id').references(() => students.id, { onDelete: 'set null' }),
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
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').notNull(),
    classId: uuid('class_id').notNull(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.requestId] })],
);
