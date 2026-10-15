import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsers } from 'prettier/plugins/markdown';

const defaultRoot = fileURLToPath(new URL('../', import.meta.url));
const defaultSourceRoots = ['apps/api/src', 'apps/web/src', 'packages/contracts/src'];
const sourceExtensions = new Set(['.ts', '.tsx', '.css']);
const documentSections = {
  modules: [
    '职责与边界',
    '代码入口',
    '业务规则与流程',
    '数据与接口',
    '权限与异常',
    '使用与扩展',
    '验证方式',
    '维护清单',
  ],
  frontend: [
    '职责与边界',
    '公开接口',
    '使用示例',
    '状态与副作用',
    '真实消费者',
    '验证方式',
    '维护清单',
  ],
  backend: [
    '职责与边界',
    '公开接口',
    '使用示例',
    '状态与副作用',
    '真实消费者',
    '验证方式',
    '维护清单',
  ],
};
const lineAnchorExtensions = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.sql',
  '.json',
  '.yaml',
  '.yml',
]);
const portable = (path) => path.split(sep).join('/');
const within = (root, path) => {
  const pathFromRoot = relative(root, path);
  return pathFromRoot !== '..' && !pathFromRoot.startsWith(`..${sep}`) && !isAbsolute(pathFromRoot);
};

async function exists(path) {
  try {
    return await stat(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

async function filesBelow(path, extensions, boundary) {
  if (!(await exists(path))) return [];
  if (!within(boundary, await realpath(path))) return [];
  const files = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = resolve(path, entry.name);
    // Do not follow directory symlinks into ignored files or another workspace.
    if (entry.isDirectory()) files.push(...(await filesBelow(child, extensions, boundary)));
    else if (entry.isFile() && extensions.has(extname(entry.name))) files.push(child);
  }
  return files.sort();
}

function walk(node, visit) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

function headingText(node) {
  if (node.type === 'html') return '';
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? '';
  if (node.value !== undefined) return node.value;
  return (node.children ?? []).map(headingText).join('');
}

function headingAnchors(headings) {
  const used = new Set();
  for (const heading of headings) {
    const base = headingText(heading)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\-\s]/gu, '')
      .replace(/\s/g, '-');
    let anchor = base;
    let count = 0;
    while (used.has(anchor)) anchor = `${base}-${++count}`;
    used.add(anchor);
  }
  return used;
}

function markdownData(ast) {
  const headings = [];
  const direct = [];
  const references = [];
  const definitions = new Map();
  walk(ast, (node) => {
    if (node.type === 'heading') headings.push(node);
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node);
    }
    if (node.type === 'link' || node.type === 'image') {
      direct.push({ node, url: node.url, navigation: node.type === 'link' });
    }
    if (node.type === 'linkReference' || node.type === 'imageReference') references.push(node);
  });
  const referenced = new Set();
  for (const node of references) {
    const definition = definitions.get(node.identifier);
    if (definition) {
      referenced.add(node.identifier);
      direct.push({ node, url: definition.url, navigation: node.type === 'linkReference' });
    }
  }
  // An unused definition still needs a valid target, but cannot make a page reachable.
  for (const [identifier, node] of definitions) {
    if (!referenced.has(identifier)) direct.push({ node, url: node.url, navigation: false });
  }
  return {
    children: ast.children,
    headings,
    anchors: headingAnchors(headings),
    links: direct,
    targets: new Set(),
  };
}

function standardCategory(path) {
  if (path.endsWith('/README.md')) return null;
  const category = path.split('/')[1];
  return path.startsWith('docs/') && Object.hasOwn(documentSections, category) ? category : null;
}

function hasSubstance(node) {
  if (['heading', 'definition', 'thematicBreak'].includes(node.type)) return false;
  if (node.type === 'html') {
    return Boolean(
      node.value
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<[^>]*>/g, '')
        .trim(),
    );
  }
  if (node.type === 'table') return node.children.slice(1).some(hasSubstance);
  if (node.type === 'image' || node.type === 'imageReference') return true;
  if (node.value !== undefined) return Boolean(node.value.trim());
  return (node.children ?? []).some(hasSubstance);
}

function checkStandardSections(path, data, category, error) {
  const sections = data.children.filter((node) => node.type === 'heading' && node.depth === 2);
  for (const title of documentSections[category]) {
    const matching = sections.filter((node) => headingText(node).trim() === title);
    if (!matching.length) {
      error(path, 1, 'required-section', `缺少必需的顶层二级章节：${title}`);
    }
    for (const duplicate of matching.slice(1)) {
      error(
        path,
        duplicate.position.start.line,
        'duplicate-section',
        `必需二级章节只能出现一次：${title}`,
      );
    }
    for (const heading of matching) {
      const start = data.children.indexOf(heading) + 1;
      const next = data.children.findIndex(
        (node, index) => index >= start && node.type === 'heading' && node.depth === 2,
      );
      const content = data.children.slice(start, next === -1 ? undefined : next);
      if (!content.some(hasSubstance)) {
        error(
          path,
          heading.position.start.line,
          'empty-section',
          `必需二级章节缺少实质内容：${title}`,
        );
      }
    }
  }
}

/** Offline structure checks. File coverage is an index check, not a semantic correctness claim. */
export async function checkDocumentation(root = defaultRoot, options = {}) {
  root = await realpath(resolve(root));
  const errors = [];
  const documents = new Map();
  const graph = new Map();
  const coveredSources = new Set();
  const docsRoot = resolve(root, 'docs');
  const implementationRoot = resolve(root, 'implementation');
  const processRoots = [implementationRoot, resolve(root, 'plan')];
  const rootEntries = new Set([resolve(root, 'README.md'), resolve(root, 'AGENTS.md')]);
  const isFormal = (path) => rootEntries.has(path) || within(docsRoot, path);
  const isProcess = (path) => processRoots.some((processRoot) => within(processRoot, path));
  const error = (file, line, code, message) =>
    errors.push({
      file: portable(relative(root, file)),
      line,
      code,
      message,
    });
  const paths = new Set([
    ...rootEntries,
    resolve(root, '.github/pull_request_template.md'),
    resolve(docsRoot, 'README.md'),
    ...(await filesBelow(docsRoot, new Set(['.md']), root)),
    resolve(implementationRoot, 'README.md'),
    ...(await filesBelow(implementationRoot, new Set(['.md']), root)),
  ]);
  for (const path of [...paths].sort()) {
    if (!(await exists(path))) {
      error(path, 1, 'missing-document', '缺少文档入口文件');
      continue;
    }
    if (!within(root, await realpath(path))) {
      error(path, 1, 'outside-root', '文档不能指向仓库外的文件');
      continue;
    }
    try {
      const text = await readFile(path, 'utf8');
      const ast = await parsers.markdown.parse(text);
      const data = markdownData(ast);
      const category = standardCategory(portable(relative(root, path)));
      data.category = category;
      if (category) checkStandardSections(path, data, category, error);
      if (isFormal(path) && !within(resolve(docsRoot, 'templates'), path)) {
        for (const token of text.matchAll(/\{\{DOC_[A-Z_]+\}\}/g)) {
          error(
            path,
            text.slice(0, token.index).split('\n').length,
            'template-token',
            `正式文档仍含模板占位符：${token[0]}`,
          );
        }
      }
      documents.set(path, data);
      graph.set(path, new Set());
      const titles = data.headings.filter((node) => node.depth === 1);
      if (titles.length !== 1) {
        error(
          path,
          titles[1]?.position.start.line ?? 1,
          'h1-count',
          `应有且仅有一个一级标题，实际 ${titles.length} 个`,
        );
      }
    } catch (cause) {
      error(
        path,
        cause.loc?.start?.line ?? 1,
        'markdown-parse',
        `Markdown 解析失败：${cause.message}`,
      );
    }
  }

  const lineCounts = new Map();
  const linkedMarkdown = new Map();
  for (const [path, document] of documents) {
    for (const { node, url, navigation } of document.links) {
      if (/^[a-z][a-z\d+.-]*:/i.test(url) || url.startsWith('//')) continue;
      const line = node.position.start.line;
      const hash = url.indexOf('#');
      let targetPath;
      let anchor;
      try {
        const beforeHash = hash < 0 ? url : url.slice(0, hash);
        const pathname = decodeURIComponent(beforeHash.split('?')[0]);
        anchor = hash < 0 ? '' : decodeURIComponent(url.slice(hash + 1));
        targetPath = pathname
          ? resolve(pathname.startsWith('/') ? root : dirname(path), pathname.replace(/^\//, ''))
          : path;
      } catch {
        error(path, line, 'invalid-url', `链接编码无效：${url}`);
        continue;
      }
      if (!within(root, targetPath)) {
        error(path, line, 'outside-root', `相对链接超出仓库：${url}`);
        continue;
      }
      if (isFormal(path) && isProcess(targetPath)) {
        error(path, line, 'formal-to-process-link', `正式文档不能引用实施文档：${url}`);
        continue;
      }
      let target = await exists(targetPath);
      if (!target) {
        error(path, line, 'missing-target', `链接目标不存在：${url}`);
        continue;
      }
      let realTarget = await realpath(targetPath);
      if (!within(root, realTarget)) {
        error(path, line, 'outside-root', `链接经符号链接超出仓库：${url}`);
        continue;
      }
      if (isFormal(path) && isProcess(realTarget)) {
        error(path, line, 'formal-to-process-link', `正式文档不能引用实施文档：${url}`);
        continue;
      }
      if (target.isDirectory()) {
        const index = resolve(targetPath, 'README.md');
        if (await exists(index)) {
          targetPath = index;
          target = await stat(index);
          realTarget = await realpath(index);
          if (!within(root, realTarget)) {
            error(path, line, 'outside-root', `目录 README 经符号链接超出仓库：${url}`);
            continue;
          }
        } else if (anchor) {
          error(path, line, 'missing-anchor', `目录没有可校验锚点的 README.md：${url}`);
          continue;
        }
      }
      if (isFormal(path) && isProcess(realTarget)) {
        error(path, line, 'formal-to-process-link', `正式文档不能引用实施文档：${url}`);
        continue;
      }
      if (navigation) {
        if (documents.has(targetPath)) graph.get(path).add(targetPath);
        if (target.isFile()) document.targets.add(targetPath);
        if (within(docsRoot, path) && target.isFile()) coveredSources.add(targetPath);
      }
      if (!anchor) continue;
      let targetDocument = documents.get(targetPath) ?? linkedMarkdown.get(targetPath);
      if (!targetDocument && target.isFile() && extname(targetPath) === '.md') {
        targetDocument = markdownData(
          await parsers.markdown.parse(await readFile(targetPath, 'utf8')),
        );
        linkedMarkdown.set(targetPath, targetDocument);
      }
      if (targetDocument) {
        if (!targetDocument.anchors.has(anchor)) {
          error(path, line, 'missing-anchor', `标题锚点不存在：${url}`);
        }
      } else if (
        /^L[1-9]\d*(?:-L[1-9]\d*)?$/.test(anchor) &&
        target.isFile() &&
        lineAnchorExtensions.has(extname(targetPath))
      ) {
        if (!lineCounts.has(targetPath)) {
          const text = await readFile(targetPath, 'utf8');
          lineCounts.set(targetPath, text.split('\n').length - (text.endsWith('\n') ? 1 : 0));
        }
        const [start, end = start] = anchor.slice(1).split('-L').map(Number);
        if (end < start || end > lineCounts.get(targetPath)) {
          error(path, line, 'missing-anchor', `源码行号超出范围：${url}`);
        }
      } else {
        error(
          path,
          line,
          'unsupported-anchor',
          `不能校验此文件的锚点（源码请使用 #L行号）：${url}`,
        );
      }
    }
  }

  for (const navigationRoot of [docsRoot, implementationRoot]) {
    const reached = new Set();
    const queue = [resolve(navigationRoot, 'README.md')];
    while (queue.length) {
      const path = queue.pop();
      if (reached.has(path)) continue;
      reached.add(path);
      queue.push(
        ...[...(graph.get(path) ?? [])].filter((target) => within(navigationRoot, target)),
      );
    }
    for (const path of documents.keys()) {
      if (within(navigationRoot, path) && !reached.has(path)) {
        const index = portable(relative(root, resolve(navigationRoot, 'README.md')));
        error(path, 1, 'orphan-document', `无法从 ${index} 沿 Markdown 链接到达此文档`);
      }
    }
  }

  const sourceFiles = [];
  for (const sourceRoot of options.sourceRoots ?? defaultSourceRoots) {
    const path = resolve(root, sourceRoot);
    if (!within(root, path)) throw new Error(`源码目录超出仓库：${sourceRoot}`);
    sourceFiles.push(...(await filesBelow(path, sourceExtensions, root)));
  }
  const sourceFileSet = new Set(sourceFiles);
  for (const [path, document] of documents) {
    if (!document.category) continue;
    for (const navigation of ['docs/README.md', `docs/${document.category}/README.md`]) {
      if (!document.targets.has(resolve(root, navigation))) {
        error(path, 1, 'required-navigation', `能力文档需直接链接导航入口：${navigation}`);
      }
    }
    if (![...document.targets].some((target) => sourceFileSet.has(target))) {
      error(
        path,
        1,
        'required-source',
        '能力文档需直接链接至少一个源码目录内的 TS、TSX 或 CSS 文件',
      );
    }
    if (
      ![...document.targets].some((target) => /\.(?:test|spec)\.(?:ts|tsx|js|mjs)$/.test(target))
    ) {
      error(path, 1, 'required-test', '能力文档需直接链接至少一个存在的 .test 或 .spec 测试文件');
    }
  }
  for (const path of sourceFiles) {
    if (!coveredSources.has(path)) {
      error(
        path,
        1,
        'source-uncovered',
        '源码文件缺少来自 docs/ 的 Markdown 链接；请补充所属模块或组件文档',
      );
    }
  }
  return { documents: documents.size, sourceFiles: sourceFiles.length, errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--root')) {
    process.stderr.write('用法：node scripts/check-docs.mjs [--root 仓库目录]\n');
    process.exitCode = 1;
  } else {
    try {
      const result = await checkDocumentation(args[1] ?? defaultRoot);
      for (const issue of result.errors) {
        process.stderr.write(`${issue.file}:${issue.line}: [${issue.code}] ${issue.message}\n`);
      }
      if (result.errors.length) {
        process.stderr.write(`文档检查失败：${result.errors.length} 个问题。\n`);
        process.exitCode = 1;
      } else {
        process.stdout.write(
          `文档检查通过：${result.documents} 篇文档，${result.sourceFiles} 个源码文件有文档链接。\n`,
        );
      }
    } catch (cause) {
      process.stderr.write(`文档检查失败：${cause.message}\n`);
      process.exitCode = 1;
    }
  }
}
