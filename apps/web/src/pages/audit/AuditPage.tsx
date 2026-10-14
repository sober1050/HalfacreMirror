import { useEffect, useRef, useState } from 'react';
import { Button, DatePicker, Input, Select, type GetRef } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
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

const emptyFilters: {
  actorId: string;
  action: string;
  targetId: string;
  from: Dayjs | null;
  to: Dayjs | null;
} = { actorId: '', action: '', targetId: '', from: null, to: null };
const dateTimeFormat = 'YYYY:MM:DD HH:mm:ss';
dayjs.extend(customParseFormat);
/** Audit filters are drafts; page navigation reuses the last submitted query. */
export function AuditPage() {
  const { t } = useTranslation('audit');
  const { dateTime } = useFormatters();
  const [draft, setDraft] = useState(emptyFilters);
  const dateInputs = useRef<Partial<Record<'from' | 'to', GetRef<typeof DatePicker> | null>>>({});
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
    const dates: Partial<Record<'from' | 'to', string>> = {};
    for (const field of ['from', 'to'] as const) {
      // Read the visible draft too: the picker only emits onChange for valid dates.
      const text = dateInputs.current[field]?.nativeElement.querySelector('input')?.value ?? '';
      if (!text) continue;
      const date = dayjs(text, dateTimeFormat, true);
      if (!date.isValid()) {
        setError({
          code: 'VALIDATION_FAILED',
          issues: [{ path: [field], code: 'INVALID_FORMAT' }],
        });
        return;
      }
      dates[field] = date.toISOString();
    }
    const parsed = listAuditEventsQuerySchema.safeParse({
      actorId: draft.actorId.trim() || undefined,
      targetId: draft.targetId.trim() || undefined,
      action: draft.action || undefined,
      ...dates,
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
                    <DatePicker
                      key={dateKey}
                      ref={(input) => {
                        dateInputs.current[field] = input;
                      }}
                      aria-label={t(field)}
                      placeholder={t(field)}
                      format={dateTimeFormat}
                      showTime
                      needConfirm={false}
                      preserveInvalidOnBlur
                      previewValue={false}
                      popupAlign={{ offset: [0, 0], overflow: { shiftX: true, shiftY: true } }}
                      value={draft[field]}
                      onChange={(date) => setDraft((current) => ({ ...current, [field]: date }))}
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
            title: t('occurredAt'),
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
