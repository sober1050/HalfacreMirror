import { useTranslation } from 'react-i18next';
import type { AppError } from '../common/errors';
export function ErrorContent({ error }: { error: AppError }) {
  const { t, i18n } = useTranslation('errors');
  const issue = error.issues?.[0];
  const key = issue ? `validation.${issue.code}` : error.code;
  const params = { ...(issue?.params ?? error.params ?? {}) };
  if (typeof params.field === 'string')
    params.field = t(`fields.${params.field}`, { defaultValue: t('input') });
  if (error.code === 'INVALID_RESOURCE' && typeof params.reason === 'string')
    params.reason = t(`resourceReasons.${params.reason}`, { defaultValue: t('input') });
  const text = i18n.exists(`errors:${key}`) ? t(key, params) : t('REQUEST_FAILED');
  const field = issue?.path.at(-1);
  return (
    <>
      {typeof error.params?.row === 'number' && <>{t('row', { row: error.params.row })} </>}
      {field !== undefined && (
        <>{t('field', { field: t(`fields.${String(field)}`, { defaultValue: t('input') }) })} </>
      )}
      {text}
    </>
  );
}
