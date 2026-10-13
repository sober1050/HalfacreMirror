import { useEffect, useRef, useState } from 'react';
import { App, Button, Input, Spin, Table } from 'antd';
import { Download, FileSpreadsheet, List, Upload } from 'lucide-react';
import {
  MAX_STUDENT_IMPORT_ROWS,
  type Classroom,
  type ImportStudentsResult,
} from '@halfacre/contracts';
import { errorMessage, request } from '../api';
import { AppModal, ErrorNotice } from '../components';
import { MAX_WORKBOOK_BYTES, previewNames, type ImportPreview } from '../students/import-preview';
import { downloadRoster, runWorkbookJob } from '../students/workbook-job';

export function StudentImportModal({
  classroom,
  onClose,
  onImported,
}: {
  classroom: Classroom;
  onClose: () => void;
  onImported: () => Promise<void>;
}) {
  const { message } = App.useApp();
  const [mode, setMode] = useState<'excel' | 'names'>('excel');
  const [names, setNames] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(false);
  const [templatePending, setTemplatePending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const active = useRef(true);
  const saving = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);

  function changeMode(next: 'excel' | 'names') {
    controller.current?.abort();
    setReading(false);
    setMode(next);
    setError(null);
    setPreview(next === 'names' && names.trim() ? previewNames(names) : null);
  }
  async function readFile(file?: File) {
    controller.current?.abort();
    setPreview(null);
    setError(null);
    setReading(false);
    if (!file) return;
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setError('请选择 .xlsx 或 .xls 文件。');
      return;
    }
    if (file.size > MAX_WORKBOOK_BYTES) {
      setError('Excel 文件不能超过 5 MB。');
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setReading(true);
    try {
      const data = await file.arrayBuffer();
      abort.signal.throwIfAborted();
      const result = await runWorkbookJob({ kind: 'read', data }, abort.signal);
      if (active.current && !abort.signal.aborted && result.kind === 'preview')
        setPreview(result.preview);
    } catch (cause) {
      if (active.current && !abort.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (active.current && !abort.signal.aborted) setReading(false);
    }
  }
  async function downloadTemplate() {
    const abort = new AbortController();
    controller.current = abort;
    setTemplatePending(true);
    setError(null);
    try {
      await downloadRoster([], '学生导入模板.xlsx', abort.signal);
    } catch (cause) {
      if (active.current && !abort.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (active.current) setTemplatePending(false);
    }
  }
  async function submit() {
    if (saving.current || reading || !preview || preview.errors.length || !preview.students.length)
      return;
    const abort = new AbortController();
    controller.current = abort;
    saving.current = true;
    setPending(true);
    setError(null);
    try {
      const result = await request<ImportStudentsResult>(
        `/classes/${classroom.id}/students/import`,
        {
          method: 'POST',
          body: { students: preview.students },
          signal: abort.signal,
        },
      );
      if (!active.current) return;
      void message.success(`已导入 ${result.importedCount} 名学生`);
      onClose();
      await onImported();
    } catch (cause) {
      if (active.current && !abort.signal.aborted) setError(errorMessage(cause));
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <AppModal
      open
      title="导入学生"
      onClose={onClose}
      busy={pending}
      description={`导入到「${classroom.name}」。追加新学生，同名或同学号也会保留，不覆盖已有学生。`}
    >
      <div className="student-import-methods" role="group" aria-label="导入方式">
        <Button
          type={mode === 'excel' ? 'primary' : 'default'}
          aria-pressed={mode === 'excel'}
          disabled={pending || templatePending}
          onClick={() => changeMode('excel')}
        >
          <FileSpreadsheet size={16} />
          Excel 文件
        </Button>
        <Button
          type={mode === 'names' ? 'primary' : 'default'}
          aria-pressed={mode === 'names'}
          disabled={pending || templatePending}
          onClick={() => changeMode('names')}
        >
          <List size={16} />
          姓名换行
        </Button>
      </div>
      {mode === 'excel' ? (
        <div className="student-import-file">
          <label>
            <span>Excel 文件</span>
            <input
              type="file"
              accept=".xlsx,.xls"
              disabled={pending || templatePending}
              onChange={(event) => void readFile(event.target.files?.[0])}
            />
          </label>
          <p>
            读取第一个工作表，第一行须包含「姓名」。可选列为「学号」「备注」，空行会忽略。最多{' '}
            {MAX_STUDENT_IMPORT_ROWS} 行，文件不超过 5 MB。
          </p>
          <Button
            size="small"
            type="text"
            disabled={reading || pending}
            loading={templatePending}
            onClick={() => void downloadTemplate()}
          >
            <Download size={15} />
            下载 Excel 模板
          </Button>
        </div>
      ) : (
        <div className="form-field">
          <label htmlFor="student-import-names">每行一个姓名</label>
          <Input.TextArea
            id="student-import-names"
            value={names}
            onChange={(event) => {
              const value = event.target.value;
              setNames(value);
              setError(null);
              setPreview(value.trim() ? previewNames(value) : null);
            }}
            disabled={pending}
            rows={7}
            maxLength={120_000}
            placeholder={'张三\n李四\n王五'}
            aria-describedby="student-import-names-description"
          />
          <p className="field-description" id="student-import-names-description">
            自动忽略空行和首尾空格，学号与备注留空。每次最多 {MAX_STUDENT_IMPORT_ROWS} 人。
          </p>
        </div>
      )}
      {reading && (
        <p className="student-import-loading" role="status">
          <Spin size="small" aria-hidden="true" />
          正在读取 Excel…
        </p>
      )}
      {error && <ErrorNotice message={error} />}
      {preview && (
        <div className="student-import-preview">
          {preview.errors.length > 0 ? (
            <div className="student-import-errors" role="alert">
              <strong>请修正以下内容后再导入，本次不会写入任何学生。</strong>
              <ul>
                {preview.errors.slice(0, 10).map((message, index) => (
                  <li key={index}>{message}</li>
                ))}
              </ul>
              {preview.errors.length > 10 && <p>还有 {preview.errors.length - 10} 处错误。</p>}
            </div>
          ) : (
            <p className="student-import-summary" role="status" aria-label="导入预览统计">
              预览：共 {preview.students.length} 名学生
            </p>
          )}
          {preview.ignoredColumns.length > 0 && (
            <p className="student-import-hint">未导入的列：{preview.ignoredColumns.join('、')}</p>
          )}
          {preview.students.length > 0 && (
            <>
              <div className="student-import-preview-scroll">
                <Table
                  className="student-import-preview-table"
                  aria-label="导入预览"
                  size="small"
                  pagination={false}
                  rowKey="previewIndex"
                  tableLayout="fixed"
                  dataSource={preview.students.slice(0, 8).map((student, previewIndex) => ({
                    ...student,
                    previewIndex,
                  }))}
                  columns={[
                    {
                      title: '学号',
                      dataIndex: 'studentNumber',
                      render: (value: string) => value || '—',
                    },
                    { title: '姓名', dataIndex: 'name', rowScope: 'row' },
                    { title: '备注', dataIndex: 'notes', render: (value: string) => value || '—' },
                  ]}
                />
              </div>
              {preview.students.length > 8 && (
                <p className="student-import-hint">
                  仅展示前 8 条，确认后将导入全部 {preview.students.length} 名学生。
                </p>
              )}
            </>
          )}
        </div>
      )}
      <div className="form-actions">
        <Button type="default" disabled={pending} onClick={onClose}>
          取消
        </Button>
        <Button
          type="primary"
          loading={pending}
          disabled={
            reading ||
            templatePending ||
            !preview ||
            preview.errors.length > 0 ||
            !preview.students.length
          }
          onClick={() => void submit()}
        >
          <Upload size={16} />
          确认导入{preview && !preview.errors.length ? ` ${preview.students.length} 人` : ''}
        </Button>
      </div>
    </AppModal>
  );
}
