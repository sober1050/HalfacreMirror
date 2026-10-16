import { Button } from 'antd';
import { ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { t } from '../locales';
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
