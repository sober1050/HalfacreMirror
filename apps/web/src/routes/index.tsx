import { useEffect, useMemo, useState } from 'react';
import { ResourcesPage } from '../pages/resources/ResourcesPage';
import { ProtectedRoute, PageResult } from './ProtectedRoute';
import { ErrorContent } from '../components/ErrorContent';
import { t } from '../locales';
import { useTranslation } from 'react-i18next';
import { Button } from 'antd';
import { Compass } from 'lucide-react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Brand, LoadingPage } from '../components/index';
import { AppShell } from '../layouts/AppLayout/AppShell';
import { LoginPage } from '../pages/login/LoginPage';
import { useSession } from '../stores/session';
import { pageResources } from '../common/access';
import { pageRegistry } from './pages';

export function ApplicationRoutes() {
  useTranslation();
  const { user, snapshot, loading, error, refresh } = useSession();
  const location = useLocation();
  const [verifiedLocation, setVerifiedLocation] = useState<string | null>(null);
  const expired = Boolean(snapshot && Date.parse(snapshot.session.accessExpiresAt) <= Date.now());
  useEffect(() => {
    if (!expired) return;
    let active = true;
    void refresh().finally(() => {
      if (active) setVerifiedLocation(location.key);
    });
    return () => {
      active = false;
    };
  }, [expired, location.key, refresh]);
  const pages = useMemo(() => pageResources(user?.resources ?? []), [user]);
  const homePath = pages.find((page) => page.pageKey === 'workspace')?.path ?? pages[0]?.path;
  const [knownPages, setKnownPages] = useState<{ accountId?: string; paths: string[] }>({
    paths: [],
  });
  useEffect(() => {
    setKnownPages((previous) => ({
      accountId: user?.id,
      paths: [
        ...new Set([
          ...(previous.accountId === user?.id ? previous.paths : []),
          ...pages.map((page) => page.path!),
        ]),
      ],
    }));
  }, [pages, user?.id]);
  const denied = knownPages.accountId === user?.id && knownPages.paths.includes(location.pathname);
  if (loading || (expired && verifiedLocation !== location.key)) return <LoadingPage />;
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
      <Route element={<AppShell key={snapshot?.session.id} />}>
        <Route
          path="/_system/resources"
          element={
            user?.isAdmin ? (
              <ResourcesPage />
            ) : (
              <PageResult title={t('common:thisFeatureIsNotAvailableToYou')} />
            )
          }
        />
        {pages.map((resource) => {
          const Page = pageRegistry[resource.pageKey!];
          return Page ? (
            <Route
              key={resource.id}
              path={resource.path!}
              element={
                <ProtectedRoute resourceId={resource.id}>
                  <Page key={user?.id} />
                </ProtectedRoute>
              }
            />
          ) : null;
        })}
        {!pages.some((resource) => resource.path === '/') && (
          <Route
            index
            element={
              homePath ? (
                <Navigate to={homePath} replace />
              ) : (
                <PageResult title={t('workspace:noAvailableFeatures')} />
              )
            }
          />
        )}
        <Route
          path="*"
          element={
            <PageResult
              title={t(
                denied ? 'common:thisFeatureIsNotAvailableToYou' : 'common:thereIsNothingHereYet',
              )}
            />
          }
        />
      </Route>
    </Routes>
  );
}
