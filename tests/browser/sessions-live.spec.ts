import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { SessionDevice, SessionSnapshot } from '../../packages/contracts/src/index';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:5173';
const writeHeaders = { Origin: origin, 'X-Requested-With': 'HalfacreMirror' };

async function signIn(page: Page) {
  if (!process.env.ADMIN_PASSWORD) throw new Error('ADMIN_PASSWORD is required');
  await page.goto('/login');
  await page.getByLabel('登录名', { exact: true }).fill(process.env.ADMIN_USERNAME ?? 'admin');
  await page.getByLabel('密码', { exact: true }).fill(process.env.ADMIN_PASSWORD);
  const response = page.waitForResponse(
    (value) => new URL(value.url()).pathname === '/api/auth/login',
  );
  await page.getByRole('button', { name: '登录工作空间' }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible();
}

async function current(context: BrowserContext) {
  const response = await context.request.get(`${origin}/api/auth/me`);
  expect(response.status()).toBe(200);
  return response.json() as Promise<SessionSnapshot>;
}

test('真实持久浏览器关闭重开后恢复，同源两标签页仅续期一次', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'halfacre-session-browser-'));
  let context: BrowserContext | undefined;
  const open = () =>
    chromium.launchPersistentContext(profile, {
      channel: process.env.PLAYWRIGHT_CHANNEL,
      baseURL: origin,
      locale: 'zh-CN',
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
  try {
    context = await open();
    await signIn(context.pages()[0]!);
    const initial = await current(context);
    const initialCookies = (await context.cookies()).filter((cookie) =>
      cookie.name.startsWith('hm_'),
    );
    expect(initialCookies.map((cookie) => cookie.name).sort()).toEqual(['hm_access', 'hm_refresh']);
    expect(
      initialCookies.every((cookie) => cookie.httpOnly && cookie.expires > Date.now() / 1000),
    ).toBe(true);
    await context.close();

    context = await open();
    const restoredPage = context.pages()[0]!;
    await restoredPage.goto('/workspace');
    await expect(restoredPage.getByRole('navigation', { name: '主导航' })).toBeVisible();
    const restored = await current(context);
    expect(restored.session.id).toBe(initial.session.id);
    expect(restored.session.tokenRevision).toBe(initial.session.tokenRevision);
    // A missing access Cookie is the browser-visible outcome of its expiry; refresh persists.
    await context.clearCookies({ name: 'hm_access' });
    await context.close();

    context = await open();
    const refreshed: number[] = [];
    context.on('response', (response) => {
      if (new URL(response.url()).pathname === '/api/auth/refresh')
        refreshed.push(response.status());
    });
    const first = context.pages()[0]!;
    const second = await context.newPage();
    await Promise.all([first.goto('/workspace'), second.goto('/workspace')]);
    await expect(first.getByRole('navigation', { name: '主导航' })).toBeVisible();
    await expect(second.getByRole('navigation', { name: '主导航' })).toBeVisible();
    const renewed = await current(context);
    expect(renewed.session.id).toBe(initial.session.id);
    expect(renewed.session.tokenRevision).toBe(initial.session.tokenRevision + 1);
    expect(refreshed).toEqual([200]);
    expect(renewed.session.absoluteExpiresAt).toBe(initial.session.absoluteExpiresAt);
    expect(
      (await context.cookies())
        .filter((cookie) => cookie.name.startsWith('hm_'))
        .every(
          (cookie) =>
            cookie.value !== initialCookies.find((before) => before.name === cookie.name)!.value,
        ),
    ).toBe(true);
  } finally {
    if (context) {
      await context.request
        .post(`${origin}/api/auth/logout`, { headers: writeHeaders })
        .catch(() => undefined);
      await context.close();
    }
    await rm(profile, { recursive: true, force: true });
  }
});

test('真实独立浏览器使用不同凭据，指定终端与全部注销生效', async ({ browser }) => {
  const options = { baseURL: origin, locale: 'zh-CN' };
  const first = await browser.newContext(options);
  const second = await browser.newContext(options);
  try {
    await signIn(await first.newPage());
    await signIn(await second.newPage());
    const one = await current(first);
    const two = await current(second);
    expect(one.session.id).not.toBe(two.session.id);
    for (const name of ['hm_access', 'hm_refresh']) {
      expect((await first.cookies()).find((cookie) => cookie.name === name)!.value).not.toBe(
        (await second.cookies()).find((cookie) => cookie.name === name)!.value,
      );
    }
    const listing = await first.request.get('/api/auth/sessions');
    const devices = (await listing.json()) as SessionDevice[];
    expect(devices.find((device) => device.id === one.session.id)?.current).toBe(true);
    expect(devices.find((device) => device.id === two.session.id)?.current).toBe(false);
    const revoked = await first.request.delete(`/api/auth/sessions/${two.session.id}`, {
      headers: { ...writeHeaders, 'X-Expected-Session': one.session.id },
    });
    expect(revoked.status()).toBe(200);
    expect((await second.request.get('/api/auth/me')).status()).toBe(401);
    expect((await current(first)).session.id).toBe(one.session.id);

    await second.clearCookies();
    await signIn(second.pages()[0]!);
    const all = await first.request.post('/api/auth/logout-all', {
      headers: { ...writeHeaders, 'X-Expected-Session': one.session.id },
    });
    expect(all.status()).toBe(200);
    expect((await first.request.get('/api/auth/me')).status()).toBe(401);
    expect((await second.request.get('/api/auth/me')).status()).toBe(401);
    expect(
      (
        await second.request.post('/api/auth/refresh', {
          headers: writeHeaders,
          data: { rotationId: crypto.randomUUID() },
        })
      ).status(),
    ).toBe(401);
  } finally {
    await first.close();
    await second.close();
  }
});
