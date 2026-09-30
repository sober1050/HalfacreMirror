import { useState, type FormEvent } from 'react';
import { Button, FieldError, Form, Input, Label, Spinner, TextField } from '@heroui/react';
import { ArrowRight, LockKeyhole, UserRound } from 'lucide-react';
import type { SessionUser } from '@halfacre/contracts';
import { Brand, ErrorNotice } from './components';
import { errorMessage, request } from './api';
import { useSession } from './session';

export function LoginPage() {
  const { authenticate } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
      setPending(false);
    }
  }

  return (
    <main className="login-layout">
      <section className="login-brand-panel">
        <Brand />
        <div className="login-story">
          <span className="soft-label">给日常教学，留一点从容</span>
          <h1>
            耕耘半亩方塘，
            <br />
            映照每一份热爱。
          </h1>
          <p>
            一个属于教师的轻盈工作空间。
            <br />
            让事务井然有序，让更多时间回到教学。
          </p>
          <div className="pond-art" aria-hidden="true">
            <div className="pond-sun" />
            <div className="pond-hill hill-one" />
            <div className="pond-hill hill-two" />
            <div className="pond-water" />
            <div className="pond-island" />
            <div className="pond-ripple ripple-one" />
            <div className="pond-ripple ripple-two" />
            <div className="pond-leaf leaf-one" />
            <div className="pond-leaf leaf-two" />
          </div>
        </div>
        <p className="login-poem">问渠那得清如许，为有源头活水来。</p>
      </section>
      <section className="login-form-panel">
        <div className="login-mobile-brand">
          <Brand />
        </div>
        <div className="login-form-wrap">
          <div className="eyebrow">WELCOME BACK</div>
          <h2>欢迎回到方塘</h2>
          <p className="login-subtitle">登录账户，开启你的教师工作空间。</p>
          {error && (
            <div className="form-alert">
              <ErrorNotice message={error} />
            </div>
          )}
          <Form className="form-grid login-form" onSubmit={login}>
            <TextField name="username" isRequired isDisabled={pending} autoComplete="username">
              <Label>登录名</Label>
              <div className="input-with-icon">
                <UserRound size={16} aria-hidden="true" />
                <Input placeholder="请输入管理员分配的登录名" autoFocus maxLength={40} />
              </div>
              <FieldError>请输入登录名</FieldError>
            </TextField>
            <TextField
              name="password"
              type="password"
              isRequired
              isDisabled={pending}
              autoComplete="current-password"
            >
              <Label>密码</Label>
              <div className="input-with-icon">
                <LockKeyhole size={16} aria-hidden="true" />
                <Input placeholder="请输入密码" maxLength={128} />
              </div>
              <FieldError>请输入密码</FieldError>
            </TextField>
            <Button type="submit" fullWidth isPending={pending} className="login-submit">
              {pending && <Spinner size="sm" color="current" />}登录工作空间{' '}
              <ArrowRight size={16} />
            </Button>
          </Form>
          <div className="login-help">
            <span className="help-dot" />
            账户由学校或团队管理员开通。
            <br />
            <span>忘记密码？请联系管理员重置。</span>
          </div>
        </div>
        <footer>
          半亩方塘 <span>·</span> HalfacreMirror
        </footer>
      </section>
    </main>
  );
}
