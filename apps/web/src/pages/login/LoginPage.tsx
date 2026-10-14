import './login.css';
import { authenticationApi } from '../../api/authentication';
import { LanguageSelector } from '../../stores/preferences';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError } from '../../common/errors';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Input } from 'antd';
import { ArrowRight, LockKeyhole, UserRound } from 'lucide-react';
import { Brand, ErrorNotice } from '../../components/index';
import { normalizeError } from '../../api/client';
import { useSession } from '../../stores/session';
import { Copyright } from '../../layouts/AppLayout/Copyright';

export function LoginPage() {
  useTranslation();
  const { authenticate } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const submitting = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const authenticated = await authenticationApi.login({
        username: String(values.get('username') ?? ''),
        password: String(values.get('password') ?? ''),
      });
      if (active.current) authenticate(authenticated);
    } catch (cause) {
      if (active.current) setError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <main className="login-layout">
      <div className="login-language">
        <LanguageSelector />
      </div>
      <section className="login-brand-panel">
        <Brand />
        <div className="login-story">
          <span className="login-eyebrow">{t('authentication:teacherToolbox')}</span>
          <h1>
            {t('authentication:bringTeaching')}
            <br />
            {t('authentication:backToJoy')}
          </h1>
          <p>
            {t('authentication:aClearRosterACalmerClassroom')}
            <br />
            {t('authentication:aPlaceForTheEverydayMomentsOfTeaching')}
          </p>
          <div className="pond-art" aria-hidden="true">
            <div className="pond-orbit orbit-one" />
            <div className="pond-orbit orbit-two" />
            <div className="pond-orbit orbit-three" />
            <div className="pond-stone stone-back" />
            <div className="pond-stone stone-front">
              <span>{t('authentication:mirror')}</span>
            </div>
          </div>
        </div>
        <p className="login-poem">{t('authentication:aClearPondIsRenewedByFlowingWater')}</p>
      </section>
      <section className="login-form-panel">
        <div className="login-mobile-brand">
          <Brand />
        </div>
        <div className="login-form-wrap surface">
          <div className="login-form-heading">
            <span className="login-eyebrow">{t('authentication:myWorkspace')}</span>
            <h2>{t('authentication:welcomeBack')}</h2>
            <p>{t('authentication:signInToOpenYourWorkspace')}</p>
          </div>
          {error && (
            <div className="form-alert">
              <ErrorNotice message={error} />
            </div>
          )}
          <form className="form-grid login-form" onSubmit={(event) => void login(event)}>
            <div className="form-field">
              <label htmlFor="login-username">{t('authentication:username')}</label>
              <Input
                id="login-username"
                name="username"
                required
                disabled={pending}
                autoComplete="username"
                prefix={<UserRound size={16} aria-hidden="true" />}
                placeholder={t('authentication:enterTheUsernameAssignedByYourAdministrator')}
                autoFocus
                maxLength={40}
                size="large"
              />
            </div>
            <div className="form-field">
              <label htmlFor="login-password">{t('authentication:password')}</label>
              <Input.Password
                id="login-password"
                name="password"
                required
                disabled={pending}
                autoComplete="current-password"
                prefix={<LockKeyhole size={16} aria-hidden="true" />}
                placeholder={t('authentication:enterYourPassword')}
                maxLength={128}
                size="large"
              />
            </div>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={pending}
              className="login-submit"
            >
              {t('authentication:signInToWorkspace')}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </form>
          <p className="login-help">
            {t('authentication:yourSchoolOrTeamAdministratorCreatesAccounts')}
            <br />
            {t('authentication:forgotYourPasswordAskYourAdministratorToResetIt')}
          </p>
        </div>
        <footer>
          <Copyright />
        </footer>
      </section>
    </main>
  );
}
