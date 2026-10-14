import './login.css';
import { authenticationApi } from '../../api/authentication';
import { LanguageSelector } from '../../stores/preferences';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError, validationError } from '../../common/errors';
import { useEffect, useRef, useState } from 'react';
import { Button, Form, Input } from 'antd';
import { loginSchema } from '@halfacre/contracts';
import { ArrowRight, LockKeyhole, UserRound } from 'lucide-react';
import { Brand, ErrorNotice } from '../../components/index';
import { normalizeError } from '../../api/client';
import { useSession } from '../../stores/session';
import { Copyright } from '../../layouts/AppLayout/Copyright';
import { contractRule } from '../../components/form-validation';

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

  async function login(values: { username: string; password: string }) {
    if (submitting.current) return;
    const parsed = loginSchema.safeParse(values);
    if (!parsed.success) {
      setError(validationError(parsed.error));
      return;
    }
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      const authenticated = await authenticationApi.login(parsed.data);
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
          <h2>
            {t('authentication:bringTeaching')}
            <br />
            {t('authentication:backToJoy')}
          </h2>
          <p>
            {t('authentication:aClearRosterACalmerClassroom')}
            <br />
            {t('authentication:aPlaceForTheEverydayMomentsOfTeaching')}
          </p>
          <div className="pond-art" aria-hidden="true">
            <div className="pond-orbit orbit-one" />
            <div className="pond-orbit orbit-two" />
            <div className="pond-orbit orbit-three" />
            <div className="pond-stone stone-back">
              <span>{t('authentication:halfacre')}</span>
            </div>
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
            <h1>{t('authentication:signIn')}</h1>
          </div>
          {error && (
            <div className="form-alert">
              <ErrorNotice message={error} />
            </div>
          )}
          <Form
            scrollToFirstError={{ focus: true }}
            className="form-grid login-form"
            layout="vertical"
            noValidate
            onFinish={(values) => void login(values)}
          >
            <Form.Item
              name="username"
              label={t('authentication:username')}
              htmlFor="login-username"
              rules={[contractRule(loginSchema.shape.username, true)]}
            >
              <Input
                id="login-username"
                disabled={pending}
                autoComplete="username"
                prefix={<UserRound size={16} aria-hidden="true" />}
                autoFocus
                maxLength={40}
                size="large"
              />
            </Form.Item>
            <Form.Item
              name="password"
              label={t('authentication:password')}
              htmlFor="login-password"
              rules={[contractRule(loginSchema.shape.password, true)]}
            >
              <Input.Password
                id="login-password"
                disabled={pending}
                autoComplete="current-password"
                prefix={<LockKeyhole size={16} aria-hidden="true" />}
                maxLength={128}
                size="large"
              />
            </Form.Item>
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
          </Form>
        </div>
        <footer>
          <Copyright />
        </footer>
      </section>
    </main>
  );
}
