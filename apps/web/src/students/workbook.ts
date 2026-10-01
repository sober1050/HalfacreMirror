import { read, utils, write, type CellObject } from 'xlsx';
import { MAX_STUDENT_IMPORT_ROWS, type StudentInput } from '@halfacre/contracts';
import {
  MAX_WORKBOOK_BYTES,
  previewRows,
  type ImportPreview,
  type ImportRow,
} from './import-preview.ts';

const headers = ['学号', '姓名', '备注'] as const;

function cellText(cell: CellObject | undefined, row: number, column: string): string {
  if (!cell) return '';
  if (cell.f !== undefined || cell.F !== undefined)
    throw new Error(`第 ${row} 行「${column}」包含公式，请在 Excel 中粘贴为值后重试。`);
  if (cell.t === 'e') throw new Error(`第 ${row} 行「${column}」包含 Excel 错误值。`);
  return utils.format_cell(cell).trim();
}

export function readStudentWorkbook(data: ArrayBuffer): ImportPreview {
  if (data.byteLength > MAX_WORKBOOK_BYTES) throw new Error('Excel 文件不能超过 5 MB。');
  const signature = new Uint8Array(data, 0, Math.min(8, data.byteLength));
  const zip = [0x50, 0x4b, 0x03, 0x04];
  const compound = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (![zip, compound].some((magic) => magic.every((byte, index) => signature[index] === byte)))
    throw new Error('文件不是有效的 Excel 工作簿，请上传 .xlsx 或 .xls 文件。');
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
    throw new Error('无法读取 Excel，请检查文件是否损坏或设置了密码。');
  }
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet?.['!ref']) throw new Error('第一个工作表为空，请填写学生名单。');
  const range = utils.decode_range(sheet['!fullref'] ?? sheet['!ref']);
  if (range.e.r > MAX_STUDENT_IMPORT_ROWS)
    throw new Error(
      `Excel 最多支持 ${MAX_STUDENT_IMPORT_ROWS} 行学生数据，请移除多余行或分批导入。`,
    );
  if (range.e.c >= 50) throw new Error('Excel 列数过多，请使用模板中的学号、姓名、备注列。');
  const columns = new Map<string, number>();
  const ignoredColumns: string[] = [];
  for (let column = 0; column <= range.e.c; column++) {
    const label = cellText(sheet[utils.encode_cell({ r: 0, c: column })], 1, '表头');
    if (headers.some((header) => header === label)) {
      if (columns.has(label)) throw new Error(`表头「${label}」重复，请保留一列。`);
      columns.set(label, column);
    } else if (label) ignoredColumns.push(label);
  }
  if (!columns.has('姓名')) throw new Error('Excel 第一行必须包含「姓名」表头，可下载模板后填写。');
  const rows: ImportRow[] = [];
  for (let row = 1; row <= range.e.r; row++) {
    const values = headers.map((header) => {
      const column = columns.get(header);
      return column === undefined
        ? ''
        : cellText(sheet[utils.encode_cell({ r: row, c: column })], row + 1, header);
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

export function writeStudentWorkbook(students: StudentInput[]): ArrayBuffer {
  const sheet = utils.aoa_to_sheet([
    [...headers],
    ...students.map((student) => [student.studentNumber, student.name, student.notes]),
  ]);
  // All roster fields are text: preserve leading zeroes and never emit user input as formulas.
  for (const [address, cell] of Object.entries(sheet)) {
    if (!address.startsWith('!')) (cell as CellObject).z = '@';
  }
  sheet['!cols'] = [{ wch: 18 }, { wch: 18 }, { wch: 60 }];
  sheet['!autofilter'] = { ref: sheet['!ref']! };
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, sheet, '学生名册');
  return write(workbook, { type: 'array', bookType: 'xlsx', compression: true });
}
