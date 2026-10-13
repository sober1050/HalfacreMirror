import { useEffect, useRef, useState, type FormEvent } from 'react';
import { App, Avatar, Button, Drawer, Dropdown, Input, Menu, type MenuProps } from 'antd';
import { ChevronDown, LockKeyhole, LogOut, Menu as MenuIcon } from 'lucide-react';
import { MENU_DEFINITIONS } from '@halfacre/contracts';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { errorMessage, request } from '../api';
import { AppModal, Brand, ErrorNotice, menuIcons } from '../components';
import { useSession } from '../session';
import { BusinessPage } from './BusinessPage';
import { SidebarFooter } from './SidebarFooter';

function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { clear } = useSession();
  const { message } = App.useApp();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const submitting = useRef(false);
  useEffect(() => {
    if (open) {
      setFormKey((key) => key + 1);
      setError(null);
    }
  }, [open]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const values = new FormData(event.currentTarget);
    const currentPassword = String(values.get('currentPassword') ?? '');
    const newPassword = String(values.get('newPassword') ?? '');
    if (newPassword !== values.get('confirmPassword')) {
      setError('两次输入的新密码不一致，请检查后重试。');
      return;
    }
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      await request('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      onClose();
      clear();
      void message.success('密码已更新，请使用新密码重新登录。');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <AppModal
      open={open}
      onClose={onClose}
      busy={pending}
      title="修改密码"
      description="更新后，当前账户的所有登录会话将失效。"
    >
      {error && (
        <div className="form-alert">
          <ErrorNotice message={error} />
        </div>
      )}
      <form className="form-grid" key={formKey} onSubmit={(event) => void save(event)}>
        <div className="form-field">
          <label htmlFor="current-password">当前密码</label>
          <Input.Password
            id="current-password"
            name="currentPassword"
            autoComplete="current-password"
            required
            disabled={pending}
            maxLength={128}
          />
        </div>
        <div className="form-field">
          <label htmlFor="new-password">新密码</label>
          <Input.Password
            id="new-password"
            name="newPassword"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            disabled={pending}
            placeholder="至少 12 位，建议使用长口令"
            aria-describedby="new-password-description"
          />
          <p className="field-description" id="new-password-description">
            请输入 12–128 位密码
          </p>
        </div>
        <div className="form-field">
          <label htmlFor="confirm-password">确认新密码</label>
          <Input.Password
            id="confirm-password"
            name="confirmPassword"
            autoComplete="new-password"
            required
            maxLength={128}
            disabled={pending}
          />
        </div>
        <div className="form-actions">
          <Button onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" loading={pending}>
            保存新密码
          </Button>
        </div>
      </form>
    </AppModal>
  );
}

export function AppShell() {
  const { user, error, refresh, clear } = useSession();
  const { message } = App.useApp();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutPending = useRef(false);
  if (!user) return <Navigate to="/login" replace />;
  const visibleMenus = MENU_DEFINITIONS.filter(
    (menu) => menu.id === 'workspace' || user.menuIds.includes(menu.id),
  );
  const current = MENU_DEFINITIONS.find((menu) => menu.path === location.pathname);
  const items: MenuProps['items'] = (['工作空间', '系统管理'] as const).flatMap((group) => {
    const entries = visibleMenus.filter((menu) => menu.group === group);
    return entries.length
      ? [
          {
            key: group,
            type: 'group' as const,
            label: group,
            children: entries.map((menu) => ({
              key: menu.id,
              icon: menuIcons[menu.id],
              label: (
                <Link
                  to={menu.path}
                  onClick={() => setDrawerOpen(false)}
                  aria-current={current?.id === menu.id ? 'page' : undefined}
                >
                  {menu.label}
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
        aria-label="半亩方塘工作台"
      >
        <Brand compact />
      </Link>
      <div className="sidebar-caption">教师工具箱</div>
      <nav aria-label="主导航" className="main-nav">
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
      await request('/auth/logout', { method: 'POST' });
      clear();
    } catch (cause) {
      void message.error(errorMessage(cause));
    } finally {
      logoutPending.current = false;
      setLoggingOut(false);
    }
  }

  return (
    <div className="app-layout">
      <a href="#main-content" className="skip-link">
        跳转到主要内容
      </a>
      <aside className="sidebar">{sidebar}</aside>
      <Drawer
        title="导航菜单"
        aria-label="导航菜单"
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
              aria-label="打开导航菜单"
              onClick={() => setDrawerOpen(true)}
            />
            <span className="topbar-product">教师工作空间</span>
            <span className="breadcrumb-slash">/</span>
            <span className="topbar-current">{current?.label ?? '页面'}</span>
          </div>
          <div className="topbar-right">
            <span className="workspace-tag">
              <span className="live-dot" />
              我的方塘
            </span>
            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              menu={{
                'aria-label': '账户操作',
                items: [
                  { key: 'password', label: '修改密码', icon: <LockKeyhole size={16} /> },
                  { type: 'divider' },
                  { key: 'logout', label: '退出登录', icon: <LogOut size={16} /> },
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
                aria-label={`${user.displayName}的账户菜单`}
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
              <ErrorNotice message={`账户状态暂未同步：${error}`} retry={() => void refresh()} />
            </div>
          )}
          <Outlet />
        </BusinessPage>
      </div>
      <ChangePassword open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}
