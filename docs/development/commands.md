# 开发命令目录

[文档导航](../README.md) · [启动指南](getting-started.md) · [测试指南](testing.md)

命令从仓库根目录运行，定义以 [package.json](../../package.json) 和各工作区清单为准。

## 常用命令

| 命令                | 作用                                    | 前置条件与副作用                                               |
| ------------------- | --------------------------------------- | -------------------------------------------------------------- |
| `pnpm install`      | 安装全部工作区依赖                      | 使用仓库声明的 pnpm 版本；依赖变更需同步锁文件                 |
| `pnpm dev`          | 同时启动 API 与 Web 开发进程            | PostgreSQL、迁移和配置已就绪；占用 3001、5173                  |
| `pnpm typecheck`    | 检查 contracts、API、Web 类型           | 不证明数据库或浏览器行为                                       |
| `pnpm build`        | 构建 API 与 Web                         | 输出各应用 `dist/`；不启动服务                                 |
| `pnpm test`         | API、文件处理、开发进程和文档检查器测试 | 数据库用例依赖独立测试库，进程测试占用临时端口                 |
| `pnpm test:dev`     | 验证开发进程退出和启动失败              | 无需真实数据库；当前信号用例限 macOS/Linux                     |
| `pnpm test:docs`    | 验证文档检查器的通过与失败行为          | 使用临时目录，不操作业务数据库                                 |
| `pnpm test:browser` | 运行 Playwright 验收                    | 需要运行中的应用、有效登录凭据和浏览器；创建并清理临时数据     |
| `pnpm docs:check`   | 检查文档链接、结构、导航与源码链接覆盖  | 不访问外部网站，不执行 Markdown 代码块                         |
| `pnpm check`        | 类型检查、Node 测试、构建和文档检查     | 不包含浏览器验收；必须审阅是否存在跳过项                       |
| `pnpm format:check` | 检查 Prettier 格式                      | 可能同时报告此前已有文件的问题，应区分任务范围                 |
| `pnpm format`       | 格式化仓库文件                          | 会写入其他文件；小改动优先格式化明确路径                       |
| `pnpm db:migrate`   | 执行尚未应用的版本化 SQL                | 使用 `DATABASE_URL`；会修改目标数据库结构和迁移记录            |
| `pnpm db:seed`      | 初始化内建角色和首个管理员              | 使用 `DATABASE_URL`；首次需 `ADMIN_PASSWORD`，不会重置已有密码 |

## 按工作区执行

```bash
pnpm --filter @halfacre/api typecheck
pnpm --filter @halfacre/api test
pnpm --filter @halfacre/web test
pnpm --filter @halfacre/web build
pnpm exec prettier --write docs/README.md AGENTS.md
```

[API 清单](../../apps/api/package.json)还提供 `dev`、`build`、`start`、`db:migrate`、`db:seed`；`start` 运行构建后的 API，不自动迁移。[Web 清单](../../apps/web/package.json)提供 `dev`、`build`、`preview`；`preview` 是 Vite 本地预览，不能替代生产同源代理。[契约清单](../../packages/contracts/package.json)提供独立 `typecheck`。

## 浏览器验收与限流

指定测试文件可以缩小验证范围：

```bash
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/attendance.spec.ts
```

登录接口按 API 看到的请求 IP 限流，当前同一 IP 一分钟最多 10 次。API 当前未设置 `trustProxy`，部署代理后可能共用额度，应在部署方案中评估。浏览器测试每条用例可能登录；整套连续运行可能遇到 `429`。遇到限流应等待窗口恢复或分批运行，明确记录实际完成的批次；不要修改生产限流来让测试通过。浏览器测试本身不会自动启动服务。

## 进程与环境

[scripts/dev.mjs](../../scripts/dev.mjs)先解析可执行文件，再分别启动子进程；`SIGINT` / `SIGTERM` 只触发一次停止流程。正常停止返回 0，启动错误或超时强制清理返回失败。Web 的 `WEB_PORT` / `WEB_HOST` 由脚本传给 Vite，API 的 `PORT` / `HOST` 由服务端配置读取。

进程测试见 [tests/dev-process.test.mjs](../../tests/dev-process.test.mjs)。文档检查器见 [scripts/check-docs.mjs](../../scripts/check-docs.mjs)，其行为测试见 [tests/docs-check.test.mjs](../../tests/docs-check.test.mjs)。数据库命令的具体事务、checksum 和 seed 行为见[数据库文档](../backend/database.md)。
