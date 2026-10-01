import { useEffect, useRef, useState } from 'react';
import { Button, Description, Label, Spinner, TextArea, TextField, toast } from '@heroui/react';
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
  const [mode, setMode] = useState<'excel' | 'names'>('excel');
  const [names, setNames] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(false);
  const [templatePending, setTemplatePending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const active = useRef(true);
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
    if (pending || reading || !preview || preview.errors.length || !preview.students.length) return;
    const abort = new AbortController();
    controller.current = abort;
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
      toast.success(`已导入 ${result.importedCount} 名学生`);
      onClose();
      await onImported();
    } catch (cause) {
      if (active.current && !abort.signal.aborted) setError(errorMessage(cause));
    } finally {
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
          variant={mode === 'excel' ? 'secondary' : 'tertiary'}
          aria-pressed={mode === 'excel'}
          isDisabled={pending || templatePending}
          onPress={() => changeMode('excel')}
        >
          <FileSpreadsheet size={16} />
          Excel 文件
        </Button>
        <Button
          variant={mode === 'names' ? 'secondary' : 'tertiary'}
          aria-pressed={mode === 'names'}
          isDisabled={pending || templatePending}
          onPress={() => changeMode('names')}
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
            size="sm"
            variant="tertiary"
            isDisabled={reading || pending}
            isPending={templatePending}
            onPress={() => void downloadTemplate()}
          >
            <Download size={15} />
            下载 Excel 模板
          </Button>
        </div>
      ) : (
        <TextField
          value={names}
          onChange={(value) => {
            setNames(value);
            setError(null);
            setPreview(value.trim() ? previewNames(value) : null);
          }}
          isDisabled={pending}
        >
          <Label>每行一个姓名</Label>
          <TextArea rows={7} maxLength={120_000} placeholder={'张三\n李四\n王五'} />
          <Description>
            自动忽略空行和首尾空格，学号与备注留空。每次最多 {MAX_STUDENT_IMPORT_ROWS} 人。
          </Description>
        </TextField>
      )}
      {reading && (
        <p className="student-import-loading" role="status">
          <Spinner size="sm" aria-hidden="true" />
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
                <table aria-label="导入预览">
                  <thead>
                    <tr>
                      <th>学号</th>
                      <th>姓名</th>
                      <th>备注</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.students.slice(0, 8).map((student, index) => (
                      <tr key={index}>
                        <td>{student.studentNumber || '—'}</td>
                        <td>{student.name}</td>
                        <td>{student.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
        <Button variant="secondary" isDisabled={pending} onPress={onClose}>
          取消
        </Button>
        <Button
          isPending={pending}
          isDisabled={
            reading ||
            templatePending ||
            !preview ||
            preview.errors.length > 0 ||
            !preview.students.length
          }
          onPress={() => void submit()}
        >
          <Upload size={16} />
          确认导入{preview && !preview.errors.length ? ` ${preview.students.length} 人` : ''}
        </Button>
      </div>
    </AppModal>
  );
}
