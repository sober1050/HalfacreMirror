import { test, expect } from '@playwright/test';

for (const width of [1440, 390]) {
  test(`audit dates keep incomplete input out of queries and reset it at ${width}px`, async ({
    page,
    context,
  }) => {
    const queries: URL[] = [];
    await context.route(
      (url) => url.pathname.startsWith('/api/'),
      async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/auth/me')
          return route.fulfill({
            json: {
              id: '900719925474099312',
              username: 'teacher',
              displayName: '测试教师',
              roles: [],
              menuIds: ['workspace', 'audit'],
              permissions: [],
              isAdmin: true,
            },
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
    await expect(page.getByRole('search')).toHaveAttribute('novalidate', '');

    await start.fill('2026-10-14T09:30');
    await search.click();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    expect(queries.at(-1)?.searchParams.get('from')).toBe('2026-10-14T01:30:00.000Z');

    await reset.click();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    await start.fill('2026-10-14T09:30');
    await start.focus();
    for (let index = 0; index < 6; index += 1) await start.press('ArrowLeft');
    await start.press('Backspace');
    await expect(start).toHaveValue('');
    await expect
      .poll(() => start.evaluate((element: HTMLInputElement) => element.validity.badInput))
      .toBe(true);
    await search.click();
    await expect(page.getByRole('alert')).toContainText('开始时间： 输入格式不正确');
    expect(queries).toHaveLength(expectedQueries);

    await reset.click();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    await expect(start).toHaveValue('');
    expect(await start.evaluate((element: HTMLInputElement) => element.validity.badInput)).toBe(
      false,
    );
    await search.click();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    expect(queries.at(-1)?.searchParams.has('from')).toBe(false);

    await start.fill('2026-10-14T09:30');
    await start.fill('');
    await search.click();
    await expect.poll(() => queries.length).toBe(++expectedQueries);
    expect(queries.at(-1)?.searchParams.has('from')).toBe(false);
  });
}
