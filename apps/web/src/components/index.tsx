import { LanguageSelector } from '../stores/preferences';
import type { AppError } from '../common/errors';
import { ErrorContent } from './ErrorContent';
import { t } from '../locales';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Empty, Modal, Spin } from 'antd';
import {
  BookOpen,
  ClipboardCheck,
  GraduationCap,
  LayoutGrid,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { MenuId } from '@halfacre/contracts';

export const menuIcons: Record<MenuId, ReactNode> = {
  workspace: <LayoutGrid aria-hidden="true" />,
  classes: <GraduationCap aria-hidden="true" />,
  attendance: <ClipboardCheck aria-hidden="true" />,
  'random-roll-call': <Shuffle aria-hidden="true" />,
  accounts: <Users aria-hidden="true" />,
  roles: <ShieldCheck aria-hidden="true" />,
  authorization: <BookOpen aria-hidden="true" />,
  audit: <ClipboardCheck aria-hidden="true" />,
};

export function Brand({ compact = false }: { compact?: boolean }) {
  useTranslation();
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <img src="/favicon.svg" width={42} height={42} alt="" />
      <div>
        <strong>{t('common:brand')}</strong>
        <span>HALFACRE MIRROR</span>
      </div>
    </div>
  );
}

export function ErrorNotice({ message, retry }: { message: AppError; retry?: () => void }) {
  useTranslation();
  return (
    <Alert
      className="error-notice"
      role="alert"
      type="error"
      showIcon
      title={t('common:unableToComplete')}
      description={<ErrorContent error={message} />}
      action={
        retry && (
          <Button size="small" icon={<RefreshCw size={14} />} onClick={retry}>
            {t('common:retry')}
          </Button>
        )
      }
    />
  );
}

export function LoadingPage() {
  useTranslation();
  return (
    <div className="loading-page" role="status" aria-label={t('common:loading')}>
      <Spin size="large" />
      <p>{t('common:openingYourWorkspace')}</p>
    </div>
  );
}

export function EmptyState({ description }: { description: string }) {
  useTranslation();
  return (
    <Empty className="empty-state" image={Empty.PRESENTED_IMAGE_SIMPLE} description={description} />
  );
}

export function AppModal({
  open,
  onClose,
  title,
  description,
  busy = false,
  portalContainer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  busy?: boolean;
  portalContainer?: Element;
  children: ReactNode;
}) {
  useTranslation();
  return (
    <Modal
      className="app-modal"
      rootClassName="app-modal-root"
      open={open}
      title={title}
      centered
      width={560}
      footer={null}
      destroyOnHidden
      closable={!busy}
      mask={{ closable: !busy }}
      keyboard={!busy}
      onCancel={() => {
        if (!busy) onClose();
      }}
      getContainer={portalContainer ? () => portalContainer as HTMLElement : undefined}
    >
      <div className="modal-language">
        <LanguageSelector popupContainer={portalContainer} />
      </div>
      {description && <p className="modal-description">{description}</p>}
      {children}
    </Modal>
  );
}
