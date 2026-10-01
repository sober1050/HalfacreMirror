import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Spinner, Table } from '@heroui/react';
import { ClipboardCheck, GraduationCap, History, Play, RefreshCw } from 'lucide-react';
import type { AttendanceDetail, AttendanceRecord, Classroom } from '@halfacre/contracts';
import { useSearchParams } from 'react-router-dom';
import { errorMessage, request } from '../api';
import { EmptyState, ErrorNotice } from '../components';
import { DataTable } from '../framework/DataTable';
import { useRemoteList } from '../hooks/useRemoteList';
import { AttendanceSession, attendanceTime } from './AttendanceSession';
import './classes.css';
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
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const basePath = classId ? `/attendance?classId=${encodeURIComponent(classId)}` : '/attendance';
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
    void records.search(query.size ? `/attendance?${query}` : '/attendance');
  }

  return (
    <DataTable
      label="点名记录"
      loading={records.loading}
      error={records.error}
      onRetry={() => void records.reload()}
      toolbar={
        <div className="attendance-history-toolbar">
          <h2>点名记录</h2>
          <div className="attendance-history-actions">
            <label className="attendance-status-filter">
              <span>记录状态</span>
              <select value={status} onChange={(event) => filter(event.target.value)}>
                <option value="">全部状态</option>
                <option value="in_progress">进行中</option>
                <option value="completed">已完成</option>
              </select>
            </label>
            <Button variant="secondary" size="sm" onPress={() => void records.reload()}>
              <RefreshCw size={14} />
              刷新记录
            </Button>
          </div>
        </div>
      }
      pagination={
        pages > 1 && (
          <>
            <span>
              第 {currentPage} / {pages} 页
            </span>
            <Button
              variant="secondary"
              size="sm"
              isDisabled={currentPage === 1}
              onPress={() => setPage(currentPage - 1)}
            >
              上一页
            </Button>
            <Button
              variant="secondary"
              size="sm"
              isDisabled={currentPage === pages}
              onPress={() => setPage(currentPage + 1)}
            >
              下一页
            </Button>
          </>
        )
      }
      footnote="记录保留开始点名时的班级与学生信息，可在之后补填缺勤原因或更正出勤状态。"
    >
      <Table.Header>
        <Table.Column isRowHeader>班级</Table.Column>
        <Table.Column>开始时间</Table.Column>
        <Table.Column>出勤情况</Table.Column>
        <Table.Column>状态</Table.Column>
        <Table.Column>操作</Table.Column>
      </Table.Header>
      <Table.Body
        items={records.items.slice((currentPage - 1) * pageSize, currentPage * pageSize)}
        renderEmptyState={() => (
          <EmptyState description={records.loading ? '正在读取点名记录' : '暂无点名记录'} />
        )}
      >
        {(record) => (
          <Table.Row id={record.id}>
            <Table.Cell>
              <strong className="attendance-class-name">{record.className}</strong>
              {!record.classId && <span className="muted">班级已删除</span>}
            </Table.Cell>
            <Table.Cell>
              <time dateTime={record.startedAt}>{attendanceTime(record.startedAt)}</time>
            </Table.Cell>
            <Table.Cell>
              <span className="attendance-count-text">
                来了 {record.presentCount} · 没来 {record.absentCount} · 待点 {record.pendingCount}
              </span>
            </Table.Cell>
            <Table.Cell>
              <span className={`attendance-status ${record.completedAt ? 'completed' : 'pending'}`}>
                {record.completedAt ? '已完成' : '进行中'}
              </span>
            </Table.Cell>
            <Table.Cell>
              <Button
                variant="ghost"
                size="sm"
                isDisabled={disabled}
                aria-label={`查看${record.className} ${attendanceTime(record.startedAt)}的点名记录`}
                onPress={() => onOpen(record)}
              >
                查看记录
              </Button>
            </Table.Cell>
          </Table.Row>
        )}
      </Table.Body>
    </DataTable>
  );
}

export function AttendancePage() {
  const classes = useRemoteList<Classroom>('/attendance/classes');
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('class');
  const recordId = params.get('record');
  const selected = classes.items.find((item) => item.id === selectedId);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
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
      const record = await request<AttendanceDetail>('/attendance', {
        method: 'POST',
        body: { classId: selected.id, requestId },
      });
      requestIds.current.delete(selected.id);
      if (active.current && window.location.href === startedFrom) navigateToRecord(record);
    } catch (cause) {
      if (active.current && window.location.href === startedFrom)
        setStartError(errorMessage(cause));
    } finally {
      startLock.current = false;
      if (active.current) setStarting(false);
    }
  }

  return (
    <div className="classes-layout attendance-layout">
      <aside className="surface class-picker" aria-label="点名班级">
        <div className="class-picker-heading">
          <h2>选择班级</h2>
          <span>{classes.items.length} 个</span>
        </div>
        <Button
          className="attendance-all-records"
          variant={selectedId ? 'ghost' : 'secondary'}
          isDisabled={starting || busy}
          onPress={() => choose(null)}
        >
          <History size={16} />
          全部点名记录
        </Button>
        {classes.error && (
          <ErrorNotice message={classes.error} retry={() => void classes.reload()} />
        )}
        {classes.loading && (
          <div className="class-picker-loading" role="status">
            <Spinner size="sm" />
            正在加载班级…
          </div>
        )}
        <nav className="class-picker-list" aria-label="点名班级列表" aria-busy={classes.loading}>
          {classes.items.map((classroom) => (
            <Button
              key={classroom.id}
              variant="ghost"
              className={`class-choice ${selectedId === classroom.id ? 'selected' : ''}`}
              aria-current={selectedId === classroom.id ? 'true' : undefined}
              isDisabled={starting || busy}
              onPress={() => choose(classroom.id)}
            >
              <GraduationCap size={18} aria-hidden="true" />
              <span className="class-choice-name">{classroom.name}</span>
              <span className="class-choice-count">{classroom.studentCount} 人</span>
            </Button>
          ))}
          {!classes.loading && !classes.error && !classes.items.length && (
            <EmptyState description="暂无班级，请先在班级管理中创建班级和学生。" />
          )}
        </nav>
        <p className="class-privacy-note">点名记录仅当前账户可见</p>
      </aside>
      <section className="class-detail attendance-detail" aria-label="出勤点名">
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
                <h2>{selected?.name ?? '从一个班级开始点名'}</h2>
                <p>
                  {selected
                    ? `共 ${selected.studentCount} 名学生 · 已有进行中的点名会直接继续`
                    : '选择左侧班级，按 Y 记录来了，按 N 记录没来。'}
                </p>
              </div>
              {selected && (
                <Button
                  isPending={starting}
                  isDisabled={selected.studentCount === 0 || classes.loading}
                  onPress={() => void start()}
                >
                  <Play size={15} />
                  开始点名
                </Button>
              )}
              {selected?.studentCount === 0 && (
                <p className="attendance-empty-roster">
                  班级中还没有学生，请先添加学生后再开始点名。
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
