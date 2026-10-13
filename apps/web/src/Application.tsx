import type { ReactNode } from 'react';
import { Button } from 'antd';
import { Compass, ShieldCheck } from 'lucide-react';
import type { MenuId } from '@halfacre/contracts';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Brand, LoadingPage } from './components';
import { AppShell } from './framework/AppShell';
import { LoginPage } from './LoginPage';
import { AccountsPage } from './pages/AccountsPage';
import { AttendancePage } from './pages/AttendancePage';
import { RandomRollCallPage } from './pages/RandomRollCallPage';
import { ClassesPage } from './pages/ClassesPage';
import { AuthorizationPage } from './pages/AuthorizationPage';
import { RolesPage } from './pages/RolesPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { useSession } from './session';

function PageResult({ title, description }: { title: string; description: string }) {
  const navigate = useNavigate();
  return (
    <section className="page-result">
      <ShieldCheck size={52} strokeWidth={1.2} aria-hidden="true" />
      <h1>{title}</h1>
      <p>{description}</p>
      <Button type="primary" onClick={() => navigate('/')}>
        返回工作台
      </Button>
    </section>
  );
}

function ProtectedPage({ menuId, children }: { menuId: MenuId; children: ReactNode }) {
  const { user } = useSession();
  if (menuId !== 'workspace' && !user?.menuIds.includes(menuId)) {
    return (
      <PageResult title="此入口尚未向你开放" description="请联系管理员，为你的角色配置相应菜单。" />
    );
  }
  return children;
}

export function Application() {
  const { user, loading, error, refresh } = useSession();
  if (loading) return <LoadingPage />;
  if (!user && error)
    return (
      <div className="connection-error">
        <Brand />
        <section className="page-result">
          <Compass size={52} strokeWidth={1.2} />
          <h1>工作空间暂时无法连接</h1>
          <p>{error}</p>
          <Button type="primary" onClick={() => void refresh()}>
            重新连接
          </Button>
        </section>
      </div>
    );
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={<AppShell />}>
        <Route index element={<WorkspacePage />} />
        <Route
          path="classes"
          element={
            <ProtectedPage menuId="classes">
              <ClassesPage key={user?.id} />
            </ProtectedPage>
          }
        />
        <Route
          path="attendance"
          element={
            <ProtectedPage menuId="attendance">
              <AttendancePage key={user?.id} />
            </ProtectedPage>
          }
        />
        <Route
          path="random-roll-call"
          element={
            <ProtectedPage menuId="random-roll-call">
              <RandomRollCallPage key={user?.id} />
            </ProtectedPage>
          }
        />
        <Route
          path="accounts"
          element={
            <ProtectedPage menuId="accounts">
              <AccountsPage />
            </ProtectedPage>
          }
        />
        <Route
          path="roles"
          element={
            <ProtectedPage menuId="roles">
              <RolesPage />
            </ProtectedPage>
          }
        />
        <Route
          path="authorization"
          element={
            <ProtectedPage menuId="authorization">
              <AuthorizationPage />
            </ProtectedPage>
          }
        />
        <Route
          path="*"
          element={<PageResult title="这里还没有内容" description="你可以返回工作台继续。" />}
        />
      </Route>
    </Routes>
  );
}
