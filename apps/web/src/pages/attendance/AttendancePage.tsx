import { useFormatters } from '../../hooks/useFormatters';
import { attendanceApi, attendancePath, attendanceClassesPath } from '../../api/attendance';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError } from '../../common/errors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Select, Spin } from 'antd';
import { ClipboardCheck, GraduationCap, History, Play, RefreshCw } from 'lucide-react';
import type { AttendanceRecord, Classroom } from '@halfacre/contracts';
import { useSearchParams } from 'react-router-dom';
import { normalizeError } from '../../api/client';
import { EmptyState, ErrorNotice } from '../../components/index';
import { DataTable, ListToolbar, TablePagination } from '../../components/DataTable/index';
import { useRemoteList } from '../../hooks/useRemoteList';
import { AttendanceSession } from './components/AttendanceSession';
import '../classes/classes.css';
import './attendance.css';

function AttendanceHistory({
  classId,
  onOpen,
  disabled,
}: {
  classId: string | null;
  onOpen: (record: AttendanceRecord) => void;
  disabled: boolean;
}) {
  useTranslation();
  const { dateTime: attendanceTime } = useFormatters();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const basePath = attendancePath(classId ? new URLSearchParams({ classId }) : undefined);
  const records = useRemoteList<AttendanceRecord>(basePath);
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(records.items.length / pageSize));
  const currentPage = Math.min(page, pages);

  function filter(value: string) {
    setStatus(value);
    setPage(1);
    const query = new URLSearchParams();
    if (classId) query.set('classId', classId);
    if (value) query.set('status', value);
    void records.search(attendancePath(query));
  }

  return (
    <DataTable<AttendanceRecord>
      label={t('attendance:attendanceRecords')}
      loading={records.loading}
      error={records.error}
      onRetry={() => void records.reload()}
      toolbar={
        <ListToolbar
          filters={
            <Select
              aria-label={t('attendance:recordStatus')}
              value={status || 'all'}
              onChange={(value) => filter(value === 'all' ? '' : String(value ?? ''))}
              className="status-filter"
              options={[
                { value: 'all', label: t('attendance:allStatuses') },
                { value: 'in_progress', label: t('attendance:inProgress') },
                { value: 'completed', label: t('attendance:completed') },
              ]}
            />
          }
          actions={{
            extra: (
              <Button onClick={() => void records.reload()}>
                <RefreshCw size={16} />
                {t('attendance:refreshRecords')}
              </Button>
            ),
          }}
          summary={<span>{t('attendance:records', { v0: records.items.length })}</span>}
          loading={records.loading}
        />
      }
      pagination={
        pages > 1 && (
          <TablePagination
            total={records.items.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        )
      }
      footnote={t('attendance:recordsPreserveTheClassAndStudentDetailsFromThe')}
      dataSource={records.items.slice((currentPage - 1) * pageSize, currentPage * pageSize)}
      emptyDescription={
        records.loading
          ? t('attendance:loadingAttendanceRecords')
          : t('attendance:noAttendanceRecords')
      }
      columns={[
        {
          title: t('attendance:class'),
          key: 'className',
          rowScope: 'row',
          render: (_, record) => (
            <>
              <strong className="student-name">{record.className}</strong>
              {!record.classId && <span className="muted">{t('attendance:classDeleted')}</span>}
            </>
          ),
        },
        {
          title: t('attendance:startedAt'),
          key: 'startedAt',
          render: (_, record) => (
            <time dateTime={record.startedAt}>{attendanceTime(record.startedAt)}</time>
          ),
        },
        {
          title: t('attendance:attendance'),
          key: 'counts',
          render: (_, record) => (
            <>
              {t('attendance:presentAbsentPending', {
                v0: record.presentCount,
                v1: record.absentCount,
                v2: record.pendingCount,
              })}
            </>
          ),
        },
        {
          title: t('attendance:status'),
          key: 'status',
          render: (_, record) => (
            <span className={`status-label ${record.completedAt ? '' : 'is-disabled'}`}>
              <i />
              {record.completedAt ? t('attendance:completed') : t('attendance:inProgress')}
            </span>
          ),
        },
        {
          title: t('attendance:actions'),
          key: 'actions',
          render: (_, record) => (
            <div className="row-actions">
              <Button
                type="text"
                size="small"
                disabled={disabled}
                aria-label={t('attendance:viewAttendanceForAt', {
                  v0: record.className,
                  v1: attendanceTime(record.startedAt),
                })}
                onClick={() => onOpen(record)}
              >
                {t('attendance:viewRecord')}
              </Button>
            </div>
          ),
        },
      ]}
    />
  );
}

export function AttendancePage() {
  useTranslation();
  const classes = useRemoteList<Classroom>(attendanceClassesPath);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('class');
  const recordId = params.get('record');
  const selected = classes.items.find((item) => item.id === selectedId);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState<AppError | null>(null);
  const startLock = useRef(false);
  const busyRef = useRef(false);
  const active = useRef(true);
  const requestIds = useRef(new Map<string, string>());
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const updateBusy = useCallback((next: boolean) => {
    busyRef.current = next;
    setBusy(next);
  }, []);

  function choose(classId: string | null) {
    if (startLock.current || busyRef.current) return;
    setStartError(null);
    setParams(classId ? { class: classId } : {}, { replace: true });
  }

  function navigateToRecord(record: AttendanceRecord) {
    const query = new URLSearchParams();
    if (record.classId) query.set('class', record.classId);
    query.set('record', record.id);
    setParams(query, { replace: true });
  }

  function open(record: AttendanceRecord) {
    if (startLock.current || busyRef.current) return;
    navigateToRecord(record);
  }

  async function start() {
    if (!selected || startLock.current || busyRef.current) return;
    const startedFrom = window.location.href;
    startLock.current = true;
    setStarting(true);
    setStartError(null);
    let requestId = requestIds.current.get(selected.id);
    if (!requestId) {
      requestId = crypto.randomUUID();
      requestIds.current.set(selected.id, requestId);
    }
    try {
      const record = await attendanceApi.start({ classId: selected.id, requestId });
      requestIds.current.delete(selected.id);
      if (active.current && window.location.href === startedFrom) navigateToRecord(record);
    } catch (cause) {
      if (active.current && window.location.href === startedFrom)
        setStartError(normalizeError(cause));
    } finally {
      startLock.current = false;
      if (active.current) setStarting(false);
    }
  }

  return (
    <div className="classes-layout attendance-layout">
      <aside className="surface class-picker" aria-label={t('attendance:attendanceClass')}>
        <div className="class-picker-heading">
          <h2>{t('attendance:selectClass')}</h2>
          <span>{t('attendance:classes', { v0: classes.items.length })}</span>
        </div>
        <Button
          className="attendance-all-records"
          type={selectedId ? 'text' : 'default'}
          disabled={starting || busy}
          onClick={() => choose(null)}
        >
          <History size={16} />
          {t('attendance:allAttendanceRecords')}
        </Button>
        {classes.error && (
          <ErrorNotice message={classes.error} retry={() => void classes.reload()} />
        )}
        {classes.loading && (
          <div className="class-picker-loading" role="status">
            <Spin size="small" />
            {t('attendance:loadingClasses')}
          </div>
        )}
        <nav
          className="class-picker-list"
          aria-label={t('attendance:attendanceClassList')}
          aria-busy={classes.loading}
        >
          {classes.items.map((classroom) => (
            <Button
              key={classroom.id}
              type="text"
              className={`class-choice ${selectedId === classroom.id ? 'selected' : ''}`}
              aria-current={selectedId === classroom.id ? 'true' : undefined}
              disabled={starting || busy}
              onClick={() => choose(classroom.id)}
            >
              <GraduationCap size={18} aria-hidden="true" />
              <span className="class-choice-name">{classroom.name}</span>
              <span className="class-choice-count">
                {t('attendance:students', { v0: classroom.studentCount })}
              </span>
            </Button>
          ))}
          {!classes.loading && !classes.error && !classes.items.length && (
            <EmptyState description={t('attendance:noClassesYetCreateAClassAndAddStudents')} />
          )}
        </nav>
        <p className="class-privacy-note">
          {t('attendance:attendanceRecordsArePrivateToThisAccount')}
        </p>
      </aside>
      <section
        className="class-detail attendance-detail"
        aria-label={t('attendance:attendanceRollCall')}
      >
        {recordId ? (
          <AttendanceSession
            key={recordId}
            recordId={recordId}
            onBusyChange={updateBusy}
            onBack={() => choose(selectedId)}
          />
        ) : (
          <>
            <div className="surface attendance-start">
              <div className="attendance-start-icon">
                <ClipboardCheck size={26} aria-hidden="true" />
              </div>
              <div>
                <h2>{selected?.name ?? t('attendance:startAttendanceWithAClass')}</h2>
                <p>
                  {selected
                    ? t('attendance:studentsAnExistingSessionWillResume', {
                        v0: selected.studentCount,
                      })
                    : t('attendance:chooseAClassOnTheLeftPressYFor')}
                </p>
              </div>
              {selected && (
                <Button
                  type="primary"
                  loading={starting}
                  disabled={selected.studentCount === 0 || classes.loading}
                  onClick={() => void start()}
                >
                  <Play size={15} />
                  {t('attendance:startAttendance')}
                </Button>
              )}
              {selected?.studentCount === 0 && (
                <p className="attendance-empty-roster">
                  {t('attendance:thisClassHasNoStudentsAddStudentsBeforeStarting')}
                </p>
              )}
            </div>
            {startError && <ErrorNotice message={startError} retry={() => void start()} />}
            <AttendanceHistory
              key={selectedId ?? 'all'}
              classId={selectedId}
              onOpen={open}
              disabled={starting || busy}
            />
          </>
        )}
      </section>
    </div>
  );
}
