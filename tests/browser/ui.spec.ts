import { sessionSnapshot } from './rbac-fixtures';
// Existing end-to-end business flows use the primary language.
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { accountsPageFixture, pageFixture } from './paged-fixtures';
import {
  fixtureAccess,
  fixtureResourceBindings,
  fixtureResourceTree,
  fixtureResources,
  resourceIdsForPages,
} from './rbac-fixtures';
test.use({ locale: 'zh-CN' });
import {
  type Account,
  type AttendanceDetail,
  type AttendanceRecord,
  type Classroom,
  type Role,
  type SessionUser,
  type Student,
} from '../../packages/contracts/src/index';

const classroom: Classroom = {
  id: '910000000000000012',
  name: '三年级一班',
  studentCount: 4,
  createdAt: '2026-10-01T00:00:00.000Z',
};
const students: Student[] = ['林知夏', '陈书言', '许清和', '周予安'].map((name, index) => ({
  id: String(920000000000000000n + BigInt(index)),
  classId: classroom.id,
  name,
  studentNumber: `20260${index + 1}`,
  notes: index === 0 ? '语文课代表，负责课堂朗读与小组协作' : '',
  createdAt: classroom.createdAt,
}));
const roles: Role[] = [
  {
    id: '910000000000000002',
    code: 'teacher',
    name: '班主任',
    description: '管理班级名册，记录出勤，开展课堂互动。',
    builtIn: false,
    resourceIds: resourceIdsForPages(['workspace', 'classes', 'attendance', 'random-roll-call']),
    manageable: true,
    assignable: true,
    accountCount: 12,
  },
  {
    id: '910000000000000003',
    code: 'admin',
    name: '系统管理员',
    description: '维护账户、角色与菜单授权。',
    builtIn: true,
    resourceIds: resourceIdsForPages(),
    manageable: true,
    assignable: true,
    accountCount: 1,
  },
];
const accounts: Account[] = [
  {
    id: '910000000000000004',
    username: 'lin.teacher',
    displayName: '林老师',
    status: 'active',
    roleIds: [roles[0]!.id],
    roles: [roles[0]!],
    manageable: true,
    createdAt: classroom.createdAt,
  },
  {
    id: '910000000000000005',
    username: 'chen.teacher',
    displayName: '陈老师',
    status: 'disabled',
    roleIds: [],
    roles: [],
    createdAt: classroom.createdAt,
    manageable: true,
  },
];
const records: AttendanceRecord[] = [
  {
    id: '910000000000000006',
    classId: classroom.id,
    className: classroom.name,
    startedAt: '2026-10-13T00:30:00.000Z',
    completedAt: '2026-10-13T00:35:00.000Z',
    totalCount: 4,
    presentCount: 3,
    absentCount: 1,
    pendingCount: 0,
  },
];
const attendanceDetail: AttendanceDetail = {
  ...records[0]!,
  entries: students.map((student, index) => ({
    id: String(950000000000000000n + BigInt(index)),
    studentId: student.id,
    studentNumber: student.studentNumber,
    name: student.name,
    status: index === 3 ? 'absent' : 'present',
    absenceReason: index === 3 ? '事假' : '',
  })),
};
const user: SessionUser = {
  id: '910000000000000007',
  username: 'lin.teacher',
  displayName: '林老师',
  roles: [{ id: '910000000000000003', code: 'admin', name: '系统管理员', builtIn: true }],
  ...fixtureAccess(),
  isAdmin: true,
};

// Every API request is fulfilled locally; this suite never changes a real account or database.
async function mockApi(context: BrowserContext, signedIn = true) {
  const unexpected: string[] = [];
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      if (request.method() === 'POST' && path === '/api/auth/login') {
        signedIn = true;
        await route.fulfill({ json: sessionSnapshot(user) });
        return;
      }
      if (path === '/api/auth/refresh')
        return route.fulfill({
          status: 401,
          json: { code: 'REFRESH_TOKEN_INVALID', traceId: 'browser-test' },
        });
      if (request.method() === 'GET' && path === '/api/auth/me') {
        await route.fulfill(
          signedIn
            ? { json: sessionSnapshot(user) }
            : { status: 401, json: { code: 'ACCESS_TOKEN_MISSING', traceId: 'browser-test' } },
        );
        return;
      }
      const search = (url.searchParams.get('search') || '').trim().toLowerCase();
      const status = url.searchParams.get('status');
      const responses: Record<string, unknown> = {
        '/api/classes': [classroom, { ...classroom, id: '910000000000000008', name: '三年级二班' }],
        [`/api/classes/${classroom.id}/students`]: students,
        '/api/attendance/classes': [classroom],
        '/api/attendance': records,
        [`/api/attendance/${attendanceDetail.id}`]: attendanceDetail,
        '/api/random-roll-call/classes': [classroom],
        [`/api/random-roll-call/classes/${classroom.id}/students`]: students,
        '/api/accounts': accounts,
        '/api/accounts/page': () => accountsPageFixture(accounts, url),
        '/api/roles': roles,
        '/api/roles/page': () =>
          pageFixture(
            roles.filter((row) =>
              `${row.name} ${row.code} ${row.description}`.toLowerCase().includes(search),
            ),
            url,
            {
              role: (row) => row.name,
              description: (row) => (row.builtIn ? '' : row.description),
              accounts: (row) => row.accountCount,
              code: (row) => row.code,
            },
            'code:asc',
          ),
        [`/api/classes/${classroom.id}/students/page`]: () =>
          pageFixture(
            students.filter((row) =>
              `${row.studentNumber} ${row.name} ${row.notes}`.toLowerCase().includes(search),
            ),
            url,
            {
              studentNumber: (row) => row.studentNumber,
              name: (row) => row.name,
              notes: (row) => row.notes,
            },
          ),
        '/api/attendance/page': () =>
          pageFixture(
            records.filter(
              (row) =>
                (!url.searchParams.get('classId') ||
                  row.classId === url.searchParams.get('classId')) &&
                (!status || (status === 'completed') === Boolean(row.completedAt)) &&
                row.className.toLowerCase().includes(search),
            ),
            url,
            {
              className: (row) => row.className,
              startedAt: (row) => row.startedAt,
              status: (row) => Number(Boolean(row.completedAt)),
            },
            'startedAt:desc',
          ),
        [`/api/attendance/${attendanceDetail.id}/entries/page`]: () =>
          pageFixture(
            attendanceDetail.entries.filter(
              (row) =>
                (!status || row.status === status) &&
                `${row.studentNumber} ${row.name} ${row.absenceReason}`
                  .toLowerCase()
                  .includes(search),
            ),
            url,
            {
              studentNumber: (row) => row.studentNumber,
              name: (row) => row.name,
              status: (row) => row.status,
              absenceReason: (row) => row.absenceReason,
            },
          ),
        '/api/resources': fixtureResourceTree(fixtureResources, resourceIdsForPages()),
        '/api/resource-bindings': fixtureResourceBindings,
        '/api/audit/events': { items: [], total: 0, page: 1, pageSize: 20 },
      };
      if (request.method() === 'GET' && path in responses) {
        await route.fulfill({
          json: typeof responses[path] === 'function' ? responses[path]() : responses[path],
        });
        return;
      }
      unexpected.push(`${request.method()} ${path}`);
      await route.fulfill({
        status: 500,
        json: { code: 'UNEXPECTED_REQUEST', traceId: 'browser-test' },
      });
    },
  );
  return unexpected;
}

async function mockAccountsPage(context: BrowserContext, data: Account[]) {
  const requests: URL[] = [];
  await context.route(
    (url) => url.pathname === '/api/accounts/page',
    (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      return route.fulfill({ json: accountsPageFixture(data, url) });
    },
  );
  return requests;
}

async function expectAccountQuery(requests: URL[], query: Record<string, string | null>) {
  await expect
    .poll(() =>
      Object.fromEntries(
        Object.keys(query).map((key) => [key, requests.at(-1)?.searchParams.get(key) ?? null]),
      ),
    )
    .toEqual(query);
}

async function expectPageFits(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const main = document.querySelector('main');
        return (
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          (!main || main.scrollWidth <= main.clientWidth + 1)
        );
      }),
    )
    .toBe(true);
}

type SettingsDragOptions = {
  edge?: 'before' | 'after';
  via?: { key: string; edge?: 'before' | 'after' }[];
  cancel?: 'Escape' | 'pointercancel' | 'blur';
  marker?: { key: string; edge: 'before' | 'after' } | null;
  screenshot?: string;
};

async function settingsGeometry(dialog: Locator) {
  return dialog.evaluate((panel) =>
    [panel, ...panel.querySelectorAll('[role="list"], [role="listitem"]')].map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        key: element.getAttribute('data-column-key') ?? element.getAttribute('data-sort-key'),
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        scrollHeight: element.getAttribute('role') === 'list' ? element.scrollHeight : undefined,
      };
    }),
  );
}

async function dragSettings(
  page: Page,
  dialog: Locator,
  kind: 'column' | 'sort',
  key: string,
  targetKey: string,
  options: SettingsDragOptions = {},
) {
  const handle = dialog.locator(`[data-${kind}-key="${key}"] .${kind}-setting-handle`);
  const from = await handle.boundingBox();
  expect(from).not.toBeNull();
  const before = await settingsGeometry(dialog);
  const cacheKey = `halfacre:data-table:v1:accounts:${user.id}`;
  const cacheBefore = await page.evaluate((key) => localStorage.getItem(key), cacheKey);
  type StorageObservation = {
    settingsDragStorage: { original: typeof Storage.prototype.setItem; writes: number };
  };
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    const observation = { original, writes: 0 };
    Object.assign(window, { settingsDragStorage: observation });
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name === key) observation.writes += 1;
      original.call(this, name, value);
    };
  }, cacheKey);
  const writes = () =>
    page.evaluate(() => (window as unknown as StorageObservation).settingsDragStorage.writes);
  const requests: string[] = [];
  const onRequest = (request: import('@playwright/test').Request) => {
    if (new URL(request.url()).pathname === '/api/accounts/page') requests.push(request.url());
  };
  page.on('request', onRequest);
  const marker = dialog.locator(`.${kind}-setting-insertion`);
  try {
    await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
    await page.mouse.down();
    for (const target of [...(options.via ?? []), { key: targetKey, edge: options.edge }]) {
      const to = await dialog.locator(`[data-${kind}-key="${target.key}"]`).boundingBox();
      expect(to).not.toBeNull();
      await page.mouse.move(
        to!.x + 16,
        to!.y + to!.height * (target.edge === 'after' ? 0.75 : 0.25),
        {
          steps: 8,
        },
      );
      await expect(dialog.locator('.is-dragging')).toHaveCount(1);
      expect(
        await settingsGeometry(dialog),
        `${kind}: drag must preserve order and geometry`,
      ).toEqual(before);
      expect(await page.evaluate((key) => localStorage.getItem(key), cacheKey)).toBe(cacheBefore);
      expect(await writes()).toBe(0);
      expect(requests).toHaveLength(0);
    }
    const changed = (await marker.count()) === 1;
    if (options.marker === null) await expect(marker).toHaveCount(0);
    else if (options.marker) {
      await expect(marker).toHaveCount(1);
      await expect(marker).toHaveAttribute('data-edge', options.marker.edge);
      await expect(marker.locator('..')).toHaveAttribute(`data-${kind}-key`, options.marker.key);
    }
    if (changed) {
      await expect(marker).toHaveCSS('position', 'absolute');
      await expect(marker).toHaveCSS('height', '2px');
      await expect(marker).toHaveCSS('border-radius', '0px');
      await expect(marker).toHaveCSS('border-width', '0px');
      await expect(marker).toHaveCSS('pointer-events', 'none');
    }
    if (options.screenshot) await page.screenshot({ path: options.screenshot });
    if (options.cancel === 'Escape') await page.keyboard.press('Escape');
    else if (options.cancel === 'pointercancel') {
      await handle.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' });
    } else if (options.cancel === 'blur') {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    }
    await page.mouse.up();
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    const commits = changed && !options.cancel ? 1 : 0;
    await expect.poll(writes).toBe(kind === 'column' ? commits : 0);
    await expect.poll(() => requests.length).toBe(kind === 'sort' ? commits : 0);
    await expect(marker).toHaveCount(0);
    await expect(dialog.locator('.is-dragging')).toHaveCount(0);
  } finally {
    await page.mouse.up();
    page.off('request', onRequest);
    await page.evaluate(() => {
      Storage.prototype.setItem = (
        window as unknown as StorageObservation
      ).settingsDragStorage.original;
    });
  }
}

async function dragColumn(
  page: Page,
  dialog: Locator,
  key: string,
  before: string,
  options?: SettingsDragOptions,
) {
  await dragSettings(page, dialog, 'column', key, before, options);
}

async function expectColumnOrder(dialog: Locator, keys: string[]) {
  await expect
    .poll(() =>
      dialog
        .getByRole('listitem')
        .evaluateAll((items) => items.map((item) => item.getAttribute('data-column-key'))),
    )
    .toEqual(keys);
}

async function expectTableOrder(table: Locator, keys: string[]) {
  await expect
    .poll(() =>
      table
        .locator('thead th[data-column-key]')
        .evaluateAll((items) => items.map((item) => item.getAttribute('data-column-key'))),
    )
    .toEqual(keys);
}

async function columnWidths(table: Locator) {
  return table
    .locator('thead th[data-column-key]')
    .evaluateAll((headers) =>
      Object.fromEntries(
        headers.map((header) => [
          header.getAttribute('data-column-key')!,
          header.getBoundingClientRect().width,
        ]),
      ),
    );
}

async function expectWidths(table: Locator, widths: Record<string, number>) {
  await expect
    .poll(async () => {
      const actual = await columnWidths(table);
      return Object.keys(widths).every((key) => Math.abs(actual[key]! - widths[key]!) <= 1);
    })
    .toBe(true);
}

async function addSort(dialog: Locator, field: string) {
  await expect(dialog).toBeInViewport({ ratio: 0.99 });
  await dialog.getByRole('button', { name: '添加条件', exact: true }).click();
  await dialog.getByRole('menuitem', { name: field, exact: true }).click();
}

async function dragSort(
  page: Page,
  dialog: Locator,
  key: string,
  before: string,
  options?: SettingsDragOptions,
) {
  await dragSettings(page, dialog, 'sort', key, before, options);
}

async function resizeColumn(page: Page, table: Locator, key: string, width: number) {
  const header = table.locator(`thead th[data-column-key="${key}"]`);
  const handle = header.getByRole('separator');
  await handle.scrollIntoViewIfNeeded();
  const headerBox = await header.boundingBox();
  const handleBox = await handle.boundingBox();
  expect(headerBox).not.toBeNull();
  expect(handleBox).not.toBeNull();
  const x = handleBox!.x + handleBox!.width / 2;
  const y = handleBox!.y + handleBox!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + width - headerBox!.width, y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(() => header.evaluate((element) => element.getBoundingClientRect().width))
    .toBeCloseTo(width, 0);
}

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 2560, height: 1440 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width}px 公共界面`, () => {
    test.use({ viewport });

    test('登录表单支持键盘提交，账户弹窗可关闭且页面不横向溢出', async ({
      page,
      context,
    }, testInfo) => {
      const unexpected = await mockApi(context, false);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/login');
      await page.getByLabel('登录名', { exact: true }).fill('lin.teacher');
      await page.keyboard.press('Tab');
      const password = page.getByLabel('密码', { exact: true });
      await expect(password).toBeFocused();
      await expectPageFits(page);
      await page.screenshot({ path: testInfo.outputPath('login.png'), fullPage: true });
      await password.fill('ui-fixture-password');
      await password.press('Enter');
      await expect(page).toHaveURL('/');
      const accountMenu = page.getByRole('button', { name: '林老师的账户菜单' });
      await accountMenu.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('menuitem', { name: '修改密码' }).click();
      const dialog = page.getByRole('dialog', { name: '修改密码' });
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(
        true,
      );
      const bounds = await dialog.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: testInfo.outputPath('password-modal.png') });
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expectPageFits(page);
      expect(errors).toEqual([]);
      expect(unexpected).toEqual([]);
    });

    test('全部业务入口的内容可读，表格限制在容器内，导航和表单保持可操作', async ({
      page,
      context,
    }, testInfo) => {
      const unexpected = await mockApi(context);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const routes = [
        {
          path: '/',
          name: 'workspace',
          ready: () => page.getByRole('heading', { name: '我的账户' }),
        },
        {
          path: '/classes',
          name: 'classes',
          ready: () => page.getByRole('table', { name: `${classroom.name}学生列表` }),
        },
        {
          path: `/attendance?class=${classroom.id}`,
          name: 'attendance',
          ready: () => page.getByRole('table', { name: '点名记录', exact: true }),
        },
        {
          path: `/attendance?class=${classroom.id}&record=${attendanceDetail.id}`,
          name: 'attendance-detail',
          ready: () => page.getByRole('table', { name: '本次点名明细', exact: true }),
        },
        {
          path: `/random-roll-call?class=${classroom.id}`,
          name: 'random-roll-call',
          ready: () => page.getByRole('table', { name: '随机点名记录', exact: true }),
        },
        {
          path: '/accounts',
          name: 'accounts',
          ready: () => page.getByRole('table').getByText('@lin.teacher', { exact: true }),
        },
        {
          path: '/roles',
          name: 'roles',
          ready: () => page.getByRole('table').getByText('班主任', { exact: true }),
        },
        {
          path: '/resources',
          name: 'resources',
          ready: () => page.getByRole('table', { name: '资源管理', exact: true }),
        },
        {
          path: '/audit',
          name: 'audit',
          ready: () => page.getByRole('table', { name: '审计日志', exact: true }),
        },
      ];
      for (const route of routes) {
        await page.goto(route.path);
        await expect(route.ready()).toBeVisible();
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        if (route.name === 'accounts') {
          await expect(page.getByRole('table')).toContainText('2026:10:01 08:00:00');
        }
        if (route.name === 'attendance') {
          await expect(page.getByRole('table')).toContainText('2026:10:13 08:30:00');
        }
        await expectPageFits(page);
        const widths = await page.locator('.ant-table-content').evaluateAll((contents) =>
          contents.map((content) => ({
            table: content.querySelector('table')?.getAttribute('aria-label'),
            content: content.clientWidth,
            actual: content.querySelector('table')!.getBoundingClientRect().width,
            scroll: content.scrollWidth,
          })),
        );
        expect
          .soft(
            widths.every(
              ({ content, actual, scroll }) => scroll <= Math.max(content, Math.round(actual)) + 1,
            ),
            `${route.name}: ${JSON.stringify(widths)}`,
          )
          .toBe(true);
        if (viewport.width < 720 && ['accounts', 'classes'].includes(route.name)) {
          expect(widths.some(({ content, actual }) => actual > content + 32)).toBe(true);
        }
        await page.screenshot({ path: testInfo.outputPath(`${route.name}.png`) });
        const paginations = page.locator('.table-pagination');
        for (let index = 0; index < (await paginations.count()); index++) {
          const pagination = paginations.nth(index);
          await pagination.scrollIntoViewIfNeeded();
          await expect(pagination).toBeInViewport({ ratio: 0.99 });
          await expect(pagination.locator('.table-pagination-summary')).not.toBeEmpty();
          await expect(pagination).toContainText(/第\s+\d+\s*\/\s*\d+\s*页/);
          await expect(
            pagination.getByRole('button', { name: '上一页', exact: true }),
          ).toBeVisible();
          await expect(
            pagination.getByRole('button', { name: '下一页', exact: true }),
          ).toBeVisible();
          await page.screenshot({
            path: testInfo.outputPath(`${route.name}-pagination-${index}.png`),
            animations: 'disabled',
          });
        }
      }

      if (viewport.width < 768) {
        await page.getByRole('button', { name: '打开导航菜单' }).click();
        const drawer = page.getByRole('dialog', { name: '导航菜单' });
        await expect(drawer).toBeVisible();
        await expect(drawer.getByRole('link', { name: '班级管理', exact: true })).toBeInViewport();
        await page.screenshot({ path: testInfo.outputPath('navigation-drawer.png') });
        await page.keyboard.press('Escape');
        await expect(drawer).not.toBeVisible();
        await page.getByRole('button', { name: '打开导航菜单' }).click();
        await drawer.getByRole('link', { name: '班级管理', exact: true }).click();
        await expect(drawer).not.toBeVisible();
      } else {
        await page
          .getByRole('navigation', { name: '主导航' })
          .getByRole('link', { name: '班级管理', exact: true })
          .click();
      }
      await expect(page).toHaveURL('/classes');
      await page.getByRole('button', { name: '创建班级', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '创建班级', exact: true });
      await expect(dialog.getByLabel('班级名称')).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('class-modal.png') });
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await expect(dialog).not.toBeVisible();
      await expectPageFits(page);
      expect(errors).toEqual([]);
      expect(unexpected).toEqual([]);
    });
  });
}

for (const width of [1440, 390]) {
  test.describe(`${width}px DataTable`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('带前缀的搜索框输入与清空保持工具栏和内容位置，清空只修改草稿', async ({
      page,
      context,
    }, testInfo) => {
      const unexpected = await mockApi(context);
      const queries: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (request.method() === 'GET' && url.pathname.startsWith('/api/')) {
          queries.push(`${url.pathname}${url.search}`);
        }
      });
      const consumers = [
        {
          name: 'attendance',
          path: `/attendance?class=${classroom.id}`,
          search: '搜索班级名称',
          ready: '.ant-table tbody tr[data-row-key]',
          following: '.ant-table thead',
        },
        {
          name: 'accounts',
          path: '/accounts',
          search: '搜索姓名或登录名',
          ready: '.ant-table tbody tr[data-row-key]',
          following: '.ant-table thead',
        },
        {
          name: 'class-picker',
          path: `/classes?class=${classroom.id}`,
          search: '搜索班级',
          ready: '.ant-table tbody tr[data-row-key]',
          following: '.class-picker-list, .ant-table thead',
        },
        {
          name: 'roles',
          path: '/roles',
          search: '搜索角色',
          ready: '.ant-table tbody tr[data-row-key]',
          following: '.ant-table thead',
        },
      ];
      const measurements: Record<string, unknown> = {};
      for (const consumer of consumers) {
        await page.goto(consumer.path);
        await expect(page.locator(consumer.ready).first()).toBeVisible();
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        const search = page.getByRole('searchbox', { name: consumer.search, exact: true });
        const clear = page.getByRole('button', { name: `清空${consumer.search}`, exact: true });
        await search.scrollIntoViewIfNeeded();
        const measure = () =>
          search.evaluate((input, following) => {
            const main = document.querySelector('main')!;
            const contentTop = main.getBoundingClientRect().top - main.scrollTop;
            const box = (element: Element) => {
              const rect = element.getBoundingClientRect();
              return {
                y: Math.round(rect.top - contentTop),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
              };
            };
            return {
              search: box(input.closest('.list-search')!),
              toolbar: box(input.closest('.list-toolbar')!),
              following: [...document.querySelectorAll(following)].map(box),
            };
          }, consumer.following);
        const before = await measure();
        const requestsBefore = [...queries];
        const stages: Record<string, typeof before> = { empty: before };
        const record = async (stage: string) => {
          stages[stage] = await measure();
          expect.soft(stages[stage], `${consumer.name}: ${stage}`).toEqual(before);
          expect
            .soft(queries, `${consumer.name}: ${stage} must only change the draft`)
            .toEqual(requestsBefore);
        };
        await page.screenshot({ path: testInfo.outputPath(`${consumer.name}-empty.png`) });
        await search.fill('123');
        await expect(search).toHaveValue('123');
        await expect(clear).toBeVisible();
        await record('short');
        await page.screenshot({ path: testInfo.outputPath(`${consumer.name}-filled.png`) });
        await search.fill('查找班级和账户名称'.repeat(20));
        await record('long');
        await clear.click();
        await expect(search).toHaveValue('');
        await expect(search).toBeFocused();
        await record('button-clear');
        await search.fill('键盘删除');
        await search.press('ControlOrMeta+A');
        await search.press('Backspace');
        await expect(search).toHaveValue('');
        await record('keyboard-delete');
        await search.fill('键盘清空');
        await search.press('Tab');
        await expect(clear).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(search).toHaveValue('');
        await expect(search).toBeFocused();
        await record('keyboard-clear');
        measurements[consumer.name] = stages;
        await writeFile(
          testInfo.outputPath('search-input-geometry.json'),
          JSON.stringify(measurements, null, 2),
        );
      }
      expect(unexpected).toEqual([]);
    });

    test('浮层拖拽列顺序、按钮固定、表头调整宽度与显隐可恢复', async ({
      page,
      context,
    }, testInfo) => {
      const unexpected = await mockApi(context);
      await page.goto('/accounts');
      const table = page.getByRole('table', { name: '教师账户列表' });
      const trigger = page.getByRole('button', { name: '列设置', exact: true });
      const dialog = page.getByRole('dialog', { name: '列设置' });
      await expect(table).toContainText('@lin.teacher');
      await expect(page.locator('.table-pagination')).toContainText('共 2 个账户');
      await expect(page.locator('.data-table-toolbar .list-summary')).toHaveCount(0);
      await expect(page.getByRole('button', { name: '上一页', exact: true })).toBeDisabled();
      await expect(page.getByRole('button', { name: '下一页', exact: true })).toBeDisabled();
      expect(
        await page.locator('.data-table').evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            border: style.borderWidth,
            minWidth: style.minWidth,
            minHeight: style.minHeight,
          };
        }),
      ).toEqual({ border: '0px', minWidth: '0px', minHeight: '0px' });
      await trigger.click();
      await expect(dialog).toHaveAttribute('aria-modal', 'false');
      await expect(page.locator('.column-settings-popover')).toHaveCSS('filter', 'none');
      await expect(page.locator('.column-settings-popover .ant-popover-container')).not.toHaveCSS(
        'backdrop-filter',
        'none',
      );
      await expect(page.locator('.surface.management-surface')).not.toHaveCSS(
        'backdrop-filter',
        'none',
      );
      await expect(page.locator('.ant-modal-mask')).toHaveCount(0);
      await expect(dialog.getByRole('combobox')).toHaveCount(0);
      await expect(dialog.getByRole('spinbutton')).toHaveCount(0);
      await dragColumn(page, dialog, 'createdAt', 'status');
      await expectColumnOrder(dialog, ['teacher', 'roles', 'createdAt', 'status', 'actions']);
      await dialog.getByRole('checkbox', { name: '角色', exact: true }).uncheck();
      const pinTeacher = dialog.getByRole('button', { name: '将教师固定到左侧', exact: true });
      await pinTeacher.click();
      await expect(pinTeacher).toHaveAttribute('aria-pressed', 'true');
      await pinTeacher.click();
      await expect(pinTeacher).toHaveAttribute('aria-pressed', 'false');
      await expectColumnOrder(dialog, ['roles', 'createdAt', 'status', 'actions', 'teacher']);
      await expectTableOrder(table, ['createdAt', 'status', 'actions', 'teacher']);
      await pinTeacher.click();
      await dialog.getByRole('button', { name: '将操作固定到右侧', exact: true }).click();
      const bounds = await dialog.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('columns.png'), fullPage: true });
      await page.locator('.topbar-current').click();
      await expect(dialog).not.toBeVisible();
      await expect(trigger).toBeFocused();
      await expect(table.locator('thead th[data-column-key="roles"]')).toHaveCount(0);
      await resizeColumn(page, table, 'teacher', 64);
      await resizeColumn(page, table, 'teacher', 240);
      const teacherHeader = table.locator('thead th[data-column-key="teacher"]');
      await expect(teacherHeader).not.toHaveAttribute('aria-sort');
      const key = `halfacre:data-table:v1:accounts:${user.id}`;
      const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key);
      expect(saved.columns.map((column: { key: string }) => column.key)).toEqual([
        'teacher',
        'roles',
        'createdAt',
        'status',
        'actions',
      ]);
      expect(saved.columns[0]).toMatchObject({ fixed: 'left', width: 240 });
      expect(saved.columns[4]).toMatchObject({ fixed: 'right' });
      await page.reload();
      await expect(table).toContainText('@lin.teacher');
      await expect(table.locator('thead th[data-column-key="roles"]')).toHaveCount(0);
      await expect(teacherHeader).toContainText('教师');
      await expect(table.locator('thead th[data-column-key="actions"]')).toContainText('操作');
      await expect
        .poll(() => teacherHeader.evaluate((element) => element.getBoundingClientRect().width))
        .toBeCloseTo(240, 0);
      if (width > 720) await expect(teacherHeader).toHaveCSS('position', 'sticky');
      else {
        await expect(teacherHeader).not.toHaveCSS('position', 'sticky');
        await table.locator('..').evaluate((element) => {
          element.scrollLeft = 240;
        });
        const middle = await table.locator('thead th[data-column-key="createdAt"]').boundingBox();
        expect(middle!.x).toBeGreaterThanOrEqual(0);
        expect(middle!.x).toBeLessThan(width);
      }
      await expectPageFits(page);
      await page.screenshot({ path: testInfo.outputPath('table.png'), fullPage: true });
      await page.evaluate(() => localStorage.setItem('unrelated-setting', 'keep'));
      await trigger.click();
      await dialog.getByRole('button', { name: '恢复默认', exact: true }).click();
      expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBeNull();
      expect(await page.evaluate(() => localStorage.getItem('unrelated-setting'))).toBe('keep');
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expect(trigger).toBeFocused();
      await expect(table.locator('thead th[data-column-key="roles"]')).toBeVisible();
      expect(unexpected).toEqual([]);
    });

    test('列设置与表格共享固定分组顺序，拖拽与键盘不能跨组', async ({
      page,
      context,
    }, testInfo) => {
      await mockApi(context);
      await page.goto('/accounts');
      const table = page.getByRole('table', { name: '教师账户列表' });
      const trigger = page.getByRole('button', { name: '列设置', exact: true });
      const dialog = page.getByRole('dialog', { name: '列设置' });
      await expect(table).toContainText('@lin.teacher');
      await trigger.click();
      const pin = (name: string, side: '左' | '右') =>
        dialog.getByRole('button', {
          name: `将${name}固定到${side}侧`,
          exact: true,
        });
      const matchingOrder = async (keys: string[]) => {
        await expectColumnOrder(dialog, keys);
        await expectTableOrder(table, keys);
      };
      await pin('状态', '左').click();
      await matchingOrder(['status', 'teacher', 'roles', 'createdAt', 'actions']);
      await pin('教师', '左').click();
      await matchingOrder(['status', 'teacher', 'roles', 'createdAt', 'actions']);
      await pin('角色', '右').click();
      await matchingOrder(['status', 'teacher', 'createdAt', 'actions', 'roles']);
      await pin('操作', '右').click();
      await matchingOrder(['status', 'teacher', 'createdAt', 'roles', 'actions']);
      await dialog.locator('.column-settings-header').hover();
      const groupStyles = await dialog.getByRole('listitem').evaluateAll((rows) =>
        rows.map((row) => ({
          group: row.getAttribute('data-column-group'),
          background: getComputedStyle(row).backgroundColor,
          borderTop: getComputedStyle(row).borderTopWidth,
        })),
      );
      expect(groupStyles.every((row) => row.borderTop === '0px')).toBe(true);
      expect(new Set(groupStyles.map((row) => row.background)).size).toBe(3);
      await dragColumn(page, dialog, 'teacher', 'status', {
        marker: { key: 'status', edge: 'before' },
        screenshot: testInfo.outputPath('column-insertion.png'),
      });
      await matchingOrder(['teacher', 'status', 'createdAt', 'roles', 'actions']);
      await dragColumn(page, dialog, 'actions', 'roles', {
        marker: { key: 'roles', edge: 'before' },
      });
      await matchingOrder(['teacher', 'status', 'createdAt', 'actions', 'roles']);
      await dragColumn(page, dialog, 'teacher', 'roles', {
        edge: 'after',
        marker: { key: 'status', edge: 'after' },
      });
      await matchingOrder(['status', 'teacher', 'createdAt', 'actions', 'roles']);
      await dragColumn(page, dialog, 'teacher', 'status');
      await matchingOrder(['teacher', 'status', 'createdAt', 'actions', 'roles']);
      await dragColumn(page, dialog, 'teacher', 'teacher', {
        via: [{ key: 'roles', edge: 'after' }],
        marker: null,
      });
      await matchingOrder(['teacher', 'status', 'createdAt', 'actions', 'roles']);
      for (const cancel of ['pointercancel', 'blur', 'Escape'] as const) {
        await dragColumn(page, dialog, 'teacher', 'status', {
          edge: 'after',
          marker: { key: 'status', edge: 'after' },
          cancel,
        });
        if (cancel === 'Escape') {
          await expect(dialog).not.toBeVisible();
          await expect(trigger).toBeFocused();
          await trigger.click();
        }
        await matchingOrder(['teacher', 'status', 'createdAt', 'actions', 'roles']);
      }
      await dragColumn(page, dialog, 'createdAt', 'teacher', { marker: null });
      await matchingOrder(['teacher', 'status', 'createdAt', 'actions', 'roles']);
      const teacherHandle = dialog.getByRole('button', { name: '拖动教师排序', exact: true });
      const rolesHandle = dialog.getByRole('button', { name: '拖动角色排序', exact: true });
      await rolesHandle.press('Home');
      await matchingOrder(['teacher', 'status', 'createdAt', 'roles', 'actions']);
      await rolesHandle.press('End');
      await matchingOrder(['teacher', 'status', 'createdAt', 'actions', 'roles']);
      await teacherHandle.press('End');
      await matchingOrder(['status', 'teacher', 'createdAt', 'actions', 'roles']);
      await teacherHandle.press('Home');
      await matchingOrder(['teacher', 'status', 'createdAt', 'actions', 'roles']);
      await pin('教师', '右').click();
      await matchingOrder(['status', 'createdAt', 'actions', 'roles', 'teacher']);
      await expect(pin('教师', '左')).toHaveAttribute('aria-pressed', 'false');
      await expect(pin('教师', '右')).toHaveAttribute('aria-pressed', 'true');
      await pin('教师', '右').click();
      await matchingOrder(['status', 'createdAt', 'teacher', 'actions', 'roles']);
      await teacherHandle.press('Home');
      await matchingOrder(['status', 'teacher', 'createdAt', 'actions', 'roles']);
      await teacherHandle.press('End');
      await matchingOrder(['status', 'createdAt', 'teacher', 'actions', 'roles']);
      await dragColumn(page, dialog, 'teacher', 'createdAt');
      await matchingOrder(['status', 'teacher', 'createdAt', 'actions', 'roles']);
      await dragColumn(page, dialog, 'teacher', 'status');
      await matchingOrder(['status', 'teacher', 'createdAt', 'actions', 'roles']);
      await dragColumn(page, dialog, 'status', 'roles');
      await matchingOrder(['status', 'teacher', 'createdAt', 'actions', 'roles']);
      await dialog.getByRole('checkbox', { name: '教师', exact: true }).uncheck();
      await teacherHandle.press('End');
      await expectColumnOrder(dialog, ['status', 'createdAt', 'teacher', 'actions', 'roles']);
      await expectTableOrder(table, ['status', 'createdAt', 'actions', 'roles']);
      await page.reload();
      await expect(table).toContainText('2026:10:01 08:00:00');
      await trigger.click();
      await expectColumnOrder(dialog, ['status', 'createdAt', 'teacher', 'actions', 'roles']);
      await expect(dialog.getByRole('checkbox', { name: '教师', exact: true })).not.toBeChecked();
      await expect(pin('状态', '左')).toHaveAttribute('aria-pressed', 'true');
      await expect(pin('操作', '右')).toHaveAttribute('aria-pressed', 'true');
      await expect(pin('角色', '右')).toHaveAttribute('aria-pressed', 'true');
      await expectTableOrder(table, ['status', 'createdAt', 'actions', 'roles']);
      await dialog.getByRole('checkbox', { name: '教师', exact: true }).check();
      await matchingOrder(['status', 'createdAt', 'teacher', 'actions', 'roles']);
      await page.screenshot({ path: testInfo.outputPath('column-groups.png'), fullPage: true });
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    });

    test('延迟刷新保留旧行且表头分页不跳动，快响应不闪加载块或空态', async ({
      page,
      context,
    }, testInfo) => {
      await mockApi(context);
      let slow = false;
      let releaseRefresh = () => {};
      let pending = new Promise<void>((resolve) => {
        releaseRefresh = resolve;
      });
      let response = accounts;
      await context.route(
        (url) => url.pathname === '/api/accounts/page',
        async (route) => {
          if (slow) await pending;
          await route.fulfill({
            json: accountsPageFixture(response, new URL(route.request().url())),
          });
        },
      );
      await page.goto('/accounts');
      const section = page.locator('.data-table');
      const table = page.getByRole('table', { name: '教师账户列表' });
      await expect(table).toContainText('@lin.teacher');
      const query = page.getByRole('button', { name: '查询账户', exact: true });
      await query.scrollIntoViewIfNeeded();
      const geometry = () =>
        section.evaluate((element) =>
          ['thead', 'tbody tr[data-row-key]', '.table-pagination'].map((selector) => {
            const rect = element.querySelector(selector)?.getBoundingClientRect();
            if (!rect) return { selector, missing: true };
            return {
              selector,
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            };
          }),
        );
      const before = await geometry();
      slow = true;
      await query.click();
      await expect(section).toHaveAttribute('aria-busy', 'true');
      await expect(table.locator('tbody tr[data-row-key]')).toHaveCount(2);
      await expect(table).toContainText('@lin.teacher');
      await expect(table.locator('.ant-empty')).toHaveCount(0);
      await expect(
        section.locator('.ant-spin-spinning .data-table-loading-indicator'),
      ).toBeVisible();
      await expect(section.locator('.ant-spin-container')).toHaveCSS('opacity', '1');
      const during = await geometry();
      await testInfo.attach('refresh-geometry.json', {
        body: JSON.stringify({ before, during }, null, 2),
        contentType: 'application/json',
      });
      expect.soft(during).toEqual(before);
      await page.screenshot({
        path: testInfo.outputPath('refresh-pending.png'),
        animations: 'disabled',
      });
      slow = false;
      releaseRefresh();
      await expect(section).toHaveAttribute('aria-busy', 'false');
      expect(await geometry()).toEqual(before);
      await section.evaluate((element) => {
        const state = { loading: 0, empty: 0 };
        const observer = new MutationObserver((records) => {
          for (const record of records)
            for (const node of record.addedNodes) {
              if (!(node instanceof Element)) continue;
              if (
                node.matches('.table-loading') ||
                node.querySelector('.table-loading') ||
                (record.target instanceof Element &&
                  record.target.closest('.table-scroll') &&
                  (node.matches('.ant-spin-spinning') || node.querySelector('.ant-spin-spinning')))
              )
                state.loading += 1;
              if (node.matches('.ant-empty') || node.querySelector('.ant-empty')) state.empty += 1;
            }
        });
        observer.observe(element, { childList: true, subtree: true });
        Object.assign(window, { tableRefreshObservation: { state, observer } });
      });
      await query.click();
      await expect(section).toHaveAttribute('aria-busy', 'false');
      await expect(table.locator('tbody tr[data-row-key]')).toHaveCount(2);
      const flashes = await page.evaluate(() => {
        const observation = (
          window as unknown as {
            tableRefreshObservation: {
              state: { loading: number; empty: number };
              observer: MutationObserver;
            };
          }
        ).tableRefreshObservation;
        observation.observer.disconnect();
        return observation.state;
      });
      expect(flashes).toEqual({ loading: 0, empty: 0 });
      expect(await geometry()).toEqual(before);
      response = [];
      await query.click();
      await expect(table.locator('.ant-empty')).toBeVisible();
      const emptyBefore = await geometry();
      pending = new Promise<void>((resolve) => {
        releaseRefresh = resolve;
      });
      slow = true;
      await query.click();
      await expect(section).toHaveAttribute('aria-busy', 'true');
      await expect(
        section.locator('.ant-spin-spinning .data-table-loading-indicator'),
      ).toBeVisible();
      await expect(table.locator('.ant-empty')).toBeVisible();
      expect(await geometry()).toEqual(emptyBefore);
      slow = false;
      releaseRefresh();
      await expect(section).toHaveAttribute('aria-busy', 'false');
      await expect(table.locator('.ant-empty')).toBeVisible();
      expect(await geometry()).toEqual(emptyBefore);
    });

    for (const parent of [
      {
        name: '班级同条件查询',
        path: `/classes?class=${classroom.id}`,
        api: '/api/classes',
        button: '查询班级',
        table: `${classroom.name}学生列表`,
      },
      {
        name: '随机点名班级刷新',
        path: `/random-roll-call?class=${classroom.id}`,
        api: '/api/random-roll-call/classes',
        button: '刷新随机点名班级',
        table: '随机点名记录',
      },
    ]) {
      test(`父级${parent.name}保持表格位置和已加载行`, async ({ page, context }) => {
        await mockApi(context);
        await page.addInitScript(
          ({ key, student }) =>
            localStorage.setItem(
              key,
              JSON.stringify({
                version: 2,
                mode: 'unique',
                theme: 'default',
                history: [
                  {
                    id: student.id,
                    name: student.name,
                    studentNumber: student.studentNumber,
                    drawId: 'parent-refresh-draw',
                    drawnAt: '2026-10-15T00:00:00.000Z',
                  },
                ],
              }),
            ),
          { key: `halfacre:random-roll-call:v2:${user.id}:${classroom.id}`, student: students[0]! },
        );
        let slow = false;
        let release = () => {};
        let requested = () => {};
        const received = new Promise<void>((resolve) => {
          requested = resolve;
        });
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        await context.route(
          (url) => url.pathname === parent.api,
          async (route) => {
            if (slow) {
              requested();
              await pending;
            }
            await route.fulfill({ json: [classroom] });
          },
        );
        await page.goto(parent.path);
        const table = page.getByRole('table', { name: parent.table, exact: true });
        await expect(table).toContainText(students[0]!.name);
        const button = page.getByRole('button', { name: parent.button, exact: true });
        await button.scrollIntoViewIfNeeded();
        const firstRow = await table.locator('tbody tr[data-row-key]').first().elementHandle();
        const layout = () =>
          table.evaluate((element) => {
            const main = element.closest('main')!;
            const section = element.closest('.data-table')!;
            const top = main.getBoundingClientRect().top;
            return ['thead', 'tbody tr[data-row-key]', '.table-pagination'].map((selector) => {
              const rect = section.querySelector(selector)!.getBoundingClientRect();
              return {
                selector,
                y: Math.round(rect.top - top + main.scrollTop),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
              };
            });
          });
        const before = await layout();
        slow = true;
        await button.click();
        await received;
        await expect(table).toContainText(students[0]!.name);
        expect(await firstRow!.evaluate((element) => element.isConnected)).toBe(true);
        expect(await layout()).toEqual(before);
        slow = false;
        release();
        await expect(button).toBeEnabled();
        await expect(table).toContainText(students[0]!.name);
        expect(await firstRow!.evaluate((element) => element.isConnected)).toBe(true);
        expect(await layout()).toEqual(before);
      });
    }

    test('弹窗与语言选择器共享玻璃表面及可见状态', async ({ page, context }, testInfo) => {
      await mockApi(context);
      await page.goto('/accounts');
      const language = page.locator('.topbar .language-selector');
      const surface = (locator: Locator) =>
        locator.evaluate((element) => {
          const style = getComputedStyle(element);
          const colorToken = (name: string) => {
            const probe = document.createElement('span');
            probe.style.color = style.getPropertyValue(name).trim();
            return probe.style.color;
          };
          return {
            background: style.backgroundColor,
            border: style.borderColor,
            shadow: style.boxShadow,
            blur: style.backdropFilter,
            tokens: {
              control: colorToken('--glass-control'),
              controlHover: colorToken('--glass-control-hover'),
              border: colorToken('--glass-border'),
              focus: colorToken('--focus'),
              elevated: colorToken('--glass-elevated'),
              mask: colorToken('--glass-mask'),
              selected: colorToken('--glass-selected'),
            },
          };
        });
      const normal = await surface(language);
      await expect(language).toHaveCSS('background-color', normal.tokens.control);
      await expect(language).toHaveCSS('border-color', normal.tokens.border);
      await language.getByRole('combobox').focus();
      await expect(language).toHaveCSS('background-color', normal.tokens.controlHover);
      await expect(language).toHaveCSS('border-color', normal.tokens.border);
      await expect(language).toHaveCSS('outline-color', normal.tokens.focus);
      await expect(language).toHaveCSS('outline-width', '2px');
      await expect(language).toHaveCSS('box-shadow', 'none');
      const focused = await surface(language);
      await language.getByRole('combobox').click();
      const languagePopup = page.locator('.ant-select-dropdown:visible');
      await expect(language.locator('.ant-select-content-has-value')).toHaveCSS('opacity', '1');
      const selected = languagePopup.locator('.ant-select-item-option-selected');
      await selected.hover();
      const dropdown = await surface(languagePopup);
      await expect(selected).toHaveCSS('background-color', normal.tokens.selected);
      await expect(languagePopup).toHaveCSS('background-color', normal.tokens.elevated);
      await expect(languagePopup).not.toHaveCSS('backdrop-filter', 'none');
      const selectedActive = await surface(selected);
      await page.screenshot({
        path: testInfo.outputPath('language-select.png'),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: '创建账户', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '创建教师账户', exact: true });
      await expect(dialog).toBeVisible();
      const modal = await surface(page.locator('.ant-modal-container'));
      const mask = await surface(page.locator('.ant-modal-mask'));
      await expect(page.locator('.ant-modal-container')).toHaveCSS(
        'background-color',
        normal.tokens.elevated,
      );
      await expect(page.locator('.ant-modal-container')).not.toHaveCSS('backdrop-filter', 'none');
      await expect(page.locator('.ant-modal-mask')).toHaveCSS('background-color', mask.tokens.mask);
      await expect(page.locator('.ant-modal-header')).toHaveCSS(
        'background-color',
        'rgba(0, 0, 0, 0)',
      );
      await expect(page.locator('.ant-modal-body')).toHaveCSS(
        'background-color',
        'rgba(0, 0, 0, 0)',
      );
      await writeFile(
        testInfo.outputPath('glass-surfaces.json'),
        JSON.stringify({ normal, focused, dropdown, selectedActive, modal, mask }, null, 2),
      );
      await testInfo.attach('glass-surfaces.json', {
        path: testInfo.outputPath('glass-surfaces.json'),
        contentType: 'application/json',
      });
      await page.screenshot({
        path: testInfo.outputPath('glass-modal.png'),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expectPageFits(page);
    });

    test('表内加载、错误重试和空结果保持可用', async ({ page, context }, testInfo) => {
      await mockApi(context);
      let releaseFirstRequest = () => {};
      const pending = new Promise<void>((resolve) => {
        releaseFirstRequest = resolve;
      });
      let fail = true;
      await context.route(
        (url) => url.pathname === '/api/accounts/page',
        async (route) => {
          await pending;
          if (fail) {
            await route.fulfill({
              status: 503,
              json: { code: 'INTERNAL_ERROR', traceId: 'table-feedback' },
            });
          } else
            await route.fulfill({ json: accountsPageFixture([], new URL(route.request().url())) });
        },
      );
      await page.goto('/accounts');
      const table = page.getByRole('table', { name: '教师账户列表' });
      await expect(
        page.locator('.data-table .ant-spin-spinning .data-table-loading-indicator'),
      ).toBeVisible();
      await expect(table.locator('.ant-empty')).not.toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('table-loading.png'), fullPage: true });
      releaseFirstRequest();
      const alert = page.locator('.data-table').getByRole('alert');
      await expect(alert).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('table-error.png'), fullPage: true });
      fail = false;
      await alert.getByRole('button', { name: '重试', exact: true }).click();
      await expect(alert).not.toBeVisible();
      await expect(table).toContainText('暂无账户');
      await expect(page.locator('.table-pagination')).toContainText('共 0 个账户');
      await expect(page.getByRole('button', { name: '上一页', exact: true })).toBeDisabled();
      await expect(page.getByRole('button', { name: '下一页', exact: true })).toBeDisabled();
      await page.screenshot({ path: testInfo.outputPath('table-empty.png'), fullPage: true });
      await expectPageFits(page);
    });

    test('独立排序与外部筛选后使用公共分页，表头无排序筛选入口', async ({
      page,
      context,
    }, testInfo) => {
      await mockApi(context);
      const data: Account[] = Array.from({ length: 25 }, (_, index) => ({
        ...accounts[0]!,
        id: String(930000000000000000n + BigInt(index)),
        displayName: `教师${String(index + 1).padStart(2, '0')}`,
        username: `teacher${index + 1}`,
        status: index % 2 === 0 ? 'active' : 'disabled',
      }));
      const requests = await mockAccountsPage(context, data);
      await page.addInitScript(
        (key) => localStorage.setItem(key, '{broken'),
        `halfacre:data-table:v1:accounts:${user.id}`,
      );
      await page.goto('/accounts');
      const table = page.getByRole('table', { name: '教师账户列表' });
      const rows = table.locator('tbody tr[data-row-key]');
      await expect(rows).toHaveCount(10);
      await expectAccountQuery(requests, { page: '1', pageSize: '10', sort: null });
      await expect(page.locator('.table-pagination')).toContainText('共 25 个账户');
      await expect(
        table.locator('.ant-table-column-sorter, .ant-table-filter-trigger'),
      ).toHaveCount(0);
      await page.getByRole('button', { name: '下一页', exact: true }).click();
      await expect(rows.first()).toContainText('教师11');
      await expectAccountQuery(requests, { page: '2', pageSize: '10', sort: null });
      await table.locator('thead th[data-column-key="teacher"]').click();
      await expect(rows.first()).toContainText('教师11');
      const trigger = page.getByRole('button', { name: '排序', exact: true });
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: '设置排序条件' });
      await addSort(dialog, '教师');
      await dialog.getByRole('button', { name: '降序：教师', exact: true }).click();
      await expectAccountQuery(requests, { page: '1', sort: 'teacher:desc' });
      await expect(rows.first()).toContainText('教师25');
      await expect(page.locator('.table-pagination')).toContainText('第 1 / 3 页');
      await page.screenshot({ path: testInfo.outputPath('sort-pagination.png'), fullPage: true });
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await page.getByRole('combobox', { name: '账户状态', exact: true }).click();
      await page.getByRole('option', { name: '正常', exact: true }).click();
      await page.getByRole('button', { name: '查询账户', exact: true }).click();
      await expectAccountQuery(requests, { page: '1', sort: 'teacher:desc', status: 'active' });
      await expect(page.locator('.table-pagination')).toContainText('共 13 个账户');
      await page.getByRole('button', { name: '下一页', exact: true }).click();
      await expect(rows).toHaveCount(3);
      await expect(rows.first()).toContainText('教师05');
      await expectAccountQuery(requests, { page: '2', sort: 'teacher:desc', status: 'active' });
      expect(
        requests.filter(
          (url) =>
            url.searchParams.get('page') === '2' && url.searchParams.get('status') === 'active',
        ),
      ).toHaveLength(1);
      await page.getByRole('button', { name: '重置搜索条件', exact: true }).click();
      await expect(page.locator('.table-pagination')).toContainText('共 25 个账户');
      await expect(rows.first()).toContainText('教师25');
      await expectAccountQuery(requests, { page: '1', sort: 'teacher:desc', status: null });
    });

    test('连续调整列宽只改变目标列，固定隐藏和刷新后其他列宽保持', async ({ page, context }) => {
      await mockApi(context);
      await page.goto('/accounts');
      const table = page.getByRole('table', { name: '教师账户列表' });
      await expect(table).toContainText('@lin.teacher');
      let widths = await columnWidths(table);
      let target = Math.round(widths.teacher! + 32);
      await resizeColumn(page, table, 'teacher', target);
      await expectWidths(table, { ...widths, teacher: target });
      expect(
        await table.locator('..').evaluate((element) => element.scrollWidth > element.clientWidth),
      ).toBe(true);
      widths = await columnWidths(table);
      target = Math.max(64, Math.round(widths.actions! - 32));
      await resizeColumn(page, table, 'actions', target);
      await expectWidths(table, { ...widths, actions: target });
      const trigger = page.getByRole('button', { name: '列设置', exact: true });
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: '列设置' });
      await dialog.getByRole('button', { name: '将教师固定到左侧', exact: true }).click();
      await dialog.getByRole('button', { name: '将操作固定到右侧', exact: true }).click();
      await dialog.getByRole('checkbox', { name: '角色', exact: true }).uncheck();
      await page.keyboard.press('Escape');
      widths = await columnWidths(table);
      target = Math.round(widths.status! + 24);
      await resizeColumn(page, table, 'status', target);
      await expectWidths(table, { ...widths, status: target });
      widths = await columnWidths(table);
      target = Math.max(64, Math.round(widths.teacher! - 24));
      await resizeColumn(page, table, 'teacher', target);
      await expectWidths(table, { ...widths, teacher: target });
      const savedWidths = await columnWidths(table);
      await page.reload();
      await expect(table).toContainText('@lin.teacher');
      await expectWidths(table, savedWidths);
      await trigger.click();
      await dialog.getByRole('checkbox', { name: '角色', exact: true }).check();
      await page.keyboard.press('Escape');
      await expectWidths(table, savedWidths);
    });

    test('多条件排序支持优先级、方向、字段修改和删除，禁止重复字段', async ({
      page,
      context,
    }, testInfo) => {
      await mockApi(context);
      const data: Account[] = [
        { displayName: 'B', createdAt: '2026-10-01T00:00:00.000Z' },
        { displayName: 'A', createdAt: '2026-10-02T00:00:00.000Z' },
        { displayName: 'B', createdAt: '2026-10-03T00:00:00.000Z' },
        { displayName: 'A', createdAt: '2026-10-01T00:00:00.000Z' },
      ].map((value, index) => ({
        ...accounts[0]!,
        ...value,
        id: String(960000000000000000n + BigInt(index)),
        username: `sort${index}`,
      }));
      const requests = await mockAccountsPage(context, data);
      await page.goto('/accounts');
      const table = page.getByRole('table', { name: '教师账户列表' });
      const rowOrder = async (order: number[]) => {
        await expect(table.locator('tbody tr[data-row-key]')).toHaveCount(4);
        await expect
          .poll(() =>
            table
              .locator('tbody tr[data-row-key]')
              .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key'))),
          )
          .toEqual(order.map((index) => data[index]!.id));
      };
      await rowOrder([0, 3, 1, 2]);
      await page.getByRole('button', { name: '排序', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '设置排序条件' });
      await addSort(dialog, '教师');
      await expectAccountQuery(requests, { page: '1', sort: 'teacher:asc' });
      await rowOrder([1, 3, 0, 2]);
      await addSort(dialog, '创建时间');
      await expectAccountQuery(requests, { page: '1', sort: 'teacher:asc,createdAt:asc' });
      await rowOrder([3, 1, 0, 2]);
      await addSort(dialog, '角色');
      await addSort(dialog, '状态');
      await expect(dialog.getByRole('button', { name: '添加条件', exact: true })).toBeDisabled();
      await dialog.getByRole('button', { name: '删除排序：角色', exact: true }).click();
      await dialog.getByRole('button', { name: '删除排序：状态', exact: true }).click();
      await dialog.getByRole('combobox', { name: '排序字段：创建时间', exact: true }).click();
      await expect(dialog.getByRole('option', { name: '教师', exact: true })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: '降序：创建时间', exact: true }).click();
      await expectAccountQuery(requests, { page: '1', sort: 'teacher:asc,createdAt:desc' });
      await rowOrder([1, 3, 2, 0]);
      await dragSort(page, dialog, 'createdAt', 'teacher', {
        marker: { key: 'teacher', edge: 'before' },
        screenshot: testInfo.outputPath('sort-insertion.png'),
      });
      await expectAccountQuery(requests, { page: '1', sort: 'createdAt:desc,teacher:asc' });
      await rowOrder([2, 1, 3, 0]);
      await dragSort(page, dialog, 'createdAt', 'teacher', {
        edge: 'after',
        marker: { key: 'teacher', edge: 'after' },
      });
      await rowOrder([1, 3, 2, 0]);
      await dragSort(page, dialog, 'createdAt', 'teacher');
      await rowOrder([2, 1, 3, 0]);
      await dragSort(page, dialog, 'createdAt', 'createdAt', {
        via: [{ key: 'teacher', edge: 'after' }],
        marker: null,
      });
      await rowOrder([2, 1, 3, 0]);
      for (const cancel of ['pointercancel', 'blur', 'Escape'] as const) {
        await dragSort(page, dialog, 'createdAt', 'teacher', {
          edge: 'after',
          marker: { key: 'teacher', edge: 'after' },
          cancel,
        });
        if (cancel === 'Escape') {
          await expect(dialog).not.toBeVisible();
          await expect(page.getByRole('button', { name: '排序', exact: true })).toBeFocused();
          await page.getByRole('button', { name: '排序', exact: true }).click();
        }
        await rowOrder([2, 1, 3, 0]);
      }
      await dialog.getByRole('button', { name: '升序：创建时间', exact: true }).click();
      await rowOrder([3, 0, 1, 2]);
      const handle = dialog.getByRole('button', { name: '调整创建时间排序优先级', exact: true });
      await handle.press('End');
      await expectAccountQuery(requests, { page: '1', sort: 'teacher:asc,createdAt:asc' });
      await rowOrder([3, 1, 0, 2]);
      await handle.press('Home');
      await expectAccountQuery(requests, { page: '1', sort: 'createdAt:asc,teacher:asc' });
      await rowOrder([3, 0, 1, 2]);
      await expect(handle).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('multi-sort.png'), fullPage: true });
      await dialog.getByRole('button', { name: '删除排序：教师', exact: true }).click();
      await dialog.getByRole('combobox', { name: '排序字段：创建时间', exact: true }).click();
      await dialog.getByRole('option', { name: '教师', exact: true }).click();
      await rowOrder([1, 3, 0, 2]);
      await addSort(dialog, '创建时间');
      await rowOrder([3, 1, 0, 2]);
      await dialog.getByRole('button', { name: '删除排序：创建时间', exact: true }).click();
      await dialog.getByRole('button', { name: '删除排序：教师', exact: true }).click();
      await expectAccountQuery(requests, { page: '1', sort: null });
      await rowOrder([0, 3, 1, 2]);
      await expect(dialog.getByRole('listitem')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: '排序', exact: true })).toBeFocused();
    });
  });
}

test('DataTable 服务端分页直接显示下一页，不对当前页二次切片', async ({ page, context }) => {
  await mockApi(context);
  const requestedPages: number[] = [];
  await context.route('**/api/audit/events?**', (route) => {
    const current = Number(new URL(route.request().url()).searchParams.get('page'));
    requestedPages.push(current);
    const count = current === 1 ? 20 : 3;
    return route.fulfill({
      json: {
        items: Array.from({ length: count }, (_, index) => ({
          id: String(940000000000000000n + BigInt(current * 20 + index)),
          actorId: user.id,
          actorName: `第${current}页操作者${index + 1}`,
          action: 'account.updated',
          targetType: 'account',
          targetId: user.id,
          occurredAt: '2026-10-01T00:00:00.000Z',
          traceId: 'table-pagination',
          changes: {},
        })),
        total: 23,
        page: current,
        pageSize: 20,
      },
    });
  });
  await page.goto('/audit');
  const table = page.getByRole('table', { name: '审计日志' });
  await expect(table.locator('tbody tr[data-row-key]')).toHaveCount(20);
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(table.locator('tbody tr[data-row-key]')).toHaveCount(3);
  await expect(table).toContainText('第2页操作者1');
  await expect(page.locator('.table-pagination')).toContainText('第 2 / 2 页');
  expect(requestedPages.filter((value, index) => value !== requestedPages[index - 1])).toEqual([
    1, 2,
  ]);
  expect(requestedPages.filter((value) => value === 2)).toHaveLength(1);
});

test('DataTable 直接显示服务器返回的行顺序，不在当前页二次排序', async ({ page, context }) => {
  await mockApi(context);
  const data = ['B', 'A', 'C'].map((displayName, index) => ({
    ...accounts[0]!,
    id: String(980000000000000000n + BigInt(index)),
    displayName,
  }));
  const requests: URL[] = [];
  const serverOrder = [data[2]!, data[0]!, data[1]!];
  await context.route(
    (url) => url.pathname === '/api/accounts/page',
    (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      // Deliberately distinctive: the browser must trust the server's payload order.
      return route.fulfill({
        json: {
          items: url.searchParams.has('sort') ? serverOrder : data,
          total: 3,
          page: 1,
          pageSize: 10,
        },
      });
    },
  );
  await page.goto('/accounts');
  await expect(page.getByRole('table').locator('tbody tr[data-row-key]')).toHaveCount(3);
  await page.getByRole('button', { name: '排序', exact: true }).click();
  await addSort(page.getByRole('dialog', { name: '设置排序条件' }), '教师');
  await expectAccountQuery(requests, { page: '1', sort: 'teacher:asc' });
  await expect
    .poll(() =>
      page
        .getByRole('table')
        .locator('tbody tr[data-row-key]')
        .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key'))),
    )
    .toEqual(serverOrder.map((row) => row.id));
});

test('DataTable 迟到的旧排序响应不能覆盖新排序结果', async ({ page, context }) => {
  await mockApi(context);
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    // Simulate a transport which cannot cancel, so generation protection is exercised too.
    window.fetch = (input, init) =>
      original(
        input,
        String(input).includes('/api/accounts/page') ? { ...init, signal: undefined } : init,
      );
  });
  const data = ['A', 'B', 'C'].map((displayName, index) => ({
    ...accounts[0]!,
    id: String(981000000000000000n + BigInt(index)),
    displayName,
  }));
  const requests: URL[] = [];
  let received = () => {};
  let release = () => {};
  const firstReceived = new Promise<void>((resolve) => {
    received = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route(
    (url) => url.pathname === '/api/accounts/page',
    async (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      if (url.searchParams.get('sort') === 'teacher:asc') {
        received();
        await pending;
      }
      await route.fulfill({ json: accountsPageFixture(data, url) });
    },
  );
  await page.goto('/accounts');
  const table = page.getByRole('table');
  await expect(table.locator('tbody tr[data-row-key]')).toHaveCount(3);
  await page.getByRole('button', { name: '排序', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '设置排序条件' });
  await addSort(dialog, '教师');
  await firstReceived;
  await dialog.getByRole('button', { name: '降序：教师', exact: true }).click();
  await expectAccountQuery(requests, { page: '1', sort: 'teacher:desc' });
  const rowIds = () =>
    table
      .locator('tbody tr[data-row-key]')
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key')));
  const descending = [...data].reverse().map((row) => row.id);
  await expect.poll(rowIds).toEqual(descending);
  const oldResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/accounts/page' &&
      new URL(response.url()).searchParams.get('sort') === 'teacher:asc',
  );
  release();
  const completed = await oldResponse;
  await completed.finished();
  expect(completed.ok()).toBe(true);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect.poll(rowIds).toEqual(descending);
  await expect(page.locator('.data-table')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.data-table').getByRole('alert')).toHaveCount(0);
});

test('随机历史在完整本地记录上过滤排序再分页，不发起历史查询请求', async ({ page, context }) => {
  const unexpected = await mockApi(context);
  const key = `halfacre:random-roll-call:v2:${user.id}:${classroom.id}`;
  const history = Array.from({ length: 25 }, (_, index) => ({
    id: students[index % students.length]!.id,
    name: `${index % 2 === 0 ? '甲组' : '乙组'}同学${String(index + 1).padStart(2, '0')}`,
    studentNumber: String(index + 1).padStart(3, '0'),
    drawId: `history-query-${index}`,
    drawnAt: new Date(Date.UTC(2026, 9, 15, 0, index)).toISOString(),
  }));
  await page.addInitScript(
    ({ key, history }) =>
      localStorage.setItem(
        key,
        JSON.stringify({ version: 2, mode: 'random', theme: 'default', history }),
      ),
    { key, history },
  );
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url());
  });
  await page.goto(`/random-roll-call?class=${classroom.id}`);
  const table = page.getByRole('table', { name: '随机点名记录', exact: true });
  const section = page.locator('.data-table');
  const rows = table.locator('tbody tr[data-row-key]');
  await expect(rows).toHaveCount(10);
  await expect(section.locator('.table-pagination')).toContainText('共 25 次 · 点到 4 人');
  const loadedRequests = requests.length;
  await section.getByRole('button', { name: '排序', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '设置排序条件' });
  await addSort(dialog, '学号');
  await expect(rows.first()).toContainText('001');
  await page.keyboard.press('Escape');
  await section.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(rows.first()).toContainText('011');
  await section.getByRole('searchbox', { name: '搜索随机点名记录', exact: true }).fill('甲组');
  await expect(section.locator('.table-pagination')).toContainText('共 25 次');
  await section.getByRole('button', { name: '查询列表', exact: true }).click();
  await expect(section.locator('.table-pagination')).toContainText('共 13 次 · 点到 2 人');
  await expect(rows.first()).toContainText('001');
  await section.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('021');
  await section.getByRole('button', { name: '排序', exact: true }).click();
  await dialog.getByRole('button', { name: '降序：学号', exact: true }).click();
  await expect(rows.first()).toContainText('025');
  await page.keyboard.press('Escape');
  await section.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(rows.first()).toContainText('005');
  await section.getByRole('button', { name: '重置搜索条件', exact: true }).click();
  await expect(section.locator('.table-pagination')).toContainText('共 25 次 · 点到 4 人');
  await expect(rows.first()).toContainText('025');
  expect(requests).toHaveLength(loadedRequests);
  expect(
    JSON.parse((await page.evaluate((key) => localStorage.getItem(key), key))!).history,
  ).toEqual(history);
  expect(unexpected).toEqual([]);
});

test('DataTable 缓存写入失败仍可操作，列设置与状态随语言切换', async ({
  page,
  context,
}, testInfo) => {
  await mockApi(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('halfacre:data-table:'))
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      original.call(this, key, value);
    };
  });
  await page.goto('/accounts');
  await page.getByRole('button', { name: '列设置', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: '角色', exact: true }).uncheck();
  await expect(dialog.getByRole('status')).toHaveText('列设置未保存');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('columnheader', { name: '角色', exact: true })).toHaveCount(0);
  for (const [language, columnsLabel, errorLabel] of [
    ['English', 'Columns', 'Column settings not saved'],
    ['日本語', '列の設定', '列の設定を保存できませんでした'],
  ]) {
    await page.locator('.topbar .language-selector').getByRole('combobox').click();
    await page.getByRole('option', { name: language, exact: true }).click();
    await page.getByRole('button', { name: columnsLabel, exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText(errorLabel);
    await expect(dialog.getByRole('checkbox').nth(1)).not.toBeChecked();
    const bounds = await dialog.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: testInfo.outputPath(`${language}-columns.png`), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: columnsLabel, exact: true })).toBeFocused();
  }
});

test('DataTable 键盘调整顺序与列宽，取消拖动不保存，至少保留一列可见', async ({
  page,
  context,
}) => {
  await mockApi(context);
  await page.goto('/accounts');
  const table = page.getByRole('table', { name: '教师账户列表' });
  const trigger = page.getByRole('button', { name: '列设置', exact: true });
  const dialog = page.getByRole('dialog', { name: '列设置' });
  const key = `halfacre:data-table:v1:accounts:${user.id}`;
  await expect(table).toContainText('@lin.teacher');
  await trigger.click();
  const rolesHandle = dialog.getByRole('button', { name: '拖动角色排序', exact: true });
  await rolesHandle.focus();
  await rolesHandle.press('ArrowUp');
  await expectColumnOrder(dialog, ['roles', 'teacher', 'status', 'createdAt', 'actions']);
  await expect(rolesHandle).toBeFocused();
  await rolesHandle.press('End');
  await expectColumnOrder(dialog, ['teacher', 'status', 'createdAt', 'actions', 'roles']);
  await rolesHandle.press('Home');
  await expectColumnOrder(dialog, ['roles', 'teacher', 'status', 'createdAt', 'actions']);
  await rolesHandle.press('ArrowDown');
  await expectColumnOrder(dialog, ['teacher', 'roles', 'status', 'createdAt', 'actions']);
  for (const label of ['角色', '状态', '创建时间', '操作']) {
    await dialog.getByRole('checkbox', { name: label, exact: true }).uncheck();
  }
  await expect(dialog.getByRole('checkbox', { name: '教师', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '恢复默认', exact: true }).click();
  await page.keyboard.press('Escape');
  const header = table.locator('thead th[data-column-key="teacher"]');
  const resize = header.getByRole('separator', { name: '调整列宽：教师', exact: true });
  await resizeColumn(page, table, 'teacher', 240);
  await resize.focus();
  await resize.press('ArrowRight');
  await expect(resize).toHaveAttribute('aria-valuenow', '248');
  await resize.press('Shift+ArrowRight');
  await expect(resize).toHaveAttribute('aria-valuenow', '280');
  await resize.press('ArrowLeft');
  await expect(resize).toHaveAttribute('aria-valuenow', '272');
  await expect(header).not.toHaveAttribute('aria-sort');
  const saved = await page.evaluate((key) => localStorage.getItem(key), key);
  const handle = await resize.boundingBox();
  const x = handle!.x + handle!.width / 2;
  const y = handle!.y + handle!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 6 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(resize).toHaveAttribute('aria-valuenow', '272');
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(saved);
  await resize.press('Home');
  const automatic = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key);
  expect(
    automatic.columns.find((column: { key: string }) => column.key === 'teacher').width,
  ).toBeNull();
});

test.describe('390px DataTable 触摸', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('列管理手柄支持触摸拖拽并保持页面可滚动', async ({ page, context }) => {
    await mockApi(context);
    await page.goto('/accounts');
    const trigger = page.getByRole('button', { name: '列设置', exact: true });
    await trigger.tap();
    const dialog = page.getByRole('dialog', { name: '列设置' });
    const source = await dialog
      .getByRole('button', { name: '拖动角色排序', exact: true })
      .boundingBox();
    const target = await dialog.locator('[data-column-key="teacher"]').boundingBox();
    const before = await settingsGeometry(dialog);
    const key = `halfacre:data-table:v1:accounts:${user.id}`;
    const cached = await page.evaluate((key) => localStorage.getItem(key), key);
    const client = await context.newCDPSession(page);
    const x = source!.x + source!.width / 2;
    const y = source!.y + source!.height / 2;
    const endY = target!.y + target!.height / 4;
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    for (let step = 1; step <= 8; step++) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y + ((endY - y) * step) / 8 }],
      });
    }
    await expect(dialog.locator('.column-setting-insertion')).toHaveAttribute(
      'data-edge',
      'before',
    );
    expect(await settingsGeometry(dialog)).toEqual(before);
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(cached);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.detach();
    await expectColumnOrder(dialog, ['roles', 'teacher', 'status', 'createdAt', 'actions']);
    await expectPageFits(page);
    await page.locator('.topbar-current').tap();
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await page.reload();
    await trigger.tap();
    await expectColumnOrder(dialog, ['roles', 'teacher', 'status', 'createdAt', 'actions']);
  });
});

test.describe('390px DataTable 排序触摸', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('排序优先级支持触摸拖拽，在松手后调整数据', async ({ page, context }) => {
    await mockApi(context);
    const data: Account[] = [
      { displayName: 'B', createdAt: '2026-10-01T00:00:00.000Z' },
      { displayName: 'A', createdAt: '2026-10-02T00:00:00.000Z' },
      { displayName: 'B', createdAt: '2026-10-03T00:00:00.000Z' },
    ].map((value, index) => ({
      ...accounts[0]!,
      ...value,
      id: String(970000000000000000n + BigInt(index)),
    }));
    const requests = await mockAccountsPage(context, data);
    await page.goto('/accounts');
    const trigger = page.getByRole('button', { name: '排序', exact: true });
    await trigger.tap();
    const dialog = page.getByRole('dialog', { name: '设置排序条件' });
    await addSort(dialog, '教师');
    await addSort(dialog, '创建时间');
    await expectAccountQuery(requests, { page: '1', sort: 'teacher:asc,createdAt:asc' });
    const requestCount = requests.length;
    const before = await settingsGeometry(dialog);
    const source = await dialog
      .getByRole('button', { name: '调整创建时间排序优先级', exact: true })
      .boundingBox();
    const target = await dialog.locator('[data-sort-key="teacher"]').boundingBox();
    const client = await context.newCDPSession(page);
    const x = source!.x + source!.width / 2;
    const y = source!.y + source!.height / 2;
    const endY = target!.y + target!.height / 4;
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 8; step++) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y + ((endY - y) * step) / 8 }],
      });
    }
    await expect(dialog.locator('.sort-setting-insertion')).toHaveAttribute('data-edge', 'before');
    expect(await settingsGeometry(dialog)).toEqual(before);
    expect(requests).toHaveLength(requestCount);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.detach();
    await expect
      .poll(() =>
        dialog
          .getByRole('listitem')
          .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-sort-key'))),
      )
      .toEqual(['createdAt', 'teacher']);
    await expectAccountQuery(requests, { page: '1', sort: 'createdAt:asc,teacher:asc' });
    expect(requests).toHaveLength(requestCount + 1);
    await expect
      .poll(() =>
        page
          .getByRole('table')
          .locator('tbody tr[data-row-key]')
          .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key'))),
      )
      .toEqual(data.map((row) => row.id));
    await expectPageFits(page);
    await page.locator('.topbar-current').tap();
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
  });
});

test('DataTable 排序条件随语言切换保留，浮层与计数三语可读', async ({
  page,
  context,
}, testInfo) => {
  await mockApi(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/accounts');
  await page.getByRole('button', { name: '排序', exact: true }).click();
  const dialog = page.locator('.sort-settings-panel');
  await addSort(dialog, '教师');
  await addSort(dialog, '创建时间');
  await dialog.getByRole('button', { name: '降序：教师', exact: true }).click();
  await page.keyboard.press('Escape');
  const order = await page
    .getByRole('table')
    .locator('tbody tr[data-row-key]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key')));
  for (const [language, sortLabel, title, descending] of [
    ['English', 'Sort', 'Sort conditions', 'Descending: Teacher'],
    ['日本語', '並べ替え', '並べ替え条件の設定', '降順：教師'],
  ]) {
    await page.locator('.topbar .language-selector').getByRole('combobox').click();
    await page.getByRole('option', { name: language, exact: true }).click();
    const trigger = page.getByRole('button', { name: sortLabel, exact: true });
    await trigger.click();
    await expect(page.getByRole('dialog', { name: title, exact: true })).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveCount(2);
    await expect(dialog.getByRole('button', { name: descending, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect
      .poll(() =>
        page
          .getByRole('table')
          .locator('tbody tr[data-row-key]')
          .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key'))),
      )
      .toEqual(order);
    await expectPageFits(page);
    await expect(dialog).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`${language}-sort.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
});

for (const feature of [
  { name: 'prefers-reduced-transparency', value: 'reduce' },
  { name: 'prefers-contrast', value: 'more' },
]) {
  test(`DataTable ${feature.name} 使用不透明玻璃降级`, async ({ page, context }, testInfo) => {
    await mockApi(context);
    const client = await context.newCDPSession(page);
    await client.send('Emulation.setEmulatedMedia', { features: [feature] });
    await page.goto('/accounts');
    const supported = await page.evaluate(
      (feature) => matchMedia(`(${feature.name}: ${feature.value})`).matches,
      feature,
    );
    test.skip(!supported, `当前 Chromium 不支持 ${feature.name} 的媒体模拟`);
    const surface = page.locator('.surface.management-surface');
    await expect(surface).toHaveCSS('backdrop-filter', 'none');
    await expect(surface).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const trigger = page.getByRole('button', { name: '列设置', exact: true });
    await expect(trigger).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await trigger.click();
    const popup = page.locator('.column-settings-popover .ant-popover-container');
    await expect(popup).toHaveCSS('backdrop-filter', 'none');
    await expect(popup).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(
      page.getByRole('dialog').getByRole('checkbox', { name: '教师', exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${feature.name}.png`), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(trigger).toBeFocused();
    const language = page.locator('.topbar .language-selector');
    await expect(language).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await language.getByRole('combobox').click();
    const languagePopup = page.locator('.language-selector-popup:visible');
    await expect(languagePopup).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(languagePopup).toHaveCSS('backdrop-filter', 'none');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '创建账户', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '创建教师账户', exact: true });
    await expect(dialog).toBeVisible();
    await expect(page.locator('.ant-modal-container')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await expect(page.locator('.ant-modal-container')).toHaveCSS('backdrop-filter', 'none');
    await page.screenshot({
      path: testInfo.outputPath(`${feature.name}-modal.png`),
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await page.setViewportSize({ width: 390, height: 1000 });
    await page.getByRole('button', { name: '打开导航菜单', exact: true }).click();
    const drawer = page.locator('.navigation-drawer.ant-drawer-section');
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(drawer).toHaveCSS('backdrop-filter', 'none');
    await expect(page.locator('.app-drawer-root .ant-drawer-mask')).toHaveCSS(
      'backdrop-filter',
      'none',
    );
    await page.screenshot({
      path: testInfo.outputPath(`${feature.name}-drawer.png`),
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
    await client.detach();
  });
}
