import type { AppError } from '../../common/errors';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import { Button, Input, Spin, Table, type TableProps } from 'antd';
import { ChevronLeft, ChevronRight, RotateCcw, Search, X } from 'lucide-react';
import { EmptyState, ErrorNotice } from '../index';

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
              suffix={
                search.value && (
                  <Button
                    type="text"
                    size="small"
                    aria-label={t('common:clear', { v0: search.label })}
                    icon={<X size={14} />}
                    onClick={() => search.onChange('')}
                  />
                )
              }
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
}: {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  useTranslation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.max(1, Math.min(page, pages));
  if (pages === 1) return null;
  return (
    <>
      <span>{t('common:resultsPageOf', { v0: total, v1: currentPage, v2: pages })}</span>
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

export function DataTable<T extends object>({
  label,
  toolbar,
  loading = false,
  error,
  onRetry,
  pagination,
  footnote,
  columns,
  dataSource,
  rowKey = 'id',
  rowSelection,
  emptyDescription = t('common:noData'),
}: {
  label: string;
  toolbar: ReactNode;
  loading?: boolean;
  error?: AppError | null;
  onRetry?: () => void;
  pagination?: ReactNode;
  footnote?: ReactNode;
  columns: TableProps<T>['columns'];
  dataSource: T[];
  rowKey?: TableProps<T>['rowKey'];
  rowSelection?: TableProps<T>['rowSelection'];
  emptyDescription?: ReactNode;
}) {
  useTranslation();
  return (
    <section className="surface management-surface" aria-label={label} aria-busy={loading}>
      {toolbar}
      {error && (
        <div className="table-alert">
          <ErrorNotice message={error} retry={onRetry} />
        </div>
      )}
      {loading && (
        <div className="table-loading" role="status">
          <Spin size="small" />
          {t('common:loading2')}
        </div>
      )}
      <div className="table-scroll">
        <Table<T>
          columns={columns}
          dataSource={dataSource}
          rowKey={rowKey}
          rowSelection={rowSelection}
          pagination={false}
          aria-label={label}
          aria-busy={loading}
          scroll={{ x: 'max-content' }}
          locale={{
            emptyText:
              typeof emptyDescription === 'string' ? (
                <EmptyState description={emptyDescription} />
              ) : (
                emptyDescription
              ),
          }}
        />
      </div>
      {pagination && <div className="table-pagination">{pagination}</div>}
      {footnote && <div className="table-footnote">{footnote}</div>}
    </section>
  );
}
