import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import {
  MENU_DEFINITIONS,
  type Account,
  type Classroom,
  type Role,
  type SessionUser,
  type Student,
} from '../../packages/contracts/src/index';

const accountId = '900719925474099312',
  classId = '900719925474099313';
const role: Role = {
  id: '900719925474099314',
  code: 'admin',
  name: '系统管理员',
  description: '内建中文说明',
  builtIn: true,
  menuIds: MENU_DEFINITIONS.map((menu) => menu.id),
  accountCount: 1,
};
const user: SessionUser = {
  id: accountId,
  username: 'teacher',
  displayName: '教师原文',
  roles: [role],
  menuIds: role.menuIds,
  permissions: [...new Set(MENU_DEFINITIONS.flatMap((menu) => menu.permissions))],
  isAdmin: true,
};
const classroom: Classroom = {
  id: classId,
  name: '班级原文',
  studentCount: 1,
  createdAt: '2026-10-14T00:00:00.000Z',
};
const student: Student = {
  id: '900719925474099315',
  classId,
  name: '学生原文',
  studentNumber: '0001',
  notes: '',
  createdAt: classroom.createdAt,
};
const account: Account = {
  id: accountId,
  username: user.username,
  displayName: user.displayName,
  status: 'active',
  roleIds: [role.id],
  roles: [role],
  createdAt: classroom.createdAt,
};
async function mock(context: BrowserContext, admin = true) {
  const calls: string[] = [];
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      calls.push(path);
      if (path === '/api/auth/me')
        return route.fulfill({
          json: {
            ...user,
            isAdmin: admin,
            menuIds: admin ? user.menuIds : ['workspace', 'random-roll-call', 'audit'],
          },
        });
      if (path === '/api/accounts' && route.request().method() === 'POST')
        return route.fulfill({
          status: 400,
          json: {
            code: 'VALIDATION_FAILED',
            issues: [{ path: ['displayName'], code: 'STRING_TOO_LONG', params: { max: 60 } }],
            traceId: 'form-test',
          },
        });
      if (path === '/api/audit/events')
        return route.fulfill({
          json: {
            items: [
              {
                id: '900719925474099316',
                actorId: accountId,
                actorName: user.displayName,
                action: 'account.updated',
                targetType: 'account',
                targetId: accountId,
                occurredAt: classroom.createdAt,
                traceId: 'audit-browser-trace',
                changes: {
                  before: { status: 'active', displayName: '修改前原文', roleIds: [role.id] },
                  after: { status: 'disabled', displayName: '修改后原文', roleIds: [] },
                },
              },
            ],
            total: 1,
            page: 1,
            pageSize: 20,
          },
        });
      const responses: Record<string, unknown> = {
        '/api/accounts': [account],
        '/api/roles': [role],
        '/api/menus': MENU_DEFINITIONS,
        '/api/classes': [classroom],
        [`/api/classes/${classId}/students`]: [student],
        '/api/random-roll-call/classes': [classroom],
        [`/api/random-roll-call/classes/${classId}/students`]: [student],
      };
      if (path in responses) return route.fulfill({ json: responses[path] });
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', traceId: 'browser' } });
    },
  );
  return calls;
}
async function language(page: Page, label: string, inDialog = false) {
  const scope = inDialog ? page.getByRole('dialog') : page.locator('.topbar');
  await scope.locator('.language-selector').getByRole('combobox').click();
  await page.getByRole('option', { name: label, exact: true }).click();
}
const translated = {
  'zh-CN': {
    create: '创建账户',
    dialog: '创建教师账户',
    username: '登录名',
    name: '姓名',
    password: '初始密码',
    save: '创建账户',
    audit: '审计日志',
  },
  'en-US': {
    create: 'Create account',
    dialog: 'Create teacher account',
    username: 'Username',
    name: 'Name',
    password: 'Initial password',
    save: 'Create account',
    audit: 'Audit log',
  },
  'ja-JP': {
    create: 'アカウントを作成',
    dialog: '教師アカウントを作成',
    username: 'ログイン名',
    name: '氏名',
    password: '初期パスワード',
    save: 'アカウントを作成',
    audit: '監査ログ',
  },
} as const;
for (const locale of ['zh-CN', 'en-US', 'ja-JP'] as const) {
  for (const width of [1440, 390]) {
    test(`${locale} ${width}px: language changes retain form drafts and localize existing errors`, async ({
      page,
      context,
    }, testInfo) => {
      await mock(context);
      await page.addInitScript(
        (locale) => localStorage.setItem('halfacre:preferences:language', locale),
        locale,
      );
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/accounts');
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await page.getByRole('button', { name: translated[locale].create, exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(translated[locale].username, { exact: true }).fill('draft.teacher');
      await dialog.getByLabel(translated[locale].name, { exact: true }).fill('保留的教师姓名');
      await dialog
        .getByLabel(translated[locale].password, { exact: true })
        .fill('long-test-password');
      await dialog.getByRole('button', { name: translated[locale].save, exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('60');
      await page.screenshot({ path: testInfo.outputPath(`form-initial-${locale}-${width}.png`) });
      await language(page, 'English', true);
      await expect(dialog.getByRole('alert')).toContainText('at most 60 characters');
      await expect(dialog.getByLabel('Username', { exact: true })).toHaveValue('draft.teacher');
      await language(page, '日本語', true);
      await expect(dialog.getByRole('alert')).toContainText('60文字以内');
      await expect(dialog.getByLabel('氏名', { exact: true })).toHaveValue('保留的教师姓名');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: testInfo.outputPath(`form-${locale}-${width}.png`) });
    });
  }
}
test('random history and selected class survive a language change and use precise IDs', async ({
  page,
  context,
}) => {
  await mock(context);
  await page.addInitScript(() => localStorage.setItem('halfacre:preferences:language', 'en-US'));
  await page.goto(`/random-roll-call?class=${classId}`);
  await page.getByRole('button', { name: 'Random roll call', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Random roll call history' })).toContainText(
    student.name,
  );
  const before = await page.evaluate(() =>
    Object.entries(localStorage).filter(([key]) => key.startsWith('halfacre:random-roll-call:v2:')),
  );
  await language(page, '日本語');
  await expect(page.getByRole('table', { name: 'ランダム指名履歴' })).toContainText(student.name);
  expect(new URL(page.url()).searchParams.get('class')).toBe(classId);
  expect(
    await page.evaluate(() =>
      Object.entries(localStorage).filter(([key]) =>
        key.startsWith('halfacre:random-roll-call:v2:'),
      ),
    ),
  ).toEqual(before);
  expect(before[0]?.[0]).toContain(accountId);
  expect(JSON.parse(before[0]![1]).history[0].id).toBe(student.id);
});
test('audit details translate system fields and statuses while retaining user content', async ({
  page,
  context,
}, testInfo) => {
  await mock(context);
  await page.addInitScript(() => localStorage.setItem('halfacre:preferences:language', 'en-US'));
  await page.goto('/audit');
  await expect(page.getByRole('table', { name: 'Audit log' })).toContainText('Account updated');
  await page.getByRole('button', { name: 'View details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Before');
  await expect(dialog).toContainText('Disabled');
  await expect(dialog).toContainText('修改后原文');
  await expect(dialog).not.toContainText('roleIds');
  await page.screenshot({ path: testInfo.outputPath('audit-english-desktop.png') });
  await language(page, '日本語', true);
  await expect(dialog).toContainText('変更前');
  await expect(dialog).toContainText('無効');
  await page.screenshot({ path: testInfo.outputPath('audit-japanese.png') });
});
test('the audit route stays unavailable to nonadministrators even with a forged menu ID', async ({
  page,
  context,
}) => {
  const calls = await mock(context, false);
  await page.goto('/audit');
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(calls).not.toContain('/api/audit/events');
});

test('an export keeps its starting language while the UI switches and Worker errors remain machine objects', async ({
  page,
  context,
}) => {
  await mock(context);
  await page.addInitScript(() => localStorage.setItem('halfacre:preferences:language', 'en-US'));
  await page.goto(`/classes?class=${classId}`);
  await expect(page.getByRole('table')).toContainText(student.name);
  let release!: () => void;
  let requested!: () => void;
  const received = new Promise<void>((resolve) => {
    requested = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/classes/${classId}/students`, async (route) => {
    requested();
    await wait;
    await route.fulfill({ json: [student] });
  });
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export the complete current class roster' }).click();
  await received;
  await language(page, '日本語');
  release();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('班级原文 student roster.xlsx');
  const { readFile } = await import('node:fs/promises');
  const { read, utils, write } = createRequire(resolve('apps/web/package.json'))(
    'xlsx',
  ) as typeof import('../../apps/web/node_modules/xlsx');
  const workbook = read(await readFile((await file.path())!));
  expect(workbook.SheetNames[0]).toBe('Student roster');
  expect(utils.sheet_to_json(workbook.Sheets['Student roster'], { header: 1 })[0]).toEqual([
    'Student number',
    'Name',
    'Notes',
  ]);
  const bad = utils.book_new();
  const sheet = utils.aoa_to_sheet([['Name'], ['Student']]);
  sheet.A2 = { t: 's', v: 'Student', f: '"Student"' };
  utils.book_append_sheet(bad, sheet, 'Students');
  await page.getByRole('button', { name: '生徒をインポート', exact: true }).click();
  await page
    .getByRole('dialog')
    .locator('input[type="file"]')
    .setInputFiles({
      name: 'formula.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(write(bad, { type: 'buffer', bookType: 'xlsx' })),
    });
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('2行目の氏名に数式');
  await language(page, 'English', true);
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'Row 2, Name contains a formula',
  );
});
