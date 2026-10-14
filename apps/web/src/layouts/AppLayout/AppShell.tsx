import { ChangePassword } from '../../pages/login/ChangePassword';
import { authenticationApi } from '../../api/authentication';
import { ErrorContent } from '../../components/ErrorContent';
import { LanguageSelector } from '../../stores/preferences';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { useRef, useState } from 'react';
import { App, Avatar, Button, Drawer, Dropdown, Menu, type MenuProps } from 'antd';
import { ChevronDown, LockKeyhole, LogOut, Menu as MenuIcon } from 'lucide-react';
import { MENU_DEFINITIONS } from '@halfacre/contracts';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { normalizeError } from '../../api/client';
import { Brand, ErrorNotice, menuIcons } from '../../components/index';
import { useSession } from '../../stores/session';
import { BusinessPage } from './BusinessPage';
import { SidebarFooter } from './SidebarFooter';

export function AppShell() {
  useTranslation();
  const { user, error, refresh, clear } = useSession();
  const { message } = App.useApp();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutPending = useRef(false);
  if (!user) return <Navigate to="/login" replace />;
  const visibleMenus = MENU_DEFINITIONS.filter((menu) =>
    menu.adminOnly ? user.isAdmin : menu.id === 'workspace' || user.menuIds.includes(menu.id),
  );
  const current = MENU_DEFINITIONS.find((menu) => menu.path === location.pathname);
  const items: MenuProps['items'] = (['workspace', 'administration'] as const).flatMap((group) => {
    const entries = visibleMenus.filter((menu) => menu.group === group);
    return entries.length
      ? [
          {
            key: group,
            type: 'group' as const,
            label: t(`navigation:groups.${group}`),
            children: entries.map((menu) => ({
              key: menu.id,
              icon: menuIcons[menu.id],
              label: (
                <Link
                  to={menu.path}
                  onClick={() => setDrawerOpen(false)}
                  aria-current={current?.id === menu.id ? 'page' : undefined}
                >
                  {t(menu.label)}
                </Link>
              ),
            })),
          },
        ]
      : [];
  });
  const sidebar = (
    <>
      <Link
        className="brand-link"
        to="/"
        onClick={() => setDrawerOpen(false)}
        aria-label={t('navigation:halfacreMirrorWorkspace')}
      >
        <Brand compact />
      </Link>
      <div className="sidebar-caption">{t('navigation:teacherToolbox')}</div>
      <nav aria-label={t('navigation:mainNavigation')} className="main-nav">
        <Menu mode="inline" selectedKeys={current ? [current.id] : []} items={items} />
      </nav>
      <SidebarFooter />
    </>
  );

  async function logout() {
    if (logoutPending.current) return;
    logoutPending.current = true;
    setLoggingOut(true);
    try {
      await authenticationApi.logout();
      clear();
    } catch (cause) {
      void message.error(<ErrorContent error={normalizeError(cause)} />);
    } finally {
      logoutPending.current = false;
      setLoggingOut(false);
    }
  }

  return (
    <div className="app-layout">
      <a href="#main-content" className="skip-link">
        {t('navigation:skipToMainContent')}
      </a>
      <aside className="sidebar">{sidebar}</aside>
      <Drawer
        title={t('navigation:navigationMenu')}
        aria-label={t('navigation:navigationMenu')}
        placement="left"
        width={288}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        className="navigation-drawer"
        destroyOnHidden
      >
        {sidebar}
      </Drawer>
      <div className="main-layout">
        <header className="topbar">
          <div className="topbar-location">
            <Button
              className="mobile-menu"
              type="text"
              icon={<MenuIcon size={20} />}
              aria-label={t('navigation:openNavigationMenu')}
              onClick={() => setDrawerOpen(true)}
            />
            <span className="topbar-product">{t('navigation:teacherWorkspace')}</span>
            <span className="breadcrumb-slash">/</span>
            <span className="topbar-current">
              {current ? t(current.label) : t('navigation:page')}
            </span>
          </div>
          <div className="topbar-right">
            <LanguageSelector />
            <span className="workspace-tag">
              <span className="live-dot" />
              {t('navigation:myWorkspace')}
            </span>
            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              menu={{
                'aria-label': t('navigation:accountActions'),
                items: [
                  {
                    key: 'password',
                    label: t('navigation:changePassword'),
                    icon: <LockKeyhole size={16} />,
                  },
                  { type: 'divider' },
                  { key: 'logout', label: t('navigation:signOut'), icon: <LogOut size={16} /> },
                ],
                onClick: ({ key }) => {
                  if (key === 'password') setPasswordOpen(true);
                  else if (key === 'logout') void logout();
                },
              }}
            >
              <Button
                type="text"
                className="user-menu"
                aria-label={t('navigation:accountMenuFor', { v0: user.displayName })}
                disabled={loggingOut}
              >
                <Avatar size={32} className="user-avatar">
                  {Array.from(user.displayName)[0]}
                </Avatar>
                <span className="user-menu-name">{user.displayName}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </Button>
            </Dropdown>
          </div>
        </header>
        <BusinessPage>
          {error && (
            <div className="session-warning">
              <ErrorNotice message={error} retry={() => void refresh()} />
            </div>
          )}
          <Outlet />
        </BusinessPage>
      </div>
      <ChangePassword open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}
