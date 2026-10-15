import type {
  Classroom,
  ClassInput,
  Student,
  StudentInput,
  ImportStudentsResult,
  Success,
} from '@halfacre/contracts';
import { request } from './client';
import { withQuery } from './paths';
export const classesPath = (query?: URLSearchParams) => withQuery('/classes', query);
export const studentsPath = (classId: string, query?: URLSearchParams) =>
  withQuery(`/classes/${encodeURIComponent(classId)}/students`, query);
export const studentsPagePath = (classId: string) =>
  `/classes/${encodeURIComponent(classId)}/students/page`;
export const classesApi = {
  save: (id: string | null, body: ClassInput) =>
    request<Classroom>(id ? `/classes/${encodeURIComponent(id)}` : '/classes', {
      method: id ? 'PATCH' : 'POST',
      body,
    }),
  remove: (id: string) =>
    request<Success>(`/classes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  roster: (classId: string, signal: AbortSignal) =>
    request<Student[]>(studentsPath(classId), { signal }),
  saveStudent: (classId: string, id: string | null, body: StudentInput) =>
    request<Student>(
      id ? `${studentsPath(classId)}/${encodeURIComponent(id)}` : studentsPath(classId),
      { method: id ? 'PATCH' : 'POST', body },
    ),
  removeStudent: (classId: string, id: string) =>
    request<Success>(`${studentsPath(classId)}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  importStudents: (classId: string, students: StudentInput[], signal: AbortSignal) =>
    request<ImportStudentsResult>(`${studentsPath(classId)}/import`, {
      method: 'POST',
      body: { students },
      signal,
    }),
};
