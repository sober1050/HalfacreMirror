import { useTranslation } from 'react-i18next';
import { clientTimeZone, formatDateTime } from '../common/date-time';
export function useFormatters() {
  const { i18n } = useTranslation();
  const timeZone = clientTimeZone();
  return {
    timeZone,
    date: (value: string | null | undefined) =>
      formatDateTime(value, i18n.language, timeZone, true),
    dateTime: (value: string | null | undefined) => formatDateTime(value, i18n.language, timeZone),
  };
}
