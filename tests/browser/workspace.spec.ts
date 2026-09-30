import { test, expect, type Page } from '@playwright/test';

const writeHeaders = {
  Origin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
  'X-Requested-With': 'HalfacreMirror',
};
const menuLink = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name, exact: true });

test.afterEach(async ({ page }, testInfo) => {
  // A separate teardown budget keeps test-owned data cleanup possible after a timeout.
  const code = testInfo.annotations.find((item) => item.type === 'temporary-role')?.description;
  if (code) {
    const response = await page.request.get('/api/roles');
    if (response.ok()) {
      const role = ((await response.json()) as { id: string; code: string }[]).find(
        (item) => item.code === code,
      );
      if (role) {
        const removed = await page.request.delete(`/api/roles/${role.id}`, {
          headers: writeHeaders,
        });
        expect(removed.ok()).toBe(true);
      }
    }
  }
  await page.request.post('/api/auth/logout', { headers: writeHeaders });
});

test('管理员登录、管理入口与移动端导航可用', async ({ page }, testInfo) => {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error('请配置 ADMIN_PASSWORD，并先启动已初始化的本地应用。');
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: '欢迎回到方塘' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('login-desktop.png'), fullPage: true });
  await page.getByLabel('登录名', { exact: true }).fill(process.env.ADMIN_USERNAME ?? 'admin');
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录工作空间' }).click();
  await expect(menuLink(page, '账户管理')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace-desktop.png'), fullPage: true });

  await menuLink(page, '账户管理').click();
  await expect(page.locator('table')).toBeVisible();
  await expect(
    page.getByText(`@${process.env.ADMIN_USERNAME ?? 'admin'}`, { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('accounts-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: /创建账户$/ }).click();
  await expect(page.getByRole('dialog').getByLabel('姓名', { exact: true })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /取\s*消/ })
    .click();

  await menuLink(page, '角色管理').click();
  await expect(page.locator('table')).toBeVisible();
  await menuLink(page, '菜单授权').click();
  await expect(page.getByRole('heading', { name: '菜单授权', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('authorization-desktop.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '打开导航菜单' }).click();
  await menuLink(page, '我的工作台').click();
  await expect(page.getByRole('button', { name: '打开导航菜单' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace-mobile.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  await page.locator('.user-menu').click();
  await page.getByRole('menuitem', { name: '退出登录' }).click();
  await expect(page.getByRole('heading', { name: '欢迎回到方塘' })).toBeVisible();
  expect(failures).toEqual([]);
});

test('角色创建、菜单授权、持久化与删除形成闭环', async ({ page }, testInfo) => {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error('请配置 ADMIN_PASSWORD。');
  const code = `browser_${Date.now()}`;
  const name = `浏览器验收_${Date.now()}`;
  testInfo.annotations.push({ type: 'temporary-role', description: code });
  await page.goto('/');
  await page.getByLabel('登录名', { exact: true }).fill(process.env.ADMIN_USERNAME ?? 'admin');
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录工作空间' }).click();
  await menuLink(page, '角色管理').click();
  await page.getByRole('button', { name: /创建角色$/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('角色名称', { exact: true }).fill(name);
  await dialog.getByLabel('角色标识', { exact: true }).fill(code);
  await dialog.getByRole('button', { name: '创建角色', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  const roleList = await page.request.get('/api/roles');
  const created = ((await roleList.json()) as { id: string; code: string }[]).find(
    (role) => role.code === code,
  );
  expect(created).toBeDefined();
  const roleId = created!.id;
  await row.getByRole('link', { name: '菜单授权' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  // HeroUI exposes a visually hidden input; users click its visible content label.
  await page.locator('.menu-option').getByText('账户管理', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /账户管理/ })).toBeChecked();
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/roles/${roleId}/menus`) &&
      response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: '保存授权' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('button', { name: '保存授权' })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /账户管理/ })).toBeChecked();
  await menuLink(page, '角色管理').click();
  await page
    .getByRole('row')
    .filter({ hasText: name })
    .getByRole('button', { name: `删除${name}`, exact: true })
    .click();
  await page.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
});
