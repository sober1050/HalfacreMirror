import { i18n, t } from '../locales';

export function resourceName(resource: { name: string }) {
  return i18n.exists(resource.name) ? t(resource.name) : resource.name;
}
