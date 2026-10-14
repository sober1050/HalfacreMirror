import { type AppError } from '../common/errors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeError, request } from '../api/client';

/** Loads once on mount. Draft fields stay outside this hook until search(path) is called. */
export function useRemoteList<T>(initialPath: string) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [submittedPath, setSubmittedPath] = useState(initialPath);
  const committedPath = useRef(initialPath);
  const active = useRef(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!active.current) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const current = ++generation.current;
    const requestedPath = committedPath.current;
    const isCurrent = () =>
      active.current &&
      !abort.signal.aborted &&
      generation.current === current &&
      committedPath.current === requestedPath;
    setLoading(true);
    setError(null);
    try {
      const next = await request<T[]>(requestedPath, { signal: abort.signal });
      if (!isCurrent()) return;
      setItems(next);
      setHasLoaded(true);
    } catch (cause) {
      if (isCurrent()) setError(normalizeError(cause));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  const search = useCallback(
    async (path: string) => {
      if (!active.current) return;
      committedPath.current = path;
      setSubmittedPath(path);
      await reload();
    },
    [reload],
  );

  useEffect(() => {
    active.current = true;
    void reload();
    return () => {
      active.current = false;
      generation.current += 1;
      controller.current?.abort();
    };
  }, [reload]);

  return { items, loading, error, hasLoaded, submittedPath, search, reload };
}
