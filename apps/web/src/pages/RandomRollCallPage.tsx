import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ListBox, Select, Spinner, Table } from '@heroui/react';
import {
  GraduationCap,
  Maximize,
  Minimize,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Users,
  X,
} from 'lucide-react';
import type { Classroom, RandomRollCallStudent } from '@halfacre/contracts';
import { useSearchParams } from 'react-router-dom';
import { errorMessage } from '../api';
import { AppModal, EmptyState, ErrorNotice } from '../components';
import { DataTable, ListToolbar, TablePagination } from '../framework/DataTable';
import { useRemoteList } from '../hooks/useRemoteList';
import { useSession } from '../session';
import { DrawStage } from '../random-roll-call/DrawStage';
import {
  createRandomRollCallState,
  drawRandomStudent,
  getEligibleStudents,
  randomRollCallStorageKey,
  readRandomRollCallState,
  saveRandomRollCallState,
  type RandomRollCallState,
} from '../random-roll-call/state';
import './random-roll-call.css';

const modes = [
  { id: 'unique', name: '不重复点名', description: '点过的同学不再参与，全部点完后手动重新开始。' },
  {
    id: 'random',
    name: '完全随机',
    description: '每次从全班等概率抽取，同一位同学可能连续被点到。',
  },
] as const;
const themes = [
  { id: 'default', name: '默认主题', description: '清新课堂' },
  { id: 'cosmos', name: '星空抽卡', description: '让星光替你选择' },
  { id: 'apple', name: '下一个是谁', description: '接住这颗幸运苹果' },
] as const;

function readLocal(accountId: string, classId: string) {
  try {
    return { value: readRandomRollCallState(window.localStorage, accountId, classId), error: null };
  } catch (cause) {
    return { value: createRandomRollCallState(), error: errorMessage(cause) };
  }
}

function RandomSession({
  accountId,
  classroom,
  students,
  disabled,
  onBusyChange,
}: {
  accountId: string;
  classroom: Classroom;
  students: RandomRollCallStudent[];
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const [initial] = useState(() => readLocal(accountId, classroom.id));
  const [state, setState] = useState(initial.value);
  const [storageError, setStorageError] = useState<string | null>(initial.error);
  const [drawing, setDrawing] = useState(false);
  const [pending, setPending] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [showRoster, setShowRoster] = useState(false);
  const [page, setPage] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [fullscreenNote, setFullscreenNote] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const rosterButton = useRef<HTMLButtonElement>(null);
  const active = useRef(false);
  const busy = useRef(false);
  const syncNeeded = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storageKey = randomRollCallStorageKey(accountId, classroom.id);

  function sync() {
    const next = readLocal(accountId, classroom.id);
    setStorageError(next.error);
    if (!next.error) setState(next.value);
  }

  useEffect(() => {
    active.current = true;
    const panelElement = panel.current;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey && event.key !== null) return;
      if (busy.current) syncNeeded.current = true;
      else sync();
    };
    const onFocus = () => {
      if (busy.current) syncNeeded.current = true;
      else sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onFocus);
    return () => {
      active.current = false;
      onBusyChange(false);
      if (timer.current) clearTimeout(timer.current);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
      if (document.fullscreenElement === panelElement)
        void document.exitFullscreen().catch(() => {});
    };
  }, [storageKey, onBusyChange]);

  useEffect(() => {
    const onChange = () => {
      setFullscreen(document.fullscreenElement === panel.current);
      if (!document.fullscreenElement) fullscreenButton.current?.focus();
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      // A disabled draw button can move focus to body. Keep window fullscreen
      // keyboard handling at document level, while HeroUI owns open overlays.
      if (event.defaultPrevented || resetOpen || modeOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setExpanded(false);
        setFullscreenNote(null);
        fullscreenButton.current?.focus();
      }
      if (event.key === 'Tab') {
        const controls = [
          ...(panel.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [tabindex="0"]',
          ) ?? []),
        ].filter(
          (element) =>
            element.getClientRects().length > 0 &&
            !element.closest('[inert], [aria-hidden="true"]'),
        );
        const first = controls[0];
        const last = controls.at(-1);
        if (!panel.current?.contains(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [expanded, resetOpen, modeOpen]);

  async function toggleFullscreen() {
    setFullscreenNote(null);
    if (expanded) {
      setExpanded(false);
      fullscreenButton.current?.focus();
      return;
    }
    if (document.fullscreenElement === panel.current) {
      try {
        await document.exitFullscreen();
      } catch {
        setFullscreenNote('退出全屏失败，请按 Esc。');
      }
      return;
    }
    try {
      setShowRoster(matchMedia('(min-width: 960px)').matches);
      if (!panel.current?.requestFullscreen) throw new Error('unsupported');
      await panel.current.requestFullscreen();
    } catch {
      if (!active.current) return;
      setExpanded(true);
      setFullscreenNote('已展开为窗口全屏，可按 Esc 退出。');
      fullscreenButton.current?.focus();
    }
  }

  // Persist inside a cross-tab lock before revealing or animating a result.
  async function change(
    update: (current: RandomRollCallState) => RandomRollCallState | null,
    animate = false,
    reset = false,
  ) {
    if (busy.current || disabled) return;
    busy.current = true;
    onBusyChange(true);
    setPending(true);
    try {
      const commit = () => {
        if (!active.current) return null;
        let current: RandomRollCallState;
        try {
          current = readRandomRollCallState(window.localStorage, accountId, classroom.id);
        } catch (cause) {
          if (!reset) throw cause;
          current = state;
        }
        const next = update(current);
        if (next) saveRandomRollCallState(window.localStorage, accountId, classroom.id, next);
        return next;
      };
      const next = navigator.locks ? await navigator.locks.request(storageKey, commit) : commit();
      if (!active.current) return;
      setStorageError(null);
      if (next) {
        setState(next);
        setResetOpen(false);
        setPage(1);
        if (animate) {
          setDrawing(true);
          const duration = matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 120
            : next.theme === 'default'
              ? 1600
              : 3600;
          timer.current = setTimeout(() => {
            if (!active.current) return;
            busy.current = false;
            onBusyChange(false);
            setDrawing(false);
            setPending(false);
            if (syncNeeded.current) {
              syncNeeded.current = false;
              sync();
            }
          }, duration);
          return;
        }
      } else sync();
    } catch (cause) {
      if (active.current) setStorageError(errorMessage(cause));
    }
    busy.current = false;
    onBusyChange(false);
    if (active.current) {
      setPending(false);
      if (syncNeeded.current) {
        syncNeeded.current = false;
        sync();
      }
    }
  }

  const eligible = getEligibleStudents(state, students);
  const latest = state.history.at(-1) ?? null;
  const history = (drawing ? state.history.slice(0, -1) : [...state.history]).reverse();
  const totalPages = Math.max(1, Math.ceil(history.length / 10));
  const currentPage = Math.min(page, totalPages);
  const uniqueCount = new Set(state.history.map((entry) => entry.id)).size;
  const blocked = disabled || pending || Boolean(storageError);
  const isFullscreen = fullscreen || expanded;
  const calledStudents = new Map<
    string,
    { student: RandomRollCallState['history'][number]; count: number }
  >();
  for (const entry of history) {
    const previous = calledStudents.get(entry.id);
    if (previous) previous.count += 1;
    else calledStudents.set(entry.id, { student: entry, count: 1 });
  }

  return (
    <>
      <section
        ref={panel}
        className={`random-panel surface ${expanded ? 'random-expanded' : ''}`}
        aria-label="随机点名舞台"
      >
        <div className="random-panel-tools">
          <div className="random-panel-header">
            <div className="random-panel-title">
              <h2>{classroom.name}</h2>
              <p>
                {students.length} 位同学 · {modes.find((mode) => mode.id === state.mode)?.name}
              </p>
            </div>
            <div className="random-panel-actions">
              <Button
                ref={rosterButton}
                variant={showRoster ? 'secondary' : 'ghost'}
                size="sm"
                aria-label={showRoster ? '收起已点名单' : '查看已点名单'}
                aria-expanded={showRoster}
                aria-controls="random-called-roster"
                onPress={() => setShowRoster(!showRoster)}
              >
                <Users size={16} />
                <span>
                  {showRoster ? '收起名单' : '已点名单'} · {calledStudents.size}
                </span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                isDisabled={pending || disabled}
                onPress={() => setResetOpen(true)}
              >
                <RotateCcw size={15} />
                重新开始本班点名
              </Button>
              <Button
                ref={fullscreenButton}
                variant="ghost"
                size="sm"
                aria-label={isFullscreen ? '退出全屏' : '全屏点名'}
                onPress={() => void toggleFullscreen()}
              >
                {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
                {isFullscreen ? '退出全屏' : '全屏'}
              </Button>
            </div>
          </div>
          <div className="random-settings">
            <div className="random-field">
              <span id="random-mode-label">点名模式</span>
              <Select
                aria-labelledby="random-mode-label"
                value={state.mode}
                isDisabled={blocked}
                isOpen={modeOpen}
                onOpenChange={setModeOpen}
                onChange={(value) => {
                  if (value === 'unique' || value === 'random')
                    void change((current) => ({ ...current, mode: value }));
                }}
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover
                  UNSTABLE_portalContainer={isFullscreen ? (panel.current ?? undefined) : undefined}
                >
                  <ListBox>
                    {modes.map((mode) => (
                      <ListBox.Item id={mode.id} key={mode.id} textValue={mode.name}>
                        {mode.name}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
            <div className="random-theme-field">
              <span id="random-theme-label">场景主题</span>
              <div className="random-themes" role="group" aria-labelledby="random-theme-label">
                {themes.map((theme) => (
                  <Button
                    key={theme.id}
                    variant={state.theme === theme.id ? 'secondary' : 'ghost'}
                    aria-pressed={state.theme === theme.id}
                    isDisabled={blocked}
                    onPress={() => void change((current) => ({ ...current, theme: theme.id }))}
                  >
                    <span className={`random-theme-swatch ${theme.id}`} aria-hidden="true" />
                    <span>
                      {theme.name}
                      <small>{theme.description}</small>
                    </span>
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </div>
        {storageError && (
          <ErrorNotice
            message={`${storageError} 点名已暂停，请重试或使用上方按钮重新开始本班点名。`}
            retry={sync}
          />
        )}
        {fullscreenNote && (
          <p className="random-fullscreen-note" role="status">
            {fullscreenNote}
          </p>
        )}
        <div className={`random-workbench ${showRoster ? 'has-roster' : ''}`}>
          <div className="random-presentation">
            <DrawStage
              theme={state.theme}
              drawing={drawing}
              student={latest}
              drawKey={latest?.drawId ?? 'ready'}
              candidates={eligible.length}
              roster={students}
            />
            <div className="random-draw-controls">
              <div>
                <strong>
                  {state.mode === 'unique'
                    ? `还有 ${eligible.length} 人未点到`
                    : `每次从 ${students.length} 人中抽取`}
                </strong>
                <p>{modes.find((mode) => mode.id === state.mode)?.description}</p>
              </div>
              <Button
                size="lg"
                isDisabled={blocked || eligible.length === 0}
                aria-busy={drawing}
                onPress={() => void change((current) => drawRandomStudent(current, students), true)}
              >
                <Shuffle size={20} />
                {drawing ? '正在随机点名…' : '随机点名'}
              </Button>
            </div>
            {!eligible.length && (
              <p className="random-end-note">
                {students.length
                  ? '本班已全部点过，可使用上方按钮重新开始，或切换为完全随机。'
                  : '班级中还没有学生，请先添加学生。'}
              </p>
            )}
          </div>
          <aside
            className="random-called-roster"
            id="random-called-roster"
            aria-label="已点名单"
            hidden={!showRoster}
          >
            <div className="random-called-heading">
              <div>
                <h3>本轮已点名单</h3>
                <p>
                  已点到 {calledStudents.size} 人 · 共 {history.length} 次
                </p>
              </div>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="关闭已点名单，返回点名"
                onPress={() => {
                  setShowRoster(false);
                  rosterButton.current?.focus();
                }}
              >
                <X size={16} />
              </Button>
            </div>
            <ul className="random-called-list" aria-label="本轮已点同学" tabIndex={0}>
              {[...calledStudents.values()].map(({ student, count }) => (
                <li key={student.id}>
                  <div>
                    <strong>{student.name}</strong>
                    <small>
                      {student.studentNumber ? `学号 ${student.studentNumber}` : '未设置学号'}
                    </small>
                  </div>
                  <span>{count} 次</span>
                </li>
              ))}
              {!calledStudents.size && (
                <li className="random-called-empty">还没有点到同学，开始点名后会显示在这里。</li>
              )}
            </ul>
            <p className="random-called-note">按最近点到排序，同一位同学合并计数。</p>
          </aside>
        </div>
        <AppModal
          open={resetOpen}
          onClose={() => setResetOpen(false)}
          title="重新开始本班点名？"
          description={`将清空“${classroom.name}”在此浏览器中的随机点名记录，所有同学重新参与。模式和主题保留，其他班级不受影响。`}
          busy={pending}
          portalContainer={isFullscreen ? (panel.current ?? undefined) : undefined}
        >
          {storageError && <ErrorNotice message={storageError} />}
          <div className="modal-actions">
            <Button variant="secondary" isDisabled={pending} onPress={() => setResetOpen(false)}>
              取消
            </Button>
            <Button
              variant="danger"
              isPending={pending}
              onPress={() => void change((current) => ({ ...current, history: [] }), false, true)}
            >
              确认重新开始
            </Button>
          </div>
        </AppModal>
      </section>
      <DataTable
        label="随机点名记录"
        toolbar={
          <ListToolbar
            summary={
              <span>
                共 {state.history.length} 次 · 点到 {uniqueCount} 人
              </span>
            }
          />
        }
        pagination={
          totalPages > 1 && (
            <TablePagination
              total={history.length}
              page={currentPage}
              pageSize={10}
              onPageChange={setPage}
            />
          )
        }
        footnote="记录只保存在当前浏览器，刷新或关闭网页后仍保留；手动重新开始会清空本班记录。清除浏览器站点数据也会删除记录。"
      >
        <Table.Header>
          <Table.Column isRowHeader>姓名</Table.Column>
          <Table.Column>学号</Table.Column>
          <Table.Column>抽取时间</Table.Column>
          <Table.Column>次序</Table.Column>
        </Table.Header>
        <Table.Body
          items={history.slice((currentPage - 1) * 10, currentPage * 10)}
          renderEmptyState={() => <EmptyState description="还没有点名记录，下一位会是谁？" />}
        >
          {(entry) => (
            <Table.Row id={entry.drawId}>
              <Table.Cell>
                <strong>{entry.name}</strong>
              </Table.Cell>
              <Table.Cell>{entry.studentNumber || '—'}</Table.Cell>
              <Table.Cell>
                <time dateTime={entry.drawnAt}>
                  {new Date(entry.drawnAt).toLocaleString('zh-CN', { hour12: false })}
                </time>
              </Table.Cell>
              <Table.Cell>第 {state.history.indexOf(entry) + 1} 次</Table.Cell>
            </Table.Row>
          )}
        </Table.Body>
      </DataTable>
    </>
  );
}

function ClassSession({ accountId, classroom }: { accountId: string; classroom: Classroom }) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const updateBusy = useCallback((value: boolean) => {
    busyRef.current = value;
    setBusy(value);
  }, []);
  const roster = useRemoteList<RandomRollCallStudent>(
    `/random-roll-call/classes/${encodeURIComponent(classroom.id)}/students`,
  );
  return (
    <div className="random-session">
      <div className="random-roster-note">
        <span>使用当前班级名册，切换主题与模式不会清空记录。</span>
        <Button
          variant="ghost"
          size="sm"
          isDisabled={roster.loading || busy}
          onPress={() => {
            if (!busyRef.current) void roster.reload();
          }}
        >
          <RefreshCw size={14} />
          更新名册
        </Button>
      </div>
      {roster.error ? (
        <ErrorNotice message={roster.error} retry={() => void roster.reload()} />
      ) : roster.hasLoaded ? (
        <RandomSession
          accountId={accountId}
          classroom={classroom}
          students={roster.items}
          disabled={roster.loading}
          onBusyChange={updateBusy}
        />
      ) : (
        <div className="random-loading" role="status">
          <Spinner />
          正在加载班级名册…
        </div>
      )}
    </div>
  );
}

export function RandomRollCallPage() {
  const { user } = useSession();
  const classes = useRemoteList<Classroom>('/random-roll-call/classes');
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('class');
  const selected = classes.items.find((item) => item.id === selectedId);
  return (
    <div className="random-page">
      <div className="random-intro">
        <div className="random-intro-icon">
          <Shuffle size={23} />
        </div>
        <div>
          <h2>把下一次发言，交给一点惊喜</h2>
          <p>选一个班级，让每位同学都有被看见的机会。</p>
        </div>
        <span className="random-local-badge">本地保存 · 手动重开</span>
      </div>
      <div className="random-class-select surface">
        <GraduationCap size={22} aria-hidden="true" />
        <Select
          aria-label="随机点名班级"
          placeholder="选择一个班级开始"
          value={selected?.id ?? null}
          isDisabled={classes.loading || Boolean(classes.error)}
          onChange={(value) => setParams(value ? { class: String(value) } : {}, { replace: true })}
        >
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {classes.items.map((classroom) => (
                <ListBox.Item key={classroom.id} id={classroom.id} textValue={classroom.name}>
                  {classroom.name}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <span>{selected ? `${selected.studentCount} 位同学` : '每个班级独立记录'}</span>
        <Button
          variant="ghost"
          size="sm"
          isDisabled={classes.loading}
          aria-label="刷新随机点名班级"
          onPress={() => void classes.reload()}
        >
          <RefreshCw size={15} />
        </Button>
      </div>
      {classes.error && <ErrorNotice message={classes.error} retry={() => void classes.reload()} />}
      {classes.loading && <p role="status">正在加载班级…</p>}
      {!classes.error && selected && user ? (
        <ClassSession key={selected.id} accountId={user.id} classroom={selected} />
      ) : (
        !classes.loading &&
        !classes.error && (
          <div className="surface random-welcome">
            <EmptyState
              description={
                classes.items.length
                  ? '选择上方班级，开始随机点名。'
                  : '暂无班级，请先在班级管理中创建班级并添加学生。'
              }
            />
          </div>
        )
      )}
    </div>
  );
}
