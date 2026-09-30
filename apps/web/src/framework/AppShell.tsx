import { useEffect, useState, type FormEvent } from 'react';
import {
  Avatar,
  Button,
  Drawer,
  Dropdown,
  FieldError,
  Form,
  Input,
  Label,
  Separator,
  Spinner,
  TextField,
  toast,
  useOverlayState,
} from '@heroui/react';
import { ChevronDown, LockKeyhole, LogOut, Menu } from 'lucide-react';
import { MENU_DEFINITIONS } from '@halfacre/contracts';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { errorMessage, request } from '../api';
import { AppModal, Brand, ErrorNotice, menuIcons } from '../components';
import { useSession } from '../session';
import { BusinessPage } from './BusinessPage';
import { SidebarFooter } from './SidebarFooter';

function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { clear } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  useEffect(() => {
    if (open) {
      setFormKey((key) => key + 1);
      setError(null);
    }
  }, [open]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const currentPassword = String(values.get('currentPassword') ?? '');
    const newPassword = String(values.get('newPassword') ?? '');
    if (newPassword !== values.get('confirmPassword')) {
      setError('两次输入的新密码不一致，请检查后重试。');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await request('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      onClose();
      clear();
      toast.success('密码已更新，请使用新密码重新登录。');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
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
      <Form className="form-grid" key={formKey} onSubmit={save}>
        <TextField
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          isRequired
          isDisabled={pending}
        >
          <Label>当前密码</Label>
          <Input maxLength={128} />
          <FieldError>请输入当前密码</FieldError>
        </TextField>
        <TextField
          name="newPassword"
          type="password"
          autoComplete="new-password"
          isRequired
          minLength={12}
          maxLength={128}
          isDisabled={pending}
        >
          <Label>新密码</Label>
          <Input placeholder="至少 12 位，建议使用长口令" />
          <FieldError>请输入 12–128 位密码</FieldError>
        </TextField>
        <TextField
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          isRequired
          maxLength={128}
          isDisabled={pending}
        >
          <Label>确认新密码</Label>
          <Input />
          <FieldError>请再次输入新密码</FieldError>
        </TextField>
        <div className="form-actions">
          <Button variant="secondary" onPress={onClose} isDisabled={pending}>
            取消
          </Button>
          <Button type="submit" isPending={pending}>
            {pending && <Spinner size="sm" color="current" />}保存新密码
          </Button>
        </div>
      </Form>
    </AppModal>
  );
}

export function AppShell() {
  const { user, error, refresh, clear } = useSession();
  const location = useLocation();
  const drawer = useOverlayState();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  if (!user) return <Navigate to="/login" replace />;
  const visibleMenus = MENU_DEFINITIONS.filter(
    (menu) => menu.id === 'workspace' || user.menuIds.includes(menu.id),
  );
  const current = MENU_DEFINITIONS.find((menu) => menu.path === location.pathname);
  const sidebar = (
    <>
      <Link className="brand-link" to="/" onClick={drawer.close} aria-label="半亩方塘工作台">
        <Brand compact />
      </Link>
      <div className="sidebar-caption">教师工具箱</div>
      <nav aria-label="主导航" className="main-nav">
        {(['工作空间', '系统管理'] as const).map((group) => {
          const entries = visibleMenus.filter((menu) => menu.group === group);
          return entries.length ? (
            <div className="nav-group" key={group}>
              <p className="nav-group-label">{group}</p>
              {entries.map((menu) => (
                <NavLink
                  key={menu.id}
                  to={menu.path}
                  end={menu.id === 'workspace'}
                  onClick={drawer.close}
                  className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                >
                  {menuIcons[menu.id]}
                  <span>{menu.label}</span>
                </NavLink>
              ))}
            </div>
          ) : null;
        })}
      </nav>
      <SidebarFooter />
    </>
  );

  async function logout() {
    setLoggingOut(true);
    try {
      await request('/auth/logout', { method: 'POST' });
      clear();
    } catch (cause) {
      toast.danger(errorMessage(cause));
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="app-layout">
      <a href="#main-content" className="skip-link">
        跳转到主要内容
      </a>
      <aside className="sidebar">{sidebar}</aside>
      <Drawer state={drawer}>
        <Drawer.Backdrop>
          <Drawer.Content placement="left">
            <Drawer.Dialog aria-label="导航菜单" className="navigation-drawer">
              <Drawer.CloseTrigger aria-label="关闭导航菜单" />
              <Drawer.Body>{sidebar}</Drawer.Body>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      </Drawer>
      <div className="main-layout">
        <header className="topbar">
          <div className="topbar-location">
            <Button
              className="mobile-menu"
              variant="ghost"
              isIconOnly
              aria-label="打开导航菜单"
              onPress={drawer.open}
            >
              <Menu size={20} />
            </Button>
            <span className="topbar-product">教师工作空间</span>
            <span className="breadcrumb-slash">/</span>
            <span>{current?.label ?? '页面'}</span>
          </div>
          <div className="topbar-right">
            <span className="workspace-tag">
              <span className="live-dot" />
              我的方塘
            </span>
            <Dropdown>
              <Dropdown.Trigger>
                <Button
                  variant="ghost"
                  className="user-menu"
                  aria-label={`${user.displayName}的账户菜单`}
                  isDisabled={loggingOut}
                >
                  <Avatar size="sm" className="user-avatar">
                    <Avatar.Fallback>{user.displayName.slice(0, 1)}</Avatar.Fallback>
                  </Avatar>
                  <span className="user-menu-name">{user.displayName}</span>
                  <ChevronDown size={12} />
                </Button>
              </Dropdown.Trigger>
              <Dropdown.Popover placement="bottom end">
                <Dropdown.Menu
                  aria-label="账户操作"
                  onAction={(key) => {
                    if (key === 'password') setPasswordOpen(true);
                    else if (key === 'logout') void logout();
                  }}
                >
                  <Dropdown.Item id="password" textValue="修改密码">
                    <LockKeyhole size={16} />
                    <Label>修改密码</Label>
                  </Dropdown.Item>
                  <Separator />
                  <Dropdown.Item id="logout" textValue="退出登录" className="danger-text">
                    <LogOut size={16} />
                    <Label>退出登录</Label>
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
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
