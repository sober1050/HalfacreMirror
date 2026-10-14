import { useEffect, useRef, useState } from 'react';
import { Button, Input, Select, type InputRef } from 'antd';
import { useTranslation } from 'react-i18next';
import {
  auditActions,
  listAuditEventsQuerySchema,
  type AuditEvent,
  type AuditEventsResult,
  type ListAuditEventsQuery,
} from '@halfacre/contracts';
import { listAuditEvents } from '../../api/audit';
import { normalizeError, validationError, type AppError } from '../../common/errors';
import { DataTable, ListToolbar, TablePagination } from '../../components/DataTable';
import { AppModal } from '../../components';
import { useFormatters } from '../../hooks/useFormatters';
import './audit.css';

const emptyFilters = { actorId: '', action: '', targetId: '', from: '', to: '' };
/** Audit filters are drafts; page navigation reuses the last submitted query. */
export function AuditPage() {
  const { t } = useTranslation('audit');
  const { dateTime, timeZone } = useFormatters();
  const [draft, setDraft] = useState(emptyFilters);
  const dateInputs = useRef<Partial<Record<'from' | 'to', InputRef | null>>>({});
  const [dateKey, setDateKey] = useState(0);
  const [query, setQuery] = useState<ListAuditEventsQuery>({ page: 1, pageSize: 20 });
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<AuditEventsResult>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 20,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);
  const [selected, setSelected] = useState<AuditEvent | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void listAuditEvents(query, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setResult(next);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(normalizeError(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, revision]);
  function search() {
    const invalidDate = (['from', 'to'] as const).find(
      (field) => dateInputs.current[field]?.input?.validity.badInput,
    );
    if (invalidDate) {
      setError({
        code: 'VALIDATION_FAILED',
        issues: [{ path: [invalidDate], code: 'INVALID_FORMAT' }],
      });
      return;
    }
    const localInstant = (value: string) => {
      if (!value) return undefined;
      const date = new Date(value);
      return Number.isFinite(date.getTime()) ? date.toISOString() : value;
    };
    const parsed = listAuditEventsQuerySchema.safeParse({
      actorId: draft.actorId.trim() || undefined,
      targetId: draft.targetId.trim() || undefined,
      action: draft.action || undefined,
      from: localInstant(draft.from),
      to: localInstant(draft.to),
      page: 1,
      pageSize: 20,
    });
    if (!parsed.success) {
      setError(validationError(parsed.error));
      return;
    }
    setQuery(parsed.data);
  }
  return (
    <>
      <DataTable<AuditEvent>
        label={t('title')}
        loading={loading}
        error={error}
        onRetry={() => setRevision((value) => value + 1)}
        toolbar={
          <ListToolbar
            className="audit-toolbar"
            onSearch={search}
            searchLabel={t('search')}
            onReset={() => {
              setDraft(emptyFilters);
              setDateKey((key) => key + 1);
              setQuery({ page: 1, pageSize: 20 });
            }}
            loading={loading}
            filters={
              <div className="audit-filters">
                {(['actorId', 'targetId'] as const).map((field) => (
                  <label key={field}>
                    <span>{t(field)}</span>
                    <Input
                      value={draft[field]}
                      onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
                      inputMode="numeric"
                      maxLength={19}
                    />
                  </label>
                ))}
                <label>
                  <span>{t('action')}</span>
                  <Select
                    aria-label={t('action')}
                    value={draft.action}
                    onChange={(action) => setDraft({ ...draft, action })}
                    options={[
                      { value: '', label: t('allActions') },
                      ...auditActions.map((action) => ({
                        value: action,
                        label: t(`actions.${action}`),
                      })),
                    ]}
                  />
                </label>
                {(['from', 'to'] as const).map((field) => (
                  <label key={field}>
                    <span>{t(field)}</span>
                    <Input
                      key={dateKey}
                      ref={(input) => {
                        dateInputs.current[field] = input;
                      }}
                      type="datetime-local"
                      value={draft[field]}
                      onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
                    />
                  </label>
                ))}
              </div>
            }
          />
        }
        dataSource={result.items}
        emptyDescription={t('empty')}
        pagination={
          result.total > result.pageSize && (
            <TablePagination
              total={result.total}
              page={result.page}
              pageSize={result.pageSize}
              onPageChange={(page) => setQuery({ ...query, page })}
            />
          )
        }
        columns={[
          {
            title: `${t('occurredAt')} (${timeZone})`,
            key: 'occurredAt',
            render: (_, event) => (
              <time dateTime={event.occurredAt}>{dateTime(event.occurredAt)}</time>
            ),
          },
          {
            title: t('actor'),
            key: 'actor',
            render: (_, event) => (
              <span>
                {event.actorName}
                <small className="muted audit-id">{event.actorId}</small>
              </span>
            ),
          },
          { title: t('action'), key: 'action', render: (_, event) => t(`actions.${event.action}`) },
          {
            title: t('target'),
            key: 'target',
            render: (_, event) => (
              <span>
                {t(`targets.${event.targetType}`)}
                <small className="muted audit-id">{event.targetId}</small>
              </span>
            ),
          },
          {
            title: t('details'),
            key: 'details',
            render: (_, event) => (
              <Button type="text" onClick={() => setSelected(event)}>
                {t('details')}
              </Button>
            ),
          },
        ]}
      />
      <AppModal open={selected !== null} title={t('details')} onClose={() => setSelected(null)}>
        {selected && (
          <dl className="audit-details">
            <dt>{t('traceId')}</dt>
            <dd>{selected.traceId}</dd>
            <dt>{t('changes')}</dt>
            <dd>
              <AuditChanges changes={selected.changes} />
            </dd>
          </dl>
        )}
      </AppModal>
    </>
  );
}

function AuditChanges({ changes }: { changes: Record<string, unknown> }) {
  const { t } = useTranslation('audit');
  const fields = [
    'username',
    'displayName',
    'status',
    'roleIds',
    'code',
    'name',
    'description',
    'menuIds',
  ] as const;
  const groups = (['before', 'after'] as const).flatMap((group) => {
    const value = changes[group];
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const rows = fields.filter((field) => Object.hasOwn(value, field));
    if (!rows.length) return [];
    return [{ group, value: value as Record<string, unknown>, rows }];
  });
  if (!groups.length) return <p>{t('noFieldChanges')}</p>;
  return (
    <>
      {groups.map(({ group, value, rows }) => (
        <section key={group}>
          <h3>{t(group)}</h3>
          <dl>
            {rows.map((field) => {
              const raw = value[field];
              const display =
                field === 'status' && (raw === 'active' || raw === 'disabled')
                  ? t('status.' + raw)
                  : Array.isArray(raw)
                    ? raw
                        .filter((entry): entry is string => typeof entry === 'string')
                        .map((entry) =>
                          field === 'menuIds'
                            ? t('navigation:' + entry, { defaultValue: entry })
                            : entry,
                        )
                        .join(', ')
                    : typeof raw === 'string'
                      ? raw
                      : '';
              return (
                <div key={field}>
                  <dt>{t('fields.' + field)}</dt>
                  <dd>{display || '—'}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </>
  );
}
