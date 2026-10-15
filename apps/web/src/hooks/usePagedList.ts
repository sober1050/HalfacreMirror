import { useCallback, useEffect, useRef, useState } from 'react';
import type { TableProps } from 'antd';
import type { PageResult } from '@halfacre/contracts';
import { request, normalizeError } from '../api/client';
import { ApplicationError, type AppError } from '../common/errors';
import { withQuery } from '../api/paths';

type PageSchema<T> = {
  safeParse: (value: unknown) => { success: true; data: PageResult<T> } | { success: false };
};
type Query = { filters: Record<string, string>; page: number; pageSize: number; sort: string };

/** The server owns full-result ordering and slicing; resource changes must remount the caller. */
export function usePagedList<T extends object>(
  path: string,
  schema: PageSchema<T>,
  initialFilters: Record<string, string> = {},
  pageSize = 10,
) {
  const [result, setResult] = useState<PageResult<T>>({ items: [], total: 0, page: 1, pageSize });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [filters, setFilters] = useState(initialFilters);
  const query = useRef<Query>({ filters: initialFilters, page: 1, pageSize, sort: '' });
  const active = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const load = useCallback(
    async (next: Query) => {
      if (!active.current) return;
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      query.current = next;
      const current = ++generation.current;
      const isCurrent = () =>
        active.current && !abort.signal.aborted && generation.current === current;
      setLoading(true);
      setError(null);
      setFilters(next.filters);
      const params = new URLSearchParams(next.filters);
      params.set('page', String(next.page));
      params.set('pageSize', String(next.pageSize));
      if (next.sort) params.set('sort', next.sort);
      try {
        const response = await request<unknown>(withQuery(path, params), { signal: abort.signal });
        const parsed = schema.safeParse(response);
        if (!parsed.success) throw new ApplicationError({ code: 'INVALID_RESPONSE' });
        if (!isCurrent()) return;
        query.current = { ...next, page: parsed.data.page };
        setResult(parsed.data);
        setHasLoaded(true);
      } catch (cause) {
        if (isCurrent()) setError(normalizeError(cause));
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [path, schema],
  );
  const reload = useCallback(() => load(query.current), [load]);
  useEffect(() => {
    active.current = true;
    void reload();
    return () => {
      active.current = false;
      generation.current += 1;
      controller.current?.abort();
    };
  }, [reload]);

  const onChange: TableProps<T>['onChange'] = (_, __, sorter, extra) => {
    if (extra.action !== 'sort') return;
    const sort = (Array.isArray(sorter) ? sorter : [sorter])
      .filter((item) => item.columnKey !== undefined && item.order)
      .map((item) => `${String(item.columnKey)}:${item.order === 'ascend' ? 'asc' : 'desc'}`)
      .join(',');
    void load({ ...query.current, page: 1, sort });
  };
  return {
    ...result,
    loading,
    error,
    hasLoaded,
    filters,
    reload,
    search: (nextFilters: Record<string, string>) =>
      load({ ...query.current, filters: nextFilters, page: 1 }),
    pagination: {
      mode: 'server' as const,
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      onPageChange: (page: number) => void load({ ...query.current, page }),
    },
    onChange,
  };
}
