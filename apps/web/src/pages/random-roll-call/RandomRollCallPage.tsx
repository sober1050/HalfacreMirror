import { useAccess } from '../../hooks/useAccess';
import { Access } from '../../components/Access';
import { useFormatters } from '../../hooks/useFormatters';
import { randomClassesPath, randomStudentsPath } from '../../api/random-roll-call';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError } from '../../common/errors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Select, Spin, type GetRef } from 'antd';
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
import { normalizeError } from '../../api/client';
import { AppModal, EmptyState, ErrorNotice } from '../../components/index';
import { DataTable, ListToolbar } from '../../components/DataTable/index';
import { useRemoteList } from '../../hooks/useRemoteList';
import { useSession } from '../../stores/session';
import { DrawStage } from './components/DrawStage';
import {
  createRandomRollCallState,
  drawRandomStudent,
  getEligibleStudents,
  randomRollCallStorageKey,
  readRandomRollCallState,
  saveRandomRollCallState,
  type RandomRollCallState,
} from './state';
import './random-roll-call.css';

function readLocal(accountId: string, classId: string) {
  try {
    return { value: readRandomRollCallState(window.localStorage, accountId, classId), error: null };
  } catch (cause) {
    return { value: createRandomRollCallState(), error: normalizeError(cause) };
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
  useTranslation();
  const { can } = useAccess();
  const modes = [
    {
      id: 'unique',
      name: t('random-roll-call:noRepeats'),
    },
    {
      id: 'random',
      name: t('random-roll-call:fullyRandom'),
    },
  ] as const;
  const themes = [
    {
      id: 'default',
      name: t('random-roll-call:defaultTheme'),
    },
    {
      id: 'cosmos',
      name: t('random-roll-call:starCards'),
    },
    {
      id: 'apple',
      name: t('random-roll-call:whoIsNext'),
    },
  ] as const;

  const { dateTime } = useFormatters();
  const [initial] = useState(() => readLocal(accountId, classroom.id));
  const [state, setState] = useState(initial.value);
  const [storageError, setStorageError] = useState<AppError | null>(initial.error);
  const [drawing, setDrawing] = useState(false);
  const [pending, setPending] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [showRoster, setShowRoster] = useState(false);
  const [page, setPage] = useState(1);
  const [historySearch, setHistorySearch] = useState('');
  const [submittedHistorySearch, setSubmittedHistorySearch] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [fullscreenNote, setFullscreenNote] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const fullscreenButton = useRef<GetRef<typeof Button>>(null);
  const rosterButton = useRef<GetRef<typeof Button>>(null);
  const active = useRef(false);
  const busy = useRef(false);
  const syncNeeded = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storageKey = randomRollCallStorageKey(accountId, classroom.id);

  const sync = useCallback(() => {
    const next = readLocal(accountId, classroom.id);
    setStorageError(next.error);
    if (!next.error) setState(next.value);
  }, [accountId, classroom.id]);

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
  }, [storageKey, onBusyChange, sync]);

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
      // keyboard handling at document level, while Ant Design owns open overlays.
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
        setFullscreenNote('random-roll-call:unableToExitFullscreenPressEsc');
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
      setFullscreenNote('random-roll-call:expandedToWindowFullscreenPressEscToExit');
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
      if (active.current) setStorageError(normalizeError(cause));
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
  const matchingHistory = state.history.filter((entry) =>
    `${entry.name} ${entry.studentNumber}`.toLocaleLowerCase().includes(submittedHistorySearch),
  );
  const revealedHistory = (drawing ? state.history.slice(0, -1) : [...state.history]).reverse();
  const history = revealedHistory.filter((entry) =>
    `${entry.name} ${entry.studentNumber}`.toLocaleLowerCase().includes(submittedHistorySearch),
  );
  const uniqueCount = new Set(matchingHistory.map((entry) => entry.id)).size;
  const blocked = disabled || pending || Boolean(storageError);
  const isFullscreen = fullscreen || expanded;
  const calledStudents = new Map<
    string,
    { student: RandomRollCallState['history'][number]; count: number }
  >();
  for (const entry of revealedHistory) {
    const previous = calledStudents.get(entry.id);
    if (previous) previous.count += 1;
    else calledStudents.set(entry.id, { student: entry, count: 1 });
  }

  return (
    <>
      <section
        ref={panel}
        className={`random-panel surface ${expanded ? 'random-expanded' : ''}`}
        aria-label={t('random-roll-call:randomRollCallStage')}
      >
        <div className="random-panel-tools">
          <div className="random-panel-header">
            <div className="random-panel-title">
              <h2>{classroom.name}</h2>
              <p>
                {t('random-roll-call:students', {
                  v0: students.length,
                  v1: modes.find((mode) => mode.id === state.mode)?.name,
                })}
              </p>
            </div>
            <div className="random-panel-actions">
              <Button
                ref={rosterButton}
                type="text"
                size="small"
                aria-label={
                  showRoster
                    ? t('random-roll-call:collapseSelectedRoster')
                    : t('random-roll-call:viewSelectedRoster')
                }
                aria-expanded={showRoster}
                aria-controls="random-called-roster"
                onClick={() => setShowRoster(!showRoster)}
              >
                <Users size={16} />
                <span>
                  {showRoster
                    ? t('random-roll-call:collapseRoster')
                    : t('random-roll-call:selectedRoster')}{' '}
                  · {calledStudents.size}
                </span>
              </Button>
              <Access action="random-roll-call.reset">
                <Button
                  icon={<RotateCcw size={15} />}
                  type="default"
                  size="small"
                  disabled={pending || disabled}
                  onClick={() => setResetOpen(true)}
                >
                  {t('random-roll-call:restartThisClass')}
                </Button>
              </Access>
              <Button
                ref={fullscreenButton}
                type="text"
                size="small"
                aria-label={
                  isFullscreen
                    ? t('random-roll-call:exitFullscreen')
                    : t('random-roll-call:fullscreenRollCall')
                }
                onClick={() => void toggleFullscreen()}
              >
                {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
                {isFullscreen
                  ? t('random-roll-call:exitFullscreen')
                  : t('random-roll-call:fullscreen')}
              </Button>
            </div>
          </div>
          <div className="random-settings">
            <div className="random-field">
              <span id="random-mode-label">{t('random-roll-call:selectionMode')}</span>
              <Select
                aria-labelledby="random-mode-label"
                value={state.mode}
                disabled={blocked}
                open={modeOpen}
                onOpenChange={setModeOpen}
                onChange={(value) => {
                  if (value === 'unique' || value === 'random')
                    void change((current) => ({ ...current, mode: value }));
                }}
                getPopupContainer={(trigger) =>
                  isFullscreen ? (panel.current ?? trigger.parentElement!) : document.body
                }
                options={modes.map((mode) => ({ value: mode.id, label: mode.name }))}
              />
            </div>
            <div className="random-theme-field">
              <span id="random-theme-label">{t('random-roll-call:sceneTheme')}</span>
              <div className="random-themes" role="group" aria-labelledby="random-theme-label">
                {themes.map((theme) => (
                  <Button
                    key={theme.id}
                    type="text"
                    aria-pressed={state.theme === theme.id}
                    disabled={blocked}
                    onClick={() => void change((current) => ({ ...current, theme: theme.id }))}
                  >
                    <span className={`random-theme-swatch ${theme.id}`} aria-hidden="true" />
                    <span>{theme.name}</span>
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </div>
        {storageError && <ErrorNotice message={storageError} retry={sync} />}
        {fullscreenNote && (
          <p className="random-fullscreen-note" role="status">
            {t(fullscreenNote)}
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
                    ? t('random-roll-call:remainingStudents', { v0: eligible.length })
                    : t('random-roll-call:eachDrawIncludesStudents', { count: students.length })}
                </strong>
              </div>
              <Access action="random-roll-call.draw">
                <Button
                  icon={<Shuffle size={20} />}
                  type="primary"
                  size="large"
                  disabled={blocked || eligible.length === 0}
                  aria-busy={drawing}
                  onClick={() =>
                    void change((current) => drawRandomStudent(current, students), true)
                  }
                >
                  {drawing
                    ? t('random-roll-call:selectingAStudent')
                    : t('random-roll-call:randomRollCall')}
                </Button>
              </Access>
            </div>
            {!eligible.length && (
              <p className="random-end-note">
                {students.length
                  ? t('random-roll-call:everyoneHasBeenSelectedRestartWithTheButtonAbove')
                  : t('random-roll-call:thisClassHasNoStudentsAddStudentsFirst')}
              </p>
            )}
          </div>
          <aside
            className="random-called-roster"
            id="random-called-roster"
            aria-label={t('random-roll-call:selectedRoster')}
            hidden={!showRoster}
          >
            <div className="random-called-heading">
              <div>
                <h3>{t('random-roll-call:studentsSelectedThisRound')}</h3>
                <p>
                  {t('random-roll-call:selectedStudentsDraws', {
                    v0: calledStudents.size,
                    v1: revealedHistory.length,
                  })}
                </p>
              </div>
              <Button
                shape="circle"
                size="small"
                type="text"
                aria-label={t('random-roll-call:closeSelectedRosterAndReturnToRollCall')}
                onClick={() => {
                  setShowRoster(false);
                  rosterButton.current?.focus();
                }}
              >
                <X size={16} />
              </Button>
            </div>
            <ul
              className="random-called-list"
              aria-label={t('random-roll-call:selectedStudents')}
              tabIndex={0}
            >
              {[...calledStudents.values()].map(({ student, count }) => (
                <li key={student.id}>
                  <div>
                    <strong>{student.name}</strong>
                    <small>
                      {student.studentNumber
                        ? t('random-roll-call:studentNumber', { v0: student.studentNumber })
                        : t('random-roll-call:noStudentNumber')}
                    </small>
                  </div>
                  <span>{t('random-roll-call:draws', { v0: count })}</span>
                </li>
              ))}
              {!calledStudents.size && (
                <li className="random-called-empty">
                  {t('random-roll-call:noStudentsSelectedYetStartADrawToSee')}
                </li>
              )}
            </ul>
          </aside>
        </div>
        <AppModal
          open={resetOpen && can('random-roll-call.reset')}
          onClose={() => setResetOpen(false)}
          title={t('random-roll-call:restartRollCallForThisClass')}
          description={t('random-roll-call:clearRandomRollCallHistoryForInThisBrowser', {
            v0: classroom.name,
          })}
          busy={pending}
          portalContainer={isFullscreen ? (panel.current ?? undefined) : undefined}
        >
          {storageError && <ErrorNotice message={storageError} />}
          <div className="modal-actions">
            <Button type="default" disabled={pending} onClick={() => setResetOpen(false)}>
              {t('random-roll-call:cancel')}
            </Button>
            <Button
              danger
              type="primary"
              loading={pending}
              onClick={() => void change((current) => ({ ...current, history: [] }), false, true)}
            >
              {t('random-roll-call:confirmRestart')}
            </Button>
          </div>
        </AppModal>
      </section>
      <div className="surface management-surface">
        <DataTable
          cacheKey={`random-history:${accountId}`}
          label={t('random-roll-call:randomRollCallHistory')}
          toolbar={
            <ListToolbar
              search={{
                label: t('random-roll-call:searchHistory'),
                placeholder: t('random-roll-call:searchNameOrStudentNumber'),
                value: historySearch,
                onChange: setHistorySearch,
              }}
              onSearch={() => {
                setSubmittedHistorySearch(historySearch.trim().toLocaleLowerCase());
                setPage(1);
              }}
              onReset={() => {
                setHistorySearch('');
                setSubmittedHistorySearch('');
                setPage(1);
              }}
            />
          }
          pagination={{
            page,
            pageSize: 10,
            onPageChange: setPage,
            summary: () =>
              t('random-roll-call:drawsSelectedStudents', {
                v0: matchingHistory.length,
                v1: uniqueCount,
              }),
          }}
          rowKey="drawId"
          dataSource={history}
          emptyDescription={t('random-roll-call:noHistoryYetWhoWillBeNext')}
          columns={[
            {
              title: t('random-roll-call:name'),
              dataIndex: 'name',
              key: 'name',
              sorter: (a, b) => a.name.localeCompare(b.name),
              rowScope: 'row',
              render: (name: string) => <strong>{name}</strong>,
            },
            {
              title: t('random-roll-call:studentNumber2'),
              dataIndex: 'studentNumber',
              key: 'studentNumber',
              sorter: (a, b) =>
                a.studentNumber.localeCompare(b.studentNumber, undefined, { numeric: true }),
              render: (value: string) => value || '—',
            },
            {
              title: t('random-roll-call:selectedAt'),
              dataIndex: 'drawnAt',
              key: 'drawnAt',
              sorter: (a, b) => a.drawnAt.localeCompare(b.drawnAt),
              render: (drawnAt: string) => <time dateTime={drawnAt}>{dateTime(drawnAt)}</time>,
            },
            {
              title: t('random-roll-call:drawOrder'),
              key: 'order',
              render: (_, entry) =>
                t('random-roll-call:draw', { v0: state.history.indexOf(entry) + 1 }),
            },
          ]}
        />
      </div>
    </>
  );
}

function ClassSession({ accountId, classroom }: { accountId: string; classroom: Classroom }) {
  useTranslation();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const updateBusy = useCallback((value: boolean) => {
    busyRef.current = value;
    setBusy(value);
  }, []);
  const roster = useRemoteList<RandomRollCallStudent>(randomStudentsPath(classroom.id));
  return (
    <div className="random-session">
      <div className="random-roster-actions">
        <Button
          type="text"
          size="small"
          disabled={roster.loading || busy}
          onClick={() => {
            if (!busyRef.current) void roster.reload();
          }}
        >
          <RefreshCw size={14} />
          {t('random-roll-call:refreshRoster')}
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
          <Spin size="small" />
          {t('random-roll-call:loadingClassRoster')}
        </div>
      )}
    </div>
  );
}

export function RandomRollCallPage() {
  useTranslation();
  const { user } = useSession();
  const classes = useRemoteList<Classroom>(randomClassesPath);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('class');
  const selected = classes.items.find((item) => item.id === selectedId);
  return (
    <div className="random-page">
      <div className="random-class-select surface" aria-busy={classes.loading}>
        <GraduationCap size={22} aria-hidden="true" />
        <Select
          aria-label={t('random-roll-call:randomRollCallClass')}
          placeholder={t('random-roll-call:chooseAClassToBegin')}
          value={selected?.id}
          disabled={classes.loading || Boolean(classes.error)}
          onChange={(value) => setParams(value ? { class: String(value) } : {}, { replace: true })}
          options={classes.items.map((classroom) => ({
            value: classroom.id,
            label: classroom.name,
          }))}
        />
        {selected && <span>{t('common:studentsCount', { count: selected.studentCount })}</span>}
        <Button
          type="text"
          size="small"
          disabled={classes.loading}
          loading={classes.loading ? { delay: 200 } : false}
          icon={<RefreshCw size={15} />}
          aria-label={t('random-roll-call:refreshRandomRollCallClasses')}
          onClick={() => void classes.reload()}
        />
      </div>
      {classes.error && <ErrorNotice message={classes.error} retry={() => void classes.reload()} />}
      {classes.loading && !classes.hasLoaded && (
        <p role="status">{t('random-roll-call:loadingClasses')}</p>
      )}
      {!classes.error && selected && user ? (
        <ClassSession key={selected.id} accountId={user.id} classroom={selected} />
      ) : (
        !classes.loading &&
        !classes.error && (
          <div className="surface random-welcome">
            <EmptyState
              description={
                classes.items.length
                  ? t('random-roll-call:selectAClassAboveToStartRandomRollCall')
                  : t('random-roll-call:noClassesYetCreateAClassAndAddStudents')
              }
            />
          </div>
        )
      )}
    </div>
  );
}
