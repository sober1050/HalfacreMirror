import type { Account, PageResult } from '../../packages/contracts/src/index';

type Value = string | number;

/** Mock the server boundary: sort the complete fixture, then return only the requested page. */
export function pageFixture<T extends { id: string }>(
  rows: readonly T[],
  url: URL,
  fields: Record<string, (row: T) => Value>,
  defaultSort = '',
  defaultPageSize = 10,
): PageResult<T> {
  const sort = url.searchParams.get('sort') || defaultSort;
  const conditions = sort ? sort.split(',').map((part) => part.split(':')) : [];
  const sorted = [...rows].sort((left, right) => {
    for (const [field, direction] of conditions) {
      const value = fields[field!];
      if (!value) throw new Error(`Unsupported fixture sort field: ${field}`);
      const a = value(left);
      const b = value(right);
      const compared =
        typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
      if (compared) return direction === 'desc' ? -compared : compared;
    }
    return BigInt(left.id) < BigInt(right.id) ? -1 : BigInt(left.id) > BigInt(right.id) ? 1 : 0;
  });
  const pageSize = Number(url.searchParams.get('pageSize') || defaultPageSize);
  const page = Math.min(
    Number(url.searchParams.get('page') || 1),
    Math.max(1, Math.ceil(sorted.length / pageSize)),
  );
  return {
    items: sorted.slice((page - 1) * pageSize, page * pageSize),
    total: sorted.length,
    page,
    pageSize,
  };
}

export function accountsPageFixture(rows: readonly Account[], url: URL): PageResult<Account> {
  const search = (url.searchParams.get('search') || '').trim().toLowerCase();
  const status = url.searchParams.get('status');
  return pageFixture(
    rows.filter(
      (row) =>
        (!status || row.status === status) &&
        `${row.username} ${row.displayName}`.toLowerCase().includes(search),
    ),
    url,
    {
      teacher: (row) => row.displayName,
      roles: (row) => row.roles.length,
      status: (row) => row.status,
      createdAt: (row) => row.createdAt,
    },
    'createdAt:asc',
  );
}
