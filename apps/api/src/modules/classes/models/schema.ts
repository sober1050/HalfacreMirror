import { entityId } from '../../../platform/database/columns.js';
import { sql } from 'drizzle-orm';
import { pgTable, varchar, timestamp, index, check, integer } from 'drizzle-orm/pg-core';

export const classes = pgTable(
  'classes',
  {
    id: entityId('id').primaryKey(),
    ownerId: entityId('owner_id').notNull(),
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
    id: entityId('id').primaryKey(),
    sortOrder: integer('sort_order').generatedAlwaysAsIdentity(),
    classId: entityId('class_id').notNull(),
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
