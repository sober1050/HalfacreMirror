// Existing end-to-end business flows use the primary language.
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
test.use({ locale: 'zh-CN' });
import {
  MENU_DEFINITIONS,
  type Account,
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
    menuIds: ['workspace', 'classes', 'attendance', 'random-roll-call'],
    accountCount: 12,
  },
  {
    id: '910000000000000003',
    code: 'admin',
    name: '系统管理员',
    description: '维护账户、角色与菜单授权。',
    builtIn: true,
    menuIds: MENU_DEFINITIONS.map((menu) => menu.id),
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
const user: SessionUser = {
  id: '910000000000000007',
  username: 'lin.teacher',
  displayName: '林老师',
  roles: [{ id: '910000000000000003', code: 'admin', name: '系统管理员', builtIn: true }],
  menuIds: MENU_DEFINITIONS.map((menu) => menu.id),
  permissions: [...new Set(MENU_DEFINITIONS.flatMap((menu) => menu.permissions))],
  isAdmin: true,
};

// Every API request is fulfilled locally; this suite never changes a real account or database.
async function mockApi(context: BrowserContext, signedIn = true) {
  const unexpected: string[] = [];
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === 'POST' && path === '/api/auth/login') {
        signedIn = true;
        await route.fulfill({ json: user });
        return;
      }
      if (request.method() === 'GET' && path === '/api/auth/me') {
        await route.fulfill(
          signedIn
            ? { json: user }
            : { status: 401, json: { code: 'UNAUTHORIZED', traceId: 'browser-test' } },
        );
        return;
      }
      const responses: Record<string, unknown> = {
        '/api/classes': [classroom, { ...classroom, id: '910000000000000008', name: '三年级二班' }],
        [`/api/classes/${classroom.id}/students`]: students,
        '/api/attendance/classes': [classroom],
        '/api/attendance': records,
        '/api/random-roll-call/classes': [classroom],
        [`/api/random-roll-call/classes/${classroom.id}/students`]: students,
        '/api/accounts': accounts,
        '/api/roles': roles,
        '/api/menus': MENU_DEFINITIONS,
        '/api/audit/events': { items: [], total: 0, page: 1, pageSize: 20 },
      };
      if (request.method() === 'GET' && path in responses) {
        await route.fulfill({ json: responses[path] });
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
          path: `/random-roll-call?class=${classroom.id}`,
          name: 'random-roll-call',
          ready: () => page.getByRole('button', { name: '随机点名', exact: true }),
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
          path: '/authorization',
          name: 'authorization',
          ready: () => page.getByRole('heading', { name: '班主任', exact: true }),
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
        await page.screenshot({ path: testInfo.outputPath(`${route.name}.png`) });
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
