import { readdir, readFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const portable = (path) => path.split(sep).join('/');
const moduleOf = (path) => portable(path).match(/(?:^|\/)modules\/([^/]+)\//)?.[1];
const forbiddenPublic =
  /(?:^|\/)(?:services|repositories|models|sessions|projection)(?:\/|$)|(?:^|\/)module\.[cm]?tsx?$|^(?:pg|drizzle-orm|fastify)(?:\/|$)/;
const implementationPackage = /^(?:@types\/)?(?:pg|drizzle-orm|fastify|react(?:-dom)?)(?:\/|$)/;
const implementationPath =
  /\/node_modules\/(?:@types\/)?(?:pg|drizzle-orm|fastify|react(?:-dom)?)(?:\/|$)/;
const forbiddenPackage = (specifier, resolved) =>
  implementationPackage.test(specifier) ||
  implementationPackage.test(resolved?.packageId?.name ?? '') ||
  implementationPath.test(portable(resolved?.resolvedFileName ?? ''));
const containsForeignKey = (sql) =>
  /\bFOREIGN\s+KEY\b|\bREFERENCES\s+["\w]/i.test(sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ''));
const layerOf = (file) =>
  portable(file).match(
    /\/modules\/[^/]+\/(routes|services|repositories|models|capabilities)(?:\/|\.ts$)/,
  )?.[1] ?? (moduleOf(file) && /\/module\.ts$/.test(portable(file)) ? 'module' : undefined);
const persistencePackage = /^(?:@types\/)?(?:pg|drizzle-orm|redis|@redis)(?:\/|$)/;
const persistencePath = /\/node_modules\/(?:@types\/)?(?:pg|drizzle-orm|redis|@redis)(?:\/|$)/;
const identityCapability = (file) =>
  portable(file).endsWith('/modules/identity/capabilities/IdentityCapability.ts');
const httpMethodNames = new Set([
  'route',
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'head',
  'options',
  'all',
]);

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
  const dependencies = new Map(files.map((file) => [file, []]));
  const httpExecutors = new Set();
  const capabilityCalls = new Set();
  const persistenceCalls = new Set();
  const program = ts.createProgram(files, { ...config.options, noLib: true });
  const checker = program.getTypeChecker();
  // Follow TypeScript symbols through named imports, aliases and barrel re-exports.
  const declarationsOf = (symbol, seen = new Set()) => {
    if (!symbol || seen.has(symbol)) return [];
    seen.add(symbol);
    if (symbol.flags & ts.SymbolFlags.Alias)
      return declarationsOf(checker.getAliasedSymbol(symbol), seen);
    return (symbol.declarations ?? []).flatMap((declaration) =>
      ts.isVariableDeclaration(declaration) && declaration.initializer
        ? [
            declaration,
            ...declarationsOf(checker.getSymbolAtLocation(declaration.initializer), seen),
          ]
        : [declaration],
    );
  };
  const importedDeclarations = (node) => {
    if (ts.isImportTypeNode(node))
      return declarationsOf(node.qualifier && checker.getSymbolAtLocation(node.qualifier));
    const bindings = ts.isImportDeclaration(node)
      ? node.importClause?.namedBindings
      : node.exportClause;
    const defaults =
      ts.isImportDeclaration(node) && node.importClause?.name
        ? declarationsOf(checker.getSymbolAtLocation(node.importClause.name))
        : [];
    if (bindings && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)))
      return [
        ...defaults,
        ...bindings.elements.flatMap((entry) =>
          declarationsOf(checker.getSymbolAtLocation(entry.name)),
        ),
      ];
    if (defaults.length && !bindings) return defaults;
    const specifier = node.moduleSpecifier;
    const symbol = specifier && checker.getSymbolAtLocation(specifier);
    return symbol
      ? checker.getExportsOfModule(symbol).flatMap((entry) => declarationsOf(entry))
      : [];
  };
  const errors = [];
  const ownershipPath = resolve(projectRoot, 'scripts/table-ownership.json');
  const ownership = JSON.parse(await readFile(ownershipPath, 'utf8'));
  const report = (file, source, node, code, message) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    errors.push({ file: portable(relative(projectRoot, file)), line, code, message });
  };

  for (const file of files) {
    const source = program.getSourceFile(file);
    const owner = moduleOf(file);
    const visitDependency = (node, specifier, typeOnly) => {
      const resolved = ts.resolveModuleName(specifier, file, config.options, ts.sys).resolvedModule;
      const target = resolved?.resolvedFileName;
      const declarations = importedDeclarations(node);
      const names = declarations.map((declaration) => declaration.name?.getText());
      const targets = new Set(
        [target, ...declarations.map((declaration) => declaration.getSourceFile().fileName)].filter(
          Boolean,
        ),
      );
      const contextOnly =
        typeOnly &&
        declarations.length > 0 &&
        declarations.every(
          (declaration) =>
            portable(declaration.getSourceFile().fileName).endsWith(
              '/platform/database/context.ts',
            ) && declaration.name?.getText() === 'OperationContext',
        );
      const metadataOnly =
        declarations.length > 0 &&
        declarations.every(
          (declaration) =>
            portable(declaration.getSourceFile().fileName).endsWith(
              '/platform/http/contracts.ts',
            ) && ['routeContracts', 'RouteContract'].includes(declaration.name?.getText()),
        );
      const seedExport =
        portable(file).endsWith('/modules/identity/module.ts') &&
        ts.isExportDeclaration(node) &&
        !typeOnly &&
        names.length === 1 &&
        names[0] === 'seedIdentity' &&
        node.exportClause &&
        ts.isNamedExports(node.exportClause) &&
        node.exportClause.elements.length === 1 &&
        node.exportClause.elements[0].name.text === 'seedIdentity' &&
        portable(target ?? '').endsWith('/modules/identity/repositories/seed.ts');
      dependencies.get(file).push({
        target,
        targets,
        node,
        source,
        specifier,
        resolved,
        typeOnly,
        contextOnly,
        metadataOnly,
        seedExport,
      });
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
    const exposesIdentityStorage = (type) =>
      [...(type.aliasSymbol?.declarations ?? []), ...(type.getSymbol()?.declarations ?? [])].some(
        (declaration) =>
          /\/modules\/identity\/(?:sessions|projection)\//.test(
            portable(declaration.getSourceFile().fileName),
          ),
      );
    const walk = (node) => {
      // Composition exports operations, never the raw session/projection instance.
      if (
        owner === 'identity' &&
        layerOf(file) === 'module' &&
        ts.isReturnStatement(node) &&
        node.expression
      ) {
        const result = checker.getTypeAtLocation(node.expression);
        if (
          result
            .getProperties()
            .some((property) =>
              exposesIdentityStorage(checker.getTypeOfSymbolAtLocation(property, node.expression)),
            )
        )
          report(
            file,
            source,
            node,
            'identity-storage-export',
            '身份装配仅公开能力和生命周期操作，不返回会话或投影实例。',
          );
      }
      if (
        identityCapability(file) &&
        ((ts.isParameter(node) &&
          ts.isConstructorDeclaration(node.parent) &&
          node.modifiers?.length) ||
          ts.isPropertyDeclaration(node)) &&
        node.type &&
        !node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.PrivateKeyword) &&
        exposesIdentityStorage(checker.getTypeAtLocation(node.type))
      )
        report(
          file,
          source,
          node,
          'identity-storage-export',
          '身份能力不得公开内部会话或投影实例。',
        );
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
      if (ts.isCallExpression(node)) {
        const expression = node.expression;
        const member = ts.isPropertyAccessExpression(expression)
          ? expression.name.text
          : ts.isElementAccessExpression(expression) &&
              ts.isStringLiteralLike(expression.argumentExpression)
            ? expression.argumentExpression.text
            : undefined;
        const declarations = declarationsOf(
          checker.getSymbolAtLocation(expression) ??
            (member &&
              checker.getPropertyOfType(checker.getTypeAtLocation(expression.expression), member)),
        );
        if (
          owner &&
          declarations.some(
            (declaration) =>
              /\/node_modules\/drizzle-orm\/pg-core\//.test(
                portable(declaration.getSourceFile().fileName),
              ) && declaration.name?.getText() === 'pgTable',
          )
        ) {
          const table = node.arguments[0];
          if (!table || !ts.isStringLiteralLike(table))
            report(
              file,
              source,
              node,
              'table-registration',
              '模块表声明必须使用静态字符串表名并登记所有者。',
            );
          else if (ownership[table.text] !== owner)
            report(
              file,
              source,
              table,
              'table-registration',
              `表 ${table.text} 必须在 scripts/table-ownership.json 登记为 ${owner}，当前为 ${ownership[table.text] ?? '未登记'}。`,
            );
        }
        const executesPersistence =
          (!declarations.length &&
            ['connection', 'transaction', 'readSnapshot'].includes(member)) ||
          declarations.some(
            (declaration) =>
              portable(declaration.getSourceFile().fileName).includes('/platform/database/') &&
              ['connection', 'run', 'readSnapshot', 'transaction'].includes(
                declaration.name?.getText(),
              ),
          );
        if (executesPersistence) persistenceCalls.add(file);
        if (
          ['routes', 'module', 'capabilities'].includes(layerOf(file)) &&
          !identityCapability(file) &&
          executesPersistence
        )
          report(
            file,
            source,
            node,
            'layer-persistence-call',
            '路由、装配和普通能力不得获取数据库连接或组织数据库事务。',
          );
        const callsCapability = declarations.some(
          (declaration) =>
            moduleOf(declaration.getSourceFile().fileName) &&
            /\/public\.ts$/.test(portable(declaration.getSourceFile().fileName)) &&
            (ts.isMethodSignature(declaration) || ts.isPropertySignature(declaration)),
        );
        if (callsCapability) capabilityCalls.add(file);
        if (layerOf(file) === 'routes' && callsCapability)
          report(
            file,
            source,
            node,
            'route-capability-call',
            '路由不得调用注入的业务能力，跨模块协作由本模块 service 组织。',
          );
        const executesHttp = declarations.some((declaration) => {
          const origin = portable(declaration.getSourceFile().fileName);
          return (
            (origin.endsWith('/platform/http/contracts.ts') &&
              declaration.name?.getText() === 'registerRoute') ||
            (/\/node_modules\/(?:@types\/)?fastify(?:\/|$)/.test(origin) &&
              httpMethodNames.has(member))
          );
        });
        if (executesHttp) httpExecutors.add(file);
        if (layerOf(file) === 'module' && executesHttp)
          report(
            file,
            source,
            node,
            'composition-http',
            'module.ts 只装配模块并委托 registerRoutes，不实现 HTTP handler。',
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

  // Inspect intermediate helpers, stopping at the intended service/composition boundary.
  // A named service re-export of a repository symbol still exposes its original declaration.
  for (const file of files) {
    const layer = layerOf(file);
    if (!['routes', 'module', 'capabilities', 'services'].includes(layer)) continue;
    const identityInfrastructure = identityCapability(file);
    const inspected = new Set();
    const inspect = (current, first) => {
      if (inspected.has(current)) return;
      inspected.add(current);
      if (layer === 'module' && first && httpExecutors.has(current))
        report(
          file,
          first.source,
          first.node,
          'composition-http',
          'HTTP handler 必须位于 routes 层，module.ts 仅委托 registerRoutes。',
        );
      if (layer === 'routes' && first && capabilityCalls.has(current))
        report(
          file,
          first.source,
          first.node,
          'route-capability-call',
          '路由不得通过辅助文件调用业务能力，跨模块协作由本模块 service 组织。',
        );
      if (layer !== 'services' && !identityInfrastructure && first && persistenceCalls.has(current))
        report(
          file,
          first.source,
          first.node,
          'layer-persistence-call',
          '路由、装配和普通能力不得通过辅助文件获取数据库连接或组织事务。',
        );
      for (const edge of dependencies.get(current) ?? []) {
        if (
          (layer === 'services' &&
            edge.metadataOnly &&
            portable(edge.target ?? '').endsWith('/platform/http/contracts.ts')) ||
          (edge.contextOnly &&
            portable(edge.target ?? '').endsWith('/platform/database/context.ts')) ||
          (layer === 'module' &&
            edge.typeOnly &&
            /\/platform\/(?:database|redis)\//.test(portable(edge.target ?? ''))) ||
          (current === file && layer === 'module' && edge.seedExport)
        )
          continue;
        const entry = first ?? edge;
        const databasePackage =
          persistencePackage.test(edge.specifier) ||
          persistencePackage.test(edge.resolved?.packageId?.name ?? '') ||
          [...edge.targets].some((target) => persistencePath.test(portable(target)));
        const fastify =
          /^fastify(?:\/|$)/.test(edge.specifier) ||
          edge.resolved?.packageId?.name === 'fastify' ||
          [...edge.targets].some((target) =>
            /\/node_modules\/(?:@types\/)?fastify(?:\/|$)/.test(portable(target)),
          );
        const forbidden = [...edge.targets].some((target) => {
          const path = portable(target);
          const targetLayer = layerOf(target);
          if (layer === 'services')
            return (
              ['routes', 'module'].includes(targetLayer) ||
              /\/platform\/http\/(?:authorization|session)\.ts$/.test(path) ||
              (path.endsWith('/platform/http/contracts.ts') && !edge.metadataOnly)
            );
          if (layer === 'routes' && targetLayer === 'capabilities') return true;
          if (layer === 'capabilities' && ['routes', 'module'].includes(targetLayer)) return true;
          if (!identityInfrastructure && ['repositories', 'models'].includes(targetLayer))
            return true;
          if (
            layer === 'capabilities' &&
            /\/platform\/http\/(?:contracts|authorization|session)\.ts$/.test(path)
          )
            return true;
          return (
            layer !== 'module' &&
            !identityInfrastructure &&
            ((/\/platform\/database\//.test(path) && !edge.contextOnly) ||
              /\/platform\/redis\/|\/modules\/[^/]+\/(?:sessions|projection)\//.test(path))
          );
        });
        if (
          forbidden ||
          (layer === 'services'
            ? fastify
            : (!identityInfrastructure && databasePackage) || (layer === 'capabilities' && fastify))
        ) {
          report(
            file,
            entry.source,
            entry.node,
            'layer-dependency',
            `${layer} 不得通过 ${edge.specifier} 依赖该层实现；业务入口经 service，持久化留在模块内部。`,
          );
          continue;
        }
        const targetLayer = edge.target && layerOf(edge.target);
        if (layer !== 'services' && targetLayer === 'services') continue;
        if (
          layer === 'module' &&
          (['routes', 'capabilities'].includes(targetLayer) ||
            /\/modules\/[^/]+\/(?:sessions|projection)\//.test(portable(edge.target ?? '')))
        )
          continue;
        if (edge.target && fileSet.has(edge.target)) inspect(edge.target, entry);
      }
    };
    inspect(file);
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
