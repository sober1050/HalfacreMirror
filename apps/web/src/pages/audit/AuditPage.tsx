import { useSession } from '../../stores/session';
import { useRef, useState } from 'react';
import { Button, DatePicker, Input, Select, type GetRef } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { useTranslation } from 'react-i18next';
import {
  auditActions,
  auditEventsResultSchema,
  listAuditEventsQuerySchema,
  type AuditEvent,
} from '@halfacre/contracts';
import { auditEventsPath } from '../../api/audit';
import { validationError, type AppError } from '../../common/errors';
import { DataTable, ListToolbar } from '../../components/DataTable';
import { AppModal } from '../../components';
import { useFormatters } from '../../hooks/useFormatters';
import { usePagedList } from '../../hooks/usePagedList';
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
  const { user } = useSession();
  const { dateTime } = useFormatters();
  const [draft, setDraft] = useState(emptyFilters);
  const dateInputs = useRef<Partial<Record<'from' | 'to', GetRef<typeof DatePicker> | null>>>({});
  const [dateKey, setDateKey] = useState(0);
  const events = usePagedList<AuditEvent>(auditEventsPath, auditEventsResultSchema, {}, 20);
  const [error, setError] = useState<AppError | null>(null);
  const [selected, setSelected] = useState<AuditEvent | null>(null);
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
    setError(null);
    const { page: _, pageSize: __, sort: ___, ...filters } = parsed.data;
    void events.search(
      Object.fromEntries(
        Object.entries(filters).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
    );
  }
  return (
    <>
      <div className="surface management-surface">
        <DataTable<AuditEvent>
          cacheKey={`audit:${user?.id}`}
          label={t('title')}
          loading={events.loading}
          error={error ?? events.error}
          onRetry={() => {
            setError(null);
            void events.reload();
          }}
          onChange={events.onChange}
          toolbar={
            <ListToolbar
              onSearch={search}
              searchLabel={t('search')}
              onReset={() => {
                setDraft(emptyFilters);
                setDateKey((key) => key + 1);
                setError(null);
                void events.search({});
              }}
              loading={events.loading}
              filters={
                <div className="list-filter-fields">
                  {(['actorId', 'targetId'] as const).map((field) => (
                    <div key={field} className="list-filter-field">
                      <Input
                        aria-label={t(field)}
                        placeholder={t(field)}
                        value={draft[field]}
                        onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
                        inputMode="numeric"
                        maxLength={19}
                      />
                    </div>
                  ))}
                  <div className="list-filter-field">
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
                  </div>
                  {(['from', 'to'] as const).map((field) => (
                    <div key={field} className="list-filter-field">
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
                    </div>
                  ))}
                </div>
              }
            />
          }
          dataSource={events.items}
          emptyDescription={t('empty')}
          pagination={events.pagination}
          columns={[
            {
              title: t('occurredAt'),
              key: 'occurredAt',
              sorter: true,
              render: (_, event) => (
                <time dateTime={event.occurredAt}>{dateTime(event.occurredAt)}</time>
              ),
            },
            {
              title: t('actor'),
              key: 'actor',
              sorter: true,
              render: (_, event) => (
                <span>
                  {event.actorName}
                  <small className="muted audit-id">{event.actorId}</small>
                </span>
              ),
            },
            {
              title: t('action'),
              key: 'action',
              sorter: true,
              render: (_, event) => t(`actions.${event.action}`),
            },
            {
              title: t('target'),
              key: 'target',
              sorter: true,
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
                <div className="row-actions">
                  <Button type="text" size="small" onClick={() => setSelected(event)}>
                    {t('details')}
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </div>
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
  if (
    typeof changes.operationId === 'string' &&
    (changes.scope === 'terminal' || changes.scope === 'all')
  ) {
    return (
      <dl>
        <dt>{t('fields.operationId')}</dt>
        <dd>{changes.operationId}</dd>
        <dt>{t('fields.scope')}</dt>
        <dd>{t('sessionScope.' + changes.scope)}</dd>
        {typeof changes.sessionId === 'string' && (
          <>
            <dt>{t('fields.sessionId')}</dt>
            <dd>{changes.sessionId}</dd>
          </>
        )}
      </dl>
    );
  }
  const fields = [
    'username',
    'displayName',
    'status',
    'roleIds',
    'code',
    'name',
    'description',
    'resourceIds',
    'parentId',
    'type',
    'sortOrder',
    'iconKey',
    'pageKey',
    'path',
    'actionKey',
    'method',
    'url',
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
                    ? raw.filter((entry): entry is string => typeof entry === 'string').join(', ')
                    : typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean'
                      ? String(raw)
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
