import { SessionDevices } from '../../components/SessionDevices/SessionDevices';
import { ResourceIcon } from '../../components/ResourceIcon';
import { ChangePassword } from '../../pages/login/ChangePassword';
import { authenticationApi } from '../../api/authentication';
import { ErrorContent } from '../../components/ErrorContent';
import { LanguageSelector } from '../../stores/preferences';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState } from 'react';
import { App, Alert, Avatar, Button, Drawer, Dropdown, Menu, type MenuProps } from 'antd';
import { ChevronDown, LockKeyhole, LogOut, Monitor, Menu as MenuIcon } from 'lucide-react';
import type { FrontendResourceNode } from '@halfacre/contracts';
import { navigationResources, pageResources, resourceAncestors } from '../../common/access';
import { resourceName } from '../../common/resource-name';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { normalizeError } from '../../api/client';
import { Brand, ErrorNotice } from '../../components/index';
import { useSession } from '../../stores/session';
import { BusinessPage } from './BusinessPage';
import { SidebarFooter } from './SidebarFooter';

export function AppShell() {
  useTranslation();
  const { user, error, refresh, syncPending } = useSession();
  const { message } = App.useApp();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutPending = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  if (!user) return <Navigate to="/login" replace />;
  const current = pageResources(user.resources).find((menu) => menu.path === location.pathname);
  function navigationItems(resources: FrontendResourceNode[], depth = 0): MenuProps['items'] {
    return resources.map((resource) => {
      const label =
        resource.granted && resource.pageKey && resource.path ? (
          <Link
            to={resource.path}
            onClick={(event) => {
              event.stopPropagation();
              setDrawerOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.stopPropagation();
            }}
            aria-current={current?.id === resource.id ? 'page' : undefined}
          >
            {resourceName(resource)}
          </Link>
        ) : (
          resourceName(resource)
        );
      const item = {
        key: resource.id,
        label,
        className: current?.id === resource.id ? 'resource-navigation-current' : undefined,
        icon: resource.iconKey ? (
          <span className="resource-navigation-icon">
            <ResourceIcon resource={resource} />
          </span>
        ) : undefined,
      };
      if (resource.type === 'group')
        return {
          ...item,
          type: 'group' as const,
          className:
            depth === 0 ? 'resource-navigation-section' : 'resource-navigation-nested-group',
          label: (
            <span className="resource-navigation-group">
              <ResourceIcon resource={resource} size={15} />
              <span>{label}</span>
            </span>
          ),
          children: navigationItems(resource.children, depth + 1),
        };
      if (resource.children.length)
        return {
          ...item,
          children: navigationItems(resource.children, depth + 1) ?? [],
        };
      return item;
    });
  }
  const items = navigationItems(navigationResources(user.resources));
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
      <nav aria-label={t('navigation:mainNavigation')} className="main-nav">
        <Menu
          key={location.pathname}
          mode="inline"
          inlineIndent={0}
          selectedKeys={current ? [current.id] : []}
          defaultOpenKeys={current ? resourceAncestors(user.resources, current.id) : []}
          items={items}
        />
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
    } catch (cause) {
      if (active.current) void message.error(<ErrorContent error={normalizeError(cause)} />);
    } finally {
      logoutPending.current = false;
      if (active.current) setLoggingOut(false);
    }
  }

  return (
    <div className="app-layout">
      <a href="#main-content" className="skip-link">
        {t('navigation:skipToMainContent')}
      </a>
      <aside className="sidebar">{sidebar}</aside>
      <Drawer
        rootClassName="app-drawer-root"
        title={t('navigation:navigationMenu')}
        aria-label={t('navigation:navigationMenu')}
        placement="left"
        size={288}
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
              {current ? resourceName(current) : t('navigation:page')}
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
                  { key: 'sessions', label: t('sessions:title'), icon: <Monitor size={16} /> },
                  {
                    key: 'password',
                    label: t('navigation:changePassword'),
                    icon: <LockKeyhole size={16} />,
                  },
                  ...(user.isAdmin
                    ? [
                        {
                          key: 'resources',
                          label: <Link to="/_system/resources">{t('navigation:resources')}</Link>,
                        },
                      ]
                    : []),
                  { type: 'divider' },
                  { key: 'logout', label: t('navigation:signOut'), icon: <LogOut size={16} /> },
                ],
                onClick: ({ key }) => {
                  if (key === 'sessions') setSessionsOpen(true);
                  else if (key === 'password') setPasswordOpen(true);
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
          {syncPending && (
            <Alert
              className="session-warning"
              showIcon
              type="info"
              title={t('sessions:syncPending')}
              action={
                <Button size="small" onClick={() => void refresh()}>
                  {t('sessions:refresh')}
                </Button>
              }
            />
          )}
          {error && (
            <div className="session-warning">
              <ErrorNotice message={error} retry={() => void refresh()} />
            </div>
          )}
          <Outlet />
        </BusinessPage>
      </div>
      {sessionsOpen && <SessionDevices onClose={() => setSessionsOpen(false)} />}
      <ChangePassword open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}
