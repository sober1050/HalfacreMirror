import { MAX_STUDENT_IMPORT_ROWS, studentSchema, type StudentInput } from '@halfacre/contracts';

export const MAX_WORKBOOK_BYTES = 5 * 1024 * 1024;

export interface ImportRow extends StudentInput {
  rowNumber: number;
}

export interface ImportPreview {
  students: StudentInput[];
  errors: string[];
  ignoredColumns: string[];
  sheetName?: string;
}

export function previewRows(rows: ImportRow[]): ImportPreview {
  const preview: ImportPreview = { students: [], errors: [], ignoredColumns: [] };
  if (!rows.length) preview.errors.push('没有可导入的学生，请填写姓名。');
  if (rows.length > MAX_STUDENT_IMPORT_ROWS) {
    preview.errors.push(`每次最多导入 ${MAX_STUDENT_IMPORT_ROWS} 名学生，请分批导入。`);
    return preview;
  }
  for (const { rowNumber, ...values } of rows) {
    const parsed = studentSchema.safeParse(values);
    if (parsed.success) preview.students.push(parsed.data);
    else
      preview.errors.push(
        `第 ${rowNumber} 行：${parsed.error.issues[0]?.message ?? '学生信息不正确'}`,
      );
  }
  return preview;
}

export function previewNames(text: string): ImportPreview {
  const rows = text
    .split(/\r\n|\n|\r/)
    .map((name, index) => ({
      rowNumber: index + 1,
      name: name.trim(),
      studentNumber: '',
      notes: '',
    }))
    .filter((row) => row.name);
  return previewRows(rows);
}

export function rosterFilename(className: string): string {
  const safeName = className.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  return `${safeName || '班级'}学生名册.xlsx`;
}
