import { useEffect } from 'react';
import { Select } from 'antd';
import { useTranslation } from 'react-i18next';
import { i18n, LANGUAGE_KEY, locales, type Locale } from '../locales';
export function LanguageSelector() {
  const { t } = useTranslation('common');
  return (
    <Select
      className="language-selector"
      classNames={{ popup: { root: 'language-selector-popup' } }}
      aria-label={t('language')}
      value={i18n.language as Locale}
      options={locales.map((value) => ({
        value,
        label: { 'zh-CN': '简体中文', 'en-US': 'English', 'ja-JP': '日本語' }[value],
      }))}
      onChange={(value: Locale) => {
        void i18n.changeLanguage(value);
        try {
          localStorage.setItem(LANGUAGE_KEY, value);
        } catch {
          /* The choice remains active for this page. */
        }
      }}
    />
  );
}
export function useDocumentLanguage() {
  const { i18n, t } = useTranslation('common');
  useEffect(() => {
    document.documentElement.lang = i18n.language;
    document.title = t('applicationTitle');
  }, [i18n.language, t]);
}
