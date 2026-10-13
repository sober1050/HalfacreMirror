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
};

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <img src="/favicon.svg" width={42} height={42} alt="" />
      <div>
        <strong>半亩方塘</strong>
        <span>HALFACRE MIRROR</span>
      </div>
    </div>
  );
}

export function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <Alert
      className="error-notice"
      role="alert"
      type="error"
      showIcon
      title="暂时未能完成"
      description={message}
      action={
        retry && (
          <Button size="small" icon={<RefreshCw size={14} />} onClick={retry}>
            重试
          </Button>
        )
      }
    />
  );
}

export function LoadingPage() {
  return (
    <div className="loading-page" role="status" aria-label="正在加载">
      <Spin size="large" />
      <p>正在打开你的工作空间…</p>
    </div>
  );
}

export function EmptyState({ description }: { description: string }) {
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
      {description && <p className="modal-description">{description}</p>}
      {children}
    </Modal>
  );
}
