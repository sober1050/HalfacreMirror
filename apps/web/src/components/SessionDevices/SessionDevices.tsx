import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Drawer, Tag } from 'antd';
import { LogOut, RefreshCw } from 'lucide-react';
import type { PendingOperation, SessionDevice, Success } from '@halfacre/contracts';
import { useTranslation } from 'react-i18next';
import { authenticationApi } from '../../api/authentication';
import { accountsApi } from '../../api/accounts';
import { normalizeError, type AppError } from '../../api/client';
import { useRemoteList } from '../../hooks/useRemoteList';
import { useFormatters } from '../../hooks/useFormatters';
import { useSession } from '../../stores/session';
import { useAccess } from '../../hooks/useAccess';
import { AppModal, ErrorNotice } from '../index';
import { DataTable } from '../DataTable';
import { t } from '../../locales';
import './session-devices.css';

/** Mounted only while open so management reads require the user's explicit operation. */
export function SessionDevices({
  account,
  onClose,
}: {
  account?: { id: string; displayName: string };
  onClose: () => void;
}) {
  useTranslation();
  const { refresh } = useSession();
  const { can } = useAccess();
  const { dateTime } = useFormatters();
  const list = useRemoteList<SessionDevice>(
    account ? `/accounts/${encodeURIComponent(account.id)}/sessions` : '/auth/sessions',
  );
  const [target, setTarget] = useState<SessionDevice | 'all' | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [pending, setPending] = useState(false);
  const [processing, setProcessing] = useState<string[]>([]);
  const active = useRef(false);
  const submitting = useRef(false);
  const canRevoke = !account || can('accounts.revoke-sessions');
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function revoke() {
    if (!target || submitting.current || !canRevoke) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      let result: Success | PendingOperation;
      if (account)
        result =
          target === 'all'
            ? await accountsApi.logoutAll(account.id)
            : await accountsApi.revokeSession(account.id, target.id);
      else
        result =
          target === 'all'
            ? await authenticationApi.logoutAll()
            : await authenticationApi.revokeSession(target.id);
      if (!active.current) return;
      if ('status' in result)
        setProcessing(
          target === 'all'
            ? list.items.map((item) => item.id)
            : (current) => [...current, target.id],
        );
      setTarget(null);
      await list.reload();
      if (active.current && (target === 'all' || target.current)) await refresh();
    } catch (cause) {
      if (active.current) setError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }
  return (
    <Drawer
      rootClassName="app-drawer-root"
      title={
        account ? t('sessions:accountDevices', { name: account.displayName }) : t('sessions:title')
      }
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      size={760}
      className="app-drawer session-devices-drawer"
      extra={
        <div className="row-actions">
          <Button
            type="text"
            icon={<RefreshCw size={16} />}
            disabled={pending}
            onClick={() => void list.reload()}
            aria-label={t('sessions:refresh')}
          />
          {canRevoke && (
            <Button
              danger
              disabled={pending || !list.items.length}
              onClick={() => setTarget('all')}
            >
              {t('sessions:revokeAll')}
            </Button>
          )}
        </div>
      }
    >
      {error && !target && <ErrorNotice message={error} />}
      {processing.some((id) => list.items.some((item) => item.id === id)) && (
        <Alert showIcon type="info" title={t('sessions:processing')} />
      )}
      <DataTable<SessionDevice>
        label={t('sessions:title')}
        columnManagement={false}
        dataSource={list.items}
        loading={list.loading}
        error={list.error}
        onRetry={() => void list.reload()}
        emptyDescription={t('sessions:empty')}
        columns={[
          {
            key: 'device',
            title: t('sessions:device'),
            render: (_, device) => (
              <div className="session-device-name">
                <span>{device.userAgent || t('sessions:unknownDevice')}</span>
                {device.current && <Tag>{t('sessions:current')}</Tag>}
                <dl className="session-device-dates">
                  <dt>{t('sessions:created')}</dt>
                  <dd>{dateTime(device.createdAt)}</dd>
                  <dt>{t('sessions:lastSeen')}</dt>
                  <dd>{dateTime(device.lastSeenAt)}</dd>
                  <dt>{t('sessions:expires')}</dt>
                  <dd>{dateTime(device.expiresAt)}</dd>
                </dl>
              </div>
            ),
          },
          ...(canRevoke
            ? [
                {
                  key: 'actions',
                  title: t('accounts:actions'),
                  width: 132,
                  render: (_: unknown, device: SessionDevice) => (
                    <div className="row-actions">
                      <Button
                        size="small"
                        type="text"
                        danger
                        icon={<LogOut size={14} />}
                        disabled={pending || processing.includes(device.id)}
                        onClick={() => {
                          setTarget(device);
                          setError(null);
                        }}
                      >
                        {processing.includes(device.id)
                          ? t('sessions:processing')
                          : t('sessions:revoke')}
                      </Button>
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      <AppModal
        open={target !== null}
        title={target === 'all' ? t('sessions:revokeAll') : t('sessions:revoke')}
        description={target === 'all' ? t('sessions:confirmAll') : t('sessions:confirmOne')}
        busy={pending}
        onClose={() => setTarget(null)}
      >
        {error && <ErrorNotice message={error} />}
        <div className="form-actions">
          <Button disabled={pending} onClick={() => setTarget(null)}>
            {t('accounts:cancel')}
          </Button>
          <Button danger type="primary" loading={pending} onClick={() => void revoke()}>
            {t('sessions:revoke')}
          </Button>
        </div>
      </AppModal>
    </Drawer>
  );
}
