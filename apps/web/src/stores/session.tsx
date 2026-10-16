import { authenticationApi } from '../api/authentication';
import { type AppError } from '../common/errors';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { SessionSnapshot, SessionUser } from '@halfacre/contracts';
import { normalizeError } from '../api/client';
import {
  getSessionSnapshot,
  isAuthenticationFailure,
  startSessionNotifications,
  subscribeSession,
} from '../api/session-coordinator';

interface SessionState {
  user: SessionUser | null;
  snapshot: SessionSnapshot | null;
  loading: boolean;
  syncPending: boolean;
  error: AppError | null;
  refresh: () => Promise<void>;
}
const SessionContext = createContext<SessionState | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState(getSessionSnapshot);
  const [pendingRevision, setPendingRevision] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);
  const active = useRef(false);
  const sessionId = useRef(snapshot?.session.id);
  const refresh = useCallback(async () => {
    try {
      await authenticationApi.me();
      if (active.current) setError(null);
    } catch (cause) {
      if (active.current && !isAuthenticationFailure(cause)) setError(normalizeError(cause));
    } finally {
      if (active.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    active.current = true;
    const unsubscribe = subscribeSession((next) => {
      if (sessionId.current !== next?.session.id) setPendingRevision(null);
      sessionId.current = next?.session.id;
      setSnapshot(next);
      setError(null);
      setLoading(false);
    });
    const stopNotifications = startSessionNotifications(() => {
      void refresh();
    });
    const onSyncPending = (event: Event) => {
      const detail = (event as CustomEvent<{ revision: string; sessionId?: string }>).detail;
      if (detail.sessionId !== getSessionSnapshot()?.session.id) return;
      setPendingRevision((previous) =>
        previous && BigInt(previous) > BigInt(detail.revision) ? previous : detail.revision,
      );
    };
    window.addEventListener('identity-sync-pending', onSyncPending);
    const onRefresh = () => {
      void refresh();
    };
    window.addEventListener('access-changed', onRefresh);
    window.addEventListener('focus', onRefresh);
    void refresh();
    return () => {
      active.current = false;
      unsubscribe();
      stopNotifications();
      window.removeEventListener('identity-sync-pending', onSyncPending);
      window.removeEventListener('access-changed', onRefresh);
      window.removeEventListener('focus', onRefresh);
    };
  }, [refresh]);
  return (
    <SessionContext
      value={{
        user: snapshot?.user ?? null,
        snapshot,
        loading,
        syncPending: Boolean(
          snapshot &&
          pendingRevision &&
          BigInt(snapshot.authorizationRevision) < BigInt(pendingRevision),
        ),
        error,
        refresh,
      }}
    >
      {children}
    </SessionContext>
  );
}
export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('SessionProvider is missing');
  return value;
}
