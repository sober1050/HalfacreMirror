import { clientTimeZone, formatDateTime } from '../common/date-time';
export function useFormatters() {
  const timeZone = clientTimeZone();
  return {
    dateTime: (value: string | null | undefined) => formatDateTime(value, timeZone),
  };
}
