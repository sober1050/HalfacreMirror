import { sessionSnapshot, frontendTree } from './rbac-fixtures';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  iconKeys,
  type IconKey,
  type Resource,
  type Role,
  type SessionUser,
} from '../../packages/contracts/src/index';
import zh from '../../apps/web/src/locales/zh-CN/messages.json';
import en from '../../apps/web/src/locales/en-US/messages.json';
import ja from '../../apps/web/src/locales/ja-JP/messages.json';
import {
  fixtureAccess,
  fixtureResourceBindings,
  fixtureResources,
  fixtureResourceTree,
  resourceIdsForPages,
} from './rbac-fixtures';

const dictionaries = { 'zh-CN': zh, 'en-US': en, 'ja-JP': ja };
type Locale = keyof typeof dictionaries;
function message(locale: Locale, key: string, values: Record<string, string> = {}): string {
  let result: unknown = dictionaries[locale];
  for (const field of key.replace(':', '.').split('.'))
    result = (result as Record<string, unknown>)[field];
  if (typeof result !== 'string') throw new Error(`Missing UI translation: ${locale} ${key}`);
  return result.replace(/\{\{([^}]+)\}\}/g, (_, name: string) => values[name] ?? name);
}

async function expectGlassDrawer(page: Page) {
  const section = page.locator('.app-drawer-root .ant-drawer-section:visible');
  const colors = await section.evaluate((element) => {
    const style = getComputedStyle(element);
    const color = (name: string) => {
      const probe = document.createElement('span');
      probe.style.color = style.getPropertyValue(name).trim();
      return probe.style.color;
    };
    return { surface: color('--glass-elevated'), mask: color('--glass-mask') };
  });
  await expect(section).toHaveCSS('background-color', colors.surface);
  await expect(section).not.toHaveCSS('backdrop-filter', 'none');
  await expect(section).toHaveCSS('box-shadow', 'none');
  await expect(section.locator('.ant-drawer-header')).toHaveCSS('border-bottom-width', '0px');
  await expect(page.locator('.app-drawer-root .ant-drawer-mask:visible')).toHaveCSS(
    'background-color',
    colors.mask,
  );
  await expect(page.locator('.app-drawer-root .ant-drawer-mask:visible')).toHaveCSS(
    'backdrop-filter',
    'blur(4px)',
  );
}

for (const locale of ['zh-CN', 'en-US', 'ja-JP'] as const) {
  for (const width of [1440, 390]) {
    test(`${locale} ${width}px: resource table, parent tree, icons and API-free authorization`, async ({
      page,
      context,
    }, testInfo) => {
      const t = (key: string, values?: Record<string, string>) => message(locale, key, values);
      let catalog = fixtureResources.map((resource) => ({ ...resource }));
      const rawIds = resourceIdsForPages();
      const user: SessionUser = {
        id: '945000000000000001',
        username: 'ui.resources',
        displayName: '界面验收',
        roles: [
          { id: '945000000000000002', code: 'resource_ui', name: 'Resource UI', builtIn: false },
        ],
        isAdmin: false,
        ...fixtureAccess(),
      };
      const role: Role = {
        ...user.roles[0]!,
        description: '',
        resourceIds: rawIds,
        accountCount: 1,
        manageable: true,
        assignable: true,
      };
      const writes: Resource[] = [];
      const unexpected: string[] = [];
      await context.route(
        (url) => url.pathname.startsWith('/api/'),
        (route) => {
          const request = route.request();
          const path = new URL(request.url()).pathname;
          if (path === '/api/auth/me')
            return route.fulfill({
              json: sessionSnapshot({
                ...user,
                resources: frontendTree(fixtureResourceTree(catalog, rawIds)),
              }),
            });
          if (path === '/api/resources' && request.method() === 'GET')
            return route.fulfill({ json: fixtureResourceTree(catalog, rawIds) });
          if (path === '/api/resource-bindings')
            return route.fulfill({ json: fixtureResourceBindings });
          if (path === '/api/roles/page')
            return route.fulfill({ json: { items: [role], total: 1, page: 1, pageSize: 10 } });
          if (path === '/api/classes' && request.method() === 'GET')
            return route.fulfill({ json: [] });
          if (path.startsWith('/api/resources/') && request.method() === 'PATCH') {
            const id = path.split('/').at(-1)!;
            const updated = { ...request.postDataJSON(), id } as Resource;
            catalog = catalog.map((resource) => (resource.id === id ? updated : resource));
            writes.push(updated);
            return route.fulfill({ json: updated });
          }
          unexpected.push(`${request.method()} ${path}`);
          return route.fulfill({
            status: 500,
            json: { code: 'INTERNAL_ERROR', traceId: 'resources-ui' },
          });
        },
      );
      await page.addInitScript(
        (language) => localStorage.setItem('halfacre:preferences:language', language),
        locale,
      );
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/resources');
      const table = page.getByRole('table', { name: t('resources:title'), exact: true });
      await expect(table).toBeVisible();
      await page.getByRole('button', { name: t('resources:expandAll'), exact: true }).click();
      const row = (id: string) => table.locator(`tr[data-row-key="${id}"]`);
      const group = catalog.find((resource) => resource.code === 'group.workspace')!;
      const menu = catalog.find((resource) => resource.pageKey === 'classes')!;
      const button = catalog.find((resource) => resource.actionKey === 'classes.create')!;
      const api = catalog.find(
        (resource) =>
          resource.parentId === menu.id &&
          resource.method === 'GET' &&
          resource.url === '/api/classes',
      )!;
      await expect(row(api.id).locator('strong')).toHaveText(t(api.name));
      await expect(row(api.id)).toContainText('GET /api/classes');
      await expect(row(api.id).locator('.ant-table-row-expand-icon-collapsed')).toHaveCount(0);

      async function chooseIcon(dialog: Locator, iconKey: IconKey) {
        const control = dialog.getByRole('combobox', { name: t('resources:icon'), exact: true });
        if (width === 1440 && iconKey === 'users') {
          await control.focus();
          await control.press('ArrowDown');
          const steps = iconKeys.indexOf(iconKey) - iconKeys.indexOf(group.iconKey!);
          for (let index = 0; index < steps; index++) await control.press('ArrowDown');
          await control.press('Enter');
          await expect(dialog.locator('.resource-icon-option')).toHaveText(
            t(`resources:icons.${iconKey}`),
          );
          return;
        }
        await control.click();
        const option = page.getByRole('option', {
          name: t(`resources:icons.${iconKey}`),
          exact: true,
        });
        await expect(option).toBeVisible();
        if (iconKey === 'book-open')
          await page.screenshot({
            path: testInfo.outputPath(`resource-icon-${locale}-${width}.png`),
            fullPage: true,
            animations: 'disabled',
          });
        await option.click();
        await expect(dialog.locator('.resource-icon-option svg')).toBeVisible();
      }
      for (const [resource, iconKey] of [
        [group, 'users'],
        [menu, 'book-open'],
        [button, 'settings'],
      ] as const) {
        await row(resource.id)
          .getByRole('button', {
            name: t('resources:editNamed', { name: t(resource.name) }),
            exact: true,
          })
          .click();
        const dialog = page.getByRole('dialog', { name: t('resources:edit'), exact: true });
        await expect(dialog.locator('.resource-form')).toHaveCSS(
          'column-gap',
          width === 390 ? '12px' : '16px',
        );
        await expect(dialog.getByLabel(t('resources:name'), { exact: true })).toHaveValue(
          t(resource.name),
        );
        await expect(dialog.getByLabel(t('resources:code'), { exact: true })).toHaveValue(
          resource.code,
        );
        if (resource.id === menu.id) {
          await page.screenshot({
            path: testInfo.outputPath(`resource-form-${locale}-${width}.png`),
            fullPage: true,
            animations: 'disabled',
          });
          await dialog.getByRole('combobox', { name: t('resources:parent'), exact: true }).click();
          const parentTree = page.locator('.ant-select-tree:visible');
          await expect(parentTree).toBeVisible();
          await expect(parentTree.getByText(t(menu.name), { exact: true })).toHaveCount(0);
          await expect(parentTree.getByText(t(group.name), { exact: true })).toBeVisible();
          expect(await parentTree.locator('.ant-select-tree-indent-unit').count()).toBeGreaterThan(
            0,
          );
          await page.screenshot({
            path: testInfo.outputPath(`resource-parent-${locale}-${width}.png`),
            fullPage: true,
            animations: 'disabled',
          });
          await parentTree.getByText(t(group.name), { exact: true }).click();
        }
        if (resource.id === button.id) {
          await dialog.getByRole('combobox', { name: t('resources:parent'), exact: true }).click();
          const parentTree = page.locator('.ant-select-tree:visible');
          const invalidParent = parentTree
            .locator('.ant-select-tree-treenode')
            .filter({ has: page.getByText(t(group.name), { exact: true }) });
          await expect(invalidParent).toHaveClass(/ant-select-tree-treenode-disabled/);
          await invalidParent.getByText(t(group.name), { exact: true }).click();
          await expect(parentTree).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(dialog).toBeVisible();
        }
        await chooseIcon(dialog, iconKey);
        await dialog.getByRole('button', { name: t('roles:saveChanges'), exact: true }).click();
        await expect(dialog).not.toBeVisible();
        await expect(page.locator('.ant-message-notice')).toHaveCount(0);
        await expect(row(resource.id).locator(`[data-resource-icon="${iconKey}"]`)).toBeVisible();
        expect(catalog.find((current) => current.id === resource.id)?.name).toBe(resource.name);
      }
      await row(api.id)
        .getByRole('button', { name: t('resources:editNamed', { name: t(api.name) }), exact: true })
        .click();
      const apiDialog = page.getByRole('dialog', { name: t('resources:edit'), exact: true });
      await expect(
        apiDialog.getByRole('combobox', { name: t('resources:icon'), exact: true }),
      ).toHaveCount(0);
      await apiDialog
        .getByLabel(t('resources:name'), { exact: true })
        .fill('课堂查询 / Class query');
      await apiDialog.getByRole('button', { name: t('roles:saveChanges'), exact: true }).click();
      await expect(apiDialog).not.toBeVisible();
      await expect(page.locator('.ant-message-notice')).toHaveCount(0);
      await expect(row(api.id).locator('strong')).toHaveText('课堂查询 / Class query');
      expect(writes.at(-1)?.iconKey).toBeNull();
      await page.getByRole('button', { name: t('resources:collapseAll'), exact: true }).click();
      const expander = row(group.id).locator('.ant-table-row-expand-icon');
      await expander.click();
      await page.mouse.move(0, 0);
      await expect(expander).toBeFocused();
      await expect(expander).toHaveAttribute('aria-expanded', 'true');
      await expect(expander).toHaveCSS('border-width', '0px');
      await expect(expander).toHaveCSS('outline-style', 'none');
      await expect(expander).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      const neutral = await expander.evaluate((element) => {
        const probe = document.createElement('span');
        probe.style.color = getComputedStyle(element).getPropertyValue('--muted').trim();
        return probe.style.color;
      });
      await expect(expander).toHaveCSS('color', neutral);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(expander).toBeFocused();
      await expect(expander).toHaveCSS('outline-style', 'solid');
      await expect(expander).toHaveCSS('outline-width', '2px');
      await expander.press('Enter');
      await expect(expander).toHaveAttribute('aria-expanded', 'false');
      await expander.press('Space');
      await expect(expander).toHaveAttribute('aria-expanded', 'true');
      await row(menu.id).locator('.ant-table-row-expand-icon').click();
      await page.mouse.move(0, 0);
      await page.locator('main').evaluate((element) => {
        element.scrollTop = 0;
      });
      await page.locator('.ant-table-content').evaluateAll((elements) =>
        elements.forEach((element) => {
          element.scrollLeft = 0;
        }),
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: testInfo.outputPath(`resources-${locale}-${width}.png`),
        fullPage: true,
        animations: 'disabled',
      });

      if (width === 390)
        await page
          .getByRole('button', { name: t('navigation:openNavigationMenu'), exact: true })
          .click();
      const navigation = page.getByRole('navigation', {
        name: t('navigation:mainNavigation'),
        exact: true,
      });
      await expect(
        navigation
          .locator('.resource-navigation-group')
          .filter({ hasText: t(group.name) })
          .locator('[data-resource-icon="users"]'),
      ).toBeVisible();
      await expect(
        navigation
          .locator('.ant-menu-item')
          .filter({ hasText: t(menu.name) })
          .locator('[data-resource-icon="book-open"]'),
      ).toBeVisible();
      if (width === 390) {
        await expectGlassDrawer(page);
        await page.screenshot({
          path: testInfo.outputPath(`resource-navigation-${locale}-${width}.png`),
          animations: 'disabled',
        });
        await page.keyboard.press('Escape');
      }
      await page.goto('/classes');
      await expect(
        page
          .getByRole('button', { name: t('classes:createClass'), exact: true })
          .locator('[data-resource-icon="settings"]'),
      ).toBeVisible();
      await page.goto('/roles');
      await page.getByRole('button', { name: t('resources:grant'), exact: true }).click();
      const drawer = page.getByRole('dialog', {
        name: `Resource UI · ${t('resources:grant')}`,
        exact: true,
      });
      await expect(drawer.getByRole('tree')).toBeVisible();
      await expectGlassDrawer(page);
      await expect(drawer.locator('.resource-grant-toolbar')).toHaveCSS(
        'border-bottom-width',
        '0px',
      );
      await expect(drawer.locator('.ant-drawer-body')).toHaveCSS(
        'padding-left',
        width === 390 ? '12px' : '16px',
      );
      await expect(drawer).not.toContainText('/api/');
      await expect(drawer.getByText(t('resources:types.api'), { exact: true })).toHaveCount(0);
      await expect(drawer.getByRole('tree').getByText(t(menu.name), { exact: true })).toBeVisible();
      await expect(drawer.locator('[data-resource-icon="settings"]').first()).toBeVisible();
      await expect(
        drawer.getByRole('checkbox', { name: t('resources:linkedSelection'), exact: true }),
      ).toBeChecked();
      const linked = drawer.getByRole('checkbox', {
        name: t('resources:linkedSelection'),
        exact: true,
      });
      await linked.focus();
      await linked.press('Space');
      await expect(linked).not.toBeChecked();
      const buttonNode = drawer.locator(`.ant-tree-treenode[id$="-${button.id}"]`);
      await buttonNode.locator('.ant-tree-checkbox').click();
      await expect(buttonNode.locator('.ant-tree-checkbox')).not.toHaveClass(
        /ant-tree-checkbox-checked/,
      );
      const search = drawer.getByRole('searchbox', {
        name: t('resources:searchResources'),
        exact: true,
      });
      await search.fill(button.code);
      await search.press('Enter');
      await expect(buttonNode).toBeVisible();
      await expect(
        drawer.getByRole('tree').getByText(t(group.name), { exact: true }),
      ).toBeVisible();
      await expect(drawer.getByRole('tree').getByText(t(menu.name), { exact: true })).toBeVisible();
      await search.fill('no-resource-match');
      await search.press('Enter');
      await expect(buttonNode).toHaveCount(0);
      await search.fill('');
      await search.press('Enter');
      await expect(buttonNode.locator('.ant-tree-checkbox')).not.toHaveClass(
        /ant-tree-checkbox-checked/,
      );
      await buttonNode.locator('.ant-tree-checkbox').click();
      await expect(buttonNode.locator('.ant-tree-checkbox')).toHaveClass(
        /ant-tree-checkbox-checked/,
      );
      await linked.focus();
      await linked.press('Space');
      await expect(linked).toBeChecked();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: testInfo.outputPath(`role-resources-${locale}-${width}.png`),
        fullPage: true,
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await expect(drawer).not.toBeVisible();
      expect(unexpected).toEqual([]);
    });
  }
}

test('resource fixed columns remain painted and usable while both containers scroll', async ({
  page,
  context,
}, testInfo) => {
  const t = (key: string, values?: Record<string, string>) => message('zh-CN', key, values);
  const menu = fixtureResources.find((resource) => resource.pageKey === 'resources')!;
  const api = fixtureResources.find((resource) => resource.type === 'api')!;
  const extraResources = Array.from({ length: 40 }, (_, index) => ({
    ...api,
    id: String(946000000000000000n + BigInt(index)),
    parentId: menu.id,
    code: `ui.fixed-columns.${index}`,
    name: `固定列绘制验收资源 ${index + 1}`,
    url: `/api/fixed-column-fixtures/${index + 1}`,
    sortOrder: 1000 + index,
  }));
  const catalog = [...fixtureResources, ...extraResources];
  const user: SessionUser = {
    id: '946000000000000100',
    username: 'ui.fixed-columns',
    displayName: '固定列验收',
    roles: [],
    isAdmin: false,
    ...fixtureAccess(),
  };
  const tree = fixtureResourceTree(catalog, resourceIdsForPages());
  const unexpected: string[] = [];
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === 'GET') {
        if (path === '/api/auth/me') return route.fulfill({ json: sessionSnapshot(user) });
        if (path === '/api/resources') return route.fulfill({ json: tree });
        if (path === '/api/resource-bindings')
          return route.fulfill({ json: fixtureResourceBindings });
      }
      unexpected.push(`${request.method()} ${path}`);
      return route.fulfill({
        status: 500,
        json: { code: 'INTERNAL_ERROR', traceId: 'fixed-columns-ui' },
      });
    },
  );
  const cacheKey = `halfacre:data-table:v1:resources:${user.id}`;
  await page.addInitScript((key) => {
    localStorage.setItem('halfacre:preferences:language', 'zh-CN');
    if (!localStorage.getItem(key))
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          columns: [
            { key: 'name', width: 420 },
            { key: 'type', width: 100 },
            { key: 'path', width: 1000 },
            { key: 'actions', width: 260 },
          ].map((column) => ({ ...column, visible: true, fixed: false })),
        }),
      );
  }, cacheKey);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/resources');
  const table = page.getByRole('table', { name: t('resources:title'), exact: true });
  const scroller = page.locator('.resource-management .ant-table-content');
  const main = page.locator('.main-content');
  const target = extraResources[12]!;
  const row = table.locator(`tr[data-row-key="${target.id}"]`);
  const nameCell = row.locator('th[scope="row"]');
  const actionsCell = row.locator('td').last();
  const edit = row.getByRole('button', {
    name: t('resources:editNamed', { name: target.name }),
    exact: true,
  });
  const settings = page.getByRole('dialog', { name: t('table:columns'), exact: true });
  const pinActions = settings.getByRole('button', {
    name: t('table:pinRight', { name: t('roles:actions') }),
    exact: true,
  });
  await expect(table).toBeVisible();
  await page.getByRole('button', { name: t('resources:expandAll'), exact: true }).click();
  await page.getByRole('button', { name: t('table:columns'), exact: true }).click();
  await settings
    .getByRole('button', {
      name: t('table:pinLeft', { name: t('resources:name') }),
      exact: true,
    })
    .click();
  await pinActions.click();
  await page.keyboard.press('Escape');

  async function scrollToTarget() {
    await row.evaluate(async (element) => {
      const main = element.closest<HTMLElement>('.main-content')!;
      const content = element.closest<HTMLElement>('.ant-table-content')!;
      main.scrollTop +=
        element.getBoundingClientRect().top - main.getBoundingClientRect().top - 120;
      content.scrollLeft = (content.scrollWidth - content.clientWidth) / 2;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });
    expect(await main.evaluate((element) => element.scrollTop)).toBeGreaterThan(800);
    expect(await scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  }

  async function expectPinnedRow() {
    await expect(nameCell).toHaveCSS('position', 'sticky');
    await expect(actionsCell).toHaveCSS('position', 'sticky');
    await expect
      .poll(async () => {
        const [viewport, left, right] = await Promise.all([
          scroller.boundingBox(),
          nameCell.boundingBox(),
          actionsCell.boundingBox(),
        ]);
        return (
          Math.abs(left!.x - viewport!.x) < 1 &&
          Math.abs(right!.x + right!.width - viewport!.x - viewport!.width) < 1 &&
          right!.x - left!.x - left!.width >= 64
        );
      })
      .toBe(true);
    // A sticky cell can have correct geometry while its backdrop layer paints a white block.
    expect(
      await table.locator('.ant-table-cell-fix').evaluateAll((cells) =>
        cells.every((cell) => {
          const style = getComputedStyle(cell);
          return (
            style.backdropFilter === 'none' &&
            ['', 'none'].includes(style.getPropertyValue('-webkit-backdrop-filter'))
          );
        }),
      ),
    ).toBe(true);
  }

  await scrollToTarget();
  await expectPinnedRow();
  await page.mouse.move(0, 0);
  const regions = await Promise.all([
    row.locator('strong').boundingBox(),
    edit
      .locator('span')
      .filter({ hasText: t('common:edit') })
      .boundingBox(),
  ]);
  const screenshot = await page.screenshot({
    path: testInfo.outputPath('fixed-columns-scrolled-desktop.png'),
    animations: 'disabled',
    scale: 'css',
  });
  const ink = await page.evaluate(
    async ({ png, regions }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      return regions.map((region) => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(region!.width);
        canvas.height = Math.ceil(region!.height);
        const context = canvas.getContext('2d')!;
        context.drawImage(image, -region!.x, -region!.y);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let dark = 0;
        for (let index = 0; index < pixels.length; index += 4)
          if (
            pixels[index + 3]! > 0 &&
            Math.max(pixels[index]!, pixels[index + 1]!, pixels[index + 2]!) < 150
          )
            dark++;
        return dark;
      });
    },
    { png: screenshot.toString('base64'), regions },
  );
  await testInfo.attach('fixed-column-paint.json', {
    body: JSON.stringify({ darkPixels: ink, regions }),
    contentType: 'application/json',
  });
  expect(ink[0], 'The visible resource name must contain painted text pixels').toBeGreaterThan(30);
  expect(ink[1], 'The visible edit action must contain painted text pixels').toBeGreaterThan(15);
  await edit.click();
  const editor = page.getByRole('dialog', { name: t('resources:edit'), exact: true });
  await expect(editor.getByLabel(t('resources:name'), { exact: true })).toHaveValue(target.name);
  await page.keyboard.press('Escape');
  await expect(editor).not.toBeVisible();

  await page.getByRole('button', { name: t('table:columns'), exact: true }).click();
  await pinActions.click();
  await expect(table.locator('thead [data-column-key="actions"]')).not.toHaveCSS(
    'position',
    'sticky',
  );
  await pinActions.click();
  await page.keyboard.press('Escape');
  const saved = await page.evaluate((key) => localStorage.getItem(key), cacheKey);
  await page.reload();
  await page.getByRole('button', { name: t('resources:expandAll'), exact: true }).click();
  await scrollToTarget();
  await expectPinnedRow();
  expect(await page.evaluate((key) => localStorage.getItem(key), cacheKey)).toBe(saved);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.locator('.ant-table-cell-fix')).toHaveCount(0);
  await scroller.evaluate((element) => {
    element.scrollLeft = 0;
  });
  await page.screenshot({
    path: testInfo.outputPath('fixed-columns-mobile-unpinned.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await scrollToTarget();
  await expectPinnedRow();
  await page.screenshot({
    path: testInfo.outputPath('fixed-columns-desktop-restored.png'),
    animations: 'disabled',
  });
  expect(await page.evaluate((key) => localStorage.getItem(key), cacheKey)).toBe(saved);
  expect(unexpected).toEqual([]);
});
