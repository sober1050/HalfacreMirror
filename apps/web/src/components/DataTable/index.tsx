import type { AppError } from '../../common/errors';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Input, Spin, Table, type TableProps } from 'antd';
import type { SorterResult } from 'antd/es/table/interface';
import { ChevronLeft, ChevronRight, RotateCcw, Search, X } from 'lucide-react';
import { EmptyState, ErrorNotice } from '../index';
import { ColumnSettings } from './ColumnSettings';
import { ResizableHeaderCell } from './ResizableHeaderCell';
import { SortSettings } from './SortSettings';
import {
  orderPreferences,
  projectRows,
  queryColumns,
  readPreferences,
  reconcilePreferences,
  savePreferences,
  type ColumnPreference,
  type DataTableColumn,
  type TableQuery,
} from './model';
import './data-table.css';

export type { DataTableColumn } from './model';

type ListActions = {
  create?: ReactNode;
  import?: ReactNode;
  selection?: ReactNode;
  bulkDelete?: ReactNode;
  extra?: ReactNode;
};

type ListToolbarProps = {
  search?: {
    value: string;
    onChange: (value: string) => void;
    label: string;
    placeholder?: string;
  };
  filters?: ReactNode;
  actions?: ListActions;
  summary?: ReactNode;
  onSearch?: () => void;
  searchLabel?: string;
  onReset?: () => void;
  loading?: boolean;
  className?: string;
};

/** Search and action placement are shared; the page owns query and mutation behavior. */
export function ListToolbar({
  search,
  filters,
  actions,
  summary,
  onSearch,
  searchLabel = t('common:searchList'),
  onReset,
  loading = false,
  className = '',
}: ListToolbarProps) {
  useTranslation();
  return (
    <div className={`list-toolbar ${className}`}>
      {(search || filters || onSearch) && (
        <form
          noValidate
          className="list-toolbar-filters"
          role={onSearch ? 'search' : undefined}
          aria-label={
            onSearch ? t('common:filters', { v0: search?.label ?? searchLabel }) : undefined
          }
          onSubmit={(event) => {
            event.preventDefault();
            onSearch?.();
          }}
        >
          {search && (
            <Input
              className="list-search"
              aria-label={search.label}
              value={search.value}
              onChange={(event) => search.onChange(event.target.value)}
              maxLength={200}
              type="search"
              prefix={<Search size={16} aria-hidden="true" />}
              placeholder={search.placeholder ?? search.label}
              allowClear={{
                clearIcon: (
                  <X size={14} role="img" aria-label={t('common:clear', { v0: search.label })} />
                ),
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
                ) {
                  event.preventDefault();
                }
              }}
            />
          )}
          {filters}
          {(onSearch || onReset) && (
            <div className="list-query-actions">
              {onSearch && (
                <Button
                  htmlType="submit"
                  title={searchLabel}
                  aria-label={searchLabel}
                  aria-busy={loading}
                  icon={loading ? <Spin size="small" /> : <Search size={16} />}
                />
              )}
              {onReset && (
                <Button
                  type="text"
                  title={t('common:resetSearchFilters')}
                  aria-label={t('common:resetSearchFilters')}
                  icon={<RotateCcw size={16} />}
                  onClick={onReset}
                />
              )}
            </div>
          )}
        </form>
      )}
      <div className="list-toolbar-actions">
        {actions?.selection && <div className="list-selection-actions">{actions.selection}</div>}
        {actions?.bulkDelete}
        {actions?.extra}
        {actions?.import}
        {actions?.create}
        {summary && (
          <span className="list-summary" aria-live="polite">
            {summary}
          </span>
        )}
      </div>
    </div>
  );
}

/** Shared page count and navigation; the caller owns data slicing and page state. */
export function TablePagination({
  total,
  page,
  pageSize,
  onPageChange,
  summary,
}: {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  summary?: ReactNode;
}) {
  useTranslation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.max(1, Math.min(page, pages));
  return (
    <>
      <span className="table-pagination-summary" aria-live="polite">
        {summary ?? t('table:totalRows', { count: total })}
      </span>
      <span>{t('table:pageOf', { current: currentPage, pages })}</span>
      <div className="row-actions">
        <Button
          size="small"
          disabled={currentPage === 1}
          onClick={() => onPageChange(currentPage - 1)}
          icon={<ChevronLeft size={16} />}
        >
          {t('common:previous')}
        </Button>
        <Button
          size="small"
          disabled={currentPage === pages}
          onClick={() => onPageChange(currentPage + 1)}
        >
          {t('common:next')}
          <ChevronRight size={16} />
        </Button>
      </div>
    </>
  );
}

export type DataTablePagination =
  | {
      mode?: 'client';
      page?: number;
      pageSize?: number;
      onPageChange?: (page: number) => void;
      summary?: (total: number) => ReactNode;
    }
  | {
      mode: 'server';
      page: number;
      pageSize: number;
      total: number;
      onPageChange: (page: number) => void;
      summary?: (total: number) => ReactNode;
    };

export type DataTableProps<T extends object> = {
  label: string;
  toolbar?: ReactNode;
  filters?: ReactNode;
  loading?: boolean;
  error?: AppError | null;
  onRetry?: () => void;
  pagination?: DataTablePagination | false;
  columns: DataTableColumn<T>[];
  dataSource: T[];
  rowKey?: TableProps<T>['rowKey'];
  expandable?: TableProps<T>['expandable'];
  rowSelection?: Omit<NonNullable<TableProps<T>['rowSelection']>, 'columnWidth'> & {
    columnWidth?: number;
  };
  emptyDescription?: ReactNode;
  onChange?: TableProps<T>['onChange'];
  columnManagement?: boolean;
  cacheKey?: string;
};

/** Changing cache identity discards the previous table's in-memory preferences and query. */
export function DataTable<T extends object>(props: DataTableProps<T>) {
  return <ManagedDataTable key={props.cacheKey ?? ''} {...props} />;
}

function ManagedDataTable<T extends object>({
  label,
  toolbar,
  filters,
  loading = false,
  error,
  onRetry,
  pagination = {},
  columns,
  dataSource,
  rowKey = 'id',
  expandable,
  rowSelection,
  emptyDescription = t('common:noData'),
  onChange,
  columnManagement = true,
  cacheKey,
}: DataTableProps<T>) {
  useTranslation();
  const [preferences, setPreferences] = useState(() => readPreferences(cacheKey));
  const [hasSettled, setHasSettled] = useState(!loading);
  useEffect(() => {
    if (!loading) setHasSettled(true);
  }, [loading]);
  const [storageFailed, setStorageFailed] = useState(false);
  const [resizing, setResizing] = useState<ColumnPreference[] | null>(null);
  const resizeSession = useRef<ColumnPreference[] | null>(null);
  const [query, setQuery] = useState<TableQuery>({ filters: {}, sorts: undefined });
  const [localPage, setLocalPage] = useState(1);
  const scrollArea = useRef<HTMLDivElement>(null);
  const [pinsFit, setPinsFit] = useState(true);
  const configured = queryColumns(columns, query);
  const settings = reconcilePreferences(columns, preferences);
  const byKey = new Map(configured.map((column) => [column.key, column]));
  const displayed = (resizing ?? settings).map((setting) => {
    const column = byKey.get(setting.key)!;
    const width = setting.width;
    return {
      ...column,
      hidden: !setting.visible,
      fixed: setting.fixed,
      width: width ?? undefined,
      ellipsis: width === null ? column.ellipsis : true,
      // Query projection runs before pagination; headers only expose width controls.
      onFilter: undefined,
      filters: undefined,
      filterDropdown: undefined,
      filteredValue: undefined,
      defaultFilteredValue: undefined,
      sorter: undefined,
      sortOrder: undefined,
      defaultSortOrder: undefined,
    };
  });
  const visible = displayed.filter((column) => !column.hidden);
  // The colgroup adds the optional selection column without stretching data columns.
  const exactWidth =
    visible.length > 0 && visible.every((column) => column.width !== undefined)
      ? visible.reduce((sum, column) => sum + column.width!, 0)
      : undefined;
  const columnLabels = new Map(
    columns.map((column) => [
      column.key,
      column.settingsLabel ?? (typeof column.title === 'string' ? column.title : column.key),
    ]),
  );
  const sortable = columns
    .filter((column) => column.sorter)
    .map((column) => ({ key: column.key, label: columnLabels.get(column.key)! }));
  const activeSorts = configured
    .filter((column) => column.sorter && column.sortOrder)
    .sort((a, b) => {
      const priority = (column: DataTableColumn<T>) =>
        typeof column.sorter === 'object' ? (column.sorter.multiple ?? 0) : 0;
      return priority(b) - priority(a);
    })
    .map((column) => ({ key: column.key, order: column.sortOrder as 'ascend' | 'descend' }));
  const layoutIdentity = JSON.stringify(settings);
  useEffect(() => {
    const area = scrollArea.current;
    if (!area) return;
    const viewport = area.querySelector<HTMLElement>('.ant-table-content');
    if (!viewport) return;
    const headers = area.querySelectorAll<HTMLElement>('thead [data-column-pinned="true"]');
    const observer = new ResizeObserver(() => {
      const pinnedWidth = Array.from(headers).reduce(
        (sum, header) => sum + header.getBoundingClientRect().width,
        0,
      );
      // Keep a scrollable middle region when user-defined fixed columns exceed the container.
      setPinsFit(pinnedWidth === 0 || pinnedWidth + 64 < viewport.clientWidth);
    });
    observer.observe(viewport);
    headers.forEach((header) => observer.observe(header));
    return () => observer.disconnect();
  }, [layoutIdentity]);
  const server = pagination !== false && pagination.mode === 'server';
  const rows = server ? dataSource : projectRows(dataSource, configured);
  const total = server ? pagination.total : rows.length;
  const pageSize =
    pagination === false ? Math.max(1, rows.length) : Math.max(1, pagination.pageSize ?? 10);
  const requestedPage = pagination === false ? 1 : (pagination.page ?? localPage);
  const page = Math.max(1, Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize))));
  const pageRows =
    server || pagination === false ? rows : rows.slice((page - 1) * pageSize, page * pageSize);
  function changePage(next: number, notify = true) {
    setLocalPage(next);
    if (pagination !== false) pagination.onPageChange?.(next);
    if (notify) {
      notifyChange(next, activeSorts, configured, rows, 'paginate');
    }
  }
  function notifyChange(
    nextPage: number,
    sorts: { key: string; order: 'ascend' | 'descend' }[],
    nextColumns: DataTableColumn<T>[],
    nextRows: T[],
    action: 'sort' | 'paginate',
  ) {
    const sorters = sorts.map((sort) => {
      const column = nextColumns.find((column) => column.key === sort.key);
      return {
        column,
        columnKey: sort.key,
        field: column?.dataIndex as SorterResult<T>['field'],
        order: sort.order,
      };
    });
    onChange?.(
      { current: nextPage, pageSize, total: server ? total : nextRows.length },
      Object.fromEntries(
        nextColumns
          .filter((column) =>
            Boolean(
              column.filters ||
              column.filterDropdown ||
              column.onFilter ||
              column.filteredValue?.length,
            ),
          )
          .map((column) => [column.key, column.filteredValue ?? null]),
      ),
      sorters.length > 1 ? sorters : (sorters[0] ?? {}),
      { action, currentDataSource: nextRows },
    );
  }
  function changeSorts(sorts: { key: string; order: 'ascend' | 'descend' }[]) {
    const nextQuery = { ...query, sorts };
    setQuery(nextQuery);
    // A server sort is one query change; do not issue a second request with the old order.
    if (server) setLocalPage(1);
    else changePage(1, false);
    const nextColumns = queryColumns(columns, nextQuery);
    const nextRows = server ? dataSource : projectRows(dataSource, nextColumns);
    notifyChange(1, sorts, nextColumns, nextRows, 'sort');
  }
  function measureWidths() {
    const widths = new Map(
      Array.from(
        scrollArea.current?.querySelectorAll<HTMLElement>('thead [data-column-key]') ?? [],
        (header) => [header.dataset.columnKey, Math.round(header.getBoundingClientRect().width)],
      ),
    );
    return settings.map((setting) => ({
      ...setting,
      width: widths.get(setting.key) || setting.width,
    }));
  }
  function updatePreferences(next: ColumnPreference[] | null) {
    const ordered = next === null ? null : orderPreferences(next);
    setPreferences(ordered ?? []);
    setStorageFailed(!savePreferences(cacheKey, ordered));
  }
  return (
    <section className="data-table" aria-label={label} aria-busy={loading}>
      {filters && <div className="data-table-filters">{filters}</div>}
      {(toolbar || columnManagement || sortable.length > 0) && (
        <div className="data-table-heading">
          {toolbar && <div className="data-table-toolbar">{toolbar}</div>}
          <div className="data-table-actions">
            {sortable.length > 0 && (
              <SortSettings options={sortable} sorts={activeSorts} onChange={changeSorts} />
            )}
            {columnManagement && (
              <ColumnSettings
                columns={settings}
                labels={columnLabels}
                onChange={updatePreferences}
                onReset={() => updatePreferences(null)}
                storageFailed={storageFailed}
              />
            )}
          </div>
        </div>
      )}
      {error && (
        <div className="table-alert">
          <ErrorNotice message={error} retry={onRetry} />
        </div>
      )}
      <div
        className={`table-scroll ${exactWidth ? 'data-table-exact-width' : ''}`}
        ref={scrollArea}
      >
        <Table<T>
          loading={{
            spinning: loading,
            delay: 200,
            description: t('common:loading2'),
            classNames: { section: 'data-table-loading-indicator' },
          }}
          components={{ header: { cell: ResizableHeaderCell } }}
          columns={displayed.map((column) => ({
            ...column,
            fixed: pinsFit ? column.fixed : false,
            onHeaderCell: (value) => {
              const props = column.onHeaderCell?.(value);
              return {
                ...props,
                style: {
                  ...props?.style,
                  ...(column.width === undefined ? {} : { maxWidth: column.width }),
                },
                'data-column-key': column.key,
                'data-column-pinned': Boolean(column.fixed && !column.hidden),
                'aria-label':
                  props?.['aria-label'] ??
                  column.settingsLabel ??
                  (typeof column.title === 'string' ? column.title : undefined),
                resize: {
                  label: t('table:resizeColumn', {
                    name:
                      column.settingsLabel ??
                      (typeof column.title === 'string' ? column.title : column.key),
                  }),
                  automaticLabel: t('table:automatic'),
                  width: column.width ?? null,
                  onStart: () => {
                    resizeSession.current = measureWidths();
                  },
                  onPreview: (width: number | null) => {
                    if (width === null) {
                      resizeSession.current = null;
                      setResizing(null);
                    } else {
                      setResizing(
                        (resizeSession.current ?? measureWidths()).map((setting) =>
                          setting.key === column.key ? { ...setting, width } : setting,
                        ),
                      );
                    }
                  },
                  onCommit: (width: number | null) => {
                    setResizing(null);
                    updatePreferences(
                      (resizeSession.current ?? measureWidths()).map((setting) =>
                        setting.key === column.key ? { ...setting, width } : setting,
                      ),
                    );
                    resizeSession.current = null;
                  },
                },
              };
            },
            onCell: (record, index) => {
              const props = column.onCell?.(record, index);
              return {
                ...props,
                style: {
                  ...props?.style,
                  ...(column.width === undefined ? {} : { maxWidth: column.width }),
                },
              };
            },
          }))}
          dataSource={pageRows}
          rowKey={rowKey}
          expandable={expandable}
          rowSelection={rowSelection}
          tableLayout={
            displayed.some((column) => !column.hidden && column.width !== undefined)
              ? 'fixed'
              : 'auto'
          }
          pagination={false}
          bordered={false}
          aria-label={label}
          aria-busy={loading}
          scroll={{ x: exactWidth ?? 'max-content' }}
          locale={{
            emptyText: (
              <div
                style={{ visibility: loading && !hasSettled ? 'hidden' : undefined }}
                aria-hidden={loading && !hasSettled ? true : undefined}
              >
                {typeof emptyDescription === 'string' ? (
                  <EmptyState description={emptyDescription} />
                ) : (
                  emptyDescription
                )}
              </div>
            ),
          }}
        />
      </div>
      {pagination !== false && (
        <div className="table-pagination">
          <TablePagination
            total={total}
            page={page}
            pageSize={pageSize}
            onPageChange={changePage}
            summary={pagination.summary?.(total)}
          />
        </div>
      )}
    </section>
  );
}
