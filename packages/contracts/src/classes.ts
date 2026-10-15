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

export const classSchema = z.strictObject({ name: textSchema.pipe(z.string().min(1).max(60)) });
export const studentSchema = z.strictObject({
  name: textSchema.pipe(z.string().min(1).max(60)),
  studentNumber: textSchema.pipe(z.string().max(40)).default(''),
  notes: textSchema.pipe(z.string().max(500)).default(''),
});
export const MAX_STUDENT_IMPORT_ROWS = 1000;
export const importStudentsSchema = z.strictObject({
  students: z.array(studentSchema).min(1).max(MAX_STUDENT_IMPORT_ROWS),
});
export const listClassesQuerySchema = z.strictObject({ search: listSearchSchema });
export const listStudentsQuerySchema = z.strictObject({ search: listSearchSchema });
export const listStudentsPageQuerySchema = listStudentsQuerySchema.extend({
  ...paginationQueryShape,
  sort: sortQuerySchema(['studentNumber', 'name', 'notes']),
});
export const importStudentsResultSchema = z.object({
  importedCount: z.number().int().nonnegative(),
});
export const classroomSchema = z.object({
  id: entityIdSchema,
  name: z.string(),
  studentCount: z.number().int().nonnegative(),
  createdAt: utcInstantSchema,
});
export const studentResponseSchema = z.object({
  id: entityIdSchema,
  classId: entityIdSchema,
  studentNumber: z.string(),
  name: z.string(),
  notes: z.string(),
  createdAt: utcInstantSchema,
});
export const randomRollCallStudentSchema = studentResponseSchema.pick({
  id: true,
  name: true,
  studentNumber: true,
});
export const studentsPageSchema = pageResultSchema(studentResponseSchema);
export type ClassInput = z.infer<typeof classSchema>;
export type StudentInput = z.infer<typeof studentSchema>;
export type ImportStudentsInput = z.infer<typeof importStudentsSchema>;
export type ImportStudentsResult = z.infer<typeof importStudentsResultSchema>;
export type ListClassesQuery = z.infer<typeof listClassesQuerySchema>;
export type ListStudentsQuery = z.infer<typeof listStudentsQuerySchema>;
export type ListStudentsPageQuery = z.infer<typeof listStudentsPageQuerySchema>;
export type Classroom = z.infer<typeof classroomSchema>;
export type Student = z.infer<typeof studentResponseSchema>;
export type RandomRollCallStudent = z.infer<typeof randomRollCallStudentSchema>;
