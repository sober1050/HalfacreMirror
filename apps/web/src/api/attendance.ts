import type {
  AttendanceDetail,
  StartAttendanceInput,
  UpdateAttendanceEntryInput,
} from '@halfacre/contracts';
import { request } from './client';
import { withQuery } from './paths';
export const attendancePath = (query?: URLSearchParams) => withQuery('/attendance', query);
export const attendancePagePath = '/attendance/page';
export const attendanceEntriesPagePath = (id: string) =>
  `/attendance/${encodeURIComponent(id)}/entries/page`;
export const attendanceClassesPath = '/attendance/classes';
export const attendanceApi = {
  start: (body: StartAttendanceInput) =>
    request<AttendanceDetail>('/attendance', { method: 'POST', body }),
  detail: (id: string, signal: AbortSignal) =>
    request<AttendanceDetail>(`/attendance/${encodeURIComponent(id)}`, { signal }),
  updateEntry: (id: string, entryId: string, body: UpdateAttendanceEntryInput) =>
    request<AttendanceDetail>(
      `/attendance/${encodeURIComponent(id)}/entries/${encodeURIComponent(entryId)}`,
      { method: 'PATCH', body },
    ),
  complete: (id: string) =>
    request<AttendanceDetail>(`/attendance/${encodeURIComponent(id)}/complete`, { method: 'POST' }),
};
