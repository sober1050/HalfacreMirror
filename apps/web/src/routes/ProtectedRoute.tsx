import type { ReactNode } from 'react';
import { Button } from 'antd';
import { ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { t } from '../locales';
import type { MenuId } from '@halfacre/contracts';
import { useSession } from '../stores/session';
export function PageResult({ title, description }: { title: string; description: string }) {
  useTranslation();
  const navigate = useNavigate();
  return (
    <section className="page-result">
      <ShieldCheck size={52} strokeWidth={1.2} aria-hidden="true" />
      <h1>{title}</h1>
      <p>{description}</p>
      <Button type="primary" onClick={() => navigate('/')}>
        {t('common:backToWorkspace')}
      </Button>
    </section>
  );
}

export function ProtectedRoute({ menuId, children }: { menuId: MenuId; children: ReactNode }) {
  useTranslation();
  const { user } = useSession();
  if (
    (menuId === 'audit' && !user?.isAdmin) ||
    (menuId !== 'workspace' && menuId !== 'audit' && !user?.menuIds.includes(menuId))
  ) {
    return (
      <PageResult
        title={t('common:thisFeatureIsNotAvailableToYou')}
        description={t('common:askYourAdministratorToConfigureTheMenusForYour')}
      />
    );
  }
  return children;
}
