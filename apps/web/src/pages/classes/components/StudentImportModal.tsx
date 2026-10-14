import { localizedMessage } from '../../../components/LocalizedText';
import { classesApi } from '../../../api/classes';
import { ErrorContent } from '../../../components/ErrorContent';
import { i18n, type Locale } from '../../../locales';
import { t } from '../../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError } from '../../../common/errors';
import { useEffect, useRef, useState } from 'react';
import { App, Button, Input, Spin, Table } from 'antd';
import { Download, FileSpreadsheet, List, Upload } from 'lucide-react';
import { MAX_STUDENT_IMPORT_ROWS, type Classroom } from '@halfacre/contracts';
import { normalizeError } from '../../../api/client';
import { AppModal, ErrorNotice } from '../../../components/index';
import { MAX_WORKBOOK_BYTES, previewNames, type ImportPreview } from '../transfer/import-preview';
import { downloadRoster, runWorkbookJob } from '../transfer/workbook-job';

export function StudentImportModal({
  classroom,
  onClose,
  onImported,
}: {
  classroom: Classroom;
  onClose: () => void;
  onImported: () => Promise<void>;
}) {
  useTranslation();
  const { message } = App.useApp();
  const [mode, setMode] = useState<'excel' | 'names'>('excel');
  const [names, setNames] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<AppError | null>(null);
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
      setError({ code: 'WORKBOOK_INVALID_FILE' });
      return;
    }
    if (file.size > MAX_WORKBOOK_BYTES) {
      setError({ code: 'WORKBOOK_TOO_LARGE' });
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
      if (active.current && !abort.signal.aborted) setError(normalizeError(cause));
    } finally {
      if (active.current && !abort.signal.aborted) setReading(false);
    }
  }
  async function downloadTemplate() {
    const exportLocale = i18n.language as Locale;
    const filename = i18n.t('classes:studentImportTemplateXlsx', { lng: exportLocale });
    const abort = new AbortController();
    controller.current = abort;
    setTemplatePending(true);
    setError(null);
    try {
      await downloadRoster([], filename, abort.signal, exportLocale);
    } catch (cause) {
      if (active.current && !abort.signal.aborted) setError(normalizeError(cause));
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
      const result = await classesApi.importStudents(classroom.id, preview.students, abort.signal);
      if (!active.current) return;
      void message.success(
        localizedMessage('classes:importedStudents', { v0: result.importedCount }),
      );
      onClose();
      await onImported();
    } catch (cause) {
      if (active.current && !abort.signal.aborted) setError(normalizeError(cause));
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <AppModal
      open
      title={t('classes:importStudents')}
      onClose={onClose}
      busy={pending}
      description={t('classes:importIntoNewStudentsAreAppendedIncludingDuplicateNames', {
        v0: classroom.name,
      })}
    >
      <div className="student-import-methods" role="group" aria-label={t('classes:importMethod')}>
        <Button
          type={mode === 'excel' ? 'primary' : 'default'}
          aria-pressed={mode === 'excel'}
          disabled={pending || templatePending}
          onClick={() => changeMode('excel')}
        >
          <FileSpreadsheet size={16} />
          {t('classes:excelFile')}
        </Button>
        <Button
          type={mode === 'names' ? 'primary' : 'default'}
          aria-pressed={mode === 'names'}
          disabled={pending || templatePending}
          onClick={() => changeMode('names')}
        >
          <List size={16} />
          {t('classes:oneNamePerLine')}
        </Button>
      </div>
      {mode === 'excel' ? (
        <div className="student-import-file">
          <label>
            <span>{t('classes:excelFile')}</span>
            <input
              type="file"
              accept=".xlsx,.xls"
              disabled={pending || templatePending}
              onChange={(event) => void readFile(event.target.files?.[0])}
            />
          </label>
          <p>
            {t('classes:readsTheFirstWorksheetNameIsRequiredStudentNumber', {
              v0: MAX_STUDENT_IMPORT_ROWS,
            })}
          </p>
          <Button
            size="small"
            type="text"
            disabled={reading || pending}
            loading={templatePending}
            onClick={() => void downloadTemplate()}
          >
            <Download size={15} />
            {t('classes:downloadExcelTemplate')}
          </Button>
        </div>
      ) : (
        <div className="form-field">
          <label htmlFor="student-import-names">{t('classes:enterOneNamePerLine')}</label>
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
            placeholder={t('classes:alexMorganSam')}
            aria-describedby="student-import-names-description"
          />
          <p className="field-description" id="student-import-names-description">
            {t('classes:blankLinesAndSurroundingSpacesAreIgnoredNumbersAnd', {
              v0: MAX_STUDENT_IMPORT_ROWS,
            })}
          </p>
        </div>
      )}
      {reading && (
        <div className="student-import-loading" role="status">
          <Spin size="small" aria-hidden="true" />
          {t('classes:readingExcel')}
        </div>
      )}
      {error && <ErrorNotice message={error} />}
      {preview && (
        <div className="student-import-preview">
          {preview.errors.length > 0 ? (
            <div className="student-import-errors" role="alert">
              <strong>{t('classes:correctTheseIssuesBeforeImportingNoStudentsWillBe')}</strong>
              <ul>
                {preview.errors.slice(0, 10).map((message, index) => (
                  <li key={index}>
                    <ErrorContent error={message} />
                  </li>
                ))}
              </ul>
              {preview.errors.length > 10 && (
                <p>{t('classes:additionalErrors', { v0: preview.errors.length - 10 })}</p>
              )}
            </div>
          ) : (
            <p
              className="student-import-summary"
              role="status"
              aria-label={t('classes:importPreviewSummary')}
            >
              {t('classes:previewStudents', { v0: preview.students.length })}
            </p>
          )}
          {preview.ignoredColumns.length > 0 && (
            <p className="student-import-hint">
              {t('classes:ignoredColumns', { v0: preview.ignoredColumns.join('、') })}
            </p>
          )}
          {preview.students.length > 0 && (
            <>
              <div className="student-import-preview-scroll">
                <Table
                  className="student-import-preview-table"
                  aria-label={t('classes:importPreview')}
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
                      title: t('classes:studentNumber'),
                      dataIndex: 'studentNumber',
                      render: (value: string) => value || '—',
                    },
                    { title: t('classes:name'), dataIndex: 'name', rowScope: 'row' },
                    {
                      title: t('classes:notes'),
                      dataIndex: 'notes',
                      render: (value: string) => value || '—',
                    },
                  ]}
                />
              </div>
              {preview.students.length > 8 && (
                <p className="student-import-hint">
                  {t('classes:showingTheFirst8RowsConfirmationImportsAllStudents', {
                    v0: preview.students.length,
                  })}
                </p>
              )}
            </>
          )}
        </div>
      )}
      <div className="form-actions">
        <Button type="default" disabled={pending} onClick={onClose}>
          {t('classes:cancel')}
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
          {t('classes:importStudents2', { count: preview?.students.length ?? 0 })}
        </Button>
      </div>
    </AppModal>
  );
}
