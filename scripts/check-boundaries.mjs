import { readdir, readFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const portable = (path) => path.split(sep).join('/');
const moduleOf = (path) => portable(path).match(/(?:^|\/)modules\/([^/]+)\//)?.[1];
const forbiddenPublic =
  /(?:^|\/)(?:services|repositories|models)(?:\/|$)|(?:^|\/)module\.[cm]?tsx?$|^(?:pg|drizzle-orm|fastify)(?:\/|$)/;
const implementationPackage = /^(?:@types\/)?(?:pg|drizzle-orm|fastify|react(?:-dom)?)(?:\/|$)/;
const implementationPath =
  /\/node_modules\/(?:@types\/)?(?:pg|drizzle-orm|fastify|react(?:-dom)?)(?:\/|$)/;
const forbiddenPackage = (specifier, resolved) =>
  implementationPackage.test(specifier) ||
  implementationPackage.test(resolved?.packageId?.name ?? '') ||
  implementationPath.test(portable(resolved?.resolvedFileName ?? ''));
const containsForeignKey = (sql) =>
  /\bFOREIGN\s+KEY\b|\bREFERENCES\s+["\w]/i.test(sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ''));

async function sourcesBelow(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await sourcesBelow(path)));
    else if (/\.[cm]?tsx?$/.test(entry.name)) files.push(path);
  }
  return files;
}

/** Resolve imports with TypeScript, including aliases and re-exports. No source is executed. */
export async function checkBoundaries(projectRoot = root) {
  const apiRoot = resolve(projectRoot, 'apps/api');
  const configPath = resolve(apiRoot, 'tsconfig.json');
  const raw = ts.readConfigFile(configPath, ts.sys.readFile);
  if (raw.error) throw new Error(ts.flattenDiagnosticMessageText(raw.error.messageText, '\n'));
  const config = ts.parseJsonConfigFileContent(raw.config, ts.sys, apiRoot);
  const files = await sourcesBelow(resolve(apiRoot, 'src'));
  try {
    files.push(...(await sourcesBelow(resolve(projectRoot, 'packages/contracts/src'))));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const fileSet = new Set(files);
  const edges = new Map(files.map((file) => [file, []]));
  const errors = [];
  const ownershipPath = resolve(projectRoot, 'scripts/table-ownership.json');
  const ownership = JSON.parse(await readFile(ownershipPath, 'utf8'));
  const report = (file, source, node, code, message) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    errors.push({ file: portable(relative(projectRoot, file)), line, code, message });
  };

  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      await readFile(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const owner = moduleOf(file);
    const visitDependency = (node, specifier, typeOnly) => {
      const resolved = ts.resolveModuleName(specifier, file, config.options, ts.sys).resolvedModule;
      const target = resolved?.resolvedFileName;
      if (target && fileSet.has(target))
        edges.get(file).push({ target, node, source, typeOnly, specifier });
      const targetOwner = target && moduleOf(target);
      if (
        portable(file).includes('/packages/contracts/src/') &&
        (forbiddenPackage(specifier, resolved) || (target && portable(target).includes('/apps/')))
      ) {
        report(
          file,
          source,
          node,
          'contract-platform',
          '跨端协议不得依赖React、服务端实现或数据库对象。',
        );
      }
      if (targetOwner && owner && owner !== targetOwner) {
        if (!typeOnly || !/(?:^|\/)public\.ts$/.test(portable(target))) {
          report(file, source, node, 'cross-module', '跨模块仅允许从 public.ts 导入公开类型。');
        }
      }
      if (
        targetOwner &&
        /(?:^|\/)module\.ts$/.test(portable(target)) &&
        !portable(file).includes('/bootstrap/')
      ) {
        report(file, source, node, 'composition-only', '仅 bootstrap 可以导入模块装配入口。');
      }
      if (portable(file).includes('/platform/') && targetOwner) {
        report(file, source, node, 'platform-direction', 'platform 不得依赖业务模块。');
      }
    };
    const walk = (node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        const typeOnly = Boolean(
          clause?.isTypeOnly ||
          (!clause?.name &&
            bindings &&
            ts.isNamedImports(bindings) &&
            bindings.elements.length &&
            bindings.elements.every((entry) => entry.isTypeOnly)),
        );
        visitDependency(node, node.moduleSpecifier.text, typeOnly);
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const typeOnly =
          node.isTypeOnly ||
          Boolean(
            node.exportClause &&
            ts.isNamedExports(node.exportClause) &&
            node.exportClause.elements.length &&
            node.exportClause.elements.every((entry) => entry.isTypeOnly),
          );
        visitDependency(node, node.moduleSpecifier.text, typeOnly);
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        visitDependency(node, node.argument.literal.text, true);
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      ) {
        const argument = node.arguments[0];
        if (argument && ts.isStringLiteralLike(argument))
          visitDependency(node, argument.text, false);
        else if (owner || portable(file).includes('/platform/'))
          report(
            file,
            source,
            node,
            'dynamic-dependency',
            '模块与平台中的动态依赖必须使用可静态解析的字符串。',
          );
      }
      if (
        (ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'references') ||
        (ts.isIdentifier(node) && node.text === 'foreignKey')
      ) {
        report(file, source, node, 'foreign-key', '数据库关联由业务事务维护，禁止声明数据库外键。');
      }
      if (
        ts.isStringLiteralLike(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        if (containsForeignKey(node.text))
          report(file, source, node, 'foreign-key', '运行时SQL禁止创建数据库外键。');
        if (owner) {
          for (const match of node.text.matchAll(
            /\b(?:FROM|JOIN|UPDATE|INTO|TRUNCATE(?:\s+TABLE)?)\s+((?:"[a-z_][a-z\d_]*"|[a-z_][a-z\d_]*)(?:\s*\.\s*(?:"[a-z_][a-z\d_]*"|[a-z_][a-z\d_]*))?)/gi,
          )) {
            const table = match[1].split('.').at(-1).replaceAll('"', '').trim().toLowerCase();
            const tableOwner = ownership[table];
            if (tableOwner && tableOwner !== owner)
              report(
                file,
                source,
                node,
                'table-owner',
                `模块 ${owner} 不得直接访问 ${tableOwner} 所有的表 ${match[1]}。`,
              );
          }
        }
      }
      ts.forEachChild(node, walk);
    };
    walk(source);
  }

  const migrations = resolve(apiRoot, 'migrations');
  let migrationFiles = [];
  try {
    migrationFiles = await readdir(migrations);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const name of migrationFiles.filter((name) => name.endsWith('.sql'))) {
    const file = resolve(migrations, name);
    const source = await readFile(file, 'utf8');
    if (containsForeignKey(source))
      errors.push({
        file: portable(relative(projectRoot, file)),
        line: 1,
        code: 'foreign-key',
        message: '顺序迁移禁止数据库外键，关联删除必须由业务事务维护。',
      });
  }

  // Public type closures cannot conceal persistence/server implementation dependencies.
  for (const file of files.filter(
    (path) => moduleOf(path) && /\/public\.ts$/.test(portable(path)),
  )) {
    const visited = new Set();
    const inspect = async (current) => {
      if (visited.has(current)) return;
      visited.add(current);
      const source = ts.createSourceFile(
        current,
        await readFile(current, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      const visit = (node) => {
        let specifier;
        if (
          (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
          node.moduleSpecifier &&
          ts.isStringLiteral(node.moduleSpecifier)
        )
          specifier = node.moduleSpecifier.text;
        else if (
          ts.isImportTypeNode(node) &&
          ts.isLiteralTypeNode(node.argument) &&
          ts.isStringLiteral(node.argument.literal)
        )
          specifier = node.argument.literal.text;
        if (specifier) {
          const resolved = ts.resolveModuleName(
            specifier,
            current,
            config.options,
            ts.sys,
          ).resolvedModule;
          const target = resolved?.resolvedFileName;
          if (
            forbiddenPackage(specifier, resolved) ||
            forbiddenPublic.test(specifier) ||
            (target && forbiddenPublic.test(portable(target)))
          ) {
            report(
              current,
              source,
              node,
              'public-leak',
              `公开契约 ${portable(relative(projectRoot, file))} 依赖内部实现 ${specifier}。`,
            );
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      for (const edge of edges.get(current) ?? []) await inspect(edge.target);
    };
    await inspect(file);
  }

  const visiting = new Set();
  const visited = new Set();
  const visit = (file) => {
    if (visited.has(file)) return;
    visiting.add(file);
    for (const edge of edges.get(file) ?? []) {
      if (visiting.has(edge.target))
        report(
          file,
          edge.source,
          edge.node,
          'dependency-cycle',
          `循环依赖指向 ${portable(relative(projectRoot, edge.target))}。`,
        );
      else visit(edge.target);
    }
    visiting.delete(file);
    visited.add(file);
  };
  for (const file of files) visit(file);
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = await checkBoundaries();
  for (const issue of errors)
    console.error(`${issue.file}:${issue.line}: [${issue.code}] ${issue.message}`);
  if (errors.length) process.exitCode = 1;
  else console.log('模块边界检查通过。');
}
