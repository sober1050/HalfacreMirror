import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { Copyright } from './Copyright';

/** Shared by the desktop navigation and the mobile drawer. */
export function SidebarFooter() {
  useTranslation();
  return (
    <footer className="sidebar-bottom" aria-label={t('navigation:aboutAndCopyright')}>
      <strong>{t('navigation:halfacreMirrorTeacherToolbox')}</strong>
      <p>{t('navigation:rediscoverTheJoyOfTeaching')}</p>
      <Copyright />
    </footer>
  );
}
