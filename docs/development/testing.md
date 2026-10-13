# 测试与验收

[文档导航](../README.md) · [命令目录](commands.md) · [开发规范](conventions.md)

## 选择验证范围

| 变更                        | 必要验证                                                                   |
| --------------------------- | -------------------------------------------------------------------------- |
| 输入契约、API、权限或数据库 | 类型检查、对应 Node/API 测试；涉及持久化必须运行真实 PostgreSQL 用例       |
| 页面交互、公共框架、样式    | Web 类型检查与构建、相关 Playwright 用例、桌面/移动端实际观察              |
| Excel、姓名解析或 Worker    | Web 文件处理测试和相关导入导出浏览器验收                                   |
| 开发启动/停止脚本           | `pnpm test:dev`，检查退出状态和端口释放                                    |
| 文档及导航                  | `pnpm docs:check`、格式检查及[文档交付清单](documentation.md#交付检查清单) |
| 文档检查器                  | `pnpm test:docs`，再用真实文档运行检查器                                   |

根据行为风险选择有区分力的用例，不为简单文案或格式变化添加镜像实现的测试。当前没有覆盖率数值门槛；不要用总测试数量替代关键路径是否执行的判断。

## Node 测试

API 以 `node --import tsx --test` 运行 `apps/api/test/*.test.ts`；Web 名册处理使用 Node 内置测试运行 `apps/web/test/*.test.ts`；工程脚本测试使用 `tests/*.test.mjs` 中由命令明确列出的文件。运行方式见[命令目录](commands.md)。

测试名称描述外部行为和失败边界，例如“保存失败不跳过学生”，而不是描述内部函数调用顺序。跨账户隔离、撤权、事务回滚、刷新持久化和迟到响应属于有意义的行为验证。

## 真实 PostgreSQL

[集成测试](../../apps/api/test/integration.test.ts)会在每个用例前清空项目表。必须使用名称以 `_test` 结尾的专用测试数据库；同一个测试库不要被两个测试进程同时使用。

以下示例使用 Compose 默认本地凭据；更改配置后使用对应值，不要打印实际连接串。首次创建数据库：

```bash
docker compose exec -T postgres createdb -U halfacre halfacre_mirror_test
```

执行真实数据库验证：

```bash
TEST_DATABASE_URL=postgresql://halfacre:halfacre_local@127.0.0.1:55436/halfacre_mirror_test pnpm --filter @halfacre/api test
```

未设置 `TEST_DATABASE_URL` 时，数据库套件明确跳过。`pnpm check` 返回成功也不能据此宣称数据库已验证。`DATABASE_URL` 是开发/运行服务的连接，不能拿来代替上述测试连接。

## 浏览器验收

配置见 [playwright.config.ts](../../playwright.config.ts)：串行、单 worker、默认桌面视口、减少动画，失败时留截图和 trace。先启动应用并保证 `APP_ORIGIN` 与被测服务一致。

- 登录使用环境中的 `ADMIN_USERNAME` / `ADMIN_PASSWORD`；初始化后的管理员若已改密，需要提供当前有效凭据，不能为测试重置真实用户密码。
- 点名测试清理历史记录时直接使用 `DATABASE_URL`，它必须对应被测服务；清理按测试班级 UUID 和随机名称限定。优先使用专用验收环境。
- 可通过 `PLAYWRIGHT_CHANNEL=chrome` 使用本机 Chrome，或先安装 Playwright Chromium。
- [工作空间测试](../../tests/browser/workspace.spec.ts)、[班级测试](../../tests/browser/classes.spec.ts)、[点名测试](../../tests/browser/attendance.spec.ts)各自覆盖真实交互、迟到响应和相关布局。
- [公共界面测试](../../tests/browser/ui.spec.ts)在桌面与手机视口检查登录键盘提交、账户弹窗、七个业务入口、表格容器与移动导航，并保存测试数据截图。该套件拦截全部 API 请求，只需 Web 服务，无须 API、数据库或登录凭据；运行 `pnpm exec playwright test tests/browser/ui.spec.ts`。它覆盖展示与公共交互，不能替代真实业务写入或服务端鉴权验收。
- [随机点名测试](../../tests/browser/random-roll-call.spec.ts)使用真实名册验证两种模式、三套主题、刷新恢复、全屏及移动布局，只创建和删除临时班级；[随机点名异常测试](../../tests/browser/random-roll-call-errors.spec.ts)通过模拟 API 验证存储失败、身份/班级切换与跨标签同步。后者不证明真实服务端鉴权，鉴权与菜单升级由 API 集成测试覆盖。
- 若连续登录触发 `429`，按[限流说明](commands.md)分批运行，保留每批结果。不要把环境限流报成界面逻辑失败，也不能直接忽略未执行用例。
- 观察数据和页面布局都很重要：在截图中检查实际表格、弹窗、文字换行及操作按钮；视口变化后等待布局稳定。所有截图使用测试数据。

## 测试和文档示例的区别

能力页中的精简代码块用于讲解调用方式，默认不由 `docs:check` 执行。标记为“源码消费者”的链接指向可构建应用代码；标记为“测试覆盖”的链接说明有哪些用例，不代表本轮运行过。交付时分别列出实际执行、跳过和未执行的检查。

将来若要称某段文档示例“已验证”，需让测试直接执行该段真实示例，或提供明确的可运行示例文件及测试入口；仅写了一份相似测试不等同于验证文档片段。
