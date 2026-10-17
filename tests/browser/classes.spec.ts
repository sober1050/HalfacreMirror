// Existing end-to-end business flows use the primary language.
import { test, expect, type Page } from '@playwright/test';
test.use({ locale: 'zh-CN' });
import { readFile } from 'node:fs/promises';
import type { Classroom, Student } from '../../packages/contracts/src/index';
import {
  readStudentWorkbook,
  writeStudentWorkbook,
} from '../../apps/web/src/pages/classes/transfer/workbook';

const writeHeaders = {
  Origin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
  'X-Requested-With': 'HalfacreMirror',
};
const classList = (page: Page) => page.getByRole('navigation', { name: '班级列表' });
const dialog = (page: Page) => page.getByRole('dialog');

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
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
  await expect(page.getByRole('banner')).toBeVisible();
  const navigationToggle = page.getByRole('button', { name: '打开导航菜单', exact: true });
  if (await navigationToggle.isVisible()) await navigationToggle.click();
  await page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '班级管理', exact: true })
    .click();
  await expect(classList(page)).toBeVisible();
}

test.afterEach(async ({ page }, testInfo) => {
  await page.unrouteAll({ behavior: 'wait' });
  const prefix = testInfo.annotations.find(
    (item) => item.type === 'temporary-classes',
  )?.description;
  if (prefix) {
    const response = await page.request.get(
      `/api/classes?${new URLSearchParams({ search: prefix })}`,
    );
    expect(response.status()).toBe(200);
    for (const classroom of (await response.json()) as Classroom[]) {
      if (!classroom.name.startsWith(prefix)) continue;
      const deleted = await page.request.delete(`/api/classes/${classroom.id}`, {
        headers: writeHeaders,
      });
      expect(deleted.ok()).toBe(true);
    }
  }
  await page.request.post('/api/auth/logout', { headers: writeHeaders });
});

test('左侧班级、学生增删改查、持久化与移动端布局', async ({ page }, testInfo) => {
  const prefix = `班级验收${Date.now()}`;
  const first = `${prefix}一班`;
  const second = `${prefix}二班`;
  const renamed = `${prefix}新一班`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  testInfo.annotations.push({ type: 'temporary-classes', description: prefix });

  async function createClass(name: string) {
    await page.getByRole('button', { name: '创建班级', exact: true }).click();
    await dialog(page).getByLabel('班级名称', { exact: true }).fill(name);
    await dialog(page).getByRole('button', { name: '创建班级', exact: true }).click();
    await expect(dialog(page)).not.toBeVisible();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await createClass(first);
  const firstId = new URL(page.url()).searchParams.get('class')!;
  await createClass(second);
  await classList(page)
    .getByRole('button', { name: `${first} 0 人`, exact: true })
    .click();
  await expect(page.getByRole('heading', { name: first, exact: true })).toBeVisible();
  const left = await page.getByRole('complementary', { name: '我的班级' }).boundingBox();
  const right = await page.getByRole('region', { name: '班级详情' }).boundingBox();
  expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);

  await page.getByRole('button', { name: '添加学生', exact: true }).click();
  await dialog(page).getByLabel('姓名', { exact: true }).fill('只填姓名');
  await dialog(page).getByRole('button', { name: '添加学生', exact: true }).click();
  await expect(dialog(page)).not.toBeVisible();
  await expect(page.getByRole('table').getByText('只填姓名', { exact: true })).toBeVisible();
  await expect(
    classList(page).getByRole('button', { name: `${first} 1 人`, exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: '添加学生', exact: true }).click();
  await dialog(page).getByLabel('姓名', { exact: true }).fill('完整信息');
  await dialog(page).getByLabel('学号', { exact: true }).fill('001');
  await dialog(page).getByLabel('备注', { exact: true }).fill('喜欢阅读\n数学小组');
  await dialog(page).getByRole('button', { name: '添加学生', exact: true }).click();
  await expect(dialog(page)).not.toBeVisible();
  await expect(page.getByRole('table').getByText('001', { exact: true })).toBeVisible();
  await expect(
    classList(page).getByRole('button', { name: `${first} 2 人`, exact: true }),
  ).toBeVisible();

  await page.getByLabel('搜索学生', { exact: true }).fill('数学小组');
  await page.getByRole('button', { name: '查询学生', exact: true }).click();
  await expect(page.getByRole('table').getByText('完整信息', { exact: true })).toBeVisible();
  await expect(page.getByRole('table').getByText('只填姓名', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '重置搜索条件', exact: true }).click();
  await expect(page.getByRole('table').getByText('只填姓名', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '编辑学生完整信息', exact: true }).click();
  await dialog(page).getByLabel('姓名', { exact: true }).fill('已修改姓名');
  await dialog(page).getByLabel('学号', { exact: true }).fill('');
  await dialog(page).getByLabel('备注', { exact: true }).fill('');
  await dialog(page).getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(dialog(page)).not.toBeVisible();
  await expect(page.getByRole('table').getByText('已修改姓名', { exact: true })).toBeVisible();
  await expect(page.getByRole('table').getByText('001', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: '编辑班级', exact: true }).click();
  await dialog(page).getByLabel('班级名称', { exact: true }).fill(renamed);
  await dialog(page).getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(dialog(page)).not.toBeVisible();
  await expect(page.getByRole('heading', { name: renamed, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: renamed, exact: true })).toBeVisible();
  await expect(page.getByRole('table').getByText('已修改姓名', { exact: true })).toBeVisible();
  const studentsResponse = await page.request.get(`/api/classes/${firstId}/students`);
  const students = (await studentsResponse.json()) as Student[];
  expect(students.find((student) => student.name === '已修改姓名')).toMatchObject({
    studentNumber: '',
    notes: '',
  });
  await page.screenshot({ path: testInfo.outputPath('classes-desktop.png') });

  await classList(page)
    .getByRole('button', { name: `${second} 0 人`, exact: true })
    .click();
  await expect(page.getByRole('table').getByText('暂无学生')).toBeVisible();
  await expect(page.getByRole('table').getByText('只填姓名', { exact: true })).toHaveCount(0);
  await classList(page)
    .getByRole('button', { name: `${renamed} 2 人`, exact: true })
    .click();
  await expect(page.getByRole('table').getByText('只填姓名', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '删除学生只填姓名', exact: true }).click();
  await dialog(page).getByRole('button', { name: '取消', exact: true }).click();
  await expect(page.getByRole('table').getByText('只填姓名', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '删除学生只填姓名', exact: true }).click();
  await dialog(page).getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(dialog(page)).not.toBeVisible();
  await expect(
    classList(page).getByRole('button', { name: `${renamed} 1 人`, exact: true }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('table').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('classes-mobile.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '删除班级', exact: true }).click();
  await expect(dialog(page)).toContainText('班内全部学生将一并删除');
  await dialog(page).getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(dialog(page)).not.toBeVisible();
  await expect(classList(page).getByRole('button', { name: new RegExp(renamed) })).toHaveCount(0);
  expect(
    (await page.request.get(`/api/classes/${firstId}/students/${students[0]!.id}`)).status(),
  ).toBe(404);
  expect(errors).toEqual([]);
});

test('切换班级丢弃迟到的学生响应，读取失败可以重试', async ({ page }, testInfo) => {
  const prefix = `切换验收${Date.now()}`;
  await login(page);
  testInfo.annotations.push({ type: 'temporary-classes', description: prefix });
  const created: Classroom[] = [];
  for (const suffix of ['甲班', '乙班']) {
    const result = await page.request.post('/api/classes', {
      headers: writeHeaders,
      data: { name: `${prefix}${suffix}` },
    });
    expect(result.status()).toBe(201);
    const classroom = (await result.json()) as Classroom;
    created.push(classroom);
    const student = await page.request.post(`/api/classes/${classroom.id}/students`, {
      headers: writeHeaders,
      data: { name: `${suffix}的学生` },
    });
    expect(student.status()).toBe(201);
  }
  const [first, second] = created as [Classroom, Classroom];
  let release!: () => void;
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route(`**/api/classes/${first.id}/students/page?**`, async (route) => {
    const response = await route.fetch();
    await gate;
    try {
      await route.fulfill({ response });
    } finally {
      finish();
    }
  });
  try {
    const requested = page.waitForRequest(`**/api/classes/${first.id}/students/page?**`);
    await page.goto(`/classes?class=${first.id}`);
    await requested;
    await classList(page)
      .getByRole('button', { name: `${second.name} 1 人`, exact: true })
      .click();
    await expect(page.getByRole('table').getByText('乙班的学生', { exact: true })).toBeVisible();
    release();
    await finished;
    await expect(page.getByRole('table').getByText('甲班的学生', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('table').getByText('乙班的学生', { exact: true })).toBeVisible();
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
  await page.route(`**/api/classes/${second.id}/students/page?**`, async (route) => {
    await route.fulfill({ status: 503, json: { code: 'INTERNAL_ERROR', traceId: 'browser-test' } });
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('服务暂时未能完成操作，请稍后重试。');
  await page.unroute(`**/api/classes/${second.id}/students/page?**`);
  await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('table').getByText('乙班的学生', { exact: true })).toBeVisible();
});

test('姓名换行导入追加学生，导出覆盖完整名册且保留顺序', async ({ page }, testInfo) => {
  await login(page);
  const name = `姓名导入验收${Date.now()}`;
  testInfo.annotations.push({ type: 'temporary-classes', description: name });
  const created = await page.request.post('/api/classes', {
    headers: writeHeaders,
    data: { name },
  });
  expect(created.status()).toBe(201);
  const classroom = (await created.json()) as Classroom;
  const path = `/api/classes/${classroom.id}/students`;
  expect(
    (
      await page.request.post(path, {
        headers: writeHeaders,
        data: { name: '原有学生', studentNumber: '0001' },
      })
    ).status(),
  ).toBe(201);
  await page.goto(`/classes?class=${classroom.id}`);
  await page.getByLabel('搜索学生', { exact: true }).fill('原有');
  await page.getByRole('button', { name: '查询学生', exact: true }).click();
  await page.getByRole('button', { name: '导入学生', exact: true }).click();
  await dialog(page).getByRole('button', { name: '姓名换行', exact: true }).click();
  const names = dialog(page).getByLabel('每行一个姓名', { exact: true });
  await names.fill(`张三\n\n${'长'.repeat(61)}`);
  await expect(dialog(page).getByRole('alert')).toContainText('第 3 行');
  await expect(dialog(page).getByRole('button', { name: /确认导入/ })).toBeDisabled();
  await names.fill(' 张三 \n\n李四\n张三\n');
  await expect(dialog(page).getByRole('status', { name: '导入预览统计' })).toContainText(
    '共 3 名学生',
  );
  const imported = page.waitForResponse(
    (response) =>
      response.url().endsWith(`${path}/import`) && response.request().method() === 'POST',
  );
  await dialog(page).getByRole('button', { name: '确认导入 3 人', exact: true }).click();
  expect((await imported).status()).toBe(201);
  await expect(dialog(page)).not.toBeVisible();
  await expect(
    classList(page).getByRole('button', { name: `${name} 4 人`, exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('搜索学生', { exact: true })).toHaveValue('');
  const roster = (await (await page.request.get(path)).json()) as Student[];
  expect(roster.map((student) => student.name)).toEqual(['原有学生', '张三', '李四', '张三']);
  expect(
    roster.slice(1).every((student) => student.studentNumber === '' && student.notes === ''),
  ).toBe(true);

  await page.getByLabel('搜索学生', { exact: true }).fill('不存在的学生');
  await page.getByRole('button', { name: '查询学生', exact: true }).click();
  await expect(page.getByRole('table')).toContainText('没有找到匹配的学生');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出当前班级全部学生', exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`${name}学生名册.xlsx`);
  const exported = readStudentWorkbook(
    new Uint8Array(await readFile((await download.path())!)).buffer,
  );
  expect(exported.errors).toEqual([]);
  expect(exported.students).toEqual(
    roster.map(({ name, studentNumber, notes }) => ({ name, studentNumber, notes })),
  );
});

test('Excel 模板下载、文件校验、预览导入与手机端可用', async ({ page }, testInfo) => {
  await login(page);
  const name = `Excel导入验收${Date.now()}`;
  testInfo.annotations.push({ type: 'temporary-classes', description: name });
  const created = await page.request.post('/api/classes', {
    headers: writeHeaders,
    data: { name },
  });
  expect(created.status()).toBe(201);
  const classroom = (await created.json()) as Classroom;
  await page.goto(`/classes?class=${classroom.id}`);
  await page.getByRole('button', { name: '导入学生', exact: true }).click();
  const templateDownload = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: '下载 Excel 模板', exact: true }).click();
  const template = await templateDownload;
  expect(template.suggestedFilename()).toBe('学生导入模板.xlsx');
  const empty = readStudentWorkbook(
    new Uint8Array(await readFile((await template.path())!)).buffer,
  );
  expect(empty.students).toEqual([]);
  expect(empty.errors).toEqual([{ code: 'IMPORT_EMPTY' }]);

  const input = dialog(page).getByLabel('Excel 文件', { exact: true });
  await input.setInputFiles({
    name: '错误.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('伪装的文本文件'),
  });
  await expect(dialog(page).getByRole('alert')).toContainText('请选择有效的 .xlsx 或 .xls 文件。');
  await expect(dialog(page).getByRole('button', { name: /确认导入/ })).toBeDisabled();
  const invalid = writeStudentWorkbook([
    { name: '', studentNumber: '001', notes: '' },
    { name: '有效学生', studentNumber: '', notes: '' },
  ]);
  await input.setInputFiles({
    name: '缺姓名.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(invalid),
  });
  await expect(dialog(page).getByRole('alert')).toContainText('第 2 行');
  await expect(dialog(page).getByRole('button', { name: /确认导入/ })).toBeDisabled();
  expect(await (await page.request.get(`/api/classes/${classroom.id}/students`)).json()).toEqual(
    [],
  );

  const importedStudents = [
    { name: 'Excel 同学', studentNumber: '0007', notes: '阅读\n小组' },
    { name: '只填姓名', studentNumber: '', notes: '' },
  ];
  await input.setInputFiles({
    name: '学生.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(writeStudentWorkbook(importedStudents)),
  });
  await expect(dialog(page).getByRole('status', { name: '导入预览统计' })).toContainText(
    '共 2 名学生',
  );
  await expect(dialog(page).getByRole('table', { name: '导入预览' })).toContainText('0007');
  await page.screenshot({ path: testInfo.outputPath('student-import-excel-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('student-import-excel-mobile.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog(page).getByRole('button', { name: '确认导入 2 人', exact: true }).click();
  await expect(dialog(page)).not.toBeVisible();
  await expect(
    classList(page).getByRole('button', { name: `${name} 2 人`, exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole('table')).toContainText('0007');
  const roster = (await (
    await page.request.get(`/api/classes/${classroom.id}/students`)
  ).json()) as Student[];
  expect(roster.map(({ name, studentNumber, notes }) => ({ name, studentNumber, notes }))).toEqual(
    importedStudents,
  );
});

for (const width of [1440, 390]) {
  test(`${width}px 班级容量与整批导入校验保留草稿`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await login(page);
    const name = `容量验收${width}-${Date.now()}`;
    testInfo.annotations.push({ type: 'temporary-classes', description: name });
    const created = await page.request.post('/api/classes', {
      headers: writeHeaders,
      data: { name },
    });
    expect(created.status()).toBe(201);
    const classroom = (await created.json()) as Classroom;
    const path = `/api/classes/${classroom.id}/students`;
    const existing = await page.request.post(`${path}/import`, {
      headers: writeHeaders,
      data: { students: Array.from({ length: 600 }, (_, index) => ({ name: `原有学生${index}` })) },
    });
    expect(existing.status()).toBe(201);
    await page.goto(`/classes?class=${classroom.id}`);
    await page.getByRole('button', { name: '导入学生', exact: true }).click();
    await dialog(page).getByRole('button', { name: '姓名换行', exact: true }).click();
    const names = dialog(page).getByLabel('每行一个姓名', { exact: true });
    await names.fill(Array(1001).fill('超额学生').join('\n'));
    await expect(dialog(page).getByRole('alert')).toContainText('每次最多导入 1000 名学生');
    await expect(dialog(page).getByRole('button', { name: /确认导入/ })).toBeDisabled();
    const fullDraft = Array.from({ length: 1000 }, (_, index) => `候选学生${index}`).join('\n');
    await names.fill(fullDraft);
    await expect(dialog(page).getByRole('status', { name: '导入预览统计' })).toContainText(
      '共 1000 名学生',
    );
    await expect(
      dialog(page).getByRole('button', { name: '确认导入 1000 人', exact: true }),
    ).toBeEnabled();
    const draft = Array.from({ length: 500 }, (_, index) => `候选学生${index}`).join('\n');
    await names.fill(draft);
    const rejected = page.waitForResponse(
      (response) =>
        response.url().endsWith(`${path}/import`) && response.request().method() === 'POST',
    );
    await dialog(page).getByRole('button', { name: '确认导入 500 人', exact: true }).click();
    expect((await rejected).status()).toBe(409);
    await expect(dialog(page).getByRole('alert')).toContainText('每个班级最多 1000 名学生。');
    await expect(names).toHaveValue(draft);
    expect(((await (await page.request.get(path)).json()) as Student[]).length).toBe(600);
    await page.screenshot({ path: testInfo.outputPath(`import-capacity-${width}.png`) });

    const remaining = Array.from({ length: 400 }, (_, index) => `补充学生${index}`).join('\n');
    await names.fill(remaining);
    const accepted = page.waitForResponse(
      (response) =>
        response.url().endsWith(`${path}/import`) && response.request().method() === 'POST',
    );
    await dialog(page).getByRole('button', { name: '确认导入 400 人', exact: true }).click();
    expect((await accepted).status()).toBe(201);
    await expect(dialog(page)).not.toBeVisible();
    await expect(
      classList(page).getByRole('button', { name: `${name} 1000 人`, exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: '添加学生', exact: true }).click();
    await dialog(page).getByLabel('姓名', { exact: true }).fill('满员后新增');
    const addRejected = page.waitForResponse(
      (response) => response.url().endsWith(path) && response.request().method() === 'POST',
    );
    await dialog(page).getByRole('button', { name: '添加学生', exact: true }).click();
    expect((await addRejected).status()).toBe(409);
    await expect(dialog(page).getByRole('alert')).toContainText('每个班级最多 1000 名学生。');
    await expect(dialog(page).getByLabel('姓名', { exact: true })).toHaveValue('满员后新增');
    await page.screenshot({ path: testInfo.outputPath(`student-capacity-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await dialog(page).getByRole('button', { name: '取消', exact: true }).click();
    await page.route(`**/api/classes/${classroom.id}/students/page?**`, async (route) => {
      const url = new URL(route.request().url());
      url.searchParams.set('sort', 'name:up');
      const response = await route.fetch({ url: url.toString() });
      expect(response.status()).toBe(400);
      await route.fulfill({ response });
    });
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('排序条件无效');
    for (const [language, message] of [
      ['English', 'Invalid sort conditions'],
      ['日本語', '並べ替え条件が無効'],
    ] as const) {
      await page.locator('.topbar .language-selector').getByRole('combobox').click();
      await page.getByRole('option', { name: language, exact: true }).click();
      await expect(page.getByRole('alert')).toContainText(message);
    }
    await page.screenshot({ path: testInfo.outputPath(`invalid-sort-${width}.png`) });
  });
}
