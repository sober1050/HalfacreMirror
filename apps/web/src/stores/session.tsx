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
import type { SessionUser } from '@halfacre/contracts';
import { advanceSessionGeneration, normalizeError, RequestError } from '../api/client';

interface SessionState {
  user: SessionUser | null;
  loading: boolean;
  error: AppError | null;
  refresh: () => Promise<void>;
  authenticate: (user: SessionUser) => void;
  clear: () => void;
}
const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);
  const revision = useRef(0);
  const clear = useCallback(() => {
    advanceSessionGeneration();
    revision.current += 1;
    setUser(null);
    setError(null);
    setLoading(false);
  }, []);
  const authenticate = useCallback((next: SessionUser) => {
    advanceSessionGeneration();
    revision.current += 1;
    setUser(next);
    setError(null);
    setLoading(false);
  }, []);
  const refresh = useCallback(async () => {
    const requestRevision = ++revision.current;
    try {
      const next = await authenticationApi.me();
      if (revision.current === requestRevision) {
        setUser(next);
        setError(null);
      }
    } catch (cause) {
      if (revision.current === requestRevision) {
        if (cause instanceof RequestError && cause.status === 401) setUser(null);
        else setError(normalizeError(cause));
      }
    } finally {
      if (revision.current === requestRevision) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener('session-expired', clear);
    let refreshingAccess = false;
    const onAccessChanged = () => {
      if (refreshingAccess) return;
      refreshingAccess = true;
      void refresh().finally(() => {
        refreshingAccess = false;
      });
    };
    window.addEventListener('access-changed', onAccessChanged);
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      revision.current += 1;
      window.removeEventListener('session-expired', clear);
      window.removeEventListener('access-changed', onAccessChanged);
      window.removeEventListener('focus', onFocus);
    };
  }, [clear, refresh]);

  return (
    <SessionContext value={{ user, loading, error, refresh, authenticate, clear }}>
      {children}
    </SessionContext>
  );
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('SessionProvider is missing');
  return value;
}
