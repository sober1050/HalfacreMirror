import assert from 'node:assert/strict';
import { test } from 'node:test';
import { read, utils, write, type WorkSheet } from 'xlsx';
import { MAX_STUDENT_IMPORT_ROWS } from '@halfacre/contracts';
import {
  MAX_WORKBOOK_BYTES,
  previewNames,
  rosterFilename,
} from '../src/pages/classes/transfer/import-preview.ts';
import {
  readStudentWorkbook,
  writeStudentWorkbook,
} from '../src/pages/classes/transfer/workbook.ts';

function excel(
  rows: unknown[][],
  type: 'xlsx' | 'biff8' = 'xlsx',
  edit?: (sheet: WorkSheet) => void,
): ArrayBuffer {
  const sheet = utils.aoa_to_sheet(rows);
  edit?.(sheet);
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, sheet, '一班');
  return write(workbook, { type: 'array', bookType: type });
}

test('newline imports trim names, ignore blank lines and retain namesakes in source order', () => {
  const result = previewNames('\ufeff 张三 \r\n\r\n李四\r王五\n张三\n  ');
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.students,
    ['张三', '李四', '王五', '张三'].map((name) => ({ name, studentNumber: '', notes: '' })),
  );
  assert.equal(previewNames('\n\n').errors[0]!.code, 'IMPORT_EMPTY');
  assert.equal(previewNames(`张三\n\n${'长'.repeat(61)}`).errors[0]!.params?.row, 3);
  assert.equal(previewNames('姓名\0').errors[0]!.issues?.[0]?.code, 'INVALID_CHARACTERS');
  assert.equal(
    previewNames(
      Array(MAX_STUDENT_IMPORT_ROWS + 1)
        .fill('张三')
        .join('\n'),
    ).errors[0]!.code,
    'IMPORT_TOO_MANY_ROWS',
  );
});

for (const type of ['xlsx', 'biff8'] as const) {
  test(`${type} accepts reordered columns and preserves formatted student numbers`, () => {
    const data = excel(
      [
        ['姓名', '备注', '学号', '年级'],
        ['张三', '阅读\n小组', '0001', '三年级'],
        [],
        ['李四', '', 2],
      ],
      type,
      (sheet) => {
        sheet.C4.z = '0000';
      },
    );
    const preview = readStudentWorkbook(data);
    assert.deepEqual(preview.errors, []);
    assert.deepEqual(preview.ignoredColumns, ['年级']);
    assert.deepEqual(preview.students, [
      { name: '张三', studentNumber: '0001', notes: '阅读\n小组' },
      { name: '李四', studentNumber: '0002', notes: '' },
    ]);
  });
}

test('only the name column is required; invalid rows are reported with actual Excel line numbers', () => {
  assert.deepEqual(readStudentWorkbook(excel([['姓名'], ['张三']])).students, [
    { name: '张三', studentNumber: '', notes: '' },
  ]);
  const result = readStudentWorkbook(
    excel([
      ['学号', '姓名', '备注'],
      ['01', '张三'],
      [],
      ['02', '   '],
      ['', '李四', '字'.repeat(501)],
    ]),
  );
  assert.equal(result.errors.length, 2);
  assert.equal(result.errors[0]!.params?.row, 4);
  assert.deepEqual(result.errors[0]!.issues?.[0]?.path, ['name']);
  assert.equal(result.errors[1]!.params?.row, 5);
  assert.deepEqual(result.errors[1]!.issues?.[0]?.path, ['notes']);
});

test('missing/duplicate headers and formulas fail instead of silently losing or computing data', () => {
  assert.throws(() => readStudentWorkbook(excel([['名字'], ['张三']])), /WORKBOOK_NAME_REQUIRED/);
  assert.throws(
    () =>
      readStudentWorkbook(
        excel([
          ['姓名', '姓名'],
          ['张三', '李四'],
        ]),
      ),
    /WORKBOOK_DUPLICATE_HEADER/,
  );
  assert.throws(
    () =>
      readStudentWorkbook(
        excel([['姓名'], ['张三']], 'xlsx', (sheet) => {
          sheet.A2 = { t: 's', v: '张三', f: '"张三"' };
        }),
      ),
    /WORKBOOK_FORMULA/,
  );
  assert.throws(
    () =>
      readStudentWorkbook(
        excel([['姓名'], ['张三']], 'xlsx', (sheet) => {
          sheet.A2 = { t: 'e', v: 7 };
        }),
      ),
    /WORKBOOK_CELL_ERROR/,
  );
});

test('workbook limits and invalid files fail without silently truncating the roster', () => {
  const students = Array.from({ length: 1000 }, (_, index) => ({
    name: `学生${index}`,
    studentNumber: String(index),
    notes: '',
  }));
  assert.deepEqual(readStudentWorkbook(writeStudentWorkbook(students)).students, students);
  const preview = previewNames(students.map((student) => student.name).join('\n'));
  assert.equal(preview.students.length, 1000);
  assert.deepEqual(preview.errors, []);
  assert.throws(
    () =>
      readStudentWorkbook(excel([['姓名'], ...Array(MAX_STUDENT_IMPORT_ROWS + 1).fill(['张三'])])),
    /IMPORT_TOO_MANY_ROWS/,
  );
  assert.throws(
    () => readStudentWorkbook(new TextEncoder().encode('姓名\n张三').buffer),
    /WORKBOOK_INVALID_FILE/,
  );
  assert.throws(
    () => readStudentWorkbook(new Uint8Array([0x50, 0x4b, 3, 4]).buffer),
    /WORKBOOK_READ_FAILED/,
  );
  assert.throws(
    () => readStudentWorkbook(new ArrayBuffer(MAX_WORKBOOK_BYTES + 1)),
    /WORKBOOK_TOO_LARGE/,
  );
  assert.throws(
    () => readStudentWorkbook(excel([['姓名', ...Array(50).fill('其他')], ['张三']])),
    /WORKBOOK_TOO_MANY_COLUMNS/,
  );
});

test('exported XLSX round-trips text, empty fields and formula-like literals without executable formulas', () => {
  const students = [
    { name: '张三', studentNumber: '0000123', notes: '=HYPERLINK("https://example.invalid")' },
    { name: '李四', studentNumber: '', notes: '第一行\n第二行' },
    { name: '=文字姓名', studentNumber: '12345678901234567890', notes: '+123' },
  ];
  const data = writeStudentWorkbook(students);
  assert.deepEqual(readStudentWorkbook(data).students, students);
  const sheet = read(data).Sheets['学生名册']!;
  for (const address of ['A2', 'C2', 'A4', 'B4']) {
    assert.equal(sheet[address].t, 's');
    assert.equal(sheet[address].f, undefined);
  }
  const template = read(writeStudentWorkbook([])).Sheets['学生名册']!;
  assert.deepEqual(utils.sheet_to_json(template, { header: 1 }), [['学号', '姓名', '备注']]);
  assert.equal(rosterFilename('三/一班', '学生名册', '班级'), '三_一班学生名册.xlsx');
});
