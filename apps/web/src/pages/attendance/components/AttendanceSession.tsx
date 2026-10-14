import { useFormatters } from '../../../hooks/useFormatters';
import { attendanceApi } from '../../../api/attendance';
import { t } from '../../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError } from '../../../common/errors';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Input, Progress, Spin } from 'antd';
import { ArrowLeft, Check, CheckCheck, Clock3, Pencil, X } from 'lucide-react';
import type { AttendanceDetail, AttendanceEntry, AttendanceStatus } from '@halfacre/contracts';
import { normalizeError } from '../../../api/client';
import { AppModal, ErrorNotice } from '../../../components/index';
import { DataTable, ListToolbar, TablePagination } from '../../../components/DataTable/index';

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
  const { dateTime: attendanceTime } = useFormatters();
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
  const [reason, setReason] = useState('');
  const [page, setPage] = useState(1);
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
  const pages = Math.max(1, Math.ceil((record?.entries.length ?? 0) / 10));
  const currentPage = Math.min(page, pages);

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
    if (!acquire()) return;
    try {
      const next = await attendanceApi.updateEntry(recordId, entryId, change);
      if (!active.current) return;
      setRecord(next);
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
    if (!record || record.pendingCount > 0 || !acquire()) return;
    try {
      const next = await attendanceApi.complete(recordId);
      if (active.current) {
        setRecord(next);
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
    if (!record || record.completedAt || !current || editing || loading) return;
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
    setReason(entry.absenceReason);
    setFailure(null);
  }
  function saveCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || pendingRef.current) return;
    void saveEntry(
      editing.id,
      { status: editStatus, absenceReason: editStatus === 'absent' ? reason.trim() : '' },
      false,
    );
  }
  function closeEditor() {
    setEditing(null);
    setFailure(null);
  }

  return (
    <>
      <div className="attendance-record-toolbar">
        <Button type="text" disabled={pending} onClick={onBack}>
          <ArrowLeft size={16} />
          {t('attendance:backToAttendanceRecords')}
        </Button>
        {record && (
          <span className={`status-label ${record.completedAt ? '' : 'is-disabled'}`}>
            <i />
            {record.completedAt ? t('attendance:completed') : t('attendance:inProgress')}
          </span>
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
                    <Button
                      type="primary"
                      disabled={pending}
                      onClick={() => void saveEntry(current.id, { status: 'present' }, true)}
                      aria-label={t('attendance:presentY')}
                    >
                      <Check size={20} />
                      {t('attendance:present')}
                      <kbd>Y</kbd>
                    </Button>
                    <Button
                      disabled={pending}
                      onClick={() => void saveEntry(current.id, { status: 'absent' }, true)}
                      aria-label={t('attendance:absentN')}
                    >
                      <X size={20} />
                      {t('attendance:absent')}
                      <kbd>N</kbd>
                    </Button>
                  </div>
                  <p className="attendance-shortcut-hint" role="status">
                    {pending
                      ? t('attendance:savingPleaseWait')
                      : t('attendance:pressYNOrUseTheButtonsSavingAdvances')}
                  </p>
                </>
              ) : (
                <div className="attendance-all-marked">
                  <CheckCheck size={32} aria-hidden="true" />
                  <h3>{t('attendance:everyoneHasBeenRecorded')}</h3>
                  <p>{t('attendance:reviewTheRecordsBelowThenSelectCompleteAttendanceAbsence')}</p>
                </div>
              )}
              <div className="attendance-complete">
                <span>{t('attendance:eachRecordIsSavedAutomaticallyYouCanLeaveAnd')}</span>
                <Button
                  disabled={pending || record.pendingCount > 0}
                  onClick={() => void complete()}
                >
                  {t('attendance:completeAttendance')}
                </Button>
              </div>
            </section>
          )}
          <DataTable<AttendanceEntry>
            label={t('attendance:attendanceDetails')}
            toolbar={
              <ListToolbar
                summary={<span>{t('attendance:students2', { v0: record.entries.length })}</span>}
              />
            }
            pagination={
              pages > 1 && (
                <TablePagination
                  total={record.entries.length}
                  page={currentPage}
                  pageSize={10}
                  onPageChange={setPage}
                />
              )
            }
            footnote={t('attendance:selectARecordToCorrectAttendanceAbsenceReasonsCan')}
            dataSource={record.entries.slice((currentPage - 1) * 10, currentPage * 10)}
            emptyDescription={t('attendance:noStudentsInThisRecord')}
            columns={[
              {
                title: t('attendance:studentNumber2'),
                key: 'studentNumber',
                render: (_, entry) => (
                  <span className="student-number">{entry.studentNumber || '—'}</span>
                ),
              },
              {
                title: t('attendance:name'),
                key: 'name',
                rowScope: 'row',
                render: (_, entry) => <strong className="student-name">{entry.name}</strong>,
              },
              {
                title: t('attendance:attendanceStatus'),
                key: 'status',
                render: (_, entry) => (
                  <span
                    className={`status-label ${entry.status === 'present' ? '' : 'is-disabled'}`}
                  >
                    <i />
                    {statusLabels[entry.status]}
                  </span>
                ),
              },
              {
                title: t('attendance:absenceReason'),
                key: 'absenceReason',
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
                    ) : (
                      <Button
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
                        <Pencil size={14} />
                        {entry.status === 'absent'
                          ? entry.absenceReason
                            ? t('attendance:editRecord')
                            : t('attendance:addReason')
                          : t('attendance:correctRecord')}
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </>
      )}
      <AppModal
        title={t('attendance:editAttendanceRecord')}
        open={editing !== null}
        onClose={closeEditor}
        busy={pending}
        description={
          editing
            ? `${editing.name}${editing.studentNumber ? t('attendance:studentNumber3', { v0: editing.studentNumber }) : ''}`
            : undefined
        }
      >
        {editing && (
          <form className="form-grid" onSubmit={saveCorrection}>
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
              <div className="attendance-reason-field">
                <label htmlFor="attendance-absence-reason">{t('attendance:absenceReason')}</label>
                <Input.TextArea
                  id="attendance-absence-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  disabled={pending}
                  rows={4}
                  maxLength={500}
                  placeholder={t('attendance:forExampleSickLeaveOrPersonalLeaveMayBe')}
                  aria-describedby="attendance-reason-help"
                />
                <p id="attendance-reason-help" className="field-help">
                  {t('attendance:upTo500CharactersYouCanAddDetailsAfter')}
                </p>
              </div>
            ) : (
              <p className="field-help">
                {t('attendance:changingToPresentClearsThePreviousAbsenceReason')}
              </p>
            )}
            <div className="form-actions">
              <Button disabled={pending} onClick={closeEditor}>
                {t('attendance:cancel')}
              </Button>
              <Button type="primary" htmlType="submit" loading={pending}>
                {t('attendance:saveRecord')}
              </Button>
            </div>
          </form>
        )}
      </AppModal>
    </>
  );
}
