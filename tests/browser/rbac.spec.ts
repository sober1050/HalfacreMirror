import { expect, test, type BrowserContext, type Locator, type Route } from '@playwright/test';
import {
  toResourceTree,
  effectiveResourceIds,
  type Resource,
  type Role,
  type SessionUser,
} from '../../packages/contracts/src/index';
import {
  fixtureAccess,
  fixtureResourceBindings,
  fixtureResourceTree,
  fixtureResources,
  resourceIdsForPages,
} from './rbac-fixtures';

const user: SessionUser = {
  id: '940000000000000001',
  username: 'delegated',
  displayName: '委派管理员',
  roles: [{ id: '940000000000000002', code: 'delegated', name: '委派角色', builtIn: false }],
  isAdmin: false,
  ...fixtureAccess(),
};
const treeNode = (scope: Locator, name: string) =>
  scope.locator('.ant-tree-treenode').filter({ hasText: name });

async function mockSession(context: BrowserContext, session = user) {
  await context.route('**/api/auth/me', (route) => route.fulfill({ json: session }));
}

for (const width of [1440, 1000, 390]) {
  test(`资源导航分组和多层菜单保持清晰且可独立操作 ${width}px`, async ({
    page,
    context,
  }, testInfo) => {
    const template = (pageKey: Resource['pageKey']) =>
      fixtureResources.find(
        (resource) => resource.type === 'menu' && resource.pageKey === pageKey,
      )!;
    const groups = fixtureResources.filter((resource) => resource.type === 'group');
    const parent = { ...template('workspace'), name: '教学总览', path: '/navigation/overview' };
    const child = { ...template('classes'), parentId: parent.id, path: '/navigation/classes' };
    const directory: Resource = {
      ...parent,
      id: '940000000000000070',
      code: 'navigation.directory',
      name: '教学资料目录',
      parentId: parent.id,
      pageKey: null,
      path: null,
      iconKey: 'folder',
      sortOrder: 90,
    };
    const attendance = {
      ...template('attendance'),
      parentId: directory.id,
      iconKey: null,
      path: '/navigation/attendance',
    };
    const nestedGroup: Resource = {
      ...groups[1]!,
      id: '940000000000000071',
      code: 'navigation.nested-group',
      name: '组织配置',
      parentId: groups[1]!.id,
      iconKey: 'folder',
    };
    const longName = 'Shared learning resources and classroom management';
    const longMenu = {
      ...template('roles'),
      name: longName,
      parentId: nestedGroup.id,
      iconKey: null,
    };
    const catalog = [...groups, parent, child, directory, attendance, nestedGroup, longMenu];
    const unexpectedApi: string[] = [];
    await context.route(
      (url) => url.pathname.startsWith('/api/'),
      (route) => {
        unexpectedApi.push(
          `${route.request().method()} ${new URL(route.request().url()).pathname}`,
        );
        return route.abort('blockedbyclient');
      },
    );
    await mockSession(context, {
      ...user,
      resourceIds: catalog.map((resource) => resource.id),
      resources: toResourceTree(catalog, () => ({
        granted: true,
        grantable: false,
        manageable: false,
      })),
      actionKeys: [],
    });
    await context.route('**/api/classes', (route) => route.fulfill({ json: [] }));
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(child.path);
    const mobile = width < 768;
    const drawer = page.locator('.navigation-drawer');
    const nav = mobile ? drawer.locator('.main-nav') : page.locator('.sidebar .main-nav');
    const parentLink = nav.locator(`a[href="${parent.path}"]`);
    const childLink = nav.locator(`a[href="${child.path}"]`);
    const directoryTitle = nav
      .locator('.ant-menu-submenu-title')
      .filter({ hasText: directory.name });
    const parentTitle = nav
      .locator('.ant-menu-submenu-title')
      .filter({ has: page.locator(`a[href="${parent.path}"]`) });
    const openNavigation = async () => {
      if (mobile) await page.locator('.mobile-menu').click();
      await expect(nav).toBeVisible();
    };
    await openNavigation();
    await expect(childLink).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('.resource-navigation-current')).toHaveCount(1);
    await expect(parentLink).not.toHaveAttribute('aria-current');

    const toggleBranch = async (title: Locator) => {
      const box = await title.boundingBox();
      await title.click({ position: { x: box!.width - 20, y: box!.height / 2 } });
    };
    const expansionSamples: { branch: string; heights: number[] }[] = [];
    for (const title of [parentTitle, directoryTitle]) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if ((await title.getAttribute('aria-expanded')) === 'true') await toggleBranch(title);
        await expect(title).toHaveAttribute('aria-expanded', 'false');
        await expect(title.locator('..').locator(':scope > .ant-menu-sub')).toBeHidden();
        const samplesPromise = title.evaluate(
          (element) =>
            new Promise<{ heights: number[]; animated: boolean }>((resolve) => {
              const heights: number[] = [];
              let animated = false;
              const start = performance.now();
              const sample = () => {
                const branch =
                  element.parentElement?.querySelector<HTMLElement>(':scope > .ant-menu-sub');
                heights.push(branch?.getBoundingClientRect().height ?? 0);
                animated ||= Boolean(branch?.className.includes('ant-motion-collapse'));
                if (performance.now() - start < 800) requestAnimationFrame(sample);
                else resolve({ heights, animated });
              };
              requestAnimationFrame(sample);
            }),
        );
        await toggleBranch(title);
        const { heights, animated } = await samplesPromise;
        const stableHeight = heights.at(-1)!;
        expect(animated).toBe(true);
        expect(stableHeight).toBeGreaterThan(0);
        expect(heights.some((height) => height > 0 && height < stableHeight - 1)).toBe(true);
        expect(Math.max(...heights)).toBeLessThanOrEqual(stableHeight + 1);
        await expect(title).toHaveAttribute('aria-expanded', 'true');
        expansionSamples.push({ branch: (await title.textContent())!, heights });
      }
    }
    await testInfo.attach('navigation-expansion-heights', {
      body: JSON.stringify(expansionSamples),
      contentType: 'application/json',
    });

    for (const [locale, label] of [
      ['zh-CN', '简体中文'],
      ['en-US', 'English'],
      ['ja-JP', '日本語'],
    ]) {
      if (locale !== 'zh-CN') {
        if (mobile) {
          await page.keyboard.press('Escape');
          await expect(drawer).not.toBeVisible();
        }
        await page.locator('.topbar .language-selector').getByRole('combobox').click();
        await page.getByRole('option', { name: label, exact: true }).click();
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        if (mobile) await openNavigation();
      }
      if ((await directoryTitle.getAttribute('aria-expanded')) !== 'true')
        await directoryTitle.click();
      await expect(directoryTitle).toHaveAttribute('aria-expanded', 'true');
      const sections = nav.locator('.ant-menu-root > .resource-navigation-section');
      await expect(sections).toHaveCount(2);
      const first = await sections.nth(0).boundingBox();
      const second = await sections.nth(1).boundingBox();
      expect(second!.y - (first!.y + first!.height)).toBeGreaterThan(0);
      const parentBox = await parentLink.boundingBox();
      const childBox = await childLink.boundingBox();
      expect(childBox!.x).toBeGreaterThan(parentBox!.x);
      const childRow = childLink.locator('xpath=ancestor::li[1]');
      const attendanceRow = nav
        .locator(`a[href="${attendance.path}"]`)
        .locator('xpath=ancestor::li[1]');
      for (const [ancestor, descendant] of [
        [parentTitle, childRow],
        [parentTitle, directoryTitle],
        [directoryTitle, attendanceRow],
      ]) {
        const ancestorBox = (await ancestor!.boundingBox())!;
        const descendantBox = (await descendant!.boundingBox())!;
        expect(descendantBox.x).toBeGreaterThan(ancestorBox.x);
        expect(descendantBox.width).toBeLessThan(ancestorBox.width);
        expect(
          Math.abs(descendantBox.x + descendantBox.width - ancestorBox.x - ancestorBox.width),
        ).toBeLessThanOrEqual(1);
      }
      const longLink = nav.getByRole('link', { name: longName, exact: true });
      await expect(longLink).toBeVisible();
      await expect(longLink.locator('xpath=ancestor::li[1]').locator('svg')).toHaveCount(0);
      for (const row of [parentTitle, childLink.locator('xpath=ancestor::li[1]'), directoryTitle]) {
        await expect(row.locator(':scope > .ant-menu-item-icon')).toHaveCount(1);
        await expect(
          row.locator(':scope > .ant-menu-item-icon svg[data-resource-icon]'),
        ).toHaveCount(1);
      }
      const geometry = await nav.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const rows = Array.from(
          element.querySelectorAll<HTMLElement>('.ant-menu-item, .ant-menu-submenu-title'),
        ).filter((row) => row.getBoundingClientRect().height > 0);
        return {
          fits: element.scrollWidth <= element.clientWidth + 1,
          rowsFit: rows.every((row) => {
            const box = row.getBoundingClientRect();
            return box.left >= bounds.left && box.right <= bounds.right + 1;
          }),
          labelsFit: rows.every((row) => {
            const title = row.querySelector<HTMLElement>(':scope > .ant-menu-title-content');
            if (!title) return false;
            const box = row.getBoundingClientRect();
            const label = title.getBoundingClientRect();
            return label.top >= box.top && label.bottom <= box.bottom;
          }),
          branchesVisible: Array.from(
            element.querySelectorAll<HTMLElement>('.ant-menu-submenu > .ant-menu-sub'),
          )
            .filter((branch) => branch.getBoundingClientRect().height > 0)
            .every((branch) => {
              const style = getComputedStyle(branch);
              const lineWidth = parseFloat(style.backgroundSize);
              const lineX =
                branch.getBoundingClientRect().left + parseFloat(style.backgroundPositionX);
              const branchRows = rows.filter((row) => row.closest('.ant-menu-sub') === branch);
              return (
                style.backgroundImage.includes('linear-gradient') &&
                lineWidth === 1 &&
                branchRows.every((row) => row.getBoundingClientRect().left > lineX + lineWidth)
              );
            }),
          iconsSeparated: rows.every((row) => {
            const icon = row.querySelector<HTMLElement>(':scope > .ant-menu-item-icon');
            const title = row.querySelector<HTMLElement>(':scope > .ant-menu-title-content');
            return (
              !row.querySelector('svg[data-resource-icon]') ||
              Boolean(
                icon &&
                title &&
                icon.getBoundingClientRect().right < title.getBoundingClientRect().left,
              )
            );
          }),
        };
      });
      expect(geometry).toEqual({
        fits: true,
        rowsFit: true,
        labelsFit: true,
        branchesVisible: true,
        iconsSeparated: true,
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: testInfo.outputPath(`resource-navigation-${locale}-${width}.png`),
        animations: 'disabled',
      });
    }

    // Ant inline menus use Enter to toggle a directory without navigating.
    await directoryTitle.focus();
    await directoryTitle.press('Enter');
    await expect(directoryTitle).toHaveAttribute('aria-expanded', 'false');
    await directoryTitle.press('Enter');
    await expect(directoryTitle).toHaveAttribute('aria-expanded', 'true');
    await expect(page).toHaveURL(child.path);

    await parentLink.click();
    await expect(page).toHaveURL(parent.path);
    if (mobile) {
      await expect(drawer).not.toBeVisible();
      await openNavigation();
    }
    await expect(parentLink).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('.resource-navigation-current')).toHaveCount(1);
    await expect(nav.locator('.resource-navigation-current')).toContainText(parent.name);
    await expect(parentTitle).toHaveAttribute('aria-expanded', 'false');
    // Ant draws its arrow with pseudo-elements on a zero-height element.
    const titleBox = await parentTitle.boundingBox();
    await parentTitle.click({ position: { x: titleBox!.width - 20, y: titleBox!.height / 2 } });
    await expect(parentTitle).toHaveAttribute('aria-expanded', 'true');
    await expect(page).toHaveURL(parent.path);
    await parentTitle.hover();
    const selectedColors = await parentTitle.evaluate((element) => {
      const color = (name: string) => {
        const probe = document.createElement('span');
        probe.style.color = getComputedStyle(element).getPropertyValue(name).trim();
        return probe.style.color;
      };
      return { background: color('--glass-inset'), foreground: color('--foreground') };
    });
    await expect(parentTitle).toHaveCSS('background-color', selectedColors.background);
    await expect(parentTitle).toHaveCSS('color', selectedColors.foreground);
    await parentLink.focus();
    await parentLink.press('Enter');
    await expect(page).toHaveURL(parent.path);
    if (mobile) {
      await expect(drawer).not.toBeVisible();
      await openNavigation();
      await parentTitle.press('Enter');
    }
    await expect(parentTitle).toHaveAttribute('aria-expanded', 'true');
    await parentTitle.hover();
    await page.screenshot({
      path: testInfo.outputPath(`resource-navigation-current-parent-${width}.png`),
      animations: 'disabled',
    });
    await childLink.focus();
    await childLink.press('Enter');
    await expect(page).toHaveURL(child.path);
    if (mobile) await expect(drawer).not.toBeVisible();
    expect(unexpectedApi).toEqual([]);
  });
}

test('嵌套目录按后台路径加载页面，查询授权不展示写按钮', async ({ page, context }) => {
  const allowed = new Set(resourceIdsForPages(['workspace', 'classes']));
  const original = fixtureResources.find((resource) => resource.pageKey === 'classes')!;
  const directory: Resource = {
    ...original,
    id: '940000000000000003',
    code: 'custom.directory',
    name: '自建教学目录',
    pageKey: null,
    path: null,
  };
  const catalog = fixtureResources
    .filter((resource) => allowed.has(resource.id))
    .map((resource) =>
      resource.id === original.id
        ? { ...resource, parentId: directory.id, path: '/teaching/roster' }
        : resource,
    );
  catalog.push(directory);
  await mockSession(context, {
    ...user,
    resourceIds: catalog
      .filter((resource) => resource.type !== 'button' && !resource.code.startsWith('action.'))
      .map((resource) => resource.id),
    resources: toResourceTree(catalog, (resource) => ({
      granted: resource.type !== 'button' && !resource.code.startsWith('action.'),
      grantable: false,
      manageable: false,
    })),
    actionKeys: [],
  });
  const calls: string[] = [];
  await context.route(
    (url) => url.pathname.startsWith('/api/classes'),
    (route) => {
      calls.push(route.request().url());
      return route.fulfill({ json: [] });
    },
  );
  await page.goto('/teaching/roster');
  await expect(page.locator('main')).toContainText('班级');
  await expect(page.getByRole('button', { name: '创建班级', exact: true })).toHaveCount(0);
  await expect(
    page
      .getByRole('navigation', { name: '主导航', exact: true })
      .getByText('自建教学目录', { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: '主导航', exact: true })
      .getByRole('link', { name: '班级管理', exact: true }),
  ).toHaveAttribute('href', '/teaching/roster');
  expect(calls.some((url) => new URL(url).pathname === '/api/classes')).toBe(true);
});

test('按钮的 API 定义删除后仍显示，403 保留表单与错误', async ({ page, context }) => {
  const access = fixtureAccess(['workspace', 'classes']);
  const session = {
    ...user,
    ...access,
    actionKeys: ['classes.create'] as SessionUser['actionKeys'],
  };
  const catalog = fixtureResources.filter(
    (resource) => !(resource.method === 'POST' && resource.url === '/api/classes'),
  );
  session.resources = fixtureResourceTree(catalog, session.resourceIds);
  await mockSession(context, session);
  let attempts = 0;
  await context.route('**/api/classes', (route) => {
    if (route.request().method() === 'POST') {
      attempts++;
      return route.fulfill({
        status: 403,
        json: { code: 'FORBIDDEN', traceId: 'missing-resource' },
      });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/classes');
  await page.getByRole('button', { name: '创建班级', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '创建班级', exact: true });
  await dialog.getByLabel('班级名称', { exact: true }).fill('保留的草稿');
  await dialog.getByRole('button', { name: '创建班级', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByLabel('班级名称', { exact: true })).toHaveValue('保留的草稿');
  await expect(dialog.getByRole('button', { name: '创建班级', exact: true })).toBeEnabled();
  expect(attempts).toBe(1);
});

for (const response of ['success', 'failure'] as const) {
  test(`旧退出请求取消后不影响重新登录的身份与Cookie ${response}`, async ({ page, context }) => {
    let expired = false;
    let loggedIn = false;
    const nextUser = { ...user, id: '940000000000000099', displayName: '新登录账户' };
    let captureLogout: (route: Route) => void = () => {};
    const pendingLogout = new Promise<Route>((resolve) => {
      captureLogout = resolve;
    });
    await context.route('**/api/auth/logout', captureLogout);
    await context.route('**/api/auth/me', (route) => {
      if (expired && !loggedIn)
        return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
      return route.fulfill({ json: loggedIn ? nextUser : user });
    });
    await context.route('**/api/auth/login', (route) => {
      loggedIn = true;
      return route.fulfill({
        json: nextUser,
        headers: { 'Set-Cookie': 'hm_session=new-session; Path=/; HttpOnly; SameSite=Lax' },
      });
    });
    await page.goto('/workspace');
    await page.getByRole('button', { name: '委派管理员的账户菜单', exact: true }).click();
    const cancelled = page.waitForEvent('requestfailed', {
      predicate: (request) => new URL(request.url()).pathname === '/api/auth/logout',
    });
    await page.getByRole('menuitem', { name: '退出登录', exact: true }).click();
    const logout = await pendingLogout;
    expired = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('button', { name: '登录工作空间', exact: true })).toBeVisible();
    expect((await cancelled).failure()?.errorText).toContain('ABORTED');
    await page.getByLabel('登录名', { exact: true }).fill('next.account');
    await page.getByLabel('密码', { exact: true }).fill('new-password-123');
    await page.getByRole('button', { name: '登录工作空间', exact: true }).click();
    await expect(
      page.getByRole('button', { name: '新登录账户的账户菜单', exact: true }),
    ).toBeVisible();
    await logout.fulfill({
      status: response === 'success' ? 200 : 500,
      json: response === 'success' ? { ok: true } : { code: 'INTERNAL_ERROR' },
      headers: { 'Set-Cookie': 'hm_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' },
    });
    // Refresh after the old response is released so both local identity and browser cookie are checked.
    const refreshed = page.waitForResponse('**/api/auth/me');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await refreshed;
    await expect(
      page.getByRole('button', { name: '新登录账户的账户菜单', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.ant-message-notice')).toHaveCount(0);
    expect((await context.cookies()).find((cookie) => cookie.name === 'hm_session')?.value).toBe(
      'new-session',
    );
  });
}

for (const width of [1440, 390]) {
  test(`清空资源图标后角色与学生删除仍有可见文字 ${width}px`, async ({
    page,
    context,
  }, testInfo) => {
    let catalog = fixtureResources.map((resource) => ({ ...resource }));
    const role: Role = {
      ...user.roles[0]!,
      description: '',
      resourceIds: [],
      accountCount: 0,
      manageable: true,
      assignable: true,
    };
    const classroom = {
      id: '940000000000000051',
      name: '图标验收班级',
      studentCount: 1,
      createdAt: '2026-10-15T00:00:00Z',
    };
    const student = {
      id: '940000000000000052',
      classId: classroom.id,
      name: '图标验收学生',
      studentNumber: '',
      notes: '',
      createdAt: classroom.createdAt,
    };
    const unexpected: string[] = [];
    await context.route(
      (url) => url.pathname.startsWith('/api/'),
      (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path === '/api/auth/me')
          return route.fulfill({
            json: { ...user, resources: fixtureResourceTree(catalog, user.resourceIds) },
          });
        if (path === '/api/resources')
          return route.fulfill({ json: fixtureResourceTree(catalog, user.resourceIds) });
        if (path === '/api/resource-bindings')
          return route.fulfill({ json: fixtureResourceBindings });
        if (path.startsWith('/api/resources/') && request.method() === 'PATCH') {
          const id = path.split('/').at(-1)!;
          const updated = { ...request.postDataJSON(), id } as Resource;
          catalog = catalog.map((resource) => (resource.id === id ? updated : resource));
          return route.fulfill({ json: updated });
        }
        if (path === '/api/roles/page')
          return route.fulfill({ json: { items: [role], total: 1, page: 1, pageSize: 10 } });
        if (path === '/api/classes') return route.fulfill({ json: [classroom] });
        if (path === `/api/classes/${classroom.id}/students/page`)
          return route.fulfill({ json: { items: [student], total: 1, page: 1, pageSize: 10 } });
        unexpected.push(`${request.method()} ${path}`);
        return route.fulfill({ status: 500, json: { code: 'INTERNAL_ERROR' } });
      },
    );
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/resources');
    await page.getByRole('button', { name: '展开', exact: true }).click();
    for (const actionKey of ['roles.delete', 'students.delete']) {
      const resource = catalog.find((item) => item.actionKey === actionKey)!;
      await page
        .locator(`tr[data-row-key="${resource.id}"]`)
        .getByRole('button', { name: /^编辑/ })
        .click();
      const dialog = page.getByRole('dialog', { name: '编辑资源', exact: true });
      const iconField = dialog.locator('.ant-form-item').filter({
        has: page.getByRole('combobox', { name: '图标', exact: true }),
      });
      await iconField.hover();
      await iconField.locator('.ant-select-clear').click();
      await dialog.getByRole('button', { name: '保存修改', exact: true }).click();
      await expect(dialog).not.toBeVisible();
      expect(catalog.find((item) => item.id === resource.id)?.iconKey).toBeNull();
    }
    for (const [path, name] of [
      ['/roles', '删除委派角色'],
      [`/classes?class=${classroom.id}`, '删除学生图标验收学生'],
    ]) {
      await page.goto(path!);
      const button = page.getByRole('button', { name, exact: true });
      await expect(button).toBeVisible();
      await expect(button).toHaveText('删除');
      await expect(button.locator('svg')).toHaveCount(0);
      await button.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: '取消', exact: true }).click();
      await page.screenshot({
        path: testInfo.outputPath(
          `delete-without-icon-${path === '/roles' ? 'roles' : 'students'}-${width}.png`,
        ),
        fullPage: true,
      });
    }
    expect(unexpected).toEqual([]);
  });

  test(`授权不展示API，非联动补父链且联动保存仅可选资源 ${width}px`, async ({
    page,
    context,
  }, testInfo) => {
    let role: Role = {
      id: '940000000000000004',
      code: 'browser_role',
      name: '验收角色',
      description: '',
      builtIn: false,
      resourceIds: [fixtureResources.find((resource) => resource.type === 'api')!.id],
      accountCount: 0,
      manageable: true,
      assignable: true,
    };
    const saved: string[][] = [];
    await mockSession(context);
    await context.route('**/api/roles/page?**', (route) =>
      route.fulfill({ json: { items: [role], total: 1, page: 1, pageSize: 10 } }),
    );
    await context.route('**/api/resources', (route) =>
      route.fulfill({ json: fixtureAccess().resources }),
    );
    await context.route(`**/api/roles/${role.id}/resources`, (route) => {
      const input = route.request().postDataJSON() as { resourceIds: string[] };
      saved.push(input.resourceIds);
      role = { ...role, resourceIds: input.resourceIds };
      return route.fulfill({ json: role });
    });
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/roles');
    await page.getByRole('button', { name: '资源授权', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: '验收角色 · 资源授权', exact: true });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('tree')).not.toContainText('/api/');
    await expect(drawer.getByText('接口', { exact: true })).toHaveCount(0);
    await drawer.getByRole('checkbox', { name: '父子联动', exact: true }).uncheck();
    await treeNode(drawer, '班级管理').locator('.ant-tree-checkbox').click();
    await expect(drawer.getByRole('alert')).toContainText('缺少上级资源');
    await expect(drawer.getByRole('button', { name: '保存授权', exact: true })).toBeDisabled();
    expect(saved).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`role-resources-incomplete-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await drawer.getByRole('button', { name: '补齐上级', exact: true }).click();
    await expect(drawer.getByRole('alert')).toHaveCount(0);
    await drawer.getByRole('button', { name: '保存授权', exact: true }).click();
    await expect(drawer.getByRole('button', { name: '保存授权', exact: true })).toBeDisabled();
    expect(saved).toHaveLength(1);
    const selected = new Set(saved[0]);
    const menu = fixtureResources.find((resource) => resource.pageKey === 'classes')!;
    expect(selected.has(menu.id)).toBe(true);
    expect(
      fixtureResources
        .filter((resource) => resource.parentId === menu.id && resource.type === 'api')
        .every((resource) => !selected.has(resource.id)),
    ).toBe(true);
    expect(
      fixtureResources
        .filter((resource) => resource.actionKey?.startsWith('classes.'))
        .every((resource) => !selected.has(resource.id)),
    ).toBe(true);
    const effective = effectiveResourceIds(fixtureResources, saved[0]!);
    expect(
      fixtureResources
        .filter((resource) => resource.parentId === menu.id && resource.type === 'api')
        .every((resource) => effective.has(resource.id)),
    ).toBe(true);
    await drawer.getByRole('checkbox', { name: '父子联动', exact: true }).check();
    await treeNode(drawer, '班级管理').locator('.ant-tree-checkbox').click();
    await treeNode(drawer, '班级管理').locator('.ant-tree-checkbox').click();
    await drawer.getByRole('button', { name: '保存授权', exact: true }).click();
    await expect(drawer.getByRole('button', { name: '保存授权', exact: true })).toBeDisabled();
    expect(saved).toHaveLength(2);
    expect(
      saved[1]!.every(
        (id) => fixtureResources.find((resource) => resource.id === id)?.type !== 'api',
      ),
    ).toBe(true);
    expect(
      fixtureResources
        .filter((resource) => resource.actionKey?.startsWith('classes.'))
        .every((resource) => saved[1]!.includes(resource.id)),
    ).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`role-resources-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
  });

  test(`受委派账户删除资源保留授权ID，显式清理失效授权后保存 ${width}px`, async ({
    page,
    context,
  }, testInfo) => {
    let catalog = fixtureResources.map((resource) => ({ ...resource }));
    const writes: string[] = [];
    const granted = new Set(
      catalog.filter((resource) => resource.type !== 'api').map((resource) => resource.id),
    );
    let role: Role = {
      ...user.roles[0]!,
      description: '',
      resourceIds: [...granted],
      accountCount: 1,
      manageable: true,
      assignable: true,
    };
    const grantWrites: string[][] = [];
    await context.route('**/api/auth/me', (route) =>
      route.fulfill({
        json: {
          ...user,
          resourceIds: [...granted],
          resources: fixtureResourceTree(catalog, [...granted]),
        },
      }),
    );
    await context.route('**/api/roles/page?**', (route) =>
      route.fulfill({ json: { items: [role], total: 1, page: 1, pageSize: 10 } }),
    );
    await context.route(`**/api/roles/${role.id}/resources`, (route) => {
      const input = route.request().postDataJSON() as { resourceIds: string[] };
      grantWrites.push(input.resourceIds);
      role = { ...role, resourceIds: input.resourceIds };
      granted.clear();
      input.resourceIds.forEach((id) => granted.add(id));
      return route.fulfill({ json: role });
    });
    await context.route('**/api/resource-bindings', (route) =>
      route.fulfill({ json: fixtureResourceBindings }),
    );
    await context.route(/\/api\/resources(?:\/[^/?]+)?$/, (route) => {
      const request = route.request();
      const method = request.method();
      const id = new URL(request.url()).pathname.split('/').at(-1)!;
      if (method === 'GET')
        return route.fulfill({
          json: fixtureResourceTree(catalog, [...granted]),
        });
      writes.push(method);
      if (method === 'DELETE') {
        catalog = catalog.filter((resource) => resource.id !== id);
        return route.fulfill({ json: { ok: true } });
      }
      const resource = {
        ...request.postDataJSON(),
        id: method === 'POST' ? '940000000000000005' : id,
      } as Resource;
      catalog =
        method === 'POST'
          ? [...catalog, resource]
          : catalog.map((current) => (current.id === id ? resource : current));
      return route.fulfill({ status: method === 'POST' ? 201 : 200, json: resource });
    });
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/resources');
    await page.getByRole('button', { name: '创建资源', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: '创建资源', exact: true });
    await dialog.getByLabel('名称', { exact: true }).fill('自建资源目录');
    await dialog.getByLabel('标识', { exact: true }).fill('browser.resource');
    await dialog.getByRole('combobox', { name: /类型$/ }).click();
    await page.getByRole('option', { name: '分组', exact: true }).click();
    await dialog.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page
        .getByRole('table', { name: '资源管理', exact: true })
        .getByText('自建资源目录', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: '编辑自建资源目录', exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: '删除自建资源目录', exact: true }),
    ).toBeDisabled();
    // A separate administrator explicitly grants the new ID before further maintenance.
    granted.add('940000000000000005');
    role = { ...role, resourceIds: [...granted] };
    await page.getByRole('button', { name: '刷新', exact: true }).click();
    await page.getByRole('button', { name: '编辑自建资源目录', exact: true }).click();
    dialog = page.getByRole('dialog', { name: '编辑资源', exact: true });
    await dialog.getByLabel('名称', { exact: true }).fill('已更新资源目录');
    await dialog.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page
        .getByRole('table', { name: '资源管理', exact: true })
        .getByText('已更新资源目录', { exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath(`resources-${width}.png`), fullPage: true });
    const beforeDeletion = [...role.resourceIds];
    await page.getByRole('button', { name: '删除已更新资源目录', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '确认删除', exact: true }).click();
    await expect(
      page
        .getByRole('table', { name: '资源管理', exact: true })
        .getByText('已更新资源目录', { exact: true }),
    ).toHaveCount(0);
    expect(role.resourceIds).toEqual(beforeDeletion);
    expect(granted.has('940000000000000005')).toBe(true);
    expect(grantWrites).toEqual([]);
    expect(writes).toEqual(['POST', 'PATCH', 'DELETE']);

    await page.goto('/roles');
    await page.getByRole('button', { name: '资源授权', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: '委派角色 · 资源授权', exact: true });
    await expect(drawer.getByText('940000000000000005', { exact: true })).toBeVisible();
    await expect(drawer.getByRole('button', { name: '保存授权', exact: true })).toBeDisabled();
    expect(grantWrites).toEqual([]);
    await drawer.getByRole('button', { name: '清空', exact: true }).click();
    await expect(drawer.getByText('940000000000000005', { exact: true })).toBeVisible();
    await drawer.getByRole('button', { name: '全选', exact: true }).click();
    await expect(drawer.getByText('940000000000000005', { exact: true })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`resource-stale-grant-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await drawer.getByRole('button', { name: '清理失效资源', exact: true }).click();
    await expect(drawer.getByText('940000000000000005', { exact: true })).toHaveCount(0);
    expect(role.resourceIds).toEqual(beforeDeletion);
    await drawer.getByRole('button', { name: '保存授权', exact: true }).click();
    await expect(drawer.getByRole('button', { name: '保存授权', exact: true })).toBeDisabled();
    expect(grantWrites).toHaveLength(1);
    expect([...role.resourceIds].sort()).toEqual(
      beforeDeletion.filter((id) => id !== '940000000000000005').sort(),
    );
  });
}
