import { z } from 'zod';
import {
  entityIdSchema,
  listSearchSchema,
  pageResultSchema,
  paginationQueryShape,
  sortQuerySchema,
  textSchema,
  utcInstantSchema,
} from './common.js';

export const startAttendanceSchema = z.strictObject({
  classId: entityIdSchema,
  requestId: z.uuid(),
});
export const listAttendanceQuerySchema = z.strictObject({
  classId: entityIdSchema.optional(),
  status: z.enum(['in_progress', 'completed']).optional(),
});
export const listAttendancePageQuerySchema = listAttendanceQuerySchema.extend({
  ...paginationQueryShape,
  search: listSearchSchema,
  sort: sortQuerySchema(['className', 'startedAt', 'status']),
});
export const updateAttendanceEntrySchema = z
  .strictObject({
    status: z.enum(['present', 'absent']).optional(),
    absenceReason: textSchema.pipe(z.string().max(500)).optional(),
  })
  .refine((value) => value.status !== undefined || value.absenceReason !== undefined, {
    params: { rule: 'EMPTY_UPDATE' },
  });
export const attendanceStatusSchema = z.enum(['pending', 'present', 'absent']);
export const listAttendanceEntriesQuerySchema = z.strictObject({
  ...paginationQueryShape,
  search: listSearchSchema,
  status: attendanceStatusSchema.optional(),
  sort: sortQuerySchema(['studentNumber', 'name', 'status', 'absenceReason']),
});
export const attendanceEntrySchema = z.object({
  id: entityIdSchema,
  studentId: entityIdSchema.nullable(),
  studentNumber: z.string(),
  name: z.string(),
  status: attendanceStatusSchema,
  absenceReason: z.string(),
});
export const attendanceRecordSchema = z.object({
  id: entityIdSchema,
  classId: entityIdSchema.nullable(),
  className: z.string(),
  startedAt: utcInstantSchema,
  completedAt: utcInstantSchema.nullable(),
  totalCount: z.number().int().nonnegative(),
  presentCount: z.number().int().nonnegative(),
  absentCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
});
export const attendanceDetailSchema = attendanceRecordSchema.extend({
  entries: z.array(attendanceEntrySchema),
});
export const attendancePageSchema = pageResultSchema(attendanceRecordSchema);
export const attendanceEntriesPageSchema = pageResultSchema(attendanceEntrySchema);
export type StartAttendanceInput = z.infer<typeof startAttendanceSchema>;
export type ListAttendanceQuery = z.infer<typeof listAttendanceQuerySchema>;
export type ListAttendancePageQuery = z.infer<typeof listAttendancePageQuerySchema>;
export type ListAttendanceEntriesQuery = z.infer<typeof listAttendanceEntriesQuerySchema>;
export type UpdateAttendanceEntryInput = z.infer<typeof updateAttendanceEntrySchema>;
export type AttendanceStatus = z.infer<typeof attendanceStatusSchema>;
export type AttendanceEntry = z.infer<typeof attendanceEntrySchema>;
export type AttendanceRecord = z.infer<typeof attendanceRecordSchema>;
export type AttendanceDetail = z.infer<typeof attendanceDetailSchema>;
