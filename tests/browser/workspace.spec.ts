// Existing end-to-end business flows use the primary language.
import { test, expect, type Page, type Response } from '@playwright/test';
test.use({ locale: 'zh-CN' });
import type { Account, PageResult, Role } from '../../packages/contracts/src/index';

const writeHeaders = {
  Origin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
  'X-Requested-With': 'HalfacreMirror',
};
const menuLink = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name, exact: true });
const table = (page: Page) => page.getByRole('table');
const copyright = () => `© ${new Date().getFullYear()} Sober`;

async function login(page: Page) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error('请配置 ADMIN_PASSWORD，并先启动已初始化的本地应用。');
  await page.goto('/');
  await page.getByLabel('登录名', { exact: true }).fill(process.env.ADMIN_USERNAME ?? 'admin');
  await page.getByLabel('密码', { exact: true }).fill(password);
  const authenticated = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/login' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '登录工作空间' }).click();
  const response = await authenticated;
  if (!response.ok()) await page.getByLabel('密码', { exact: true }).fill('');
  expect(response.status(), '管理员凭据须与当前本地数据库匹配').toBe(200);
  await expect(menuLink(page, '账户管理')).toBeVisible();
}

function listResponse(page: Page, path: string, search = '', status = '') {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === 'GET' &&
      url.pathname === `/api/${path}` &&
      (!path.endsWith('/page') ||
        (url.searchParams.get('page') === '1' && url.searchParams.get('pageSize') === '10')) &&
      (url.searchParams.get('search') ?? '') === search &&
      (url.searchParams.get('status') ?? '') === status
    );
  });
}

async function expectNoListRequest(page: Page, path: string, edit: () => Promise<unknown>) {
  const requests: string[] = [];
  const record = (request: import('@playwright/test').Request) => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === `/api/${path}`) {
      requests.push(request.url());
    }
  };
  page.on('request', record);
  try {
    await edit();
    // Observe beyond the previous 250 ms debounce interval to prove edits stay local.
    await page.waitForTimeout(400);
    expect(requests).toEqual([]);
  } finally {
    page.off('request', record);
  }
}

async function responseItems<T>(response: Response): Promise<T[]> {
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  if (new URL(response.url()).pathname.endsWith('/page')) {
    expect(body).toMatchObject({
      items: expect.any(Array),
      total: expect.any(Number),
      page: expect.any(Number),
      pageSize: expect.any(Number),
    });
    return (body as PageResult<T>).items;
  }
  expect(Array.isArray(body)).toBe(true);
  return body as T[];
}

async function expectBusinessFrame(page: Page) {
  await expect(page.locator('main#main-content')).toBeVisible();
  await expect(page.locator('main h1, main .page-heading')).toHaveCount(0);
  await expect(page.locator('.sidebar footer')).toContainText(copyright());
  await expect(page.locator('main footer')).toContainText(copyright());
}

test.afterEach(async ({ page }, testInfo) => {
  // A separate teardown budget keeps test-owned data cleanup possible after a timeout.
  const code = testInfo.annotations.find((item) => item.type === 'temporary-role')?.description;
  if (code) {
    const response = await page.request.get('/api/roles');
    if (response.ok()) {
      const role = ((await response.json()) as Role[]).find((item) => item.code === code);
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

test('管理员登录、公共框架、管理入口与移动端导航可用', async ({ page }, testInfo) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.goto('/');
  await expect(page.getByLabel('登录名', { exact: true })).toBeVisible();
  await expect(page.getByLabel('密码', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('login-desktop.png'), fullPage: true });
  await login(page);
  await expectBusinessFrame(page);
  await page.screenshot({ path: testInfo.outputPath('workspace-desktop.png'), fullPage: true });

  await menuLink(page, '账户管理').click();
  await expect(table(page)).toBeVisible();
  await expectBusinessFrame(page);
  await expect(
    page.getByText(`@${process.env.ADMIN_USERNAME ?? 'admin'}`, { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('accounts-desktop.png'), fullPage: true });
  await page
    .locator('.list-toolbar')
    .getByRole('button', { name: /创建账户$/ })
    .click();
  await expect(page.getByRole('dialog').getByLabel('姓名', { exact: true })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /取\s*消/ })
    .click();

  await menuLink(page, '角色管理').click();
  await expect(table(page)).toBeVisible();
  await expectBusinessFrame(page);
  await expect(
    page.locator('.list-toolbar').getByRole('button', { name: /创建角色$/ }),
  ).toBeVisible();
  await menuLink(page, '菜单授权').click();
  await expect(page.locator('.role-picker-list')).toBeVisible();
  await expectBusinessFrame(page);
  await expect(
    page.locator('.list-toolbar').getByLabel('搜索待授权角色', { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('authorization-desktop.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '打开导航菜单' }).click();
  await expect(page.getByRole('dialog', { name: '导航菜单' }).locator('footer')).toContainText(
    copyright(),
  );
  await menuLink(page, '我的工作台').click();
  await expect(page.getByRole('button', { name: '打开导航菜单' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace-mobile.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.locator('.user-menu').click();
  await page.getByRole('menuitem', { name: '退出登录' }).click();
  await expect(page.getByLabel('登录名', { exact: true })).toBeVisible();
  await expect(page.getByLabel('密码', { exact: true })).toBeVisible();
  expect(failures).toEqual([]);
});

test('账户仅提交查询，编辑与清空不查询，重置立即恢复全部条件', async ({ page }, testInfo) => {
  await login(page);
  await menuLink(page, '账户管理').click();
  const username = process.env.ADMIN_USERNAME ?? 'admin';
  await expect(table(page).getByText(`@${username.toLowerCase()}`, { exact: true })).toBeVisible();
  const search = page.getByLabel('搜索姓名或登录名', { exact: true });
  const submit = page.getByRole('button', { name: '查询账户', exact: true });
  const reset = page.getByRole('button', { name: '重置搜索条件', exact: true });
  await expect(submit).toBeVisible();
  await expect(reset).toBeVisible();
  await expectNoListRequest(page, 'accounts/page', () => search.fill(username.toUpperCase()));
  const matching = listResponse(page, 'accounts/page', username.toUpperCase());
  await submit.click();
  const accounts = await responseItems<Account>(await matching);
  expect(accounts.some((account) => account.username === username.toLowerCase())).toBe(true);
  expect(
    accounts.every((account) =>
      `${account.username} ${account.displayName}`.toLowerCase().includes(username.toLowerCase()),
    ),
  ).toBe(true);
  await expect(table(page).getByText(`@${username.toLowerCase()}`, { exact: true })).toBeVisible();

  // Enter also submits unchanged conditions rather than reusing the previous response.
  const repeated = listResponse(page, 'accounts/page', username.toUpperCase());
  await search.press('Enter');
  await responseItems<Account>(await repeated);
  await expectNoListRequest(page, 'accounts/page', async () => {
    await page.getByRole('combobox', { name: '账户状态' }).click();
    await page.locator('.ant-select-dropdown').getByText('正常', { exact: true }).click();
  });
  const active = listResponse(page, 'accounts/page', username.toUpperCase(), 'active');
  await submit.click();
  const activeAccounts = await responseItems<Account>(await active);
  expect(activeAccounts.some((account) => account.username === username.toLowerCase())).toBe(true);
  expect(activeAccounts.every((account) => account.status === 'active')).toBe(true);

  await expectNoListRequest(page, 'accounts/page', async () => {
    await page.getByRole('combobox', { name: '账户状态' }).click();
    await page.locator('.ant-select-dropdown').getByText('已停用', { exact: true }).click();
  });
  await expect(table(page).getByText(`@${username.toLowerCase()}`, { exact: true })).toBeVisible();
  const disabled = listResponse(page, 'accounts/page', username.toUpperCase(), 'disabled');
  await search.press('Enter');
  const disabledAccounts = await responseItems<Account>(await disabled);
  expect(disabledAccounts.every((account) => account.status === 'disabled')).toBe(true);
  expect(disabledAccounts.some((account) => account.username === username.toLowerCase())).toBe(
    false,
  );
  await expect(table(page).getByText(`@${username.toLowerCase()}`, { exact: true })).toHaveCount(0);

  await expectNoListRequest(page, 'accounts/page', () =>
    page.getByRole('button', { name: '清空搜索姓名或登录名', exact: true }).click(),
  );
  await expect(search).toHaveValue('');
  await expect(table(page).getByText(`@${username.toLowerCase()}`, { exact: true })).toHaveCount(0);
  const missing = `missing_${Date.now()}`;
  await expectNoListRequest(page, 'accounts/page', () => search.fill(missing));
  const noMatches = listResponse(page, 'accounts/page', missing, 'disabled');
  await submit.click();
  expect(await responseItems<Account>(await noMatches)).toEqual([]);
  await expect(page.getByText('没有找到符合条件的账户', { exact: true })).toBeVisible();

  const resetResponse = listResponse(page, 'accounts/page');
  await reset.click();
  await responseItems<Account>(await resetResponse);
  await expect(search).toHaveValue('');
  await expect(page.locator('.status-filter')).toContainText('全部状态');
  await expect(table(page).getByText(`@${username.toLowerCase()}`, { exact: true })).toBeVisible();
  const resetAgain = listResponse(page, 'accounts/page');
  await reset.click();
  await responseItems<Account>(await resetAgain);
  await page.screenshot({ path: testInfo.outputPath('account-search-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('account-search-mobile.png') });
});

test('角色真实搜索、授权草稿、保存刷新与删除形成闭环', async ({ page }, testInfo) => {
  const token = Date.now();
  const code = `browser_${token}`;
  const name = `浏览器验收_${token}`;
  const description = `搜索说明_${token}`;
  testInfo.annotations.push({ type: 'temporary-role', description: code });
  await login(page);
  await menuLink(page, '角色管理').click();
  await page
    .locator('.list-toolbar')
    .getByRole('button', { name: /创建角色$/ })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('角色名称', { exact: true }).fill(name);
  await dialog.getByLabel('角色标识', { exact: true }).fill(code);
  await dialog.getByLabel('角色说明', { exact: true }).fill(description);
  await dialog.getByRole('button', { name: '创建角色', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const search = page.getByLabel('搜索角色', { exact: true });
  let roleId: string | undefined;
  for (const term of [name, code.toUpperCase(), description]) {
    await expectNoListRequest(page, 'roles/page', () => search.fill(term));
    const searched = listResponse(page, 'roles/page', term);
    if (term === description) await search.press('Enter');
    else await page.getByRole('button', { name: '查询角色', exact: true }).click();
    const roles = await responseItems<Role>(await searched);
    expect(roles.map((role) => role.code)).toEqual([code]);
    roleId = roles[0]!.id;
    await expect(table(page).getByRole('row').filter({ hasText: name })).toBeVisible();
  }
  const repeated = listResponse(page, 'roles/page', description);
  await page.getByRole('button', { name: '查询角色', exact: true }).click();
  await responseItems<Role>(await repeated);
  await expectNoListRequest(page, 'roles/page', () =>
    page.getByRole('button', { name: '清空搜索角色', exact: true }).click(),
  );
  await expect(search).toHaveValue('');
  await expectNoListRequest(page, 'roles/page', () => search.fill('未提交的草稿'));
  const cleared = listResponse(page, 'roles/page');
  await page.getByRole('button', { name: '重置搜索条件', exact: true }).click();
  await expect(search).toHaveValue('');
  const firstPageRoles = await responseItems<Role>(await cleared);
  expect(firstPageRoles.some((role) => role.code === 'admin')).toBe(true);
  expect(roleId).toBeDefined();
  // Search again so the temporary role remains reachable even in databases with multiple pages.
  const located = listResponse(page, 'roles/page', code);
  await search.fill(code);
  await search.press('Enter');
  await located;
  await table(page)
    .getByRole('row')
    .filter({ hasText: name })
    .getByRole('link', { name: '菜单授权' })
    .click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  // Click the visible menu label to exercise the checkbox and its accessible association.
  await page.locator('.menu-option').getByText('账户管理', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /账户管理/ })).toBeChecked();
  await expect(page.getByRole('button', { name: '保存授权' })).toBeEnabled();

  const pickerSearch = page.getByLabel('搜索待授权角色', { exact: true });
  await expect(page.getByRole('button', { name: '重置搜索条件', exact: true })).toHaveCount(0);
  await expectNoListRequest(page, 'roles', () => pickerSearch.fill(`missing_${token}`));
  await expect(page.getByRole('checkbox', { name: /账户管理/ })).toBeChecked();
  const noMatches = listResponse(page, 'roles', `missing_${token}`);
  await page.getByRole('button', { name: '查询待授权角色', exact: true }).click();
  expect(await responseItems<Role>(await noMatches)).toEqual([]);
  await expect(page.locator('.role-picker-list .role-choice')).toHaveCount(0);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /账户管理/ })).toBeChecked();
  await expectNoListRequest(page, 'roles', () =>
    page.getByRole('button', { name: '清空搜索待授权角色', exact: true }).click(),
  );
  await expect(pickerSearch).toHaveValue('');
  await expect(page.locator('.role-picker-list .role-choice')).toHaveCount(0);
  const restored = listResponse(page, 'roles');
  await pickerSearch.press('Enter');
  await responseItems<Role>(await restored);
  await expect(page.getByRole('checkbox', { name: /账户管理/ })).toBeChecked();
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/roles/${roleId}/menus`) &&
      response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: '保存授权' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('button', { name: '保存授权' })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('authorization-search-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('authorization-search-mobile.png') });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /账户管理/ })).toBeChecked();
  await menuLink(page, '角色管理').click();
  const deleteLocated = listResponse(page, 'roles/page', code);
  await page.getByLabel('搜索角色', { exact: true }).fill(code);
  await page.getByRole('button', { name: '查询角色', exact: true }).click();
  await deleteLocated;
  await table(page)
    .getByRole('row')
    .filter({ hasText: name })
    .getByRole('button', { name: `删除${name}`, exact: true })
    .click();
  await page.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(table(page).getByRole('row').filter({ hasText: name })).toHaveCount(0);
});

function fixtureRole(index: number, name = `框架验收角色 ${index}`): Role {
  return {
    id: String(923000000000000000n + BigInt(index)),
    code: `fixture_${index}`,
    name,
    description: '浏览器隔离数据',
    builtIn: false,
    menuIds: ['workspace'],
    accountCount: 0,
  };
}

test('桌面和移动端只滚动业务区域，顶栏与两处版权位置稳定', async ({ page }, testInfo) => {
  await login(page);
  const roles = Array.from({ length: 32 }, (_, index) => fixtureRole(index + 1));
  await page.route(
    (url) => url.pathname === '/api/roles/page',
    async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const pageSize = Number(params.get('pageSize') ?? 10);
      const current = Number(params.get('page') ?? 1);
      await route.fulfill({
        json: {
          items: roles.slice((current - 1) * pageSize, current * pageSize),
          total: roles.length,
          page: current,
          pageSize,
        },
      });
    },
  );
  await menuLink(page, '角色管理').click();
  await expect(table(page).getByText(roles[0]!.name, { exact: true })).toBeVisible();
  for (const viewport of [
    { width: 1440, height: 600 },
    { width: 390, height: 600 },
  ]) {
    await page.setViewportSize(viewport);
    const main = page.locator('main#main-content');
    await main.evaluate((element) => {
      element.scrollTop = 0;
    });
    const topbarBefore = await page.locator('.topbar').boundingBox();
    expect(topbarBefore).not.toBeNull();
    expect(topbarBefore!.height).toBeLessThanOrEqual(64);
    const sidebarFooterBefore = await page.locator('.sidebar footer').boundingBox();
    expect(await main.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    await main.hover();
    await page.mouse.wheel(0, 2000);
    await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const topbarAfter = await page.locator('.topbar').boundingBox();
    expect(topbarAfter!.y).toBe(topbarBefore!.y);
    expect(await page.evaluate(() => document.scrollingElement?.scrollTop)).toBe(0);
    await main.locator('footer').scrollIntoViewIfNeeded();
    await expect(main.locator('footer')).toBeVisible();
    await expect(main.locator('footer')).toContainText(copyright());
    if (viewport.width > 1000) {
      expect(await page.locator('.sidebar footer').boundingBox()).toEqual(sidebarFooterBefore);
      await expect(page.locator('.sidebar footer')).toContainText(copyright());
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`independent-scroll-${viewport.width}.png`),
    });
  }
});

test('三个入口只提交查询并忽略迟到响应，接口结果与授权草稿保持正确', async ({ page }) => {
  await login(page);
  for (const scenario of [
    {
      path: '/accounts',
      api: 'accounts/page',
      label: '搜索姓名或登录名',
      submit: '查询账户',
      results: 'table',
    },
    { path: '/roles', api: 'roles/page', label: '搜索角色', submit: '查询角色', results: 'table' },
    {
      path: '/authorization',
      api: 'roles',
      label: '搜索待授权角色',
      submit: '查询待授权角色',
      results: '.role-picker-list',
    },
  ]) {
    let releaseOld!: () => void;
    let oldCompleted!: () => void;
    const oldGate = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    const oldDone = new Promise<void>((resolve) => {
      oldCompleted = resolve;
    });
    const queries: string[] = [];
    let refreshedRole: Role | undefined;
    await page.route(
      (url) => url.pathname === `/api/${scenario.api}`,
      async (route) => {
        const query = new URL(route.request().url()).searchParams.get('search') ?? '';
        queries.push(query);
        if (query === 'old') await oldGate;
        const name =
          query === 'newest' ? '接口最新结果' : query === 'old' ? '接口旧结果' : '初始结果';
        const result: Account | Role =
          scenario.api === 'accounts/page'
            ? {
                id: '910000000000000013',
                username: 'server_result',
                displayName: name,
                status: 'active',
                roleIds: [],
                roles: [],
                createdAt: '2026-01-01T00:00:00Z',
              }
            : (refreshedRole ?? fixtureRole(1, name));
        try {
          await route.fulfill({
            json: scenario.api.endsWith('/page')
              ? { items: [result], total: 1, page: 1, pageSize: 10 }
              : [result],
          });
        } finally {
          if (query === 'old') oldCompleted();
        }
      },
    );
    try {
      await page.goto(scenario.path);
      const results = page.locator(scenario.results);
      await expect(results.getByText('初始结果', { exact: true })).toBeVisible();
      const search = page.getByLabel(scenario.label, { exact: true });
      const oldRequest = page.waitForRequest(
        (request) => new URL(request.url()).searchParams.get('search') === 'old',
      );
      await expectNoListRequest(page, scenario.api, () => search.fill('old'));
      await expectNoListRequest(page, scenario.api, async () => {
        const prevented = await search.evaluate((element) => {
          const composingEnter = new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 229,
            isComposing: true,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(composingEnter);
          return composingEnter.defaultPrevented;
        });
        expect(prevented, '中文输入法选词回车应阻止表单提交').toBe(true);
      });
      await page.getByRole('button', { name: scenario.submit, exact: true }).click();
      await oldRequest;
      const newestResponse = listResponse(page, scenario.api, 'newest');
      await expectNoListRequest(page, scenario.api, async () => {
        await search.fill('new');
        await search.fill('newest');
      });
      await search.press('Enter');
      await newestResponse;
      await expect(results.getByText('接口最新结果', { exact: true })).toBeVisible();
      releaseOld();
      await oldDone;
      // Wait for the completed fetch and React render before checking the stale response.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await expect(results.getByText('接口最新结果', { exact: true })).toBeVisible();
      await expect(results.getByText('接口旧结果', { exact: true })).toHaveCount(0);
      expect(queries).toContain('old');
      expect(queries).toContain('newest');
      expect(queries).not.toContain('new');
      const repeated = listResponse(page, scenario.api, 'newest');
      await page.getByRole('button', { name: scenario.submit, exact: true }).click();
      await repeated;
      expect(queries.filter((query) => query === 'newest')).toHaveLength(2);
      if (scenario.path === '/authorization') {
        refreshedRole = { ...fixtureRole(1, '刷新后的角色'), menuIds: ['workspace', 'accounts'] };
        const refreshed = listResponse(page, 'roles', 'newest');
        await page.getByRole('button', { name: '查询待授权角色', exact: true }).click();
        await refreshed;
        await expect(
          page.getByRole('heading', { name: '刷新后的角色', exact: true }),
        ).toBeVisible();
        await expect(page.getByRole('checkbox', { name: /账户管理/ })).toBeChecked();
        await expect(page.getByRole('button', { name: '保存授权' })).toBeDisabled();
        await page.locator('.menu-option').getByText('账户管理', { exact: true }).click();
        await expect(page.getByRole('checkbox', { name: /账户管理/ })).not.toBeChecked();
        refreshedRole = {
          ...fixtureRole(1, '更新后的服务端角色'),
          menuIds: ['workspace', 'accounts', 'roles'],
        };
        const draftRefreshed = listResponse(page, 'roles', 'newest');
        await page.getByRole('button', { name: '查询待授权角色', exact: true }).click();
        await draftRefreshed;
        await expect(page.getByRole('checkbox', { name: /账户管理/ })).not.toBeChecked();
        await expect(page.getByRole('checkbox', { name: /角色管理/ })).not.toBeChecked();
        await expect(page.getByRole('button', { name: '保存授权' })).toBeEnabled();
      }
    } finally {
      releaseOld();
      await page.unrouteAll({ behavior: 'wait' });
    }
  }
});
