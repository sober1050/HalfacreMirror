import type { ReactNode } from 'react';
import { Button } from 'antd';
import { ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { t } from '../locales';
import { flattenResources } from '../common/access';
import { useSession } from '../stores/session';
export function PageResult({ title }: { title: string }) {
  useTranslation();
  const navigate = useNavigate();
  return (
    <section className="page-result">
      <ShieldCheck size={52} strokeWidth={1.2} aria-hidden="true" />
      <h1>{title}</h1>
      <Button type="primary" onClick={() => navigate('/')}>
        {t('common:backToWorkspace')}
      </Button>
    </section>
  );
}

export function ProtectedRoute({
  resourceId,
  children,
}: {
  resourceId: string;
  children: ReactNode;
}) {
  useTranslation();
  const { user } = useSession();
  if (
    !flattenResources(user?.resources ?? []).some(
      (resource) => resource.id === resourceId && resource.granted,
    )
  ) {
    return <PageResult title={t('common:thisFeatureIsNotAvailableToYou')} />;
  }
  return children;
}
