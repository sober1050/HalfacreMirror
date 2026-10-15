import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parsers } from 'prettier/plugins/markdown';
import { checkDocumentation } from '../scripts/check-docs.mjs';

async function fixture(t, additions = {}) {
  const root = await mkdtemp(join(tmpdir(), 'halfacre-docs-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = {
    'README.md': '# 项目\n\n[文档](docs/README.md)\n',
    'AGENTS.md': '# 协作\n\n[文档](docs/README.md)\n',
    '.github/pull_request_template.md': '# 变更说明\n',
    'implementation/README.md': '# 实施记录\n',
    'docs/README.md': '# 文档入口\n\n[模块](module.md)\n',
    'docs/module.md': '# 模块\n\n[入口](README.md)\n',
    ...additions,
  };
  for (const [path, contents] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), contents);
  }
  return root;
}

const moduleSections = [
  '职责与边界',
  '代码入口',
  '业务规则与流程',
  '数据与接口',
  '权限与异常',
  '使用与扩展',
  '验证方式',
  '维护清单',
];
const capabilitySections = [
  '职责与边界',
  '公开接口',
  '使用示例',
  '状态与副作用',
  '真实消费者',
  '验证方式',
  '维护清单',
];

function standardBody(sections, { links, body = '这里说明该节的实际行为。' } = {}) {
  return [
    '# 功能说明',
    '',
    links ??
      '[文档入口](../README.md) · [分类目录](README.md) · [源码](../../src/feature.ts) · [测试](../../tests/feature.test.ts)',
    '',
    ...sections.flatMap((title) => [`## ${title}`, '', body, '']),
  ].join('\n');
}

async function standardFixture(t, category, body, additions = {}) {
  return fixture(t, {
    'docs/README.md': `# 文档\n\n[普通文档](module.md) · [分类目录](${category}/README.md)\n`,
    [`docs/${category}/README.md`]: '# 分类目录\n\n[功能](feature.md)\n',
    [`docs/${category}/feature.md`]: body,
    'src/feature.ts': 'export const feature = true;\n',
    'tests/feature.test.ts': 'import { test } from "node:test";\n',
    ...additions,
  });
}

test('a new module document requires all eight top-level H2 sections', async (t) => {
  const root = await standardFixture(t, 'modules', standardBody([]));
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  const missing = result.errors.filter((issue) => issue.code === 'required-section');
  assert.equal(missing.length, 8);
  for (const title of moduleSections) {
    assert.ok(
      missing.some(
        (issue) => issue.file === 'docs/modules/feature.md' && issue.message.includes(title),
      ),
    );
  }
});

test('required sections reject duplicate H2s and report the duplicate heading line', async (t) => {
  const body = `${standardBody(moduleSections)}\n## 验证方式\n\n重复说明。\n`;
  const root = await standardFixture(t, 'modules', body);
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  const duplicates = result.errors.filter((issue) => issue.code === 'duplicate-section');
  assert.equal(duplicates.length, 1);
  assert.match(duplicates[0].message, /验证方式/);
  assert.equal(duplicates[0].line, body.split('\n').lastIndexOf('## 验证方式') + 1);
});

for (const [name, empty] of [
  ['blank body', '   '],
  ['HTML comments', '<!-- 留待补充 -->\n\n<!-- 第二个注释 -->'],
  ['empty fenced code', '```ts\n \n```'],
  ['header-only table', '| 字段 | 说明 |\n| --- | --- |'],
  ['empty table row', '| 字段 | 说明 |\n| --- | --- |\n| | |'],
  ['subheading-only body', '### 只有子标题'],
]) {
  test(`required sections need substance: ${name}`, async (t) => {
    const body = standardBody(capabilitySections).replace(
      '## 公开接口\n\n这里说明该节的实际行为。',
      `## 公开接口\n\n${empty}`,
    );
    const root = await standardFixture(t, 'frontend', body);
    const result = await checkDocumentation(root, { sourceRoots: ['src'] });
    const emptySections = result.errors.filter((issue) => issue.code === 'empty-section');
    assert.equal(emptySections.length, 1);
    assert.match(emptySections[0].message, /公开接口/);
  });
}

for (const [name, fake] of [
  ['H3', '### 公开接口'],
  ['blockquote', '> ## 公开接口'],
  ['list item', '- ## 公开接口'],
]) {
  test(`required H2s cannot be replaced by ${name} headings`, async (t) => {
    const body = standardBody(capabilitySections).replace('## 公开接口', fake);
    const root = await standardFixture(t, 'backend', body);
    const result = await checkDocumentation(root, { sourceRoots: ['src'] });
    const missing = result.errors.filter((issue) => issue.code === 'required-section');
    assert.equal(missing.length, 1);
    assert.match(missing[0].message, /公开接口/);
  });
}

test('capability documents reject template tokens even inside code fences', async (t) => {
  const body = `${standardBody(capabilitySections)}\n\`\`\`ts\nconst name = '{{DOC_TITLE}}';\n\`\`\`\n`;
  const root = await standardFixture(t, 'frontend', body);
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  const tokens = result.errors.filter((issue) => issue.code === 'template-token');
  assert.equal(tokens.length, 1);
  assert.equal(
    tokens[0].line,
    body.split('\n').findIndex((line) => line.includes('{{DOC_TITLE}}')) + 1,
  );
});

for (const [name, links, expected, message] of [
  [
    'documentation index',
    '[分类](README.md) [源码](../../src/feature.ts) [测试](../../tests/feature.test.ts)',
    'required-navigation',
    'docs/README.md',
  ],
  [
    'category index',
    '[入口](../README.md) [源码](../../src/feature.ts) [测试](../../tests/feature.test.ts)',
    'required-navigation',
    'docs/modules/README.md',
  ],
  [
    'source evidence',
    '[入口](../README.md) [分类](README.md) [测试](../../tests/feature.test.ts)',
    'required-source',
    '源码',
  ],
  [
    'test evidence',
    '[入口](../README.md) [分类](README.md) [源码](../../src/feature.ts)',
    'required-test',
    '测试',
  ],
]) {
  test(`standard documents require a direct ${name} link`, async (t) => {
    const root = await standardFixture(t, 'modules', standardBody(moduleSections, { links }));
    const result = await checkDocumentation(root, { sourceRoots: ['src'] });
    const issues = result.errors.filter((issue) => issue.code === expected);
    assert.equal(issues.length, 1);
    assert.ok(issues[0].message.includes(message));
  });
}

for (const [name, links] of [
  [
    'images',
    '![入口](../README.md) ![分类](README.md) ![源码](../../src/feature.ts) ![测试](../../tests/feature.test.ts)',
  ],
  [
    'unused references',
    '[入口]: ../README.md\n[分类]: README.md\n[源码]: ../../src/feature.ts\n[测试]: ../../tests/feature.test.ts',
  ],
  [
    'HTML comments',
    '<!-- [入口](../README.md) [分类](README.md) [源码](../../src/feature.ts) [测试](../../tests/feature.test.ts) -->',
  ],
  [
    'fenced code',
    '```md\n[入口](../README.md) [分类](README.md) [源码](../../src/feature.ts) [测试](../../tests/feature.test.ts)\n```',
  ],
]) {
  test(`standard document evidence cannot come from ${name}`, async (t) => {
    const root = await standardFixture(t, 'frontend', standardBody(capabilitySections, { links }));
    const result = await checkDocumentation(root, { sourceRoots: ['src'] });
    assert.equal(result.errors.filter((issue) => issue.code === 'required-navigation').length, 2);
    assert.equal(result.errors.filter((issue) => issue.code === 'required-source').length, 1);
    assert.equal(result.errors.filter((issue) => issue.code === 'required-test').length, 1);
  });
}

test('source evidence must belong to configured roots, and test evidence must be an existing test file', async (t) => {
  const links =
    '[入口](../README.md) [分类](README.md) [错位置源码](../../outside.ts) [普通文件](../../tests/helper.ts) [不存在测试](../../tests/missing.spec.mjs)';
  const root = await standardFixture(t, 'backend', standardBody(capabilitySections, { links }), {
    'outside.ts': 'export const outside = true;\n',
    'tests/helper.ts': 'export const helper = true;\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  assert.ok(result.errors.some((issue) => issue.code === 'required-source'));
  assert.ok(result.errors.some((issue) => issue.code === 'required-test'));
  assert.ok(result.errors.some((issue) => issue.code === 'missing-target'));
});

for (const [category, sections] of [
  ['modules', moduleSections],
  ['frontend', capabilitySections],
  ['backend', capabilitySections],
]) {
  test(`complete ${category} documentation passes with used references and additional sections`, async (t) => {
    const links =
      '[入口][index] [分类][category] [源码][source] [测试][test]\n\n[index]: ../README.md\n[category]: README.md\n[source]: ../../src/feature.ts\n[test]: ../../tests/feature.test.ts';
    const body = `${standardBody(sections, { links, body: '### 细节\n\n真实说明。' })}\n## 其他内容\n\n| 项目 | 行为 |\n| --- | --- |\n| 示例 | 实际数据 |\n`;
    const root = await standardFixture(t, category, body);
    assert.deepEqual((await checkDocumentation(root, { sourceRoots: ['src'] })).errors, []);
  });
}

test('templates allow placeholders and category README indexes are exempt from capability sections', async (t) => {
  const root = await fixture(t, {
    'docs/README.md':
      '# 文档\n\n[普通文档](module.md) [模板](templates/module.md) [分类](modules/README.md)\n',
    'docs/templates/module.md': '# {{DOC_TITLE}}\n\n{{DOC_BODY}}\n',
    'docs/modules/README.md': '# 分类\n',
  });
  assert.deepEqual((await checkDocumentation(root, { sourceRoots: [] })).errors, []);
});

async function promoteTemplate(t, template, category, filename, values) {
  const path = fileURLToPath(new URL(`../docs/templates/${template}.md`, import.meta.url));
  const ast = await parsers.markdown.parse(await readFile(path, 'utf8'));
  const blocks = ast.children.filter((node) => node.type === 'code' && node.lang === 'markdown');
  assert.equal(blocks.length, 1, `${template} must provide one copyable Markdown template`);
  const used = new Set();
  const promoted = blocks[0].value.replace(/\{\{(DOC_[A-Z_]+)\}\}/g, (_, token) => {
    assert.ok(Object.hasOwn(values, token), `Provide an explicit fixture value for ${token}`);
    used.add(token);
    return values[token];
  });
  assert.deepEqual(
    [...used].sort(),
    Object.keys(values).sort(),
    'Keep fixture values aligned with actual template tokens',
  );
  assert.doesNotMatch(promoted, /\{\{DOC_/);
  const root = await fixture(t, {
    'docs/README.md': `# 文档\n\n[普通文档](module.md) [分类](${category}/README.md)\n`,
    [`docs/${category}/README.md`]: `# 分类目录\n\n[新文档](${filename})\n`,
    [`docs/${category}/${filename}`]: promoted,
    'src/thing.ts':
      'export function normalizeName(value: string): string { return value.trim(); }\n',
    'tests/thing.test.ts':
      'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { normalizeName } from "../src/thing.ts";\ntest("trims names", () => assert.equal(normalizeName(" 小明 "), "小明"));\n',
  });
  // This proves template-to-checker compatibility, not the business semantics of a filled page.
  assert.deepEqual((await checkDocumentation(root, { sourceRoots: ['src'] })).errors, []);
}

test('the actual module template can be filled and promoted into a checked module document', async (t) => {
  await promoteTemplate(t, 'module', 'modules', 'new-feature.md', {
    DOC_MODULE_NAME: '姓名整理模块',
    DOC_USERS_AND_PURPOSE: '调用方提供姓名字符串，模块删除首尾空白并返回结果。',
    DOC_OWNERSHIP_AND_EXCLUSIONS: '调用方持有原值；模块不读写账户、班级或数据库。',
    DOC_CONTRACT_SOURCE: 'src/thing.ts',
    DOC_CONTRACT_ROLE: '通过函数参数和返回类型约定字符串输入输出。',
    DOC_WEB_SOURCE: 'src/thing.ts',
    DOC_WEB_ROLE: '本测试夹具仅提供纯函数，尚无页面消费者。',
    DOC_SERVER_SOURCE: 'src/thing.ts',
    DOC_SERVER_ROLE: '本测试夹具未接入服务端，源码链接仍指向实际函数。',
    DOC_FLOW_START: '调用方传入需要整理的姓名字符串。',
    DOC_FLOW_WRITE_AND_READ: '函数调用 trim() 得到去除首尾空白的新字符串。',
    DOC_FLOW_COMPLETE: '函数返回字符串，由调用方决定是否保存。',
    DOC_INVARIANTS_STATES_AND_RETRY: '原字符串不变，无持久状态，重复调用结果一致。',
    DOC_MODEL_FIELDS_DEFAULTS_CONSTRAINTS_AND_DELETION:
      'value 为必传字符串，返回值为字符串；没有默认值或删除操作。',
    DOC_METHOD_AND_ROUTE: '无 HTTP 路由；调用 normalizeName(value)',
    DOC_PERMISSION: '不涉及账户权限',
    DOC_INPUT: 'value: string',
    DOC_OUTPUT: '去除首尾空白的 string',
    DOC_QUERY_SORT_AND_PAGINATION: '不提供列表查询、排序或分页。',
    DOC_AUTHENTICATION_OWNERSHIP_AND_VISIBILITY: '该纯函数不读取会话，调用方负责业务资源访问权限。',
    DOC_FAILURE_CASE: '从 JavaScript 传入非字符串',
    DOC_ERROR_CONTRACT: '可能抛出 TypeError，不转换为业务错误码',
    DOC_RECOVERY: '调用方先校验类型，修正输入后重试；无数据写入',
    DOC_SUCCESS_EXAMPLE_WITH_CONTEXT:
      '导入 normalizeName 后，调用 normalizeName(" 小明 ") 得到 "小明"。',
    DOC_FAILURE_OR_BOUNDARY_EXAMPLE: '仅空白字符串返回空字符串，必填姓名规则由调用方另行校验。',
    DOC_EXTENSION_POINTS_AND_COMPATIBILITY:
      '扩展校验前先检查是否会改变现有调用方依赖的空字符串行为。',
    DOC_TEST_FILE: 'tests/thing.test.ts',
    DOC_TEST_COMMAND: 'node --test tests/thing.test.ts',
    DOC_TEST_COVERAGE_AND_LIMITS: '夹具测试断言删除首尾空白，不覆盖页面交互或权限。',
    DOC_TEST_ENVIRONMENT_CLEANUP_AND_EXAMPLE_STATUS:
      '测试文件置于临时目录，测试结束删除；本晋升测试只执行结构检查，不执行夹具业务测试。',
    DOC_CONTRACT_AND_CONSUMER_UPDATES: '修改参数或返回值时同步调用说明。',
    DOC_SCHEMA_MIGRATION_AND_DATA_UPDATES: '当前无数据库；若增加持久化，应补充数据迁移说明。',
    DOC_UI_PERMISSION_AND_STATE_UPDATES: '若接入页面，补充其状态和权限责任。',
    DOC_TEST_DOCUMENTATION_AND_INDEX_UPDATES: '更新测试并将本页登记到模块目录。',
  });
});

test('the actual capability template can be filled and promoted into a checked capability document', async (t) => {
  await promoteTemplate(t, 'capability', 'frontend', 'new-capability.md', {
    DOC_CAPABILITY_NAME: '姓名整理函数',
    DOC_PURPOSE_OWNERSHIP_AND_LIMITS: 'normalizeName 只删除字符串首尾空白，不校验姓名是否合法。',
    DOC_SOURCE_FILE: 'src/thing.ts',
    DOC_PUBLIC_SYMBOL: 'normalizeName(value)',
    DOC_TYPE: '(value: string) => string',
    DOC_REQUIRED_OR_DEFAULT: 'value 必填，无默认值',
    DOC_INTERFACE_BEHAVIOR: '返回去除首尾空白的新字符串；调用者保证输入为字符串。',
    DOC_MINIMAL_EXAMPLE_IMPORTS_CONTEXT_AND_RESULT:
      '从 src/thing.ts 导入 normalizeName，normalizeName(" 小明 ") 返回 "小明"。',
    DOC_EXAMPLE_VERIFICATION_LEVEL_AND_EVIDENCE:
      '对应断言写在下方链接的夹具测试文件；本晋升测试只验证文档结构。',
    DOC_STATE_OWNER_LIFECYCLE_AND_SIDE_EFFECTS:
      '函数无状态和外部副作用，输入与返回值由调用方持有。',
    DOC_LOADING_FAILURE_CANCEL_RETRY_AND_CLEANUP:
      '同步完成，没有加载、取消或资源清理；输入类型错误由调用方修正。',
    DOC_RESOURCE_OR_ACCOUNT_SWITCH_BOUNDARY: '函数不持有资源或账户标识，切换资源不影响返回规则。',
    DOC_CONSUMER_NAME: '姓名整理测试',
    DOC_CONSUMER_SOURCE: 'tests/thing.test.ts',
    DOC_CONSUMER_RESPONSIBILITY: '调用真实函数并断言返回值，不代替页面接入验证。',
    DOC_TEST_FILE: 'tests/thing.test.ts',
    DOC_TEST_COMMAND: 'node --test tests/thing.test.ts',
    DOC_TEST_COVERAGE_AND_LIMITS: '夹具包含首尾空白断言；没有页面、数据库或网络覆盖。',
    DOC_TEST_ENVIRONMENT_AND_SIDE_EFFECTS:
      '临时源码和测试文件由晋升用例建立并清理，不执行夹具业务测试。',
    DOC_INTERFACE_DEFAULTS_AND_EXAMPLES_UPDATE: '接口变化时同步参数说明及调用示例。',
    DOC_ALL_CONSUMERS_AND_SHARED_BEHAVIOR_CHECK: '修改 trim 行为前检查所有真实调用方预期。',
    DOC_TESTS_DOCUMENTATION_AND_INDEX_UPDATE: '补充对应行为测试并更新能力目录链接。',
  });
});

test('the actual guide template can be filled and promoted into a checked scenario guide', async (t) => {
  await promoteTemplate(t, 'guide', 'guides', 'normalize-name.md', {
    DOC_SCENARIO: '接入姓名整理函数',
    DOC_WHEN_AND_LIMITS: '整理字符串首尾空白；不校验姓名格式，也不读写数据库。',
    DOC_RULES_CAPABILITIES_AND_MODULES:
      '先阅读 [normalizeName 源码](../../src/thing.ts)，确认输入与返回值均为字符串。',
    DOC_STEPS_WITH_SOURCE_LINKS_AND_SHORT_EXAMPLES:
      '导入 normalizeName 后传入调用方持有的姓名，将返回值保存到表单草稿。调用方式为节选说明，未独立执行。',
    DOC_FAILURE_BOUNDARIES_AND_RECOVERY:
      '空白字符串会返回空字符串；必填校验由调用方负责，校验失败时保留草稿并提示用户修改。',
    DOC_CHECKS_COMMANDS_AND_DOCUMENTATION_UPDATES:
      '查看 [姓名整理测试](../../tests/thing.test.ts)，运行 node --test tests/thing.test.ts，并同步参数变化与指南导航。本晋升测试只检查文档结构，不执行夹具业务测试。',
  });
});

test('Markdown AST checks real links, references, images, Chinese and duplicate heading anchors', async (t) => {
  const root = await fixture(t, {
    'docs/module.md': [
      '# 模块',
      '',
      '[入口](README.md)',
      '',
      '## `read()` 接口',
      '',
      '[本页](#read-接口)',
      '[重复标题](#read-接口-1)',
      '[引用][source]',
      '![图示](image.svg)',
      '[带空格](<file name.md#章节>)',
      '',
      '## `read()` 接口',
      '',
      '[source]: ../src/thing.ts#L1-L2',
      '',
      '```md',
      '# 不是标题',
      '[坏链接](missing-in-code.md)',
      '```',
      '',
      '`[内联代码](missing-inline.md)`',
      '<!-- [注释](missing-comment.md) -->',
    ].join('\n'),
    'docs/file name.md': '# 文件\n\n## 章节\n',
    'docs/image.svg': '<svg/>',
    'src/thing.ts': 'export const first = 1;\nexport const second = 2;\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  assert.deepEqual(result.errors, []);
  assert.equal(result.sourceFiles, 1);
});

test('broken targets and heading or source line anchors report their document and line', async (t) => {
  const root = await fixture(t, {
    'docs/module.md':
      '# 模块\n\n[坏链接](missing.md)\n[错误标题](README.md#不存在)\n[源码](../src/thing.ts#L4)\n',
    'src/thing.ts': 'export const first = 1;\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  assert.deepEqual(
    result.errors.map(({ file, line, code }) => ({ file, line, code })),
    [
      { file: 'docs/module.md', line: 3, code: 'missing-target' },
      { file: 'docs/module.md', line: 4, code: 'missing-anchor' },
      { file: 'docs/module.md', line: 5, code: 'missing-anchor' },
    ],
  );
});

test('orphan pages and zero or multiple H1s fail even when orphan pages link back to the index', async (t) => {
  const root = await fixture(t, {
    'docs/orphan.md': '# 孤立文档\n\n[返回](README.md)\n',
    'AGENTS.md': '没有标题\n',
    'docs/module.md': '# 模块\n\n# 另一个标题\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: [] });
  assert.ok(result.errors.some((issue) => issue.file === 'AGENTS.md' && issue.code === 'h1-count'));
  assert.ok(
    result.errors.some(
      (issue) => issue.file === 'docs/module.md' && issue.line === 3 && issue.code === 'h1-count',
    ),
  );
  assert.ok(
    result.errors.some(
      (issue) => issue.file === 'docs/orphan.md' && issue.code === 'orphan-document',
    ),
  );
});

test('unused reference definitions do not make documents reachable', async (t) => {
  const root = await fixture(t, {
    'docs/README.md': '# 文档\n\n[仅定义]: module.md\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: [] });
  assert.deepEqual(
    result.errors.map((issue) => issue.code),
    ['orphan-document'],
  );
});

test('source coverage requires a real docs link and includes TS, TSX and CSS files', async (t) => {
  const root = await fixture(t, {
    'README.md': '# 项目\n\n[链接不来自 docs](src/entry.ts)\n',
    'docs/module.md':
      '# 模块\n\n```md\n[伪链接](../src/entry.ts)\n```\n\n[组件](../src/view.tsx)\n',
    'src/entry.ts': 'export const one = 1;\n',
    'src/view.tsx': 'export const Component = () => null;\n',
    'src/styles.css': 'body {}\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  assert.equal(result.sourceFiles, 3);
  assert.deepEqual(
    result.errors.filter((issue) => issue.code === 'source-uncovered').map((issue) => issue.file),
    ['src/entry.ts', 'src/styles.css'],
  );
});

test('repository-root paths and directory README navigation work without checking network links', async (t) => {
  const root = await fixture(t, {
    'docs/README.md': '# 文档\n\n[模块](/docs/module.md)\n[子目录](nested/)\n',
    'docs/nested/README.md':
      '# 子目录\n\n[外网](https://invalid.example/missing#anchor)\n[邮箱](mailto:teacher@example.invalid)\n',
  });
  assert.deepEqual((await checkDocumentation(root, { sourceRoots: [] })).errors, []);
});

test('links cannot escape the repository directly or through symlinks', async (t) => {
  const root = await fixture(t, {
    'docs/module.md': '# 模块\n\n[越界](../../outside.md)\n[符号链接](escaped.md)\n',
  });
  const outside = await mkdtemp(join(tmpdir(), 'halfacre-docs-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'outside.md'), '# 仓库外文件\n');
  await symlink(join(outside, 'outside.md'), join(root, 'docs/escaped.md'));
  const result = await checkDocumentation(root, { sourceRoots: [] });
  assert.deepEqual(
    result.errors.map((issue) => issue.code),
    ['outside-root', 'outside-root'],
  );
});

for (const [name, link] of [
  ['direct', '[记录](../implementation/README.md)'],
  ['reference', '[记录][record]\n\n[record]: ../implementation/README.md'],
  ['unused reference', '[record]: ../implementation/README.md'],
  ['directory', '[记录](../implementation/)'],
  ['repository-root', '[记录](/implementation/README.md)'],
  ['normalized', '[记录](../docs/../implementation/README.md)'],
  ['encoded', '[记录](../%69mplementation/README.md)'],
  ['image', '![记录](../implementation/README.md)'],
]) {
  test(`formal documentation rejects ${name} links to implementation records`, async (t) => {
    const root = await fixture(t, { 'docs/module.md': `# 模块\n\n${link}\n` });
    const result = await checkDocumentation(root, { sourceRoots: [] });
    assert.deepEqual(
      result.errors.map(({ file, code }) => ({ file, code })),
      [{ file: 'docs/module.md', code: 'formal-to-process-link' }],
    );
  });
}

for (const entry of ['README.md', 'AGENTS.md']) {
  for (const directory of ['implementation', 'plan']) {
    test(`${entry} cannot link to ${directory}, including removed historical targets`, async (t) => {
      const root = await fixture(t, {
        [entry]: `# 入口\n\n[实施记录](${directory}/README.md)\n`,
      });
      const result = await checkDocumentation(root, { sourceRoots: [] });
      assert.deepEqual(
        result.errors.map(({ file, code }) => ({ file, code })),
        [{ file: entry, code: 'formal-to-process-link' }],
      );
    });
  }
}

test('formal documentation rejects file, directory and directory-index symlinks to process records', async (t) => {
  const root = await fixture(t, {
    'docs/module.md':
      '# 模块\n\n[文件](record.md)\n[目录](records/)\n[索引](nested/)\n[旧记录](old-record.md)\n',
    'plan/record.md': '# 旧记录\n',
  });
  await mkdir(join(root, 'docs/nested'));
  await symlink('../implementation/README.md', join(root, 'docs/record.md'));
  await symlink('../implementation', join(root, 'docs/records'));
  await symlink('../../implementation/README.md', join(root, 'docs/nested/README.md'));
  await symlink('../plan/record.md', join(root, 'docs/old-record.md'));
  const result = await checkDocumentation(root, { sourceRoots: [] });
  assert.deepEqual(
    result.errors.map(({ file, line, code }) => ({ file, line, code })),
    [3, 4, 5, 6].map((line) => ({
      file: 'docs/module.md',
      line,
      code: 'formal-to-process-link',
    })),
  );
});

test('implementation records may link to current formal documents without capability sections', async (t) => {
  const root = await fixture(t, {
    'implementation/README.md': '# 实施记录\n\n[任务](task/README.md)\n',
    'implementation/task/README.md':
      '# 任务\n\n[当前文档](../../docs/README.md) [项目](../../README.md) [详情](details.md)\n',
    'implementation/task/details.md': '# 任务详情\n\n记录当时的实施范围。\n',
  });
  assert.deepEqual((await checkDocumentation(root, { sourceRoots: [] })).errors, []);
});

test('implementation records receive local-link, H1 and independent reachability checks', async (t) => {
  const root = await fixture(t, {
    'implementation/README.md': '# 实施记录\n\n[任务](task.md)\n',
    'implementation/task.md': '# 任务\n\n# 另一标题\n\n[缺失目标](missing.md)\n',
    'implementation/orphan.md': '# 孤岛\n\n[返回](README.md)\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: [] });
  assert.deepEqual(
    result.errors.map(({ file, code }) => ({ file, code })),
    [
      { file: 'implementation/task.md', code: 'h1-count' },
      { file: 'implementation/task.md', code: 'missing-target' },
      { file: 'implementation/orphan.md', code: 'orphan-document' },
    ],
  );
});

test('implementation links cannot provide formal navigation or source coverage', async (t) => {
  const root = await fixture(t, {
    'docs/README.md': '# 文档\n\n[模块](module.md) [借道](../implementation/README.md)\n',
    'docs/orphan.md': '# 只由实施记录引用的正式页\n',
    'implementation/README.md':
      '# 实施记录\n\n[正式页](../docs/orphan.md) [源码](../src/feature.ts)\n',
    'src/feature.ts': 'export const feature = true;\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  assert.deepEqual(
    result.errors.map(({ file, code }) => ({ file, code })),
    [
      { file: 'docs/README.md', code: 'formal-to-process-link' },
      { file: 'docs/orphan.md', code: 'orphan-document' },
      { file: 'src/feature.ts', code: 'source-uncovered' },
    ],
  );
});

test('pull request template links cannot bridge either navigation tree or cover source files', async (t) => {
  const root = await fixture(t, {
    'docs/README.md': '# 文档\n\n[模块](module.md) [模板](../.github/pull_request_template.md)\n',
    'docs/orphan.md': '# 正式孤岛\n',
    'implementation/README.md': '# 实施记录\n\n[模板](../.github/pull_request_template.md)\n',
    'implementation/orphan.md': '# 实施孤岛\n',
    '.github/pull_request_template.md':
      '# 变更说明\n\n[正式页](../docs/orphan.md) [实施页](../implementation/orphan.md) [源码](../src/feature.ts)\n',
    'src/feature.ts': 'export const feature = true;\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: ['src'] });
  assert.deepEqual(
    result.errors.map(({ file, code }) => ({ file, code })),
    [
      { file: 'docs/orphan.md', code: 'orphan-document' },
      { file: 'implementation/orphan.md', code: 'orphan-document' },
      { file: 'src/feature.ts', code: 'source-uncovered' },
    ],
  );
});

test('pull request template receives H1 and local-link checks', async (t) => {
  const root = await fixture(t, {
    '.github/pull_request_template.md': '变更说明\n\n[缺失](../missing.md)\n',
  });
  const result = await checkDocumentation(root, { sourceRoots: [] });
  assert.deepEqual(
    result.errors.map(({ file, code }) => ({ file, code })),
    [
      { file: '.github/pull_request_template.md', code: 'h1-count' },
      { file: '.github/pull_request_template.md', code: 'missing-target' },
    ],
  );
});

for (const entry of ['implementation/README.md', '.github/pull_request_template.md']) {
  test(`${entry} is a required entry`, async (t) => {
    const root = await fixture(t);
    await rm(join(root, entry));
    const result = await checkDocumentation(root, { sourceRoots: [] });
    assert.deepEqual(
      result.errors.map(({ file, code }) => ({ file, code })),
      [{ file: entry, code: 'missing-document' }],
    );
  });
}

for (const entry of ['README.md', 'AGENTS.md', 'docs/module.md', 'docs/README.md']) {
  test(`${entry} rejects unfinished template tokens outside capability pages`, async (t) => {
    const root = await fixture(t, {
      [entry]: '# 正式文档\n\n{{DOC_BODY}}\n\n[模块](/docs/module.md)\n',
    });
    const result = await checkDocumentation(root, { sourceRoots: [] });
    assert.deepEqual(
      result.errors.map(({ file, line, code }) => ({ file, line, code })),
      [{ file: entry, line: 3, code: 'template-token' }],
    );
  });
}

test('scenario guides do not require the capability chapter structure', async (t) => {
  const root = await fixture(t, {
    'docs/README.md': '# 文档\n\n[模块](module.md) [场景](guides/crud.md)\n',
    'docs/guides/crud.md': '# 新增 CRUD 页面\n\n## 阅读顺序\n\n先确认契约和状态归属。\n',
  });
  assert.deepEqual((await checkDocumentation(root, { sourceRoots: [] })).errors, []);
});

test('CLI returns failure and usable file:line diagnostics', async (t) => {
  const root = await fixture(t, { 'docs/module.md': '# 模块\n\n[不存在](gone.md)\n' });
  const script = fileURLToPath(new URL('../scripts/check-docs.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /docs\/module\.md:3: \[missing-target\]/);
  assert.match(result.stderr, /文档检查失败/);
});

for (const example of ['student-preview', 'student-workbook']) {
  test(`student-transfer documentation example executes: ${example}`, async () => {
    const document = fileURLToPath(new URL('../docs/modules/student-transfer.md', import.meta.url));
    const ast = await parsers.markdown.parse(await readFile(document, 'utf8'));
    const examples = ast.children.filter(
      (node) => node.type === 'code' && node.meta === `verify=${example}`,
    );
    assert.equal(examples.length, 1, `Keep one executable documentation block for ${example}`);
    const root = fileURLToPath(new URL('../', import.meta.url));
    const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
    const result = spawnSync(
      process.execPath,
      ['--import', require.resolve('tsx'), '--input-type=module', '--eval', examples[0].value],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 15_000,
      },
    );
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  });
}
