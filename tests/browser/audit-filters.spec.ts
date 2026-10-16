import { sessionSnapshot } from './rbac-fixtures';
import { test, expect } from '@playwright/test';
import { fixtureAccess } from './rbac-fixtures';

for (const width of [1440, 390, 320]) {
  test(`audit dates keep incomplete input out of queries and reset it at ${width}px`, async ({
    page,
    context,
  }, testInfo) => {
    const queries: URL[] = [];
    await context.route(
      (url) => url.pathname.startsWith('/api/'),
      async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/auth/me')
          return route.fulfill({
            json: sessionSnapshot({
              id: '900719925474099312',
              username: 'teacher',
              displayName: '测试教师',
              roles: [],
              ...fixtureAccess(['workspace', 'audit']),
              isAdmin: true,
            }),
          });
        if (url.pathname === '/api/audit/events') {
          queries.push(url);
          return route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } });
        }
        return route.fulfill({ json: [] });
      },
    );
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/audit');
    await expect(page.getByRole('region', { name: '审计日志', exact: true })).toHaveAttribute(
      'aria-busy',
      'false',
    );
    let expectedQueries = queries.length;
    const start = page.getByLabel('开始时间', { exact: true });
    const search = page.getByRole('button', { name: '查询日志', exact: true });
    const reset = page.getByRole('button', { name: '重置搜索条件', exact: true });
    const submit = async () => {
      // On phones the open calendar covers the toolbar; dismiss it without confirming a value.
      if (width < 720) await page.locator('.topbar-current').click();
      await search.click();
    };
    await expect(page.getByRole('search')).toHaveAttribute('novalidate', '');

    await start.fill('2026:10:14 09:30:05');
    const popup = page.locator('.ant-picker-dropdown:visible');
    await expect(popup).toBeVisible();
    await expect(popup.locator('.ant-picker-date-panel')).toBeVisible();
    await expect(popup.locator('.ant-picker-time-panel')).toBeVisible();
    const bounds = await popup.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(900);
    await page.screenshot({ path: testInfo.outputPath(`date-picker-${width}.png`) });
    await submit();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    expect(queries.at(-1)?.searchParams.get('from')).toBe('2026-10-14T01:30:05.000Z');

    await start.click();
    await popup.getByTitle('2026-10-15', { exact: true }).click();
    const timeColumns = popup.locator('.ant-picker-time-panel-column');
    await timeColumns.nth(0).getByText('10', { exact: true }).click();
    await timeColumns.nth(1).getByText('45', { exact: true }).click();
    await timeColumns.nth(2).getByText('20', { exact: true }).click();
    await submit();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    expect(queries.at(-1)?.searchParams.get('from')).toBe('2026-10-15T02:45:20.000Z');

    await page.getByLabel('结束时间（不含）', { exact: true }).fill('2026:10:16 00:00:00');
    await submit();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    expect(queries.at(-1)?.searchParams.get('to')).toBe('2026-10-15T16:00:00.000Z');

    await start.fill('2026:10:');
    await popup.getByTitle('2026-10-16', { exact: true }).hover();
    await submit();
    await expect(start).toHaveValue('2026:10:');
    await expect(page.getByRole('alert')).toContainText('开始时间： 输入格式不正确');
    expect(queries).toHaveLength(expectedQueries);

    await start.fill('2026:02:30 09:30:05');
    await submit();
    await expect(page.getByRole('alert')).toContainText('开始时间： 输入格式不正确');
    expect(queries).toHaveLength(expectedQueries);

    await reset.click();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    await expect(start).toHaveValue('');
    await submit();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    expect(queries.at(-1)?.searchParams.has('from')).toBe(false);

    await start.fill('2026:10:14 09:30:05');
    await submit();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    await start.hover();
    await page.getByRole('button', { name: '清除', exact: true }).click();
    await submit();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    expect(queries.at(-1)?.searchParams.has('from')).toBe(false);

    if (width === 390) {
      await start.fill('2026:10:14 09:30:05');
      await submit();
      const dateInput = page.getByRole('search').locator('.ant-picker-input input').first();
      for (const [language, now] of [
        ['English', 'Now'],
        ['日本語', '現在時刻'],
      ]) {
        await page.locator('.language-selector').click();
        await page.getByRole('option', { name: language, exact: true }).click();
        await dateInput.click();
        await expect(dateInput).toHaveValue('2026:10:14 09:30:05');
        await expect(popup.getByText(now, { exact: true })).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath(`date-picker-${language}.png`) });
        await expect(popup).toBeVisible();
        await page.locator('.topbar-current').click();
      }
    }
  });
}
