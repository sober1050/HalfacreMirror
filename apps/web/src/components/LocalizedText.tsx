import { useTranslation } from 'react-i18next';
export function LocalizedText({ id, params }: { id: string; params?: Record<string, unknown> }) {
  const { t } = useTranslation();
  return <>{t(id, params)}</>;
}
/** Toast content stays subscribed to language changes for its entire visible lifetime. */
export function localizedMessage(id: string, params?: Record<string, unknown>) {
  return <LocalizedText id={id} params={params} />;
}
