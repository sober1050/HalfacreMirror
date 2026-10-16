// Existing end-to-end business flows use the primary language.
import { test as base, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { Classroom } from '../../packages/contracts/src/index';

const headers = {
  Origin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
  'X-Requested-With': 'HalfacreMirror',
};
const drawButton = (page: Page) => page.getByRole('button', { name: '随机点名', exact: true });
const history = (page: Page) => page.getByRole('table', { name: '随机点名记录' });

const test = base.extend<{ classroom: Classroom }>({
  classroom: async ({ page }, use) => {
    if (!process.env.ADMIN_PASSWORD) throw new Error('请配置 ADMIN_PASSWORD。');
    await page.goto('/login');
    await page.getByLabel('登录名', { exact: true }).fill(process.env.ADMIN_USERNAME ?? 'admin');
    await page.getByLabel('密码', { exact: true }).fill(process.env.ADMIN_PASSWORD);
    const loggedIn = page.waitForResponse('**/api/auth/login');
    await page.getByRole('button', { name: '登录工作空间' }).click();
    expect((await loggedIn).status()).toBe(200);
    const created = await page.request.post('/api/classes', {
      headers,
      data: { name: `随机点名验收${randomUUID().slice(0, 8)}` },
    });
    expect(created.status()).toBe(201);
    const classroom = (await created.json()) as Classroom;
    try {
      for (const [index, name] of ['林小满', '陈星禾', '许知夏'].entries()) {
        const response = await page.request.post(`/api/classes/${classroom.id}/students`, {
          headers,
          data: { name, studentNumber: `00${index + 1}` },
        });
        expect(response.status()).toBe(201);
      }
      await use(classroom);
    } finally {
      await page.unrouteAll({ behavior: 'wait' });
      const removed = await page.request.delete(`/api/classes/${classroom.id}`, { headers });
      expect(removed.ok()).toBe(true);
      await page.request.post('/api/auth/logout', { headers });
    }
  },
});
test.use({ locale: 'zh-CN' });

async function openClass(page: Page, classroom: Classroom) {
  await page.goto('/random-roll-call');
  await page.getByRole('combobox', { name: '随机点名班级' }).click();
  await page.getByRole('option', { name: classroom.name, exact: true }).click();
  await expect(drawButton(page)).toBeEnabled();
}

async function pick(page: Page, count: number) {
  await drawButton(page).click();
  await expect(history(page).locator('time')).toHaveCount(count);
}

async function settleStage(page: Page) {
  await page.locator('.draw-stage').evaluate(async (element) => {
    const animations = element.getAnimations({ subtree: true });
    await Promise.all(
      animations
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
}

test('真实名册、三种主题、不重复耗尽、完全随机、刷新与重新打开恢复、手动重开', async ({
  page,
  classroom,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/') && request.method() !== 'GET') writes.push(request.url());
  });
  await openClass(page, classroom);
  await page.screenshot({
    path: testInfo.outputPath('random-default-desktop.png'),
    fullPage: true,
  });
  await pick(page, 1);
  const first = await history(page).getByRole('row').nth(1).textContent();
  await page.reload();
  await expect(history(page).getByRole('row').nth(1)).toHaveText(first!);
  await page.getByRole('button', { name: /星空抽卡/ }).click();
  await expect(page.getByRole('button', { name: /星空抽卡/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await pick(page, 2);
  await page.screenshot({ path: testInfo.outputPath('random-cosmos-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: /下一个是谁/ }).click();
  await pick(page, 3);
  await expect(drawButton(page)).toBeDisabled();
  await expect(page.getByText('还有 0 人未点到', { exact: true })).toBeVisible();
  const names = await history(page).getByRole('row').allTextContents();
  expect(
    ['林小满', '陈星禾', '许知夏'].every((name) => names.some((row) => row.includes(name))),
  ).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('random-apple-desktop.png'), fullPage: true });
  await page.getByRole('combobox', { name: '点名模式' }).click();
  await page.getByRole('option', { name: '完全随机', exact: true }).click();
  await pick(page, 4);
  await expect(drawButton(page)).toBeEnabled();
  await page.reload();
  await expect(history(page).getByRole('row')).toHaveCount(5);
  await expect(page.locator('.random-field .ant-select')).toContainText('完全随机');
  await expect(page.getByRole('button', { name: /下一个是谁/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // New page has no React state but shares persistent origin storage.
  const reopened = await page.context().newPage();
  await reopened.goto(page.url());
  await expect(history(reopened).getByRole('row')).toHaveCount(5);
  await reopened.close();
  await page.getByRole('button', { name: '重新开始本班点名', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '取消', exact: true }).click();
  await expect(history(page).getByRole('row')).toHaveCount(5);
  await page.getByRole('button', { name: '重新开始本班点名', exact: true }).click();
  await page.getByRole('button', { name: '确认重新开始', exact: true }).click();
  await expect(history(page).getByText('暂无抽取记录', { exact: true })).toBeVisible();
  await expect(history(page).locator('time')).toHaveCount(0);
  await page.reload();
  await expect(history(page).getByText('暂无抽取记录', { exact: true })).toBeVisible();
  await expect(history(page).locator('time')).toHaveCount(0);
  await expect(page.locator('.random-field .ant-select')).toContainText('完全随机');
  await expect(drawButton(page)).toBeEnabled();
  await pick(page, 1);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('动画中刷新不丢失，全屏点名和三主题移动端布局', async ({ page, classroom }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openClass(page, classroom);
  await page.getByRole('button', { name: /星空抽卡/ }).click();
  await drawButton(page).click();
  await expect(page.getByRole('button', { name: '正在随机点名…' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '更新名册', exact: true })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('random-cosmos-animation.png') });
  await page.reload();
  await expect(history(page).getByRole('row')).toHaveCount(2);
  await expect(page.getByText('还有 2 人未点到', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '全屏点名' }).click();
  await expect(page.getByRole('button', { name: '退出全屏' })).toBeVisible();
  expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  await settleStage(page);
  await page.screenshot({ path: testInfo.outputPath('random-fullscreen.png') });
  await page.getByRole('button', { name: '退出全屏' }).click();
  await page.getByRole('button', { name: '收起已点名单', exact: true }).click();
  await expect(history(page).getByRole('row')).toHaveCount(3);
  await page.getByRole('combobox', { name: '点名模式' }).click();
  await page.getByRole('option', { name: '完全随机', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [theme, filename] of [
    ['默认主题', 'default'],
    ['星空抽卡', 'cosmos'],
    ['下一个是谁', 'apple'],
  ]) {
    await page.getByRole('button', { name: new RegExp(theme!) }).click();
    await drawButton(page).click();
    await expect(drawButton(page)).toBeEnabled();
    await settleStage(page);
    await page.getByRole('region', { name: '随机点名舞台' }).scrollIntoViewIfNeeded();
    await expect(drawButton(page)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath(`random-${filename}-mobile.png`) });
  }
});
