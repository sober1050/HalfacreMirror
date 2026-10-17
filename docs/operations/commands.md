# 开发命令目录

[文档导航](../README.md) · [启动指南](../guides/getting-started.md) · [测试指南](../standards/testing.md)

从仓库根目录运行，版本及脚本以 [package.json](../../package.json) 为准。依赖使用 `pnpm install --frozen-lockfile`；修改依赖时另行更新锁文件。

## 质量门禁

| 命令                             | 内容与限制                                                                                                |
| -------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `pnpm check` / `pnpm check:fast` | 格式、ESLint、模块边界、类型、无需数据库的测试、OpenAPI、文档、构建；不连接数据库，不替代浏览器与发布验收 |
| `pnpm format:check`              | 检查 Prettier 格式；修改时仅格式化本次任务路径                                                            |
| `pnpm lint`                      | Hooks规则与依赖、浮动Promise、异步回调误用；配置见[ESLint](../../eslint.config.mjs)                       |
| `pnpm boundaries:check`          | 真实路径、类型导入、业务分层与装配边界、循环、公开类型依赖、表所有权及禁止数据库外键                      |
| `pnpm typecheck`                 | 工作区以及 Web测试、Playwright配置和浏览器测试；见[测试配置](../../tsconfig.tests.json)                   |
| `pnpm test`                      | API纯测试、Web纯测试、contracts、开发进程、文档与工具测试                                                 |
| `pnpm test:contracts`            | 共享协议及输入输出验证                                                                                    |
| `pnpm test:tooling`              | 边界违规fixture、隔离库所有权与失败清理                                                                   |
| `pnpm test:dev`                  | 真实tsx/Vite与临时HTTP fixture验证进程信号、启动失败和端口释放；不连接数据库                              |
| `pnpm test:docs`                 | 文档检查器与白名单中可执行示例                                                                            |
| `pnpm docs:check`                | 链接、章节、导航和源码索引；不执行任意Markdown代码                                                        |
| `pnpm openapi:check`             | 根据真实路由定义验证生成协议与保存产物一致                                                                |
| `pnpm openapi:generate`          | 显式更新OpenAPI产物；应审查并随代码交付                                                                   |

边界入口为[检查器](../../scripts/check-boundaries.mjs)、[表所有权](../../scripts/table-ownership.json)及[允许/违规测试](../../tests/boundaries.test.mjs)。业务分层与明确例外见[后端架构](../architecture/backend.md)。检查按 Drizzle 符号识别当前模块的 `pgTable` 声明，包括导入、局部别名与命名空间调用；表名须为静态字符串字面量，清单所有者必须与声明模块一致，缺失、误属或动态表名会报告 `table-registration`。

静态 SQL 直接引用清单内其他所有者的表会报告 `table-owner`，包括身份模块的投影状态和 outbox 表。平台原始 SQL 表继续显式登记，工具测试核对两个既有平台表归属；检查器不从全部历史迁移重建当前表集合。已删除的历史 `sessions` 登记不代表当前仍有该表。动态拼接 SQL、清单之外的原始 SQL 表和非 `pgTable` 建模方式仍须代码评审，不能将本门禁视为完整 SQL 解析器，也不可绕过模块公开能力访问别人的表。

[开发进程入口](../../scripts/dev.mjs)导出 `resolveDevelopmentCommands(requested, env)` 解析真实tsx/Vite命令和 `runDevelopment(commands, env)` 管理同批子进程；CLI仍直接组合两者。[进程测试](../../tests/dev-process.test.mjs)只替换tsx的API入口为临时HTTP fixture，保留真实watcher、Vite、pnpm父进程及信号转发。它不验证生产API初始化或认证，这些由数据库及发布验收负责。

## 独立环境验收

| 命令                         | 环境与副作用                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `pnpm test:integration`      | 创建临时PostgreSQL、Redis容器和唯一 `_test` 数据库，执行严格API集成测试，finally清理本次资源；缺环境或Docker权限直接失败 |
| `pnpm test:browser:isolated` | 构建后创建独立数据库、随机本地端口、管理员和服务，执行浏览器场景并清理；需要已安装Playwright浏览器                       |
| `pnpm test:release`          | 构建生产镜像，用唯一Compose项目和卷完成HTTPS、安装、备份恢复和发号验收，再删除该项目资源                                 |
| `pnpm test:browser`          | 对显式运行环境直接执行Playwright；真实业务场景会写数据，优先使用隔离入口                                                 |

集成或浏览器作业可显式提供 `TEST_DATABASE_ADMIN_URL`，复用具有创建数据库权限的**测试服务器**。运行器仅借用此连接创建唯一库，不清空或删除连接URL本身指向的数据库；不会读取 `DATABASE_URL` 作为测试库。不要输出实际连接串。

限定浏览器场景，先构建后调用运行器：

```bash
pnpm build
node scripts/test-isolated.mjs browser tests/browser/classes.spec.ts
```

运行器每个测试文件重启自己创建的API进程，保持生产登录限流启用，并验证发号器重启水位。单文件仍须控制登录次数；不要修改生产限流掩盖测试失败。截图和trace写入 `test-results/<测试文件>/`，发布结果写入 `test-results/release/`。

## 开发与数据库

| 命令                                | 内容                                                             |
| ----------------------------------- | ---------------------------------------------------------------- |
| `pnpm dev`                          | 启动API和Web；`Ctrl+C`统一停止，启动失败清理同批子进程           |
| `pnpm build`                        | 构建Web以及API、迁移、seed和会话索引维护制品                     |
| `pnpm --filter @halfacre/api start` | 启动构建后的API；不自动迁移或seed                                |
| `pnpm db:migrate`                   | 对明确配置的新基线数据库执行迁移；不识别的旧库应拒绝，不自动清理 |
| `pnpm db:seed`                      | 初始化角色和首个管理员；已有密码不重置                           |

当前迁移基线不升级旧UUID库。数据库操作前核对环境；不得为了让测试通过清空原开发库。开发端口、环境加载和新建库步骤见[启动指南](../guides/getting-started.md)。生产迁移命令使用构建后的 `dist/migrate.js` / `dist/seed.js`，见[发布手册](release.md)。

## 会话索引维护

`pnpm sessions:repair` 默认仅检查；`pnpm sessions:repair --apply` 应用修复。API 工作区脚本为 `pnpm --filter @halfacre/api sessions:repair`，生产入口为 `node dist/repair-sessions.js [--apply]`，由 [tsup](../../apps/api/tsup.config.ts) 打包进入 API 镜像。

命令只使用显式进程环境（或 Node `--env-file`）的 `REDIS_URL` 与 `REDIS_KEY_PREFIX`，两者均必填，不自动寻找 `.env`，无需数据库、origin、发号节点或回执密钥。返回脱敏 JSON 计数；退出码 0 为完成，2 为存在跳过的异常需处理，1 为失败。干跑计数表示拟修复项，应用计数表示当次原子复核后的处理项。完整范围、停写顺序、重跑及回退见[发布流程](release.md#会话索引维护)。
