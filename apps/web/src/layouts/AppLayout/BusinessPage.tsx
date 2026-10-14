import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Copyright } from './Copyright';

/** The shell mounts this once; route pages only supply their business content. */
export function BusinessPage({ children }: { children: ReactNode }) {
  useTranslation();
  const { pathname } = useLocation();
  const scrollArea = useRef<HTMLElement>(null);
  useEffect(() => {
    scrollArea.current?.scrollTo({ top: 0, left: 0 });
  }, [pathname]);

  return (
    <main className="main-content" id="main-content" ref={scrollArea} tabIndex={-1}>
      <div className="business-page">
        <div className="business-page-body">{children}</div>
        <footer className="page-footer" aria-label={t('navigation:pageCopyright')}>
          <Copyright />
        </footer>
      </div>
    </main>
  );
}
