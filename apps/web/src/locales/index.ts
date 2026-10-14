import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zhCN from './zh-CN/messages.json';
import enUS from './en-US/messages.json';
import jaJP from './ja-JP/messages.json';
export const locales = ['zh-CN', 'en-US', 'ja-JP'] as const;
export type Locale = (typeof locales)[number];
export const LANGUAGE_KEY = 'halfacre:preferences:language';
export function resolveLocale(saved: string | null, languages: readonly string[]): Locale {
  if (locales.includes(saved as Locale)) return saved as Locale;
  for (const language of languages) {
    const primary = language.toLowerCase().split('-')[0];
    if (primary === 'zh') return 'zh-CN';
    if (primary === 'en') return 'en-US';
    if (primary === 'ja') return 'ja-JP';
  }
  return 'zh-CN';
}
let saved: string | null = null;
try {
  saved = globalThis.localStorage?.getItem(LANGUAGE_KEY) ?? null;
} catch {
  /* Preference storage can be disabled. */
}
void i18n.use(initReactI18next).init({
  resources: { 'zh-CN': zhCN, 'en-US': enUS, 'ja-JP': jaJP },
  lng: resolveLocale(saved, globalThis.navigator?.languages ?? []),
  fallbackLng: 'zh-CN',
  supportedLngs: locales,
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  initAsync: false,
});
export const t = (key: string, params?: Record<string, unknown>): string =>
  String(i18n.t(key, params));
export { i18n };
