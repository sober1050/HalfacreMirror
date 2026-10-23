import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { SessionSnapshot } from '../../packages/contracts/src/index';
import { fixtureAccess, sessionSnapshot } from './rbac-fixtures';

const initial = () =>
  sessionSnapshot({
    id: '940000000000000001',
    username: 'teacher',
    displayName: '会话教师',
    roles: [],
    isAdmin: true,
    ...fixtureAccess(['workspace']),
  });
const authError = (code: string) => ({ code, traceId: 'session-browser' });
async function invoke(page: Page, name: string, args: unknown[] = []) {
  return page.evaluate(
    async ({ name, args }) => {
      const path = '/src/api/session-coordinator.ts';
      const module = await import(/* @vite-ignore */ path);
      try {
        await module[name](...args);
        return 'ok';
      } catch (cause) {
        return (cause as { code?: string; message?: string }).code ?? (cause as Error).message;
      }
    },
    { name, args },
  );
}
async function write(page: Page) {
  return page.evaluate(async () => {
    const path = '/src/api/client.ts';
    const { request } = await import(/* @vite-ignore */ path);
    try {
      await request('/probe', { method: 'POST', body: { name: 'unchanged' } });
      return 'ok';
    } catch (cause) {
      return (cause as { code?: string }).code;
    }
  });
}
async function twoPages(context: BrowserContext) {
  const first = await context.newPage();
  const second = await context.newPage();
  await first.goto('/workspace');
  await second.goto('/workspace');
  await expect(first.getByRole('button', { name: '会话教师的账户菜单' })).toBeVisible();
  await expect(second.getByRole('button', { name: '会话教师的账户菜单' })).toBeVisible();
  return [first, second] as const;
}

test('两标签页同时过期只轮换一次并分别重发原请求', async ({ context }) => {
  let snapshot = initial();
  let expired = false;
  let rotations = 0;
  let attempts = 0;
  let writes = 0;
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/me')
        return route.fulfill({
          status: expired ? 401 : 200,
          json: expired ? authError('ACCESS_TOKEN_EXPIRED') : snapshot,
        });
      if (path === '/api/auth/refresh') {
        rotations++;
        await new Promise((resolve) => setTimeout(resolve, 100));
        expired = false;
        snapshot = { ...snapshot, session: { ...snapshot.session, tokenRevision: 2 } };
        return route.fulfill({ json: snapshot });
      }
      if (path === '/api/probe') {
        attempts++;
        expect(route.request().headers()['x-expected-session']).toBe(snapshot.session.id);
        if (expired) return route.fulfill({ status: 401, json: authError('ACCESS_TOKEN_EXPIRED') });
        writes++;
        return route.fulfill({ json: { ok: true } });
      }
      return route.abort();
    },
  );
  const pages = await twoPages(context);
  expired = true;
  expect(await Promise.all(pages.map(write))).toEqual(['ok', 'ok']);
  expect(rotations).toBe(1);
  expect(attempts).toBe(4);
  expect(writes).toBe(2);
});

test('注销持锁时另一个标签页的登录等待完成', async ({ context }) => {
  let snapshot: SessionSnapshot | null = initial();
  let finish!: () => void;
  let began!: () => void;
  const started = new Promise<void>((resolve) => {
    began = resolve;
  });
  let logins = 0;
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/me')
        return route.fulfill({
          status: snapshot ? 200 : 401,
          json: snapshot ?? authError('ACCESS_TOKEN_MISSING'),
        });
      if (path === '/api/auth/logout') {
        began();
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        snapshot = null;
        return route.fulfill({ json: { ok: true } });
      }
      if (path === '/api/auth/login') {
        logins++;
        snapshot = initial();
        snapshot.session.id = '940000000000000099';
        return route.fulfill({ json: snapshot });
      }
      if (path === '/api/auth/refresh')
        return route.fulfill({ status: 401, json: authError('REFRESH_TOKEN_INVALID') });
      return route.abort();
    },
  );
  const [first, second] = await twoPages(context);
  const logout = invoke(first, 'logout');
  await started;
  const login = invoke(second, 'login', [{ username: 'teacher', password: 'example-password' }]);
  await expect.poll(() => logins).toBe(0);
  finish();
  expect(await Promise.all([logout, login])).toEqual(['ok', 'ok']);
  expect(logins).toBe(1);
  await expect(second.getByRole('button', { name: '会话教师的账户菜单' })).toBeVisible();
});

test('旧请求发现新终端不重放写入且续期503保留页面', async ({ context, page }) => {
  let snapshot = initial();
  let expired = false;
  let writes = 0;
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/me')
        return route.fulfill({
          status: expired ? 401 : 200,
          json: expired ? authError('ACCESS_TOKEN_MISSING') : snapshot,
        });
      if (path === '/api/auth/refresh')
        return route.fulfill({ status: 503, json: authError('SERVICE_UNAVAILABLE') });
      if (path === '/api/probe') {
        writes++;
        return route.fulfill({ status: 401, json: authError('ACCESS_TOKEN_INVALID') });
      }
      return route.abort();
    },
  );
  await page.goto('/workspace');
  await expect(page.getByRole('button', { name: '会话教师的账户菜单' })).toBeVisible();
  snapshot = { ...snapshot, session: { ...snapshot.session, id: '940000000000000099' } };
  expect(await write(page)).toBe('SESSION_CHANGED');
  expect(writes).toBe(1);
  expired = true;
  expect(await write(page)).toBe('SERVICE_UNAVAILABLE');
  expect(writes).toBe(2);
  await expect(page.getByRole('button', { name: '会话教师的账户菜单' })).toBeVisible();
});

for (const width of [1440, 390])
  test(`快照过期续期保留表单草稿，身份改变时清理 ${width}px`, async ({
    context,
    page,
  }, testInfo) => {
    const now = Date.now();
    let snapshot = initial();
    snapshot.user = { ...snapshot.user, ...fixtureAccess(['workspace', 'classes']) };
    snapshot.session.accessExpiresAt = new Date(now + 1000).toISOString();
    let expired = false;
    let revoked = false;
    let unavailable = true;
    let rotations = 0;
    let resumeRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      resumeRefresh = resolve;
    });
    await page.setViewportSize({ width, height: 1000 });
    await page.clock.setFixedTime(new Date(now));
    await context.route(
      (url) => url.pathname.startsWith('/api/'),
      async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/auth/me')
          return route.fulfill({
            status: revoked || expired ? 401 : 200,
            json: revoked
              ? authError('SESSION_REVOKED')
              : expired
                ? authError('ACCESS_TOKEN_EXPIRED')
                : snapshot,
          });
        if (path === '/api/auth/refresh') {
          rotations++;
          await refreshGate;
          if (revoked)
            return route.fulfill({ status: 401, json: authError('REFRESH_TOKEN_INVALID') });
          if (unavailable)
            return route.fulfill({ status: 503, json: authError('SERVICE_UNAVAILABLE') });
          expired = false;
          snapshot = {
            ...snapshot,
            session: {
              ...snapshot.session,
              tokenRevision: snapshot.session.tokenRevision + 1,
              accessExpiresAt: new Date(now + 60_000).toISOString(),
            },
          };
          return route.fulfill({ json: snapshot });
        }
        if (path === '/api/classes') return route.fulfill({ json: [] });
        return route.abort();
      },
    );
    try {
      await page.goto('/classes');
      await page.getByRole('button', { name: '创建班级', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '创建班级', exact: true });
      const input = dialog.getByLabel('班级名称', { exact: true });
      await input.fill('未保存的班级');
      const originalInput = await input.elementHandle();
      expect(originalInput).not.toBeNull();
      expired = true;
      await page.clock.setFixedTime(new Date(now + 2000));
      await page.evaluate(() => {
        const state = { ...history.state, key: 'expired-snapshot' };
        history.pushState(state, '', '/classes?renewal=1');
        window.dispatchEvent(new PopStateEvent('popstate', { state }));
      });
      await expect.poll(() => rotations).toBe(1);
      expect(await originalInput!.evaluate((node) => node.isConnected)).toBe(true);
      await expect(input).toHaveValue('未保存的班级');
      await expect(input).toBeFocused();
      await input.fill('续期期间继续编辑');
      resumeRefresh();
      await expect(page.getByText('服务暂不可用，请稍后重试', { exact: true })).toBeVisible();
      expect(await originalInput!.evaluate((node) => node.isConnected)).toBe(true);
      await expect(input).toHaveValue('续期期间继续编辑');
      await expect(input).toBeFocused();
      await page.screenshot({
        path: testInfo.outputPath(`expired-session-draft-unavailable-${width}.png`),
        fullPage: true,
      });
      unavailable = false;
      expect(await invoke(page, 'recoverSession')).toBe('ok');
      await expect(page.getByText('服务暂不可用，请稍后重试', { exact: true })).toHaveCount(0);
      expect(await originalInput!.evaluate((node) => node.isConnected)).toBe(true);
      await expect(input).toHaveValue('续期期间继续编辑');
      await page.screenshot({
        path: testInfo.outputPath(`expired-session-draft-recovered-${width}.png`),
        fullPage: true,
      });
      snapshot = { ...snapshot, session: { ...snapshot.session, id: '940000000000000099' } };
      expect(await invoke(page, 'recoverSession')).toBe('ok');
      await expect(dialog).toHaveCount(0);
      expect(await originalInput!.evaluate((node) => node.isConnected)).toBe(false);
      await page.getByRole('button', { name: '创建班级', exact: true }).click();
      await expect(input).toHaveValue('');
      await input.fill('新终端的草稿');
      revoked = true;
      expect(await invoke(page, 'recoverSession')).toBe('REFRESH_TOKEN_INVALID');
      await expect(page).toHaveURL(/\/login$/);
      await expect(dialog).toHaveCount(0);
    } finally {
      resumeRefresh();
    }
  });

for (const width of [1440, 390])
  test(`登录设备抽屉三语与键盘操作 ${width}px`, async ({ context, page }, testInfo) => {
    const snapshot = initial();
    const userAgent =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36';
    let revoked = false;
    await page.setViewportSize({ width, height: 1000 });
    await context.route(
      (url) => url.pathname.startsWith('/api/'),
      async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/auth/me') return route.fulfill({ json: snapshot });
        if (path === '/api/auth/sessions')
          return route.fulfill({
            json: [
              {
                id: snapshot.session.id,
                current: true,
                userAgent,
                createdAt: '2026-10-17T00:00:00.000Z',
                lastSeenAt: '2026-10-17T01:00:00.000Z',
                expiresAt: '2026-10-24T00:00:00.000Z',
                absoluteExpiresAt: '2026-11-16T00:00:00.000Z',
              },
              ...(!revoked
                ? [
                    {
                      id: '940000000000000002',
                      current: false,
                      userAgent: 'Edge · Windows',
                      createdAt: '2026-10-16T00:00:00.000Z',
                      lastSeenAt: '2026-10-17T00:00:00.000Z',
                      expiresAt: '2026-10-23T00:00:00.000Z',
                      absoluteExpiresAt: '2026-11-15T00:00:00.000Z',
                    },
                  ]
                : []),
            ],
          });
        if (path === '/api/auth/sessions/940000000000000002') {
          revoked = true;
          return route.fulfill({ json: { ok: true } });
        }
        return route.abort();
      },
    );
    await page.goto('/workspace');
    await page.getByRole('button', { name: '会话教师的账户菜单' }).click();
    await expect(page.getByRole('menuitem', { name: '资源管理', exact: true })).toHaveCount(0);
    await page.getByRole('menuitem', { name: '登录设备' }).click();
    const drawer = page.getByRole('dialog').filter({ hasText: '登录设备' });
    await expect(drawer.getByText(userAgent, { exact: true })).toBeVisible();
    await expect(drawer.getByText('Edge · Windows')).toBeVisible();
    const panelPadding = width > 720 ? '16px' : '12px';
    await expect(drawer.locator('.table-pagination')).toHaveCSS('padding', panelPadding);
    await expect(drawer).toHaveCSS('backdrop-filter', /blur\(24px\)/);
    await expect
      .poll(() =>
        drawer
          .locator('.ant-table-content')
          .evaluate((element) => Math.max(0, element.scrollWidth - element.clientWidth)),
      )
      .toBeLessThanOrEqual(1);
    await expect(drawer.getByRole('button', { name: '下线', exact: true }).first()).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({
      path: testInfo.outputPath(`session-devices-${width}.png`),
      fullPage: true,
    });
    await drawer
      .getByRole('row')
      .filter({ hasText: 'Edge · Windows' })
      .getByRole('button', { name: '下线', exact: true })
      .click();
    const confirm = page.getByRole('dialog').filter({ hasText: '此设备将下线' });
    await confirm.getByRole('button', { name: '下线', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(drawer.getByText('Edge · Windows')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    for (const [locale, title] of [
      ['en-US', 'Signed-in devices'],
      ['ja-JP', 'ログイン端末'],
    ] as const) {
      await page.evaluate((locale) => {
        localStorage.setItem('halfacre:preferences:language', locale);
      }, locale);
      await page.reload();
      await page.locator('.user-menu').click();
      await page.getByRole('menuitem', { name: title }).click();
      await expect(page.getByRole('dialog').getByText(userAgent, { exact: true })).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`session-devices-${locale}-${width}.png`),
        fullPage: true,
      });
      await page.keyboard.press('Escape');
    }
  });

test('已保存但同步中的修改只显示状态，权限版本追上后移除', async ({ context, page }) => {
  let snapshot = initial();
  let sync = 'pending';
  let writes = 0;
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/me') return route.fulfill({ json: snapshot });
      if (path === '/api/probe') {
        writes++;
        return route.fulfill({
          json: { ok: true },
          headers: {
            'X-Identity-Revision': '2',
            'X-Identity-Sync': sync,
          },
        });
      }
      return route.abort();
    },
  );
  await page.goto('/workspace');
  await expect(page.getByRole('button', { name: '会话教师的账户菜单' })).toBeVisible();
  expect(await write(page)).toBe('ok');
  await expect(page.getByText('变更同步中')).toBeVisible();
  expect(writes).toBe(1);
  snapshot = { ...snapshot, authorizationRevision: '2' };
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(page.getByText('变更同步中')).toHaveCount(0);
  sync = 'applied';
  expect(await write(page)).toBe('ok');
  await expect(page.getByText('变更同步中')).toHaveCount(0);
  expect(writes).toBe(2);
});
