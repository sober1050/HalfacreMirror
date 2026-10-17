// Existing end-to-end business flows use the primary language.
import { test as base, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { cleanupAttendanceFixture } from './attendance-cleanup';
import type { AttendanceDetail, Classroom } from '../../packages/contracts/src/index';

const knownSessions = new WeakMap<Page, string[]>();

const writeHeaders = {
  Origin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
  'X-Requested-With': 'HalfacreMirror',
};
const currentStudent = (page: Page) => page.getByRole('region', { name: '当前点名学生' });
const details = (page: Page) => page.getByRole('table', { name: '本次点名明细' });
const recordDialog = (page: Page) => page.getByRole('dialog', { name: '修改点名记录' });

async function login(page: Page) {
  if (!process.env.ADMIN_PASSWORD) throw new Error('请配置 ADMIN_PASSWORD。');
  await page.goto('/login');
  await page.getByLabel('登录名', { exact: true }).fill(process.env.ADMIN_USERNAME ?? 'admin');
  await page.getByLabel('密码', { exact: true }).fill(process.env.ADMIN_PASSWORD);
  const authenticated = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/login' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '登录工作空间' }).click();
  const response = await authenticated;
  if (!response.ok()) await page.getByLabel('密码', { exact: true }).fill('');
  expect(response.status(), '管理员凭据须与当前数据库匹配').toBe(200);
  await expect(
    page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '出勤点名', exact: true }),
  ).toBeVisible();
}

const test = base.extend<{ classroom: Classroom }>({
  classroom: [
    async ({ page }, use) => {
      let testDatabase = false;
      try {
        testDatabase = new URL(process.env.DATABASE_URL ?? '').pathname.endsWith('_test');
      } catch {
        /* Report only the fixed diagnostic, never the connection string. */
      }
      if (!testDatabase) throw new Error('出勤验收需要独立的 _test 数据库，请使用隔离测试入口。');
      await login(page);
      const me = await page.request.get('/api/auth/me');
      expect(me.ok()).toBe(true);
      const ownerId: string = (await me.json()).user.id;
      const name = `点名验收${randomUUID()}`;
      const created = await page.request.post('/api/classes', {
        headers: writeHeaders,
        data: { name },
      });
      expect(created.status()).toBe(201);
      const classroom = (await created.json()) as Classroom;
      const sessionIds: string[] = [];
      knownSessions.set(page, sessionIds);
      try {
        for (const [index, studentName] of ['学生甲', '学生乙', '学生丙'].entries()) {
          const added = await page.request.post(`/api/classes/${classroom.id}/students`, {
            headers: writeHeaders,
            data: { name: studentName, studentNumber: String(index + 1).padStart(3, '0') },
          });
          expect(added.status()).toBe(201);
        }
        await use({ ...classroom, studentCount: 3 });
      } finally {
        knownSessions.delete(page);
        try {
          await page.unrouteAll({ behavior: 'wait' });
        } finally {
          const require = createRequire(resolve('apps/api/package.json'));
          const { Pool } = require('pg');
          const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
          try {
            const client = await pool.connect();
            try {
              await cleanupAttendanceFixture(client, {
                ownerId,
                classId: classroom.id,
                className: name,
                sessionIds,
              });
            } finally {
              client.release();
            }
          } finally {
            try {
              await pool.end();
            } finally {
              await page.request.post('/api/auth/logout', { headers: writeHeaders });
            }
          }
        }
      }
    },
    { timeout: 60_000 },
  ],
});
test.use({ locale: 'zh-CN' });

async function startAttendance(page: Page, classroom: Classroom) {
  await page.goto('/attendance');
  await page
    .getByRole('navigation', { name: '点名班级列表' })
    .getByRole('button', { name: `${classroom.name} 3 人`, exact: true })
    .click();
  const started = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/attendance' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '开始点名', exact: true }).click();
  const response = await started;
  expect(response.status()).toBe(201);
  const record = (await response.json()) as AttendanceDetail;
  knownSessions.get(page)?.push(record.id);
  expect(record).toMatchObject({
    classId: classroom.id,
    className: classroom.name,
    totalCount: 3,
    presentCount: 0,
    absentCount: 0,
    pendingCount: 3,
    completedAt: null,
  });
  await expect(page).toHaveURL(new RegExp(`record=${record.id}`));
  await expect(
    currentStudent(page).getByRole('heading', { name: '学生甲', exact: true }),
  ).toBeVisible();
  return record;
}

async function readRecord(page: Page, id: string) {
  const response = await page.request.get(`/api/attendance/${id}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as AttendanceDetail;
}

test('选班点名、Y/N、刷新恢复、完成后补缺勤原因和更正及移动端布局', async ({
  page,
  classroom,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // An incorrect browser clock must not determine the recorded start time.
  await page.clock.setFixedTime(new Date('2001-01-01T00:00:00Z'));
  const before = Date.now();
  const record = await startAttendance(page, classroom);
  expect(Date.parse(record.startedAt)).toBeGreaterThanOrEqual(before - 5_000);
  expect(Date.parse(record.startedAt)).toBeLessThanOrEqual(Date.now() + 5_000);
  await expect(page.locator(`time[datetime="${record.startedAt}"]`)).toBeVisible();
  await expect(page.getByRole('button', { name: '完成点名', exact: true })).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath('attendance-rollcall-desktop.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await currentStudent(page).scrollIntoViewIfNeeded();
  await expect(
    currentStudent(page).getByRole('button', { name: '来了（Y）', exact: true }),
  ).toBeInViewport();
  await expect(
    currentStudent(page).getByRole('button', { name: '没来（N）', exact: true }),
  ).toBeInViewport();
  await page.screenshot({
    path: testInfo.outputPath('attendance-rollcall-mobile.png'),
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.keyboard.press('y');
  await expect(
    currentStudent(page).getByRole('heading', { name: '学生乙', exact: true }),
  ).toBeVisible();
  const recordUrl = page.url();
  await page.reload();
  await expect(page).toHaveURL(recordUrl);
  await expect(
    currentStudent(page).getByRole('heading', { name: '学生乙', exact: true }),
  ).toBeVisible();
  expect(await readRecord(page, record.id)).toMatchObject({
    startedAt: record.startedAt,
    presentCount: 1,
    pendingCount: 2,
  });

  await page.keyboard.press('n');
  await expect(
    currentStudent(page).getByRole('heading', { name: '学生丙', exact: true }),
  ).toBeVisible();
  await details(page).getByRole('button', { name: '填写学生乙缺勤原因', exact: true }).click();
  await recordDialog(page).getByLabel('缺勤原因', { exact: true }).pressSequentially('yn');
  await expect(recordDialog(page).getByLabel('缺勤原因', { exact: true })).toHaveValue('yn');
  await recordDialog(page).getByRole('button', { name: '取消', exact: true }).click();
  await expect(recordDialog(page)).not.toBeVisible();
  await expect(
    currentStudent(page).getByRole('heading', { name: '学生丙', exact: true }),
  ).toBeVisible();
  const whileEditing = await readRecord(page, record.id);
  expect(whileEditing.entries.map((entry) => entry.status)).toEqual([
    'present',
    'absent',
    'pending',
  ]);
  expect(whileEditing.entries[1]!.absenceReason).toBe('');

  await currentStudent(page).getByRole('button', { name: '来了（Y）', exact: true }).click();
  await expect(page.getByRole('button', { name: '完成点名', exact: true })).toBeEnabled();
  const completed = page.waitForResponse(`**/api/attendance/${record.id}/complete`);
  await page.getByRole('button', { name: '完成点名', exact: true }).click();
  expect((await completed).status()).toBe(200);
  await expect(currentStudent(page)).not.toBeVisible();
  const saved = await readRecord(page, record.id);
  expect(saved).toMatchObject({ presentCount: 2, absentCount: 1, pendingCount: 0 });
  expect(saved.completedAt).not.toBeNull();
  expect(saved.startedAt).toBe(record.startedAt);
  expect(saved.entries[1]!.absenceReason).toBe('');

  await page.getByRole('button', { name: '返回点名记录', exact: true }).click();
  const historyRow = page.getByRole('table', { name: '点名记录' }).getByRole('row').filter({
    hasText: classroom.name,
  });
  await expect(historyRow).toContainText('已完成');
  await historyRow.getByRole('button', { name: /查看.*的点名记录/ }).click();
  await details(page).getByRole('button', { name: '填写学生乙缺勤原因', exact: true }).click();
  await recordDialog(page).getByLabel('缺勤原因', { exact: true }).fill('身体不适，家长已请假');
  await recordDialog(page).getByRole('button', { name: '保存记录', exact: true }).click();
  await expect(recordDialog(page)).not.toBeVisible();
  await expect(details(page)).toContainText('身体不适，家长已请假');
  await page.reload();
  await expect(details(page)).toContainText('身体不适，家长已请假');
  expect((await readRecord(page, record.id)).entries[1]!.absenceReason).toBe(
    '身体不适，家长已请假',
  );
  await page.screenshot({ path: testInfo.outputPath('attendance-desktop.png'), fullPage: true });

  await details(page).getByRole('button', { name: '编辑学生乙缺勤原因', exact: true }).click();
  await recordDialog(page).getByRole('button', { name: '来了', exact: true }).click();
  await recordDialog(page).getByRole('button', { name: '保存记录', exact: true }).click();
  await expect(recordDialog(page)).not.toBeVisible();
  const corrected = await readRecord(page, record.id);
  expect(corrected).toMatchObject({ presentCount: 3, absentCount: 0, pendingCount: 0 });
  expect(corrected.entries[1]).toMatchObject({ status: 'present', absenceReason: '' });
  expect(corrected.completedAt).toBe(saved.completedAt);
  expect(corrected.startedAt).toBe(saved.startedAt);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('attendance-mobile.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '返回点名记录', exact: true }).click();
  await expect(page.getByRole('table', { name: '点名记录' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('保存失败不跳过学生，保存期间连按不重复提交，重复开始恢复进行中记录', async ({
  page,
  classroom,
}) => {
  const record = await startAttendance(page, classroom);
  const firstEntryUrl = `**/api/attendance/${record.id}/entries/${record.entries[0]!.id}`;
  await page.route(firstEntryUrl, async (route) => {
    await route.fulfill({
      status: 503,
      json: { code: 'INTERNAL_ERROR', traceId: 'browser-test' },
    });
  });
  const failed = page.waitForResponse(firstEntryUrl);
  await page.keyboard.press('y');
  expect((await failed).status()).toBe(503);
  await expect(page.getByRole('alert')).toContainText('服务暂时未能完成操作，请稍后重试。');
  await expect(
    currentStudent(page).getByRole('heading', { name: '学生甲', exact: true }),
  ).toBeVisible();
  expect((await readRecord(page, record.id)).pendingCount).toBe(3);
  await page.unroute(firstEntryUrl);

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let submissions = 0;
  const entryPattern = `**/api/attendance/${record.id}/entries/*`;
  await page.route(entryPattern, async (route) => {
    if (route.request().method() !== 'PATCH') {
      await route.continue();
      return;
    }
    submissions += 1;
    await gate;
    await route.continue();
  });
  try {
    const requested = page.waitForRequest(firstEntryUrl);
    const successful = page.waitForResponse(firstEntryUrl);
    await page.keyboard.down('y');
    await requested;
    await page.keyboard.down('y');
    await page.keyboard.up('y');
    await page.keyboard.press('n');
    await expect(
      currentStudent(page).getByRole('button', { name: '来了（Y）', exact: true }),
    ).toBeDisabled();
    await expect(
      currentStudent(page).getByRole('button', { name: '没来（N）', exact: true }),
    ).toBeDisabled();
    await expect(
      currentStudent(page).getByRole('heading', { name: '学生甲', exact: true }),
    ).toBeVisible();
    expect(submissions).toBe(1);
    release();
    expect((await successful).status()).toBe(200);
    await expect(
      currentStudent(page).getByRole('heading', { name: '学生乙', exact: true }),
    ).toBeVisible();
    expect(submissions).toBe(1);
    expect((await readRecord(page, record.id)).entries.map((entry) => entry.status)).toEqual([
      'present',
      'pending',
      'pending',
    ]);
  } finally {
    release();
    await page.keyboard.up('y');
    await page.unrouteAll({ behavior: 'wait' });
  }

  await page.getByRole('button', { name: '返回点名记录', exact: true }).click();
  const resumed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/attendance' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '开始点名', exact: true }).click();
  expect((await (await resumed).json()).id).toBe(record.id);
  await expect(page).toHaveURL(new RegExp(`record=${record.id}`));
  await expect(
    currentStudent(page).getByRole('heading', { name: '学生乙', exact: true }),
  ).toBeVisible();
  const listed = await page.request.get(`/api/attendance?classId=${classroom.id}`);
  expect(listed.status()).toBe(200);
  expect(await listed.json()).toHaveLength(1);
});

test('切换点名记录后，迟到的详情响应不会覆盖当前记录', async ({ page, classroom }) => {
  const first = await startAttendance(page, classroom);
  for (const entry of first.entries) {
    const saved = await page.request.patch(`/api/attendance/${first.id}/entries/${entry.id}`, {
      headers: writeHeaders,
      data: { status: 'present' },
    });
    expect(saved.status()).toBe(200);
  }
  expect(
    (
      await page.request.post(`/api/attendance/${first.id}/complete`, { headers: writeHeaders })
    ).status(),
  ).toBe(200);
  const renamed = await page.request.patch(
    `/api/classes/${classroom.id}/students/${first.entries[0]!.studentId}`,
    { headers: writeHeaders, data: { name: '第二轮学生甲', studentNumber: '001', notes: '' } },
  );
  expect(renamed.status()).toBe(200);
  const started = await page.request.post('/api/attendance', {
    headers: writeHeaders,
    data: { classId: classroom.id, requestId: randomUUID() },
  });
  expect(started.status()).toBe(201);
  const second = (await started.json()) as AttendanceDetail;
  knownSessions.get(page)?.push(second.id);
  expect(second.id).not.toBe(first.id);
  await page.goto(`/attendance?class=${classroom.id}`);

  let release!: () => void;
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const firstDetailUrl = `**/api/attendance/${first.id}`;
  await page.route(firstDetailUrl, async (route) => {
    const response = await route.fetch();
    await gate;
    try {
      await route.fulfill({ response });
    } finally {
      finish();
    }
  });
  try {
    const requested = page.waitForRequest(firstDetailUrl);
    await page
      .getByRole('table', { name: '点名记录' })
      .getByRole('row')
      .filter({ hasText: '已完成' })
      .getByRole('button', { name: /查看.*的点名记录/ })
      .click();
    await requested;
    await page.getByRole('button', { name: '全部点名记录', exact: true }).click();
    await page
      .getByRole('table', { name: '点名记录' })
      .getByRole('row')
      .filter({ hasText: classroom.name })
      .filter({ hasText: '进行中' })
      .getByRole('button', { name: /查看.*的点名记录/ })
      .click();
    await expect(page).toHaveURL(new RegExp(`record=${second.id}`));
    await expect(
      currentStudent(page).getByRole('heading', { name: '第二轮学生甲', exact: true }),
    ).toBeVisible();
    release();
    await finished;
    await expect(page).toHaveURL(new RegExp(`record=${second.id}`));
    await expect(
      currentStudent(page).getByRole('heading', { name: '第二轮学生甲', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '完成点名', exact: true })).toBeDisabled();
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
});
