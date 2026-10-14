import { ProtectedRoute, PageResult } from './ProtectedRoute';
import { AuditPage } from '../pages/audit/AuditPage';
import { ErrorContent } from '../components/ErrorContent';
import { t } from '../locales';
import { useTranslation } from 'react-i18next';
import { Button } from 'antd';
import { Compass } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Brand, LoadingPage } from '../components/index';
import { AppShell } from '../layouts/AppLayout/AppShell';
import { LoginPage } from '../pages/login/LoginPage';
import { AccountsPage } from '../pages/accounts/AccountsPage';
import { AttendancePage } from '../pages/attendance/AttendancePage';
import { RandomRollCallPage } from '../pages/random-roll-call/RandomRollCallPage';
import { ClassesPage } from '../pages/classes/ClassesPage';
import { AuthorizationPage } from '../pages/authorization/AuthorizationPage';
import { RolesPage } from '../pages/roles/RolesPage';
import { WorkspacePage } from '../pages/workspace/WorkspacePage';
import { useSession } from '../stores/session';

export function ApplicationRoutes() {
  useTranslation();
  const { user, loading, error, refresh } = useSession();
  if (loading) return <LoadingPage />;
  if (!user && error)
    return (
      <div className="connection-error">
        <Brand />
        <section className="page-result">
          <Compass size={52} strokeWidth={1.2} />
          <h1>{t('common:theWorkspaceIsTemporarilyUnavailable')}</h1>
          <p>
            <ErrorContent error={error} />
          </p>
          <Button type="primary" onClick={() => void refresh()}>
            {t('common:reconnect')}
          </Button>
        </section>
      </div>
    );
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={<AppShell key={user?.id} />}>
        <Route
          path="audit"
          element={
            <ProtectedRoute menuId="audit">
              <AuditPage key={user?.id} />
            </ProtectedRoute>
          }
        />
        <Route index element={<WorkspacePage />} />
        <Route
          path="classes"
          element={
            <ProtectedRoute menuId="classes">
              <ClassesPage key={user?.id} />
            </ProtectedRoute>
          }
        />
        <Route
          path="attendance"
          element={
            <ProtectedRoute menuId="attendance">
              <AttendancePage key={user?.id} />
            </ProtectedRoute>
          }
        />
        <Route
          path="random-roll-call"
          element={
            <ProtectedRoute menuId="random-roll-call">
              <RandomRollCallPage key={user?.id} />
            </ProtectedRoute>
          }
        />
        <Route
          path="accounts"
          element={
            <ProtectedRoute menuId="accounts">
              <AccountsPage key={user?.id} />
            </ProtectedRoute>
          }
        />
        <Route
          path="roles"
          element={
            <ProtectedRoute menuId="roles">
              <RolesPage key={user?.id} />
            </ProtectedRoute>
          }
        />
        <Route
          path="authorization"
          element={
            <ProtectedRoute menuId="authorization">
              <AuthorizationPage key={user?.id} />
            </ProtectedRoute>
          }
        />
        <Route
          path="*"
          element={
            <PageResult
              title={t('common:thereIsNothingHereYet')}
              description={t('common:returnToYourWorkspaceToContinue')}
            />
          }
        />
      </Route>
    </Routes>
  );
}
