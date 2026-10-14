import { MAX_STUDENT_IMPORT_ROWS, studentSchema, type StudentInput } from '@halfacre/contracts';
import { validationError, type AppError } from '../../../common/errors.ts';
export const MAX_WORKBOOK_BYTES = 5 * 1024 * 1024;
export interface ImportRow extends StudentInput {
  rowNumber: number;
}
export interface ImportPreview {
  students: StudentInput[];
  errors: AppError[];
  ignoredColumns: string[];
  sheetName?: string;
}
export function previewRows(rows: ImportRow[]): ImportPreview {
  const preview: ImportPreview = { students: [], errors: [], ignoredColumns: [] };
  if (!rows.length) preview.errors.push({ code: 'IMPORT_EMPTY' });
  if (rows.length > MAX_STUDENT_IMPORT_ROWS) {
    preview.errors.push({ code: 'IMPORT_TOO_MANY_ROWS', params: { max: MAX_STUDENT_IMPORT_ROWS } });
    return preview;
  }
  for (const { rowNumber, ...values } of rows) {
    const parsed = studentSchema.safeParse(values);
    if (parsed.success) preview.students.push(parsed.data);
    else preview.errors.push({ ...validationError(parsed.error), params: { row: rowNumber } });
  }
  return preview;
}
export function previewNames(text: string): ImportPreview {
  return previewRows(
    text
      .split(/\r\n|\n|\r/)
      .map((name, index) => ({
        rowNumber: index + 1,
        name: name.trim(),
        studentNumber: '',
        notes: '',
      }))
      .filter((row) => row.name),
  );
}
export function rosterFilename(
  className: string,
  suffix = 'student roster',
  fallback = 'Class',
): string {
  const safeName = className.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  return `${safeName || fallback}${suffix}.xlsx`;
}
