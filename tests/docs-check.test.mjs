import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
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
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', examples[0].value],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 15_000,
      },
    );
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  });
}
