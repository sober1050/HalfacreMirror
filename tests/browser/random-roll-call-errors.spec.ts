import { sessionSnapshot } from './rbac-fixtures';
// Existing end-to-end business flows use the primary language.
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
test.use({ locale: 'zh-CN' });
import { fixtureAccess } from './rbac-fixtures';
import type {
  Classroom,
  RandomRollCallStudent,
  SessionUser,
} from '../../packages/contracts/src/index';
import {
  randomRollCallStorageKey,
  type RandomRollCallState,
} from '../../apps/web/src/pages/random-roll-call/state';

const firstClass: Classroom = {
  id: '910000000000000010',
  name: '边界一班',
  studentCount: 3,
  createdAt: '2026-10-01T00:00:00.000Z',
};
const secondClass: Classroom = {
  ...firstClass,
  id: '910000000000000011',
  name: '边界二班',
};
const firstRoster: RandomRollCallStudent[] = ['边界甲', '边界乙', '边界丙'].map((name, index) => ({
  id: String(921000000000000000n + BigInt(index)),
  name,
  studentNumber: `00${index + 1}`,
}));
const secondRoster: RandomRollCallStudent[] = ['第二班甲', '第二班乙', '第二班丙'].map(
  (name, index) => ({
    id: String(922000000000000000n + BigInt(index)),
    name,
    studentNumber: `10${index + 1}`,
  }),
);

function user(id = '910000000000000000'): SessionUser {
  return {
    id,
    username: id,
    displayName: id === '910000000000000000' ? '边界教师甲' : '边界教师乙',
    roles: [{ id: '910000000000000009', code: 'teacher', name: '教师', builtIn: true }],
    ...fixtureAccess(['workspace', 'random-roll-call']),
    isAdmin: false,
  };
}

async function mockApi(context: BrowserContext) {
  const session = { current: user(), unexpectedWrites: [] as string[] };
  await context.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() !== 'GET') {
        session.unexpectedWrites.push(`${request.method()} ${path}`);
        await route.fulfill({
          status: 500,
          json: { code: 'UNEXPECTED_WRITE', traceId: 'browser-test' },
        });
      } else if (path === '/api/auth/me') {
        await route.fulfill({ json: sessionSnapshot(session.current) });
      } else if (path === '/api/random-roll-call/classes') {
        await route.fulfill({ json: [firstClass, secondClass] });
      } else if (path === `/api/random-roll-call/classes/${firstClass.id}/students`) {
        await route.fulfill({ json: firstRoster });
      } else if (path === `/api/random-roll-call/classes/${secondClass.id}/students`) {
        await route.fulfill({ json: secondRoster });
      } else {
        await route.fulfill({
          status: 404,
          json: { code: 'UNEXPECTED_PATH', traceId: 'browser-test' },
        });
      }
    },
  );
  return session;
}

const stage = (page: Page) => page.locator('.random-panel');
const records = (page: Page) => page.getByRole('table', { name: '随机点名记录' });
const drawButton = (page: Page) => page.getByRole('button', { name: '随机点名', exact: true });
const summary = (page: Page, count: number) =>
  page.getByText(`共 ${count} 次 · 点到 ${count} 人`, { exact: true });
const storageKey = randomRollCallStorageKey('910000000000000000', firstClass.id);

async function openClass(page: Page, classroom = firstClass) {
  await page.goto(`/random-roll-call?class=${classroom.id}`);
  await expect(
    stage(page).getByRole('heading', { name: classroom.name, exact: true }),
  ).toBeVisible();
}

async function storedHistory(page: Page, key = storageKey) {
  return page.evaluate((storageKey) => {
    const raw = localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw).history as { id: string; name: string; drawId: string }[]) : [];
  }, key);
}

async function resetClass(page: Page) {
  await page.getByRole('button', { name: '重新开始本班点名', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '重新开始本班点名？' });
  await dialog.getByRole('button', { name: '确认重新开始', exact: true }).click();
  await expect(dialog).not.toBeVisible();
}

async function seedRepeatedDraws(page: Page) {
  const value: RandomRollCallState = {
    version: 2,
    mode: 'random',
    theme: 'default',
    history: [firstRoster[0], firstRoster[1], firstRoster[0]].map((student, index) => ({
      ...student,
      drawId: `saved-draw-${index}`,
      drawnAt: `2026-10-01T00:00:0${index}.000Z`,
    })),
  };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), {
    key: storageKey,
    value,
  });
  return value.history;
}

async function expectNativeFullscreen(page: Page) {
  await expect
    .poll(() => stage(page).evaluate((element) => document.fullscreenElement === element))
    .toBe(true);
}

async function expectFullWidthFits(page: Page) {
  expect(
    await stage(page).evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return (
        bounds.left >= 0 && bounds.right <= innerWidth + 1 && element.scrollWidth <= innerWidth
      );
    }),
  ).toBe(true);
}

async function expectRestartAboveStage(page: Page) {
  const restart = stage(page).getByRole('button', { name: '重新开始本班点名', exact: true });
  await restart.scrollIntoViewIfNeeded();
  await expect(restart).toBeInViewport();
  const controlBounds = await restart.boundingBox();
  const sceneBounds = await stage(page).locator('.draw-stage').boundingBox();
  expect(controlBounds).not.toBeNull();
  expect(sceneBounds).not.toBeNull();
  expect(controlBounds!.y + controlBounds!.height).toBeLessThanOrEqual(sceneBounds!.y);
}

for (const width of [1440, 390]) {
  test(`${width}px 历史搜索不改变本轮已点名单和全屏统计`, async ({ page, context }, testInfo) => {
    const session = await mockApi(context);
    const previous = await seedRepeatedDraws(page);
    await page.setViewportSize({ width, height: 900 });
    await openClass(page);
    const table = page.locator('.data-table');
    const search = table.getByRole('searchbox', { name: '搜索随机点名记录', exact: true });
    await search.fill('边界乙');
    await table.getByRole('button', { name: '查询列表', exact: true }).click();
    await expect(records(page).locator('tbody tr[data-row-key]')).toHaveCount(1);
    await expect(table.locator('.table-pagination')).toContainText('共 1 次 · 点到 1 人');

    const roster = page.getByRole('complementary', { name: '已点名单', exact: true });
    const people = roster.getByRole('listitem');
    await page.getByRole('button', { name: '查看已点名单', exact: true }).click();
    await expect(roster).toContainText('已点到 2 人 · 共 3 次');
    await expect(people).toHaveCount(2);
    await expect(people.nth(0)).toContainText('边界甲');
    await expect(people.nth(0)).toContainText('2 次');
    await expect(people.nth(1)).toContainText('边界乙');
    await roster.getByRole('button', { name: '关闭已点名单，返回点名', exact: true }).click();

    await search.fill('没有匹配的学生');
    await table.getByRole('button', { name: '查询列表', exact: true }).click();
    await expect(records(page).locator('tbody tr[data-row-key]')).toHaveCount(0);
    await expect(table.locator('.table-pagination')).toContainText('共 0 次 · 点到 0 人');
    await page.getByRole('button', { name: '全屏点名', exact: true }).click();
    await expectNativeFullscreen(page);
    if (width < 960) await page.getByRole('button', { name: '查看已点名单', exact: true }).click();
    await expect(roster).toBeInViewport();
    await expect(roster).toContainText('已点到 2 人 · 共 3 次');
    await expect(people).toHaveCount(2);
    await expect(people.nth(0)).toContainText('边界甲');
    await expect(people.nth(0)).toContainText('2 次');
    await page.screenshot({ path: testInfo.outputPath('history-filter-roster.png') });
    expect(await storedHistory(page)).toEqual(previous);
    expect(session.unexpectedWrites).toEqual([]);
  });
}

test('桌面原生全屏可以切换模式、查看合并名单和取消或确认重新开始', async ({
  page,
  context,
}, testInfo) => {
  const session = await mockApi(context);
  const previous = await seedRepeatedDraws(page);
  await page.setViewportSize({ width: 1200, height: 800 });
  await openClass(page);
  await expectRestartAboveStage(page);
  const restart = stage(page).getByRole('button', { name: '重新开始本班点名', exact: true });
  await page.screenshot({ path: testInfo.outputPath('random-controls-desktop.png') });
  await page.getByRole('button', { name: '全屏点名', exact: true }).click();
  await expectNativeFullscreen(page);
  await expect(restart).toBeInViewport();

  await page.getByRole('combobox', { name: '点名模式' }).click();
  const uniqueMode = page.getByRole('option', { name: '不重复点名', exact: true });
  await expect(uniqueMode).toBeVisible();
  expect(
    await uniqueMode.evaluate((element) => document.fullscreenElement?.contains(element)),
  ).toBe(true);
  await uniqueMode.click();
  await expect(page.locator('.random-field .ant-select')).toContainText('不重复点名');
  await expect(stage(page)).toContainText('还有 1 人未点到');
  await expectNativeFullscreen(page);

  await expect(page.getByRole('button', { name: '收起已点名单', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const roster = page.getByRole('complementary', { name: '已点名单', exact: true });
  await expect(roster).toBeInViewport();
  await expect(roster).toContainText('已点到 2 人 · 共 3 次');
  const people = roster
    .getByRole('list', { name: '本轮已点同学', exact: true })
    .getByRole('listitem');
  await expect(people).toHaveCount(2);
  await expect(people.nth(0)).toContainText('边界甲');
  await expect(people.nth(0)).toContainText('2 次');
  await expect(people.nth(1)).toContainText('边界乙');
  await expect(people.nth(1)).toContainText('1 次');
  await expect(drawButton(page)).toBeInViewport();
  await expectFullWidthFits(page);
  await page.screenshot({ path: testInfo.outputPath('random-controls-desktop-fullscreen.png') });

  await restart.click();
  const dialog = page.getByRole('dialog', { name: '重新开始本班点名？' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => document.fullscreenElement?.contains(element))).toBe(
    true,
  );
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expectNativeFullscreen(page);
  expect(await storedHistory(page)).toEqual(previous);
  await expect(restart).toBeFocused();

  await restart.click();
  await dialog.getByRole('button', { name: '确认重新开始', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expectNativeFullscreen(page);
  await expect(roster).toContainText('已点到 0 人 · 共 0 次');
  await expect(roster).toContainText('暂无抽取记录');
  expect(await storedHistory(page)).toEqual([]);
  await expect(page.locator('.random-field .ant-select')).toContainText('不重复点名');
  await expect(stage(page)).toContainText('还有 3 人未点到');
  await page.getByRole('button', { name: '退出全屏', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  expect(session.unexpectedWrites).toEqual([]);
});

test('手机原生全屏保留顶部重开入口，名单可以关闭并返回点名', async ({
  page,
  context,
}, testInfo) => {
  await mockApi(context);
  await seedRepeatedDraws(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openClass(page);
  await expectRestartAboveStage(page);
  await page.screenshot({ path: testInfo.outputPath('random-controls-mobile.png') });
  await page.getByRole('button', { name: '全屏点名', exact: true }).click();
  await expectNativeFullscreen(page);
  const restart = stage(page).getByRole('button', { name: '重新开始本班点名', exact: true });
  await expect(restart).toBeInViewport();
  await expect(drawButton(page)).toBeInViewport();
  await expectFullWidthFits(page);
  await page.screenshot({ path: testInfo.outputPath('random-controls-mobile-fullscreen.png') });

  await page.getByRole('button', { name: '查看已点名单', exact: true }).click();
  const roster = page.getByRole('complementary', { name: '已点名单', exact: true });
  await expect(roster).toBeInViewport();
  await expect(roster.getByText('边界甲', { exact: true })).toBeInViewport();
  await expect(restart).toBeInViewport();
  await expectFullWidthFits(page);
  await page.screenshot({ path: testInfo.outputPath('random-roster-mobile-fullscreen.png') });
  await roster.getByRole('button', { name: '关闭已点名单，返回点名', exact: true }).click();
  await expect(roster).not.toBeVisible();
  await expect(page.getByRole('button', { name: '查看已点名单', exact: true })).toBeFocused();
  await expect(drawButton(page)).toBeInViewport();
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  expect(await storedHistory(page)).toHaveLength(4);

  await expect(restart).toBeInViewport();
  await restart.click();
  const dialog = page.getByRole('dialog', { name: '重新开始本班点名？' });
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeInViewport();
  await expect(dialog.getByRole('button', { name: '确认重新开始', exact: true })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('random-reset-mobile-fullscreen.png') });
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expectNativeFullscreen(page);
  expect(await storedHistory(page)).toHaveLength(4);
  for (const [name, filename] of [
    ['星空抽卡', 'cosmos'],
    ['下一个是谁', 'apple'],
  ]) {
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await expect(drawButton(page)).toBeInViewport();
    await expect(stage(page).locator('.draw-student-name')).toBeInViewport();
    await expect(restart).toBeInViewport();
    await expectFullWidthFits(page);
    await page.screenshot({
      path: testInfo.outputPath(`random-${filename}-mobile-fullscreen.png`),
    });
  }
});

test('手机窗口全屏中 Esc 先关闭模式菜单或重开弹窗，名单返回后仍可点名', async ({
  page,
  context,
}, testInfo) => {
  await mockApi(context);
  const previous = await seedRepeatedDraws(page);
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new Error('模拟全屏不可用'));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openClass(page);
  await page.getByRole('button', { name: '全屏点名', exact: true }).click();
  await expect(stage(page)).toHaveClass(/random-expanded/);
  await expect(drawButton(page)).toBeInViewport();

  const mode = page.getByRole('combobox', { name: '点名模式' });
  await mode.click();
  await expect(page.getByRole('option', { name: '不重复点名', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option', { name: '不重复点名', exact: true })).not.toBeVisible();
  await expect(stage(page)).toHaveClass(/random-expanded/);
  await expect(mode).toBeFocused();

  const restart = stage(page).getByRole('button', { name: '重新开始本班点名', exact: true });
  await expect(restart).toBeInViewport();
  await restart.click();
  const dialog = page.getByRole('dialog', { name: '重新开始本班点名？' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(stage(page)).toHaveClass(/random-expanded/);
  await expect(restart).toBeFocused();
  expect(await storedHistory(page)).toEqual(previous);

  await page.getByRole('button', { name: '查看已点名单', exact: true }).click();
  const roster = page.getByRole('complementary', { name: '已点名单', exact: true });
  await expect(roster.getByText('边界甲', { exact: true })).toBeInViewport();
  await expectFullWidthFits(page);
  await page.screenshot({
    path: testInfo.outputPath('random-roster-mobile-window-fullscreen.png'),
  });
  await roster.getByRole('button', { name: '关闭已点名单，返回点名', exact: true }).click();
  await expect(page.getByRole('button', { name: '查看已点名单', exact: true })).toBeFocused();
  await expect(drawButton(page)).toBeInViewport();
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  expect(await storedHistory(page)).toHaveLength(4);
  await page.keyboard.press('Escape');
  await expect(stage(page)).not.toHaveClass(/random-expanded/);
  await expect(page.getByRole('button', { name: '全屏点名', exact: true })).toBeFocused();
});

test('横屏和低高度窗口全屏可以滚动查看结果并操作顶部重新开始', async ({
  page,
  context,
}, testInfo) => {
  await mockApi(context);
  await seedRepeatedDraws(page);
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new Error('模拟全屏不可用'));
  });
  for (const viewport of [
    { width: 667, height: 375 },
    { width: 320, height: 320 },
  ]) {
    await page.setViewportSize(viewport);
    await openClass(page);
    await page.getByRole('button', { name: '全屏点名', exact: true }).click();
    await expect(stage(page)).toHaveClass(/random-expanded/);
    expect(
      await stage(page)
        .locator('.random-presentation')
        .evaluate((element) => element.clientHeight),
    ).toBeGreaterThan(0);
    expect(
      await stage(page)
        .locator('.draw-stage')
        .evaluate((element) => element.clientHeight),
    ).toBeGreaterThanOrEqual(300);
    await drawButton(page).scrollIntoViewIfNeeded();
    await expect(drawButton(page)).toBeInViewport();
    await drawButton(page).click();
    await expect(drawButton(page)).toBeEnabled();
    expect(await storedHistory(page)).toHaveLength(4);
    const result = stage(page).locator('.draw-student-name');
    await result.scrollIntoViewIfNeeded();
    await expect(result).toBeInViewport();
    await page.screenshot({
      path: testInfo.outputPath(`random-result-${viewport.width}x${viewport.height}.png`),
    });

    const restart = stage(page).getByRole('button', { name: '重新开始本班点名', exact: true });
    await restart.scrollIntoViewIfNeeded();
    await expect(restart).toBeInViewport();
    await expectFullWidthFits(page);
    await page.screenshot({
      path: testInfo.outputPath(`random-controls-${viewport.width}x${viewport.height}.png`),
    });
    await restart.click();
    const dialog = page.getByRole('dialog', { name: '重新开始本班点名？' });
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(stage(page)).toHaveClass(/random-expanded/);
    expect(await storedHistory(page)).toHaveLength(4);
    await page.keyboard.press('Escape');
    await expect(stage(page)).not.toHaveClass(/random-expanded/);
  }
});

test('损坏本地记录阻止抽取且不自动清空，确认重开后可以恢复', async ({ page, context }) => {
  const session = await mockApi(context);
  await page.addInitScript((key) => localStorage.setItem(key, '{broken-json'), storageKey);
  await openClass(page);
  await expect(page.getByRole('alert')).toContainText('已损坏');
  await expect(drawButton(page)).toBeDisabled();
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe('{broken-json');
  await expect(summary(page, 0)).toBeVisible();
  await resetClass(page);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(drawButton(page)).toBeEnabled();
  expect(await storedHistory(page)).toEqual([]);
  await drawButton(page).click();
  await expect(summary(page, 1)).toBeVisible();
  await expect(drawButton(page)).toBeEnabled();
  expect(await storedHistory(page)).toHaveLength(1);
  expect(session.unexpectedWrites).toEqual([]);
});

test('浏览器配额失败不展示新抽签结果、不跳过学生，也不覆盖已保存记录', async ({
  page,
  context,
}) => {
  await mockApi(context);
  await openClass(page);
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  const previous = await storedHistory(page);
  expect(previous).toHaveLength(1);
  await expect(records(page).getByText(previous[0].name, { exact: true })).toBeVisible();

  const originalSetItem = await page.evaluateHandle(() => Storage.prototype.setItem);
  await page.evaluate(
    ({ original, key }) => {
      Storage.prototype.setItem = function (name: string, value: string) {
        if (name === key) throw new DOMException('模拟配额不足', 'QuotaExceededError');
        original.call(this, name, value);
      };
    },
    { original: originalSetItem, key: storageKey },
  );
  await drawButton(page).click();
  await expect(page.getByRole('alert')).toContainText('未能保存');
  await expect(drawButton(page)).toBeDisabled();
  await expect(summary(page, 1)).toBeVisible();
  await expect(stage(page)).toContainText('还有 2 人未点到');
  await expect(records(page).getByText(previous[0].name, { exact: true })).toBeVisible();
  expect(await storedHistory(page)).toEqual(previous);

  await page.evaluate((original) => {
    Storage.prototype.setItem = original;
  }, originalSetItem);
  await page.getByRole('alert').getByRole('button', { name: '重试', exact: true }).click();
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  await expect(summary(page, 2)).toBeVisible();
  expect(new Set((await storedHistory(page)).map((entry) => entry.id)).size).toBe(2);
});

test('当前账户改变后同班记录立即隔离，切回原账户仍保留原来的抽签', async ({ page, context }) => {
  const session = await mockApi(context);
  await openClass(page);
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  const original = await storedHistory(page);
  expect(original).toHaveLength(1);

  session.current = user('910000000000000001');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.user-menu[aria-label="边界教师乙的账户菜单"]')).toBeVisible();
  await expect(summary(page, 0)).toBeVisible();
  await expect(stage(page)).toContainText('还有 3 人未点到');
  expect(
    await storedHistory(page, randomRollCallStorageKey('910000000000000001', firstClass.id)),
  ).toEqual([]);
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  expect(
    await storedHistory(page, randomRollCallStorageKey('910000000000000001', firstClass.id)),
  ).toHaveLength(1);
  expect(await storedHistory(page)).toEqual(original);

  session.current = user();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.user-menu[aria-label="边界教师甲的账户菜单"]')).toBeVisible();
  await expect(summary(page, 1)).toBeVisible();
  await expect(records(page).getByText(original[0].name, { exact: true })).toBeVisible();
});

test('旧班名册迟到不会覆盖新班，抽取只使用当前选中班级', async ({ page, context }) => {
  await mockApi(context);
  let release!: () => void;
  let requested!: () => void;
  const received = new Promise<void>((resolve) => {
    requested = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/random-roll-call/classes/${firstClass.id}/students`, async (route) => {
    requested();
    await held;
    await route.fulfill({ json: firstRoster }).catch(() => {});
  });
  await page.goto(`/random-roll-call?class=${firstClass.id}`);
  await received;
  await page.getByRole('combobox', { name: '随机点名班级', exact: true }).click();
  await page.getByRole('option', { name: secondClass.name, exact: true }).click();
  await expect(
    stage(page).getByRole('heading', { name: secondClass.name, exact: true }),
  ).toBeVisible();
  release();
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  const history = await storedHistory(
    page,
    randomRollCallStorageKey('910000000000000000', secondClass.id),
  );
  expect(history).toHaveLength(1);
  expect(secondRoster.map((student) => student.id)).toContain(history[0].id);
  await expect(records(page).getByText(history[0].name, { exact: true })).toBeVisible();
  await expect(
    stage(page).getByRole('heading', { name: secondClass.name, exact: true }),
  ).toBeVisible();
  expect(await storedHistory(page)).toEqual([]);
});

test('原生全屏拒绝时降级为窗口全屏，Esc 恢复布局和焦点', async ({ page, context }) => {
  await mockApi(context);
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new Error('模拟全屏不可用'));
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openClass(page);
  await page.getByRole('button', { name: '全屏点名', exact: true }).click();
  await expect(stage(page)).toHaveClass(/random-expanded/);
  await expect(stage(page)).toContainText('已展开为窗口全屏');
  await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(stage(page)).not.toHaveClass(/random-expanded/);
  await expect(page.getByRole('button', { name: '全屏点名', exact: true })).toBeFocused();
  await drawButton(page).click();
  await expect(drawButton(page)).toBeEnabled();
  await expect(summary(page, 1)).toBeVisible();
  expect(errors).toEqual([]);
});

test('跨标签在动画中追加和重开后，动画结束会同步最新本地进度', async ({ page, context }) => {
  await mockApi(context);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openClass(page);
  await page.getByRole('button', { name: /星空抽卡/ }).click();
  const other = await context.newPage();
  await openClass(other);

  await drawButton(page).click();
  await expect(page.getByRole('button', { name: '正在随机点名…', exact: true })).toBeVisible();
  await drawButton(other).click();
  await expect(drawButton(other)).toBeEnabled();
  await expect(summary(other, 2)).toBeVisible();
  await expect(drawButton(page)).toBeEnabled();
  await expect(summary(page, 2)).toBeVisible();
  expect(new Set((await storedHistory(page)).map((entry) => entry.id)).size).toBe(2);

  await drawButton(page).click();
  await expect(page.getByRole('button', { name: '正在随机点名…', exact: true })).toBeVisible();
  await resetClass(other);
  await expect(summary(other, 0)).toBeVisible();
  await expect(drawButton(page)).toBeEnabled();
  await expect(summary(page, 0)).toBeVisible();
  await expect(stage(page)).toContainText('还有 3 人未点到');
  expect(await storedHistory(page)).toEqual([]);
});

test('等待跨标签锁时禁止刷新名册，切班后取消旧班待执行抽签', async ({ page, context }) => {
  await mockApi(context);
  await openClass(page);
  const holder = await context.newPage();
  await openClass(holder);
  const unlock = await holder.evaluateHandle(async (key) => {
    let release!: () => void;
    let acquired!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const granted = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    void navigator.locks.request(key, async () => {
      acquired();
      await held;
    });
    await granted;
    return release;
  }, storageKey);

  await drawButton(page).click();
  await expect(drawButton(page)).toBeDisabled();
  await expect(page.getByRole('button', { name: '更新名册', exact: true })).toBeDisabled();
  await page.getByRole('combobox', { name: '随机点名班级', exact: true }).click();
  await page.getByRole('option', { name: secondClass.name, exact: true }).click();
  await expect(
    stage(page).getByRole('heading', { name: secondClass.name, exact: true }),
  ).toBeVisible();
  await holder.evaluate((release) => release(), unlock);
  // Acquiring this lock after releasing the holder proves the old queued callback has drained.
  await holder.evaluate((key) => navigator.locks.request(key, () => {}), storageKey);
  expect(await storedHistory(page)).toEqual([]);
  await expect(summary(page, 0)).toBeVisible();
  await expect(drawButton(page)).toBeEnabled();
});
