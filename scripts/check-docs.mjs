import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsers } from 'prettier/plugins/markdown';

const defaultRoot = fileURLToPath(new URL('../', import.meta.url));
const defaultSourceRoots = ['apps/api/src', 'apps/web/src', 'packages/contracts/src'];
const sourceExtensions = new Set(['.ts', '.tsx', '.css']);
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
  return { headings, anchors: headingAnchors(headings), links: direct };
}

/** Offline structure checks. File coverage is an index check, not a semantic correctness claim. */
export async function checkDocumentation(root = defaultRoot, options = {}) {
  root = await realpath(resolve(root));
  const errors = [];
  const documents = new Map();
  const graph = new Map();
  const coveredSources = new Set();
  const docsRoot = resolve(root, 'docs');
  const error = (file, line, code, message) =>
    errors.push({
      file: portable(relative(root, file)),
      line,
      code,
      message,
    });
  const paths = new Set([
    resolve(root, 'README.md'),
    resolve(root, 'AGENTS.md'),
    resolve(docsRoot, 'README.md'),
    ...(await filesBelow(docsRoot, new Set(['.md']), root)),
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
      const ast = await parsers.markdown.parse(await readFile(path, 'utf8'));
      const data = markdownData(ast);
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
      let target = await exists(targetPath);
      if (!target) {
        error(path, line, 'missing-target', `链接目标不存在：${url}`);
        continue;
      }
      if (!within(root, await realpath(targetPath))) {
        error(path, line, 'outside-root', `链接经符号链接超出仓库：${url}`);
        continue;
      }
      if (target.isDirectory()) {
        const index = resolve(targetPath, 'README.md');
        if (await exists(index)) {
          targetPath = index;
          target = await stat(index);
          if (!within(root, await realpath(index))) {
            error(path, line, 'outside-root', `目录 README 经符号链接超出仓库：${url}`);
            continue;
          }
        } else if (anchor) {
          error(path, line, 'missing-anchor', `目录没有可校验锚点的 README.md：${url}`);
          continue;
        }
      }
      if (navigation) {
        if (documents.has(targetPath)) graph.get(path).add(targetPath);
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

  const reached = new Set();
  const queue = [resolve(docsRoot, 'README.md')];
  while (queue.length) {
    const path = queue.pop();
    if (reached.has(path)) continue;
    reached.add(path);
    queue.push(...(graph.get(path) ?? []));
  }
  for (const path of documents.keys()) {
    if (within(docsRoot, path) && !reached.has(path)) {
      error(path, 1, 'orphan-document', '无法从 docs/README.md 沿 Markdown 链接到达此文档');
    }
  }

  const sourceFiles = [];
  for (const sourceRoot of options.sourceRoots ?? defaultSourceRoots) {
    const path = resolve(root, sourceRoot);
    if (!within(root, path)) throw new Error(`源码目录超出仓库：${sourceRoot}`);
    sourceFiles.push(...(await filesBelow(path, sourceExtensions, root)));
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
