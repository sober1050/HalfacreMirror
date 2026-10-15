import type { TableColumnType } from 'antd';
import type { ColumnFilterItem, FilterValue, SortOrder } from 'antd/es/table/interface';

/** Flat columns use stable keys; render remains the cell-content slot. */
export type DataTableColumn<T> = Omit<TableColumnType<T>, 'key' | 'width' | 'fixed'> & {
  key: string;
  width?: number;
  fixed?: 'left' | 'right' | boolean;
  settingsLabel?: string;
};
export type ColumnPreference = {
  key: string;
  visible: boolean;
  fixed: 'left' | 'right' | false;
  width: number | null;
};
export type TableQuery = {
  filters: Record<string, FilterValue | null>;
  sorts: { key: string; order: SortOrder }[] | undefined;
};

export const columnWidthLimits = { min: 64, max: 1600 };
export const columnStorageKey = (key: string) => `halfacre:data-table:v1:${key}`;

/** One order is shared by the settings panel, table and persisted preferences. */
export function orderPreferences(columns: ColumnPreference[]): ColumnPreference[] {
  const rank = (fixed: ColumnPreference['fixed']) =>
    fixed === 'left' ? 0 : fixed === 'right' ? 2 : 1;
  return [...columns].sort((a, b) => rank(a.fixed) - rank(b.fixed));
}

export function pinColumn(
  columns: ColumnPreference[],
  key: string,
  fixed: ColumnPreference['fixed'],
): ColumnPreference[] {
  const column = columns.find((item) => item.key === key);
  if (!column || column.fixed === fixed) return columns;
  return orderPreferences([...columns.filter((item) => item.key !== key), { ...column, fixed }]);
}

/** Pointer and keyboard destinations cannot move a column outside its fixed group. */
export function reorderColumn(
  columns: ColumnPreference[],
  key: string,
  position: number,
): ColumnPreference[] {
  const index = columns.findIndex((column) => column.key === key);
  if (index < 0) return columns;
  const fixed = columns[index].fixed;
  const first = columns.findIndex((column) => column.fixed === fixed);
  const last = first + columns.filter((column) => column.fixed === fixed).length - 1;
  const target = Math.max(first, Math.min(last, position));
  if (target === index) return columns;
  const next = [...columns];
  const [column] = next.splice(index, 1);
  next.splice(target, 0, column);
  return next;
}

export function defaultPreferences<T>(columns: DataTableColumn<T>[]): ColumnPreference[] {
  return columns.map((column) => ({
    key: column.key,
    visible: !column.hidden,
    fixed: column.fixed === true ? 'left' : column.fixed || false,
    width: column.width ?? null,
  }));
}

/** Reconcile schema changes by key, retaining saved order and appending new columns. */
export function reconcilePreferences<T>(
  columns: DataTableColumn<T>[],
  saved: ColumnPreference[],
): ColumnPreference[] {
  const defaults = defaultPreferences(columns);
  const keys = new Set(defaults.map((column) => column.key));
  const retained = saved.filter((column) => keys.has(column.key));
  const savedKeys = new Set(retained.map((column) => column.key));
  const result = orderPreferences([
    ...retained,
    ...defaults.filter((column) => !savedKeys.has(column.key)),
  ]);
  // A stale cache must never turn a populated table into an invisible table.
  if (result.length && !result.some((column) => column.visible)) {
    result[0] = { ...result[0], visible: true };
  }
  return result;
}

export function parsePreferences(raw: string | null): ColumnPreference[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1)
      return [];
    if (!('columns' in value) || !Array.isArray(value.columns)) return [];
    const keys = new Set<string>();
    const valid = value.columns.every((column: unknown) => {
      if (!column || typeof column !== 'object') return false;
      if (
        !('key' in column) ||
        typeof column.key !== 'string' ||
        !column.key ||
        keys.has(column.key)
      )
        return false;
      keys.add(column.key);
      return (
        'visible' in column &&
        typeof column.visible === 'boolean' &&
        'fixed' in column &&
        (column.fixed === false || column.fixed === 'left' || column.fixed === 'right') &&
        'width' in column &&
        (column.width === null ||
          (typeof column.width === 'number' &&
            Number.isSafeInteger(column.width) &&
            column.width > 0))
      );
    });
    return valid ? (value.columns as ColumnPreference[]) : [];
  } catch {
    return [];
  }
}

export function readPreferences(cacheKey?: string): ColumnPreference[] {
  try {
    return cacheKey ? parsePreferences(localStorage.getItem(columnStorageKey(cacheKey))) : [];
  } catch {
    return [];
  }
}

export function savePreferences(cacheKey: string | undefined, columns: ColumnPreference[] | null) {
  if (!cacheKey) return true;
  try {
    const key = columnStorageKey(cacheKey);
    if (columns === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ version: 1, columns }));
    return true;
  } catch {
    return false;
  }
}

export function queryColumns<T>(columns: DataTableColumn<T>[], query: TableQuery) {
  return columns.map((column) => ({
    ...column,
    // Explicit conditions use their displayed order, independent of column order.
    sorter:
      query.sorts !== undefined && column.sorter
        ? {
            compare:
              typeof column.sorter === 'function'
                ? column.sorter
                : typeof column.sorter === 'object'
                  ? column.sorter.compare
                  : undefined,
            multiple: query.sorts.length - query.sorts.findIndex((sort) => sort.key === column.key),
          }
        : column.sorter,
    filteredValue:
      column.filteredValue !== undefined
        ? column.filteredValue
        : query.filters[column.key] !== undefined
          ? query.filters[column.key]
          : (column.defaultFilteredValue ?? null),
    sortOrder:
      column.sortOrder !== undefined
        ? column.sortOrder
        : query.sorts === undefined
          ? (column.defaultSortOrder ?? null)
          : (query.sorts.find((sort) => sort.key === column.key)?.order ?? null),
  }));
}

/** Process the entire local result before slicing, independently of header controls. */
export function projectRows<T>(rows: T[], columns: DataTableColumn<T>[]): T[] {
  const filterValues = (items: ColumnFilterItem[]): ColumnFilterItem['value'][] =>
    items.flatMap((item) => [item.value, ...filterValues(item.children ?? [])]);
  const filters = columns
    .filter((column) => column.filteredValue?.length && column.onFilter)
    .map((column) => {
      const options = new Map(
        filterValues(column.filters ?? []).map((value) => [String(value), value]),
      );
      return {
        matches: column.onFilter!,
        values: column.filteredValue!.map((value) => options.get(String(value)) ?? value),
      };
    });
  const filtered = rows.filter((row) =>
    filters.every((filter) => filter.values.some((value) => filter.matches(value, row))),
  );
  const sorts = columns
    .filter((column) => column.sortOrder && column.sorter)
    .sort((a, b) => {
      const priority = (column: DataTableColumn<T>) =>
        typeof column.sorter === 'object' ? (column.sorter.multiple ?? 0) : 0;
      return priority(b) - priority(a);
    });
  if (!sorts.length) return filtered;
  return filtered.sort((a, b) => {
    for (const column of sorts) {
      const compare =
        typeof column.sorter === 'function'
          ? column.sorter
          : typeof column.sorter === 'object'
            ? column.sorter.compare
            : undefined;
      const order = compare?.(a, b, column.sortOrder ?? undefined) ?? 0;
      if (order) return column.sortOrder === 'descend' ? -order : order;
    }
    return 0;
  });
}
