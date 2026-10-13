import { useRef, useState, type FormEvent } from 'react';
import { Button, Input } from 'antd';
import { ArrowRight, LockKeyhole, UserRound } from 'lucide-react';
import type { SessionUser } from '@halfacre/contracts';
import { Brand, ErrorNotice } from './components';
import { errorMessage, request } from './api';
import { useSession } from './session';
import { Copyright } from './framework/Copyright';

export function LoginPage() {
  const { authenticate } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      authenticate(
        await request<SessionUser>('/auth/login', {
          method: 'POST',
          body: {
            username: String(values.get('username') ?? ''),
            password: String(values.get('password') ?? ''),
          },
        }),
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <main className="login-layout">
      <section className="login-brand-panel">
        <Brand />
        <div className="login-story">
          <span className="login-eyebrow">教师工具箱</span>
          <h1>
            让教学，
            <br />
            回归热爱。
          </h1>
          <p>
            一份清晰的名册，一次从容的课堂。
            <br />
            在半亩方塘，安放日常教学的点滴。
          </p>
          <div className="pond-art" aria-hidden="true">
            <div className="pond-orbit orbit-one" />
            <div className="pond-orbit orbit-two" />
            <div className="pond-orbit orbit-three" />
            <div className="pond-stone stone-back" />
            <div className="pond-stone stone-front">
              <span>方塘</span>
            </div>
          </div>
        </div>
        <p className="login-poem">问渠那得清如许，为有源头活水来。</p>
      </section>
      <section className="login-form-panel">
        <div className="login-mobile-brand">
          <Brand />
        </div>
        <div className="login-form-wrap surface">
          <div className="login-form-heading">
            <span className="login-eyebrow">我的方塘</span>
            <h2>欢迎回来</h2>
            <p>登录，开启你的工作空间。</p>
          </div>
          {error && (
            <div className="form-alert">
              <ErrorNotice message={error} />
            </div>
          )}
          <form className="form-grid login-form" onSubmit={(event) => void login(event)}>
            <div className="form-field">
              <label htmlFor="login-username">登录名</label>
              <Input
                id="login-username"
                name="username"
                required
                disabled={pending}
                autoComplete="username"
                prefix={<UserRound size={16} aria-hidden="true" />}
                placeholder="请输入管理员分配的登录名"
                autoFocus
                maxLength={40}
                size="large"
              />
            </div>
            <div className="form-field">
              <label htmlFor="login-password">密码</label>
              <Input.Password
                id="login-password"
                name="password"
                required
                disabled={pending}
                autoComplete="current-password"
                prefix={<LockKeyhole size={16} aria-hidden="true" />}
                placeholder="请输入密码"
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
              登录工作空间 <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </form>
          <p className="login-help">
            账户由学校或团队管理员开通。
            <br />
            忘记密码？请联系管理员重置。
          </p>
        </div>
        <footer>
          <Copyright />
        </footer>
      </section>
    </main>
  );
}
