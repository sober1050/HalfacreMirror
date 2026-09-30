import type { ReactNode } from 'react';
import { Button, Input, Spinner, Table, TextField } from '@heroui/react';
import { RotateCcw, Search, X } from 'lucide-react';
import { ErrorNotice } from '../components';

type ListActions = {
  create?: ReactNode;
  import?: ReactNode;
  selection?: ReactNode;
  bulkDelete?: ReactNode;
  extra?: ReactNode;
};

type ListToolbarProps = {
  search: {
    value: string;
    onChange: (value: string) => void;
    label: string;
    placeholder?: string;
  };
  filters?: ReactNode;
  actions?: ListActions;
  summary?: ReactNode;
  onSearch: () => void;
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
  searchLabel = '查询列表',
  onReset,
  loading = false,
  className = '',
}: ListToolbarProps) {
  return (
    <div className={`list-toolbar ${className}`}>
      <form
        className="list-toolbar-filters"
        role="search"
        aria-label={`${search.label}条件`}
        onSubmit={(event) => {
          event.preventDefault();
          onSearch();
        }}
      >
        <TextField
          className="list-search"
          aria-label={search.label}
          value={search.value}
          onChange={search.onChange}
          maxLength={200}
        >
          <div className="list-search-field">
            <Search size={16} aria-hidden="true" />
            <Input
              type="search"
              placeholder={search.placeholder ?? search.label}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
                ) {
                  event.preventDefault();
                }
              }}
            />
            {search.value && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                isIconOnly
                aria-label={`清空${search.label}`}
                onPress={() => search.onChange('')}
              >
                <X size={14} />
              </Button>
            )}
          </div>
        </TextField>
        {filters}
        <div className="list-query-actions">
          <span title={searchLabel}>
            <Button
              type="submit"
              variant="secondary"
              isIconOnly
              aria-label={searchLabel}
              aria-busy={loading}
            >
              {loading ? <Spinner size="sm" /> : <Search size={16} />}
            </Button>
          </span>
          {onReset && (
            <span title="重置搜索条件">
              <Button
                type="button"
                variant="tertiary"
                isIconOnly
                aria-label="重置搜索条件"
                onPress={onReset}
              >
                <RotateCcw size={16} />
              </Button>
            </span>
          )}
        </div>
      </form>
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

export function DataTable({
  label,
  toolbar,
  loading = false,
  error,
  onRetry,
  pagination,
  footnote,
  children,
}: {
  label: string;
  toolbar: ReactNode;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  pagination?: ReactNode;
  footnote?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="surface management-surface" aria-label={label}>
      {toolbar}
      {error && (
        <div className="table-alert">
          <ErrorNotice message={error} retry={onRetry} />
        </div>
      )}
      {loading && (
        <div className="table-loading" role="status">
          <Spinner size="sm" />
          正在加载…
        </div>
      )}
      <Table variant="secondary">
        <Table.ScrollContainer className="table-scroll">
          <Table.Content aria-label={label} aria-busy={loading}>
            {children}
          </Table.Content>
        </Table.ScrollContainer>
        {pagination && <Table.Footer className="table-pagination">{pagination}</Table.Footer>}
      </Table>
      {footnote && <div className="table-footnote">{footnote}</div>}
    </section>
  );
}
