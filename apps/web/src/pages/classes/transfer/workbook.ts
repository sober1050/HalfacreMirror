import { read, utils, write, type CellObject } from 'xlsx';
import { MAX_STUDENT_IMPORT_ROWS, type StudentInput } from '@halfacre/contracts';
import { ApplicationError } from '../../../common/errors.ts';
import {
  MAX_WORKBOOK_BYTES,
  previewRows,
  type ImportPreview,
  type ImportRow,
} from './import-preview.ts';
export type WorkbookLocale = 'zh-CN' | 'en-US' | 'ja-JP';
const formats = {
  'zh-CN': { headers: ['学号', '姓名', '备注'], sheet: '学生名册' },
  'en-US': { headers: ['Student number', 'Name', 'Notes'], sheet: 'Student roster' },
  'ja-JP': { headers: ['学籍番号', '氏名', 'メモ'], sheet: '生徒名簿' },
} as const;
const fields = ['studentNumber', 'name', 'notes'] as const;
type Field = (typeof fields)[number];
const aliases = new Map(
  Object.values(formats).flatMap(({ headers }) =>
    headers.map((header, index) => [header, fields[index]!] as const),
  ),
);
function fail(code: string, params?: Record<string, string | number>): never {
  throw new ApplicationError({ code, params });
}
function cellText(cell: CellObject | undefined, row: number, field: string): string {
  if (!cell) return '';
  if (cell.f !== undefined || cell.F !== undefined) fail('WORKBOOK_FORMULA', { row, field });
  if (cell.t === 'e') fail('WORKBOOK_CELL_ERROR', { row, field });
  return utils.format_cell(cell).trim();
}
export function readStudentWorkbook(data: ArrayBuffer): ImportPreview {
  if (data.byteLength > MAX_WORKBOOK_BYTES) fail('WORKBOOK_TOO_LARGE');
  const signature = new Uint8Array(data, 0, Math.min(8, data.byteLength));
  if (
    ![
      [0x50, 0x4b, 0x03, 0x04],
      [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
    ].some((magic) => magic.every((byte, index) => signature[index] === byte))
  )
    fail('WORKBOOK_INVALID_FILE');
  let workbook;
  try {
    workbook = read(data, {
      type: 'array',
      sheets: 0,
      sheetRows: MAX_STUDENT_IMPORT_ROWS + 2,
      cellFormula: true,
      cellHTML: false,
      cellText: true,
    });
  } catch {
    fail('WORKBOOK_READ_FAILED');
  }
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet?.['!ref']) fail('WORKBOOK_EMPTY_SHEET');
  const range = utils.decode_range(sheet['!fullref'] ?? sheet['!ref']);
  if (range.e.r > MAX_STUDENT_IMPORT_ROWS)
    fail('IMPORT_TOO_MANY_ROWS', { max: MAX_STUDENT_IMPORT_ROWS });
  if (range.e.c >= 50) fail('WORKBOOK_TOO_MANY_COLUMNS');
  const columns = new Map<Field, number>();
  const ignoredColumns: string[] = [];
  for (let column = 0; column <= range.e.c; column++) {
    const label = cellText(sheet[utils.encode_cell({ r: 0, c: column })], 1, 'header');
    const field = aliases.get(label as Parameters<typeof aliases.get>[0]);
    if (field) {
      if (columns.has(field)) fail('WORKBOOK_DUPLICATE_HEADER', { field });
      columns.set(field, column);
    } else if (label) ignoredColumns.push(label);
  }
  if (!columns.has('name')) fail('WORKBOOK_NAME_REQUIRED');
  const rows: ImportRow[] = [];
  for (let row = 1; row <= range.e.r; row++) {
    const values = fields.map((field) => {
      const column = columns.get(field);
      return column === undefined
        ? ''
        : cellText(sheet[utils.encode_cell({ r: row, c: column })], row + 1, field);
    });
    if (values.every((value) => !value)) continue;
    rows.push({
      rowNumber: row + 1,
      studentNumber: values[0]!,
      name: values[1]!,
      notes: values[2]!,
    });
  }
  return { ...previewRows(rows), ignoredColumns, sheetName };
}
export function writeStudentWorkbook(
  students: StudentInput[],
  locale: WorkbookLocale = 'zh-CN',
): ArrayBuffer {
  const format = formats[locale];
  const sheet = utils.aoa_to_sheet([
    [...format.headers],
    ...students.map((student) => [student.studentNumber, student.name, student.notes]),
  ]);
  for (const [address, cell] of Object.entries(sheet))
    if (!address.startsWith('!')) (cell as CellObject).z = '@';
  sheet['!cols'] = [{ wch: 18 }, { wch: 18 }, { wch: 60 }];
  sheet['!autofilter'] = { ref: sheet['!ref']! };
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, sheet, format.sheet);
  return write(workbook, { type: 'array', bookType: 'xlsx', compression: true });
}
