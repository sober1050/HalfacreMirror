import { Button, Modal, Spinner } from '@heroui/react';
import {
  BookOpen,
  CircleAlert,
  ClipboardCheck,
  GraduationCap,
  Inbox,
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
    <div className="error-notice" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <div>
        <strong>暂时未能完成</strong>
        <p>{message}</p>
      </div>
      {retry && (
        <Button variant="tertiary" size="sm" onPress={retry}>
          <RefreshCw size={14} />
          重试
        </Button>
      )}
    </div>
  );
}

export function LoadingPage() {
  return (
    <div className="loading-page" role="status" aria-label="正在加载">
      <Spinner size="lg" />
      <p>正在打开你的工作空间…</p>
    </div>
  );
}

export function EmptyState({ description }: { description: string }) {
  return (
    <div className="empty-state">
      <Inbox size={38} strokeWidth={1.3} aria-hidden="true" />
      <p>{description}</p>
    </div>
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
    <Modal.Backdrop
      UNSTABLE_portalContainer={portalContainer}
      isOpen={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      isDismissable={!busy}
      isKeyboardDismissDisabled={busy}
    >
      <Modal.Container size="md" placement="center" scroll="inside">
        <Modal.Dialog className="app-modal" aria-label={title}>
          {!busy && <Modal.CloseTrigger aria-label="关闭对话框" />}
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            {description && <p className="modal-description">{description}</p>}
            {children}
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
