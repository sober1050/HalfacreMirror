import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Label, Spinner, Table, TextArea, TextField } from '@heroui/react';
import { ArrowLeft, Check, CheckCheck, Clock3, Pencil, X } from 'lucide-react';
import type { AttendanceDetail, AttendanceEntry, AttendanceStatus } from '@halfacre/contracts';
import { errorMessage, request } from '../api';
import { AppModal, EmptyState, ErrorNotice } from '../components';
import { DataTable } from '../framework/DataTable';

export function attendanceTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(value));
}

const statusLabels: Record<AttendanceStatus, string> = {
  pending: '待点名',
  present: '来了',
  absent: '没来',
};
type RecordedStatus = Exclude<AttendanceStatus, 'pending'>;
type EntryChange = { status?: RecordedStatus; absenceReason?: string };
type FailedAction = { message: string; retry: () => void };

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
  return Boolean(
    document.querySelector(
      '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"], [role="menu"]',
    ),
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
  const [record, setRecord] = useState<AttendanceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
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
  const path = `/attendance/${encodeURIComponent(recordId)}`;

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
      const next = await request<AttendanceDetail>(path, { signal: abort.signal });
      if (!isCurrent()) return;
      setRecord(next);
      setCurrentId(next.entries.find((entry) => entry.status === 'pending')?.id ?? null);
    } catch (cause) {
      if (isCurrent()) setLoadError(errorMessage(cause));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [path]);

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
      const next = await request<AttendanceDetail>(
        `${path}/entries/${encodeURIComponent(entryId)}`,
        { method: 'PATCH', body: change },
      );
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
          message: errorMessage(cause),
          retry: () => void saveEntry(entryId, change, advance),
        });
    } finally {
      release();
    }
  }

  async function complete() {
    if (!record || record.pendingCount > 0 || !acquire()) return;
    try {
      const next = await request<AttendanceDetail>(`${path}/complete`, { method: 'POST' });
      if (active.current) {
        setRecord(next);
        setCurrentId(null);
      }
    } catch (cause) {
      if (active.current)
        setFailure({ message: errorMessage(cause), retry: () => void complete() });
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
        <Button variant="ghost" isDisabled={pending} onPress={onBack}>
          <ArrowLeft size={16} />
          返回点名记录
        </Button>
        {record && (
          <span className={`attendance-status ${record.completedAt ? 'completed' : 'pending'}`}>
            {record.completedAt ? '已完成' : '进行中'}
          </span>
        )}
      </div>
      {loading && (
        <div className="surface table-loading" role="status">
          <Spinner size="sm" />
          正在读取点名记录…
        </div>
      )}
      {loadError && <ErrorNotice message={loadError} retry={() => void load()} />}
      {record && !loading && (
        <>
          <section className="surface attendance-summary" aria-label="本次点名概况">
            <div className="attendance-summary-heading">
              <h2>{record.className}</h2>
              {!record.classId && <span className="muted">班级已删除</span>}
            </div>
            <p className="attendance-started">
              <Clock3 size={14} aria-hidden="true" />
              开始时间 <time dateTime={record.startedAt}>{attendanceTime(record.startedAt)}</time>
            </p>
            <div className="attendance-counts" aria-live="polite">
              <span>
                <strong>{record.totalCount}</strong>总人数
              </span>
              <span className="present">
                <strong>{record.presentCount}</strong>来了
              </span>
              <span className="absent">
                <strong>{record.absentCount}</strong>没来
              </span>
              <span>
                <strong>{record.pendingCount}</strong>待点名
              </span>
            </div>
          </section>
          {!editing && failure && <ErrorNotice message={failure.message} retry={failure.retry} />}
          {!record.completedAt && (
            <section
              className="surface attendance-rollcall"
              aria-label="当前点名学生"
              ref={cardRef}
              tabIndex={-1}
            >
              {current ? (
                <>
                  <div className="attendance-progress">
                    <span>
                      当前学生 · 第{' '}
                      {record.entries.findIndex((entry) => entry.id === current.id) + 1} /{' '}
                      {record.totalCount} 位
                    </span>
                    <span>{record.totalCount - record.pendingCount} 人已记录</span>
                  </div>
                  <div className="attendance-student" aria-live="polite" aria-atomic="true">
                    <h3>{current.name}</h3>
                    <p>{current.studentNumber ? `学号 ${current.studentNumber}` : '未填写学号'}</p>
                  </div>
                  <div className="attendance-mark-actions">
                    <Button
                      isDisabled={pending}
                      onPress={() => void saveEntry(current.id, { status: 'present' }, true)}
                      aria-label="来了（Y）"
                    >
                      <Check size={20} />
                      来了<kbd>Y</kbd>
                    </Button>
                    <Button
                      variant="danger-soft"
                      isDisabled={pending}
                      onPress={() => void saveEntry(current.id, { status: 'absent' }, true)}
                      aria-label="没来（N）"
                    >
                      <X size={20} />
                      没来<kbd>N</kbd>
                    </Button>
                  </div>
                  <p className="attendance-shortcut-hint" role="status">
                    {pending
                      ? '正在保存，请稍候…'
                      : '按 Y / N 或点击按钮记录，保存后自动下一位。缺勤原因可以之后补填。'}
                  </p>
                </>
              ) : (
                <div className="attendance-all-marked">
                  <CheckCheck size={32} aria-hidden="true" />
                  <h3>所有学生已点名</h3>
                  <p>确认下方记录后，点击「完成点名」。缺勤原因可以稍后补填。</p>
                </div>
              )}
              <div className="attendance-complete">
                <span>每条记录自动保存，离开后可继续点名。</span>
                <Button
                  variant="secondary"
                  isDisabled={pending || record.pendingCount > 0}
                  onPress={() => void complete()}
                >
                  完成点名
                </Button>
              </div>
            </section>
          )}
          <DataTable
            label="本次点名明细"
            toolbar={
              <div className="attendance-history-toolbar">
                <h2>点名明细</h2>
                <span className="muted">点击记录可更正出勤，缺勤原因可随时补填</span>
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
          >
            <Table.Header>
              <Table.Column>学号</Table.Column>
              <Table.Column isRowHeader>姓名</Table.Column>
              <Table.Column>出勤状态</Table.Column>
              <Table.Column>缺勤原因</Table.Column>
              <Table.Column>操作</Table.Column>
            </Table.Header>
            <Table.Body
              items={record.entries.slice((currentPage - 1) * 10, currentPage * 10)}
              renderEmptyState={() => <EmptyState description="本次点名没有学生" />}
            >
              {(entry) => (
                <Table.Row id={entry.id}>
                  <Table.Cell>
                    <span className="student-number">{entry.studentNumber || '—'}</span>
                  </Table.Cell>
                  <Table.Cell>
                    <strong className="student-name">{entry.name}</strong>
                  </Table.Cell>
                  <Table.Cell>
                    <span className={`attendance-status ${entry.status}`}>
                      {statusLabels[entry.status]}
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    <span className="attendance-reason">
                      {entry.status === 'absent'
                        ? entry.absenceReason || <span className="muted">待补填</span>
                        : '—'}
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    {entry.status === 'pending' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        isDisabled={pending}
                        aria-label={`点名${entry.name}`}
                        onPress={() => {
                          setCurrentId(entry.id);
                          setFailure(null);
                          cardRef.current?.focus();
                          cardRef.current?.scrollIntoView({ block: 'nearest' });
                        }}
                      >
                        点名
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        isDisabled={pending}
                        aria-label={
                          entry.status === 'absent'
                            ? `${entry.absenceReason ? '编辑' : '填写'}${entry.name}缺勤原因`
                            : `修改${entry.name}点名记录`
                        }
                        onPress={() => edit(entry)}
                      >
                        <Pencil size={14} />
                        {entry.status === 'absent'
                          ? entry.absenceReason
                            ? '编辑记录'
                            : '补填原因'
                          : '修改记录'}
                      </Button>
                    )}
                  </Table.Cell>
                </Table.Row>
              )}
            </Table.Body>
          </DataTable>
        </>
      )}
      <AppModal
        title="修改点名记录"
        open={editing !== null}
        onClose={closeEditor}
        busy={pending}
        description={
          editing
            ? `${editing.name}${editing.studentNumber ? ` · 学号 ${editing.studentNumber}` : ''}`
            : undefined
        }
      >
        {editing && (
          <form className="form-grid" onSubmit={saveCorrection}>
            {failure && <ErrorNotice message={failure.message} retry={failure.retry} />}
            <fieldset className="attendance-edit-status">
              <legend>出勤状态</legend>
              <div>
                <Button
                  type="button"
                  variant={editStatus === 'present' ? 'primary' : 'secondary'}
                  aria-pressed={editStatus === 'present'}
                  isDisabled={pending}
                  onPress={() => setEditStatus('present')}
                >
                  <Check size={16} />
                  来了
                </Button>
                <Button
                  type="button"
                  variant={editStatus === 'absent' ? 'danger' : 'secondary'}
                  aria-pressed={editStatus === 'absent'}
                  isDisabled={pending}
                  onPress={() => setEditStatus('absent')}
                >
                  <X size={16} />
                  没来
                </Button>
              </div>
            </fieldset>
            {editStatus === 'absent' ? (
              <TextField value={reason} onChange={setReason} isDisabled={pending} maxLength={500}>
                <Label>缺勤原因</Label>
                <TextArea rows={4} maxLength={500} placeholder="如病假、事假；可以暂时留空" />
                <p className="field-help">最多 500 字，可在点名完成后继续补填。</p>
              </TextField>
            ) : (
              <p className="field-help">改为「来了」后，原缺勤原因会清空。</p>
            )}
            <div className="form-actions">
              <Button variant="secondary" isDisabled={pending} onPress={closeEditor}>
                取消
              </Button>
              <Button type="submit" isPending={pending}>
                保存记录
              </Button>
            </div>
          </form>
        )}
      </AppModal>
    </>
  );
}
