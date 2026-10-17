import { sessionSnapshot } from './rbac-fixtures';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { accountsPageFixture, pageFixture } from './paged-fixtures';
import {
  fixtureAccess,
  fixtureResourceBindings,
  fixtureResourceTree,
  fixtureResources,
  resourceIdsForPages,
} from './rbac-fixtures';
import {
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
  resourceIds: resourceIdsForPages(),
  manageable: true,
  assignable: true,
  accountCount: 1,
};
const user: SessionUser = {
  id: accountId,
  username: 'teacher',
  displayName: '教师原文',
  roles: [role],
  ...fixtureAccess(),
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
  manageable: true,
};
async function mock(context: BrowserContext, admin = true) {
  const calls: string[] = [];
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      calls.push(path);
      if (path === '/api/auth/me')
        return route.fulfill({
          json: sessionSnapshot({
            ...user,
            isAdmin: admin,
            ...fixtureAccess(admin ? undefined : ['workspace', 'random-roll-call', 'audit']),
          }),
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
        '/api/accounts/page': () => accountsPageFixture([account], url),
        '/api/roles': [role],
        '/api/roles/page': () =>
          pageFixture(
            [role].filter((row) =>
              `${row.name} ${row.code} ${row.description}`
                .toLowerCase()
                .includes((url.searchParams.get('search') || '').trim().toLowerCase()),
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
        '/api/resources': fixtureResourceTree(fixtureResources, resourceIdsForPages()),
        '/api/resource-bindings': fixtureResourceBindings,
        '/api/classes': [classroom],
        [`/api/classes/${classId}/students`]: [student],
        [`/api/classes/${classId}/students/page`]: () =>
          pageFixture(
            [student].filter((row) =>
              `${row.studentNumber} ${row.name} ${row.notes}`
                .toLowerCase()
                .includes((url.searchParams.get('search') || '').trim().toLowerCase()),
            ),
            url,
            {
              studentNumber: (row) => row.studentNumber,
              name: (row) => row.name,
              notes: (row) => row.notes,
            },
          ),
        '/api/random-roll-call/classes': [classroom],
        [`/api/random-roll-call/classes/${classId}/students`]: [student],
      };
      if (path in responses)
        return route.fulfill({
          json: typeof responses[path] === 'function' ? responses[path]() : responses[path],
        });
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', traceId: 'browser' } });
    },
  );
  return calls;
}
async function language(page: Page, label: string) {
  await page.locator('.topbar .language-selector').getByRole('combobox').click();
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
    nameTooLong: '不能超过 60 个字符',
  },
  'en-US': {
    create: 'Create account',
    dialog: 'Create teacher account',
    username: 'Username',
    name: 'Name',
    password: 'Initial password',
    save: 'Create account',
    audit: 'Audit log',
    nameTooLong: 'at most 60 characters',
  },
  'ja-JP': {
    create: 'アカウントを作成',
    dialog: '教師アカウントを作成',
    username: 'ログイン名',
    name: '氏名',
    password: '初期パスワード',
    save: 'アカウントを作成',
    audit: '監査ログ',
    nameTooLong: '60文字以内',
  },
} as const;
for (const locale of ['zh-CN', 'en-US', 'ja-JP'] as const) {
  for (const width of [1440, 390]) {
    test(`${locale} ${width}px: dialogs use the application language and retain drafts after errors`, async ({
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
      await expect(dialog.locator('.language-selector')).toHaveCount(0);
      await dialog.getByLabel(translated[locale].username, { exact: true }).fill('draft.teacher');
      await dialog.getByLabel(translated[locale].name, { exact: true }).fill('保留的教师姓名');
      await dialog
        .getByLabel(translated[locale].password, { exact: true })
        .fill('long-test-password');
      await dialog.getByRole('button', { name: translated[locale].save, exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText(translated[locale].nameTooLong);
      await expect(dialog.getByLabel(translated[locale].username, { exact: true })).toHaveValue(
        'draft.teacher',
      );
      await expect(dialog.getByLabel(translated[locale].name, { exact: true })).toHaveValue(
        '保留的教师姓名',
      );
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
  const timestamp = page.getByRole('table').getByText(/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/);
  await expect(timestamp).toHaveCount(1);
  const displayedTime = await timestamp.innerText();
  const before = await page.evaluate(() =>
    Object.entries(localStorage).filter(([key]) => key.startsWith('halfacre:random-roll-call:v2:')),
  );
  await language(page, '日本語');
  await expect(page.getByRole('table', { name: 'ランダム指名履歴' })).toContainText(student.name);
  await expect(timestamp).toHaveText(displayedTime);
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
  await expect(page.getByRole('table')).toContainText('2026:10:14 08:00:00');
  await expect(page.getByRole('columnheader', { name: 'Occurred at', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Before');
  await expect(dialog).toContainText('Disabled');
  await expect(dialog).toContainText('修改后原文');
  await expect(dialog).not.toContainText('roleIds');
  await expect(dialog.locator('.language-selector')).toHaveCount(0);
  await expect(dialog).toBeInViewport();
  await expect(dialog).toHaveCSS('opacity', '1');
  await page.screenshot({
    path: testInfo.outputPath('audit-english-desktop.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await language(page, '日本語');
  await expect(page.getByRole('table')).toContainText('2026:10:14 08:00:00');
  await page.getByRole('button', { name: '詳細を表示', exact: true }).click();
  await expect(dialog).toContainText('変更前');
  await expect(dialog).toContainText('無効');
  await expect(dialog).toBeInViewport();
  await expect(dialog).toHaveCSS('opacity', '1');
  await page.screenshot({
    path: testInfo.outputPath('audit-japanese.png'),
    animations: 'disabled',
  });
});
for (const width of [1440, 390]) {
  test(`${width}px audit resource icon changes remain visible in all three languages`, async ({
    page,
    context,
  }, testInfo) => {
    await mock(context);
    await context.route('**/api/audit/events*', (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: '900719925474099316',
              actorId: accountId,
              actorName: user.displayName,
              action: 'resource.updated',
              targetType: 'resource',
              targetId: '900719925474099317',
              occurredAt: classroom.createdAt,
              traceId: 'audit-resource-icon',
              changes: {
                before: { name: '资源原文', iconKey: 'book-open' },
                after: { name: '资源原文', iconKey: 'users' },
              },
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        },
      }),
    );
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/audit');
    for (const [locale, label, details, icon] of [
      ['zh-CN', '简体中文', '查看详情', '图标'],
      ['en-US', 'English', 'View details', 'Icon'],
      ['ja-JP', '日本語', '詳細を表示', 'アイコン'],
    ] as const) {
      await language(page, label);
      await page.getByRole('button', { name: details, exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText(icon, { exact: true })).toHaveCount(2);
      await expect(dialog.getByText('book-open', { exact: true })).toBeVisible();
      await expect(dialog.getByText('users', { exact: true })).toBeVisible();
      await expect(dialog.getByText('资源原文', { exact: true })).toHaveCount(2);
      await expect(dialog).toBeInViewport();
      // Visibility includes opacity: 0 during Ant's motion preparation, before an animation exists.
      await expect(dialog).toHaveCSS('opacity', '1');
      await page.screenshot({
        path: testInfo.outputPath(`audit-icon-${locale}.png`),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
    }
  });
}
test('an audit resource grant opens the audit route for a nonadministrator', async ({
  page,
  context,
}) => {
  const calls = await mock(context, false);
  await page.goto('/audit');
  await expect(page.getByRole('table')).toBeVisible();
  expect(calls).toContain('/api/audit/events');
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
  const invalidWorkbook = {
    name: 'formula.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(write(bad, { type: 'buffer', bookType: 'xlsx' })),
  };
  await page.getByRole('dialog').locator('input[type="file"]').setInputFiles(invalidWorkbook);
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('2行目の氏名に数式');
  await expect(page.getByRole('dialog').locator('.language-selector')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await language(page, 'English');
  await page.getByRole('button', { name: 'Import students', exact: true }).click();
  await page.getByRole('dialog').locator('input[type="file"]').setInputFiles(invalidWorkbook);
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'Row 2, Name contains a formula',
  );
});

const formLanguages = {
  'en-US': {
    option: 'English',
    signIn: 'Sign in to workspace',
    username: 'Username',
    password: 'Password',
    name: 'Name',
    createAccount: 'Create account',
    initialPassword: 'Initial password',
    edit: 'Edit',
    save: 'Save changes',
    resetPassword: 'Reset password',
    confirmReset: 'Confirm password reset',
    currentPassword: 'Current password',
    newPassword: 'New password',
    confirmPassword: 'Confirm new password',
    changePassword: 'Change password',
    savePassword: 'Save new password',
    createRole: 'Create role',
    roleName: 'Role name',
    roleCode: 'Role code',
    createClass: 'Create class',
    className: 'Class name',
    editClass: 'Edit class',
    addStudent: 'Add student',
    editStudent: `Edit student ${student.name}`,
    minimum: (min: number) => `Enter ${min} or more characters.`,
    format: 'Incorrect input format.',
    mismatch: 'The new passwords do not match.',
  },
  'ja-JP': {
    option: '日本語',
    signIn: 'ワークスペースにログイン',
    username: 'ログイン名',
    password: 'パスワード',
    name: '氏名',
    createAccount: 'アカウントを作成',
    initialPassword: '初期パスワード',
    edit: '編集',
    save: '変更を保存',
    resetPassword: 'パスワードをリセット',
    confirmReset: 'パスワードのリセットを確認',
    currentPassword: '現在のパスワード',
    newPassword: '新しいパスワード',
    confirmPassword: '新しいパスワードを確認',
    changePassword: 'パスワードを変更',
    savePassword: '新しいパスワードを保存',
    createRole: 'ロールを作成',
    roleName: 'ロール名',
    roleCode: 'ロール識別子',
    createClass: 'クラスを作成',
    className: 'クラス名',
    editClass: 'クラスを編集',
    addStudent: '生徒を追加',
    editStudent: `生徒「${student.name}」を編集`,
    minimum: (min: number) => `${min}文字以上で入力してください。`,
    format: '入力形式が正しくありません。',
    mismatch: '新しいパスワードが一致しません。',
  },
} as const;

async function prepareFormValidation(
  page: Page,
  context: BrowserContext,
  locale: keyof typeof formLanguages,
  width: number,
) {
  await mock(context);
  const writes: string[] = [];
  context.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/') && !['GET', 'HEAD'].includes(request.method()))
      writes.push(`${request.method()} ${path}`);
  });
  await page.addInitScript((locale) => {
    localStorage.setItem('halfacre:preferences:language', locale);
    document.addEventListener(
      'invalid',
      () => document.documentElement.setAttribute('data-native-invalid', 'true'),
      true,
    );
  }, locale);
  await page.setViewportSize({ width, height: 900 });
  return writes;
}

async function inlineError(page: Page, form: Locator, label: string, text: string) {
  await expect(form).toHaveAttribute('novalidate', '');
  await expect(form.getByLabel(label, { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expect(
    form
      .locator('.ant-form-item')
      .filter({ has: page.getByLabel(label, { exact: true }) })
      .locator('.ant-form-item-explain-error'),
  ).toContainText(text);
  await expect(page.locator('html')).not.toHaveAttribute('data-native-invalid', 'true');
}

async function closeDialog(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
}

// Pair a desktop English preference with a phone Japanese preference; the browser stays Chinese.
for (const { locale, width } of [
  { locale: 'en-US', width: 1440 },
  { locale: 'ja-JP', width: 390 },
] as const) {
  const labels = formLanguages[locale];

  test(`${locale} ${width}px: login validates inline and retranslates existing errors without losing input`, async ({
    page,
    context,
  }, testInfo) => {
    const writes = await prepareFormValidation(page, context, locale, width);
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 401,
        json: { code: 'ACCESS_TOKEN_MISSING', traceId: 'login-fixture' },
      }),
    );
    await page.route('**/api/auth/refresh', (route) =>
      route.fulfill({
        status: 401,
        json: { code: 'REFRESH_TOKEN_INVALID', traceId: 'login-fixture' },
      }),
    );
    await page.goto('/login');
    expect(await page.evaluate(() => navigator.language)).toBe('zh-CN');
    const form = page.locator('form.login-form');
    await form.getByRole('button', { name: labels.signIn, exact: true }).click();
    await inlineError(page, form, labels.username, labels.minimum(3));
    await expect(form.getByLabel(labels.username, { exact: true })).toBeFocused();
    await inlineError(page, form, labels.password, labels.minimum(1));
    await form.getByLabel(labels.username, { exact: true }).fill('   ');
    await form.getByRole('button', { name: labels.signIn, exact: true }).click();
    await inlineError(page, form, labels.username, labels.minimum(3));
    await form.getByLabel(labels.username, { exact: true }).fill('invalid username');
    await form.getByRole('button', { name: labels.signIn, exact: true }).click();
    await inlineError(page, form, labels.username, labels.format);
    await form.getByLabel(labels.username, { exact: true }).fill('draft.teacher');
    const nextLocale = locale === 'en-US' ? 'ja-JP' : 'en-US';
    const next = formLanguages[nextLocale];
    await page.locator('.login-language .language-selector').getByRole('combobox').click();
    await page.getByRole('option', { name: next.option, exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', nextLocale);
    await expect(form.getByLabel(next.username, { exact: true })).toHaveValue('draft.teacher');
    await inlineError(page, form, next.password, next.minimum(1));
    // Initial authentication recovery is expected; invalid form drafts never submit login.
    expect(writes).toEqual(['POST /api/auth/refresh']);
    await page.screenshot({ path: testInfo.outputPath(`login-validation-${locale}-${width}.png`) });
  });

  test(`${locale} ${width}px: account and password forms reject invalid input before requesting writes`, async ({
    page,
    context,
  }) => {
    const writes = await prepareFormValidation(page, context, locale, width);
    await page.goto('/accounts');
    expect(await page.evaluate(() => navigator.language)).toBe('zh-CN');
    await page.getByRole('button', { name: labels.createAccount, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const form = dialog.locator('form');
    await expect(dialog.locator('.language-selector')).toHaveCount(0);
    await form.getByRole('button', { name: labels.createAccount, exact: true }).click();
    await inlineError(page, form, labels.username, labels.minimum(3));
    await expect(form.getByLabel(labels.username, { exact: true })).toBeFocused();
    await inlineError(page, form, labels.name, labels.minimum(1));
    await inlineError(page, form, labels.initialPassword, labels.minimum(12));
    await form.getByLabel(labels.username, { exact: true }).fill('invalid username');
    await form.getByLabel(labels.name, { exact: true }).fill('   ');
    await form.getByLabel(labels.initialPassword, { exact: true }).fill('short');
    await form.getByRole('button', { name: labels.createAccount, exact: true }).click();
    await inlineError(page, form, labels.username, labels.format);
    await inlineError(page, form, labels.name, labels.minimum(1));
    await inlineError(page, form, labels.initialPassword, labels.minimum(12));
    await closeDialog(page);

    await page.getByRole('button', { name: labels.edit, exact: true }).click();
    await form.getByLabel(labels.name, { exact: true }).fill('');
    await form.getByRole('button', { name: labels.save, exact: true }).click();
    await inlineError(page, form, labels.name, labels.minimum(1));
    await form.getByLabel(labels.name, { exact: true }).fill('   ');
    await form.getByRole('button', { name: labels.save, exact: true }).click();
    await inlineError(page, form, labels.name, labels.minimum(1));
    await closeDialog(page);

    await page.getByRole('button', { name: labels.resetPassword, exact: true }).click();
    await form.getByRole('button', { name: labels.confirmReset, exact: true }).click();
    await inlineError(page, form, labels.newPassword, labels.minimum(12));
    await expect(form.getByLabel(labels.newPassword, { exact: true })).toBeFocused();
    await form.getByLabel(labels.newPassword, { exact: true }).fill('short');
    await form.getByRole('button', { name: labels.confirmReset, exact: true }).click();
    await inlineError(page, form, labels.newPassword, labels.minimum(12));
    await closeDialog(page);

    await page.locator('.user-menu').click();
    await page.getByRole('menuitem', { name: labels.changePassword, exact: true }).click();
    await form.getByRole('button', { name: labels.savePassword, exact: true }).click();
    await inlineError(page, form, labels.currentPassword, labels.minimum(1));
    await expect(form.getByLabel(labels.currentPassword, { exact: true })).toBeFocused();
    await inlineError(page, form, labels.newPassword, labels.minimum(12));
    await inlineError(page, form, labels.confirmPassword, labels.minimum(12));
    await form.getByLabel(labels.currentPassword, { exact: true }).fill('current-password');
    await form.getByLabel(labels.newPassword, { exact: true }).fill('short');
    await form.getByLabel(labels.confirmPassword, { exact: true }).fill('short');
    await form.getByRole('button', { name: labels.savePassword, exact: true }).click();
    await inlineError(page, form, labels.newPassword, labels.minimum(12));
    await form.getByLabel(labels.newPassword, { exact: true }).fill('long-new-password');
    await form.getByLabel(labels.confirmPassword, { exact: true }).fill('different-password');
    await form.getByRole('button', { name: labels.savePassword, exact: true }).click();
    await inlineError(page, form, labels.confirmPassword, labels.mismatch);
    expect(writes).toEqual([]);
  });

  test(`${locale} ${width}px: role, class and student forms reject empty or whitespace names inline`, async ({
    page,
    context,
  }, testInfo) => {
    const writes = await prepareFormValidation(page, context, locale, width);
    await page.route(
      (url) => url.pathname === '/api/roles/page',
      (route) =>
        route.fulfill({
          json: pageFixture(
            [{ ...role, code: 'custom_teacher', name: '用户角色原文', builtIn: false }],
            new URL(route.request().url()),
            {
              role: (row) => row.name,
              description: (row) => row.description,
              accounts: (row) => row.accountCount,
              code: (row) => row.code,
            },
            'code:asc',
          ),
        }),
    );
    await page.goto('/roles');
    expect(await page.evaluate(() => navigator.language)).toBe('zh-CN');
    await page.getByRole('button', { name: labels.createRole, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const form = dialog.locator('form');
    await form.getByRole('button', { name: labels.createRole, exact: true }).click();
    await inlineError(page, form, labels.roleName, labels.minimum(1));
    await expect(form.getByLabel(labels.roleName, { exact: true })).toBeFocused();
    await inlineError(page, form, labels.roleCode, labels.minimum(2));
    await form.getByLabel(labels.roleName, { exact: true }).fill('   ');
    await form.getByLabel(labels.roleCode, { exact: true }).fill('Invalid Code');
    await form.getByRole('button', { name: labels.createRole, exact: true }).click();
    await inlineError(page, form, labels.roleName, labels.minimum(1));
    await inlineError(page, form, labels.roleCode, labels.format);
    await closeDialog(page);
    await page.getByRole('button', { name: labels.edit, exact: true }).click();
    await form.getByLabel(labels.roleName, { exact: true }).fill('');
    await form.getByRole('button', { name: labels.save, exact: true }).click();
    await inlineError(page, form, labels.roleName, labels.minimum(1));
    await closeDialog(page);

    await page.goto(`/classes?class=${classId}`);
    await page.getByRole('button', { name: labels.createClass, exact: true }).click();
    await form.getByRole('button', { name: labels.createClass, exact: true }).click();
    await inlineError(page, form, labels.className, labels.minimum(1));
    await expect(form.getByLabel(labels.className, { exact: true })).toBeFocused();
    await form.getByLabel(labels.className, { exact: true }).fill('   ');
    await form.getByRole('button', { name: labels.createClass, exact: true }).click();
    await inlineError(page, form, labels.className, labels.minimum(1));
    await expect(dialog.locator('.language-selector')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`class-validation-${locale}-${width}.png`) });
    await closeDialog(page);
    await page.getByRole('button', { name: labels.editClass, exact: true }).click();
    await form.getByLabel(labels.className, { exact: true }).fill('');
    await form.getByRole('button', { name: labels.save, exact: true }).click();
    await inlineError(page, form, labels.className, labels.minimum(1));
    await closeDialog(page);

    await page.getByRole('button', { name: labels.addStudent, exact: true }).click();
    await form.getByRole('button', { name: labels.addStudent, exact: true }).click();
    await inlineError(page, form, labels.name, labels.minimum(1));
    await expect(form.getByLabel(labels.name, { exact: true })).toBeFocused();
    await form.getByLabel(labels.name, { exact: true }).fill('   ');
    await form.getByRole('button', { name: labels.addStudent, exact: true }).click();
    await inlineError(page, form, labels.name, labels.minimum(1));
    await closeDialog(page);
    await page.getByRole('button', { name: labels.editStudent, exact: true }).click();
    await form.getByLabel(labels.name, { exact: true }).fill('');
    await form.getByRole('button', { name: labels.save, exact: true }).click();
    await inlineError(page, form, labels.name, labels.minimum(1));
    expect(writes).toEqual([]);
  });
}
