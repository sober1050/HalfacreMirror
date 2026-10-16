import { useAccess } from '../../../hooks/useAccess';
import { Access } from '../../../components/Access';
import { useSession } from '../../../stores/session';
import { useFormatters } from '../../../hooks/useFormatters';
import { attendanceApi, attendanceEntriesPagePath } from '../../../api/attendance';
import { t } from '../../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError, validationError } from '../../../common/errors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Form, Input, Progress, Select, Spin, Tag } from 'antd';
import { contractRule } from '../../../components/form-validation';
import { ArrowLeft, Check, CheckCheck, Clock3, Pencil, X } from 'lucide-react';
import {
  updateAttendanceEntrySchema,
  attendanceEntriesPageSchema,
  type AttendanceDetail,
  type AttendanceEntry,
  type AttendanceStatus,
} from '@halfacre/contracts';
import { normalizeError } from '../../../api/client';
import { AppModal, ErrorNotice } from '../../../components/index';
import { DataTable, ListToolbar } from '../../../components/DataTable/index';
import { usePagedList } from '../../../hooks/usePagedList';

type RecordedStatus = Exclude<AttendanceStatus, 'pending'>;
type EntryChange = { status?: RecordedStatus; absenceReason?: string };
type FailedAction = { message: AppError; retry: () => void };

/** Only the active roll call owns keyboard events; overlays and text editing keep theirs. */
function ignoresAttendanceShortcut(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return true;
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest(
        'input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"], [role="dialog"], [role="menu"]',
      ))
  )
    return true;
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"], [role="menu"]',
    ),
  ).some(
    (overlay) =>
      overlay.getClientRects().length > 0 &&
      (overlay.getAttribute('role') !== 'menu' || !overlay.closest('nav')),
  );
}

export function AttendanceSession({
  recordId,
  onBusyChange,
  onBack,
}: {
  recordId: string;
  onBusyChange: (busy: boolean) => void;
  onBack: () => void;
}) {
  useTranslation();
  const { can } = useAccess();
  const { dateTime: attendanceTime } = useFormatters();
  const { user } = useSession();
  const statusLabels: Record<AttendanceStatus, string> = {
    pending: t('attendance:pending'),
    present: t('attendance:present'),
    absent: t('attendance:absent'),
  };
  const [record, setRecord] = useState<AttendanceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<AppError | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FailedAction | null>(null);
  const [editing, setEditing] = useState<AttendanceEntry | null>(null);
  const [editStatus, setEditStatus] = useState<RecordedStatus>('absent');
  const [formKey, setFormKey] = useState(0);
  const [search, setSearch] = useState('');
  const [entryStatus, setEntryStatus] = useState<AttendanceStatus | ''>('');
  const entries = usePagedList<AttendanceEntry>(
    attendanceEntriesPagePath(recordId),
    attendanceEntriesPageSchema,
  );
  const active = useRef(false);
  const pendingRef = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const cardRef = useRef<HTMLElement | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const revision = ++generation.current;
    const isCurrent = () =>
      active.current && !abort.signal.aborted && generation.current === revision;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await attendanceApi.detail(recordId, abort.signal);
      if (!isCurrent()) return;
      setRecord(next);
      setCurrentId(next.entries.find((entry) => entry.status === 'pending')?.id ?? null);
    } catch (cause) {
      if (isCurrent()) setLoadError(normalizeError(cause));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [recordId]);

  useEffect(() => {
    active.current = true;
    void load();
    return () => {
      active.current = false;
      generation.current += 1;
      controller.current?.abort();
      onBusyChange(false);
    };
  }, [load, onBusyChange]);

  const current = record?.entries.find(
    (entry) => entry.id === currentId && entry.status === 'pending',
  );

  function acquire() {
    if (pendingRef.current || !active.current) return false;
    pendingRef.current = true;
    setPending(true);
    onBusyChange(true);
    setFailure(null);
    return true;
  }
  function release() {
    pendingRef.current = false;
    if (active.current) {
      setPending(false);
      onBusyChange(false);
    }
  }
  function selectNext(next: AttendanceDetail, afterId: string) {
    const index = next.entries.findIndex((entry) => entry.id === afterId);
    const ordered = [...next.entries.slice(index + 1), ...next.entries.slice(0, index + 1)];
    setCurrentId(ordered.find((entry) => entry.status === 'pending')?.id ?? null);
  }

  async function saveEntry(entryId: string, change: EntryChange, advance: boolean) {
    if (!can('attendance.update')) return;
    if (!acquire()) return;
    try {
      const next = await attendanceApi.updateEntry(recordId, entryId, change);
      if (!active.current) return;
      setRecord(next);
      void entries.reload();
      if (advance) selectNext(next, entryId);
      else if (
        !next.entries.some((entry) => entry.id === currentId && entry.status === 'pending')
      ) {
        setCurrentId(next.entries.find((entry) => entry.status === 'pending')?.id ?? null);
      }
      setEditing(null);
    } catch (cause) {
      if (active.current)
        setFailure({
          message: normalizeError(cause),
          retry: () => void saveEntry(entryId, change, advance),
        });
    } finally {
      release();
    }
  }

  async function complete() {
    if (!can('attendance.complete')) return;
    if (!record || record.pendingCount > 0 || !acquire()) return;
    try {
      const next = await attendanceApi.complete(recordId);
      if (active.current) {
        setRecord(next);
        void entries.reload();
        setCurrentId(null);
      }
    } catch (cause) {
      if (active.current)
        setFailure({ message: normalizeError(cause), retry: () => void complete() });
    } finally {
      release();
    }
  }

  // Renew the listener with its current entry; the synchronous lock guards rapid presses.
  useEffect(() => {
    if (
      !can('attendance.update') ||
      !record ||
      record.completedAt ||
      !current ||
      editing ||
      loading
    )
      return;
    const onKey = (event: KeyboardEvent) => {
      if (pendingRef.current || ignoresAttendanceShortcut(event)) return;
      const key = event.key.toLowerCase();
      if (key !== 'y' && key !== 'n') return;
      event.preventDefault();
      void saveEntry(current.id, { status: key === 'y' ? 'present' : 'absent' }, true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function edit(entry: AttendanceEntry) {
    if (pendingRef.current) return;
    setEditing(entry);
    setEditStatus(entry.status === 'present' ? 'present' : 'absent');
    setFormKey((key) => key + 1);
    setFailure(null);
  }
  function saveCorrection(values: { absenceReason?: string }) {
    if (!editing || pendingRef.current) return;
    const parsed = updateAttendanceEntrySchema.safeParse({
      status: editStatus,
      absenceReason: editStatus === 'absent' ? (values.absenceReason ?? '') : '',
    });
    if (!parsed.success) {
      setFailure({ message: validationError(parsed.error), retry: () => saveCorrection(values) });
      return;
    }
    void saveEntry(editing.id, parsed.data, false);
  }
  function closeEditor() {
    setEditing(null);
    setFailure(null);
  }
  function searchEntries() {
    const query: Record<string, string> = {};
    if (search.trim()) query.search = search.trim();
    if (entryStatus) query.status = entryStatus;
    void entries.search(query);
  }
  function resetEntrySearch() {
    setSearch('');
    setEntryStatus('');
    void entries.search({});
  }

  return (
    <>
      <div className="attendance-record-toolbar">
        <Button type="text" disabled={pending} onClick={onBack}>
          <ArrowLeft size={16} />
          {t('attendance:backToAttendanceRecords')}
        </Button>
        {record && (
          <Tag className={`status-tag ${record.completedAt ? '' : 'is-disabled'}`}>
            <i />
            {record.completedAt ? t('attendance:completed') : t('attendance:inProgress')}
          </Tag>
        )}
      </div>
      {loading && (
        <div className="surface table-loading" role="status">
          <Spin size="small" />
          {t('attendance:loadingAttendanceRecord')}
        </div>
      )}
      {loadError && <ErrorNotice message={loadError} retry={() => void load()} />}
      {record && !loading && (
        <>
          <section
            className="surface attendance-summary"
            aria-label={t('attendance:attendanceSummary')}
          >
            <div className="attendance-summary-heading">
              <h2>{record.className}</h2>
              {!record.classId && <span className="muted">{t('attendance:classDeleted')}</span>}
            </div>
            <p className="attendance-started">
              <Clock3 size={14} aria-hidden="true" />
              {t('attendance:startedAt')}
              <time dateTime={record.startedAt}>{attendanceTime(record.startedAt)}</time>
            </p>
            <div className="attendance-counts" aria-live="polite">
              <span>
                <strong>{record.totalCount}</strong>
                {t('attendance:totalStudents')}
              </span>
              <span className="present">
                <strong>{record.presentCount}</strong>
                {t('attendance:present')}
              </span>
              <span className="absent">
                <strong>{record.absentCount}</strong>
                {t('attendance:absent')}
              </span>
              <span>
                <strong>{record.pendingCount}</strong>
                {t('attendance:pending')}
              </span>
            </div>
          </section>
          {!editing && failure && <ErrorNotice message={failure.message} retry={failure.retry} />}
          {!record.completedAt && (
            <section
              className="surface attendance-rollcall"
              aria-label={t('attendance:currentAttendanceStudent')}
              ref={cardRef}
              tabIndex={-1}
            >
              {current ? (
                <>
                  <div className="attendance-progress">
                    <span>
                      {t('attendance:currentStudentOf', {
                        v0: record.entries.findIndex((entry) => entry.id === current.id) + 1,
                        v1: record.totalCount,
                      })}
                    </span>
                    <span>
                      {t('attendance:recordedStudents', {
                        v0: record.totalCount - record.pendingCount,
                      })}
                    </span>
                  </div>
                  <Progress
                    percent={Math.round(
                      ((record.totalCount - record.pendingCount) / record.totalCount) * 100,
                    )}
                    showInfo={false}
                    aria-label={t('attendance:attendanceProgress')}
                  />
                  <div className="attendance-student" aria-live="polite" aria-atomic="true">
                    <h3>{current.name}</h3>
                    <p>
                      {current.studentNumber
                        ? t('attendance:studentNumber', { v0: current.studentNumber })
                        : t('attendance:studentNumberNotProvided')}
                    </p>
                  </div>
                  <div className="attendance-mark-actions">
                    <Access action="attendance.update" preserveIcon>
                      <Button
                        icon={<Check size={20} />}
                        type="primary"
                        disabled={pending}
                        onClick={() => void saveEntry(current.id, { status: 'present' }, true)}
                        aria-label={t('attendance:presentY')}
                      >
                        {t('attendance:present')}
                        <kbd>Y</kbd>
                      </Button>
                    </Access>
                    <Access action="attendance.update" preserveIcon>
                      <Button
                        icon={<X size={20} />}
                        disabled={pending}
                        onClick={() => void saveEntry(current.id, { status: 'absent' }, true)}
                        aria-label={t('attendance:absentN')}
                      >
                        {t('attendance:absent')}
                        <kbd>N</kbd>
                      </Button>
                    </Access>
                  </div>
                  {pending && (
                    <p className="attendance-saving" role="status">
                      {t('attendance:savingPleaseWait')}
                    </p>
                  )}
                </>
              ) : (
                <div className="attendance-all-marked">
                  <CheckCheck size={32} aria-hidden="true" />
                  <h3>{t('attendance:everyoneHasBeenRecorded')}</h3>
                </div>
              )}
              <div className="attendance-complete">
                <Access action="attendance.complete">
                  <Button
                    disabled={pending || record.pendingCount > 0}
                    onClick={() => void complete()}
                  >
                    {t('attendance:completeAttendance')}
                  </Button>
                </Access>
              </div>
            </section>
          )}
          <div className="surface management-surface">
            <DataTable<AttendanceEntry>
              cacheKey={`attendance-entries:${user?.id}`}
              label={t('attendance:attendanceDetails')}
              loading={entries.loading}
              error={entries.error}
              onRetry={() => void entries.reload()}
              onChange={entries.onChange}
              toolbar={
                <ListToolbar
                  search={{
                    label: t('attendance:searchEntries'),
                    placeholder: t('attendance:searchStudentNumberNameOrReason'),
                    value: search,
                    onChange: setSearch,
                  }}
                  filters={
                    <Select<AttendanceStatus | 'all'>
                      aria-label={t('attendance:attendanceStatus')}
                      value={entryStatus || 'all'}
                      onChange={(value) => setEntryStatus(value === 'all' ? '' : value)}
                      className="status-filter"
                      options={[
                        { value: 'all', label: t('attendance:allStatuses') },
                        ...(['pending', 'present', 'absent'] as const).map((status) => ({
                          value: status,
                          label: statusLabels[status],
                        })),
                      ]}
                    />
                  }
                  onSearch={searchEntries}
                  searchLabel={t('attendance:findEntries')}
                  onReset={resetEntrySearch}
                  loading={entries.loading}
                />
              }
              pagination={{
                ...entries.pagination,
                summary: (total) => t('attendance:students2', { v0: total }),
              }}
              dataSource={entries.items}
              emptyDescription={
                entries.filters.search || entries.filters.status
                  ? t('common:noData')
                  : t('attendance:noStudentsInThisRecord')
              }
              columns={[
                {
                  title: t('attendance:studentNumber2'),
                  key: 'studentNumber',
                  sorter: true,
                  render: (_, entry) => (
                    <span className="student-number">{entry.studentNumber || '—'}</span>
                  ),
                },
                {
                  title: t('attendance:name'),
                  key: 'name',
                  sorter: true,
                  rowScope: 'row',
                  render: (_, entry) => <strong className="student-name">{entry.name}</strong>,
                },
                {
                  title: t('attendance:attendanceStatus'),
                  key: 'status',
                  sorter: true,
                  render: (_, entry) => (
                    <Tag
                      className={`status-tag ${entry.status === 'present' ? '' : entry.status === 'absent' ? 'is-danger' : 'is-disabled'}`}
                    >
                      <i />
                      {statusLabels[entry.status]}
                    </Tag>
                  ),
                },
                {
                  title: t('attendance:absenceReason'),
                  key: 'absenceReason',
                  sorter: true,
                  render: (_, entry) => (
                    <span className="student-notes">
                      {entry.status === 'absent'
                        ? entry.absenceReason || (
                            <span className="muted">{t('attendance:notProvidedYet')}</span>
                          )
                        : '—'}
                    </span>
                  ),
                },
                {
                  title: t('attendance:actions'),
                  key: 'actions',
                  render: (_, entry) => (
                    <div className="row-actions">
                      {entry.status === 'pending' ? (
                        <Access action="attendance.update">
                          {' '}
                          <Button
                            type="text"
                            size="small"
                            disabled={pending}
                            aria-label={t('attendance:recordAttendanceFor', { v0: entry.name })}
                            onClick={() => {
                              setCurrentId(entry.id);
                              setFailure(null);
                              cardRef.current?.focus();
                              cardRef.current?.scrollIntoView({ block: 'nearest' });
                            }}
                          >
                            {t('attendance:recordAttendance')}
                          </Button>
                        </Access>
                      ) : (
                        <Access action="attendance.update">
                          <Button
                            icon={<Pencil size={14} />}
                            type="text"
                            size="small"
                            disabled={pending}
                            aria-label={
                              entry.status === 'absent'
                                ? t('attendance:absenceReasonFor', {
                                    v0: entry.absenceReason
                                      ? t('attendance:edit')
                                      : t('attendance:add'),
                                    v1: entry.name,
                                  })
                                : t('attendance:editAttendanceFor', { v0: entry.name })
                            }
                            onClick={() => edit(entry)}
                          >
                            {entry.status === 'absent'
                              ? entry.absenceReason
                                ? t('attendance:editRecord')
                                : t('attendance:addReason')
                              : t('attendance:correctRecord')}
                          </Button>
                        </Access>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </>
      )}
      <AppModal
        title={t('attendance:editAttendanceRecord')}
        open={editing !== null && can('attendance.update')}
        onClose={closeEditor}
        busy={pending}
        description={
          editing
            ? `${editing.name}${editing.studentNumber ? t('attendance:studentNumber3', { v0: editing.studentNumber }) : ''}`
            : undefined
        }
      >
        {editing && (
          <Form
            key={formKey}
            name="attendance-correction"
            className="form-grid"
            layout="vertical"
            noValidate
            initialValues={{ absenceReason: editing.absenceReason }}
            onFinish={saveCorrection}
            scrollToFirstError={{ focus: true }}
          >
            {failure && <ErrorNotice message={failure.message} retry={failure.retry} />}
            <fieldset className="attendance-edit-status">
              <legend>{t('attendance:attendanceStatus')}</legend>
              <div>
                <Button
                  type={editStatus === 'present' ? 'primary' : 'default'}
                  aria-pressed={editStatus === 'present'}
                  disabled={pending}
                  onClick={() => setEditStatus('present')}
                >
                  <Check size={16} />
                  {t('attendance:present')}
                </Button>
                <Button
                  type={editStatus === 'absent' ? 'primary' : 'default'}
                  aria-pressed={editStatus === 'absent'}
                  disabled={pending}
                  onClick={() => setEditStatus('absent')}
                >
                  <X size={16} />
                  {t('attendance:absent')}
                </Button>
              </div>
            </fieldset>
            {editStatus === 'absent' ? (
              <Form.Item
                name="absenceReason"
                label={t('attendance:absenceReason')}
                rules={[contractRule(updateAttendanceEntrySchema.shape.absenceReason)]}
              >
                <Input.TextArea
                  disabled={pending}
                  rows={4}
                  maxLength={500}
                  placeholder={t('attendance:forExampleSickLeaveOrPersonalLeaveMayBe')}
                />
              </Form.Item>
            ) : editing.absenceReason ? (
              <p className="field-help">
                {t('attendance:changingToPresentClearsThePreviousAbsenceReason')}
              </p>
            ) : null}
            <div className="form-actions">
              <Button disabled={pending} onClick={closeEditor}>
                {t('attendance:cancel')}
              </Button>
              <Button type="primary" htmlType="submit" loading={pending}>
                {t('attendance:saveRecord')}
              </Button>
            </div>
          </Form>
        )}
      </AppModal>
    </>
  );
}
