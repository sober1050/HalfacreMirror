import { localizedMessage } from '../../../components/LocalizedText';
import { classesApi, studentsPath } from '../../../api/classes';
import { ErrorContent } from '../../../components/ErrorContent';
import { i18n, type Locale } from '../../../locales';
import { t } from '../../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError, validationError } from '../../../common/errors';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { App, Button, Input } from 'antd';
import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import {
  studentSchema,
  type Classroom,
  type Student,
  type StudentInput,
} from '@halfacre/contracts';
import { normalizeError } from '../../../api/client';
import { AppModal, ErrorNotice } from '../../../components/index';
import { DataTable, ListToolbar, TablePagination } from '../../../components/DataTable/index';
import { useRemoteList } from '../../../hooks/useRemoteList';
import { rosterFilename } from '../transfer/import-preview';
import { downloadRoster } from '../transfer/workbook-job';
import { StudentImportModal } from './StudentImportModal';

const emptyStudent: StudentInput = { name: '', studentNumber: '', notes: '' };
const pageSize = 10;

// Remounted on class changes so requests, search drafts and open forms stay with their class.
export function ClassStudents({
  classroom,
  onChanged,
}: {
  classroom: Classroom;
  onChanged: () => Promise<void>;
}) {
  useTranslation();
  const { message } = App.useApp();
  const path = studentsPath(classroom.id);
  const students = useRemoteList<Student>(path);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Student | 'new' | null>(null);
  const [values, setValues] = useState<StudentInput>(emptyStudent);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<AppError | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportController = useRef<AbortController | null>(null);
  const active = useRef(true);
  const saving = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      exportController.current?.abort();
    };
  }, []);
  const totalPages = Math.max(1, Math.ceil(students.items.length / pageSize));
  const currentPage = Math.min(page, totalPages);

  async function exportStudents() {
    if (exportController.current) return;
    const exportLocale = i18n.language as Locale;
    const exportLabels = {
      suffix: i18n.t('classes:rosterFileSuffix', { lng: exportLocale }),
      fallback: i18n.t('classes:class', { lng: exportLocale }),
    };
    const abort = new AbortController();
    exportController.current = abort;
    setExporting(true);
    try {
      // Export the complete current class, independently of search and display pagination.
      const roster = await classesApi.roster(classroom.id, abort.signal);
      await downloadRoster(
        roster,
        rosterFilename(classroom.name, exportLabels.suffix, exportLabels.fallback),
        abort.signal,
        exportLocale,
      );
    } catch (cause) {
      if (active.current && !abort.signal.aborted)
        void message.error(<ErrorContent error={normalizeError(cause)} />);
    } finally {
      exportController.current = null;
      if (active.current) setExporting(false);
    }
  }
  async function imported() {
    setSearch('');
    setPage(1);
    await students.search(path);
    if (active.current) await onChanged();
  }

  function edit(target: Student | 'new') {
    setEditing(target);
    setFormError(null);
    setValues(
      target === 'new'
        ? { ...emptyStudent }
        : {
            name: target.name,
            studentNumber: target.studentNumber,
            notes: target.notes,
          },
    );
  }
  function searchStudents() {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    setPage(1);
    void students.search(studentsPath(classroom.id, query));
  }
  function resetSearch() {
    setSearch('');
    setPage(1);
    void students.search(path);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || saving.current) return;
    const parsed = studentSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(validationError(parsed.error));
      return;
    }
    saving.current = true;
    setPending(true);
    setFormError(null);
    try {
      await classesApi.saveStudent(
        classroom.id,
        editing === 'new' ? null : editing.id,
        parsed.data,
      );
      if (!active.current) return;
      setEditing(null);
      void message.success(
        editing === 'new'
          ? localizedMessage('classes:studentAdded')
          : localizedMessage('classes:studentDetailsUpdated'),
      );
      await students.reload();
      if (active.current) await onChanged();
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }
  async function remove() {
    if (!deleteTarget || saving.current) return;
    saving.current = true;
    setPending(true);
    setFormError(null);
    try {
      await classesApi.removeStudent(classroom.id, deleteTarget.id);
      if (!active.current) return;
      setDeleteTarget(null);
      void message.success(localizedMessage('classes:studentDeleted'));
      await students.reload();
      if (active.current) await onChanged();
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <>
      <DataTable
        label={t('classes:studentsIn', { v0: classroom.name })}
        loading={students.loading}
        error={students.error}
        onRetry={() => void students.reload()}
        toolbar={
          <ListToolbar
            search={{
              label: t('classes:searchStudents'),
              placeholder: t('classes:searchStudentNumberNameOrNotes'),
              value: search,
              onChange: setSearch,
            }}
            actions={{
              extra: (
                <Button
                  type="default"
                  loading={exporting}
                  onClick={() => void exportStudents()}
                  aria-label={t('classes:exportTheCompleteCurrentClassRoster')}
                >
                  <Download size={16} />
                  {t('classes:exportExcel')}
                </Button>
              ),
              import: (
                <Button type="default" onClick={() => setImportOpen(true)}>
                  <Upload size={16} />
                  {t('classes:importStudents')}
                </Button>
              ),
              create: (
                <Button type="primary" onClick={() => edit('new')}>
                  <Plus size={16} />
                  {t('classes:addStudent')}
                </Button>
              ),
            }}
            summary={<span>{t('classes:students2', { v0: students.items.length })}</span>}
            onSearch={searchStudents}
            searchLabel={t('classes:findStudents')}
            onReset={resetSearch}
            loading={students.loading}
          />
        }
        pagination={
          totalPages > 1 && (
            <TablePagination
              total={students.items.length}
              page={currentPage}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          )
        }
        dataSource={students.items.slice((currentPage - 1) * pageSize, currentPage * pageSize)}
        emptyDescription={
          students.loading
            ? t('classes:loadingStudents')
            : students.submittedPath !== path
              ? t('classes:noMatchingStudents')
              : t('classes:noStudentsYetSelectAddStudentToBegin')
        }
        columns={[
          {
            title: t('classes:studentNumber'),
            dataIndex: 'studentNumber',
            key: 'studentNumber',
            render: (number: string) => <span className="student-number">{number || '—'}</span>,
          },
          {
            title: t('classes:name'),
            dataIndex: 'name',
            key: 'name',
            rowScope: 'row',
            render: (name: string) => <strong className="student-name">{name}</strong>,
          },
          {
            title: t('classes:notes'),
            dataIndex: 'notes',
            key: 'notes',
            render: (notes: string) => (
              <span className="student-notes">
                {notes || <span className="muted">{t('classes:notProvided')}</span>}
              </span>
            ),
          },
          {
            title: t('classes:actions'),
            key: 'actions',
            render: (_, student: Student) => (
              <div className="row-actions">
                <Button
                  size="small"
                  type="text"
                  aria-label={t('classes:editStudent', { v0: student.name })}
                  onClick={() => edit(student)}
                  icon={<Pencil size={14} />}
                >
                  {t('classes:edit')}
                </Button>
                <Button
                  size="small"
                  danger
                  aria-label={t('classes:deleteStudent', { v0: student.name })}
                  onClick={() => {
                    setDeleteTarget(student);
                    setFormError(null);
                  }}
                  icon={<Trash2 size={15} />}
                />
              </div>
            ),
          },
        ]}
      />
      {importOpen && (
        <StudentImportModal
          classroom={classroom}
          onClose={() => setImportOpen(false)}
          onImported={imported}
        />
      )}
      <AppModal
        title={editing === 'new' ? t('classes:addStudent') : t('classes:editStudent2')}
        open={editing !== null}
        onClose={() => setEditing(null)}
        busy={pending}
        description={t('classes:classOnlyTheNameIsRequired', { v0: classroom.name })}
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          <div className="form-field">
            <label htmlFor="student-name">{t('classes:name')}</label>
            <Input
              id="student-name"
              name="name"
              required
              disabled={pending}
              value={values.name}
              onChange={(event) =>
                setValues((current) => ({ ...current, name: event.target.value }))
              }
              autoFocus
              maxLength={60}
              placeholder={t('classes:enterTheStudentName')}
            />
          </div>
          <div className="form-field">
            <label htmlFor="student-studentNumber">{t('classes:studentNumber')}</label>
            <Input
              id="student-studentNumber"
              name="studentNumber"
              disabled={pending}
              value={values.studentNumber}
              onChange={(event) =>
                setValues((current) => ({ ...current, studentNumber: event.target.value }))
              }
              maxLength={40}
              placeholder={t('classes:optional')}
            />
          </div>
          <div className="form-field">
            <label htmlFor="student-notes">{t('classes:notes')}</label>
            <Input.TextArea
              id="student-notes"
              name="notes"
              disabled={pending}
              value={values.notes}
              onChange={(event) =>
                setValues((current) => ({ ...current, notes: event.target.value }))
              }
              rows={3}
              maxLength={500}
              placeholder={t('classes:optional')}
              aria-describedby="student-notes-count"
            />
          </div>
          <p className="field-description" id="student-notes-count">
            {values.notes.length} / 500
          </p>
          <div className="form-actions">
            <Button type="default" disabled={pending} onClick={() => setEditing(null)}>
              {t('classes:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? t('classes:addStudent') : t('classes:saveChanges')}
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={t('classes:deleteStudent2', { v0: deleteTarget?.name ?? '' })}
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        busy={pending}
        description={t('classes:theStudentDetailsCannotBeRecoveredAfterDeletion')}
      >
        {formError && <ErrorNotice message={formError} />}
        <div className="form-actions">
          <Button type="default" disabled={pending} onClick={() => setDeleteTarget(null)}>
            {t('classes:cancel')}
          </Button>
          <Button type="primary" danger loading={pending} onClick={() => void remove()}>
            {t('classes:confirmDeletion')}
          </Button>
        </div>
      </AppModal>
    </>
  );
}
