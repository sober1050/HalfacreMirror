# 测试与验收

[文档导航](../README.md) · [命令目录](../operations/commands.md) · [开发规范](coding.md)

## 选择验证范围

| 变更                       | 必要验证                                                         |
| -------------------------- | ---------------------------------------------------------------- |
| 公开协议、输入、错误、ID   | contracts测试、真实HTTP契约、OpenAPI一致性、类型检查             |
| 权限、归属、事务、持久化   | 独立真实PostgreSQL集成测试，包括失败回滚和并发                   |
| 页面、公共组件、三语、样式 | Web纯测试、浏览器成功与失败流程、桌面手机实际观察                |
| 发号和迁移                 | 时间回拨、耗尽、节点竞争、重启、空库安装、重跑、拒绝旧库与无外键 |
| 开发及验收脚本             | 进程测试、边界fixture、数据库所有权/清理测试                     |
| 文档                       | docs检查、格式及声明已验证的真实片段执行                         |
| 部署制品                   | HTTPS代理、Cookie、就绪、停启、备份恢复及恢复后写入              |

`pnpm check` 是无需数据库的快速门禁。发布前还需 `pnpm test:integration`、`pnpm test:browser:isolated`、`pnpm test:release`。CI定义见[工作流](../../.github/workflows/quality.yml)；分支保护是否要求这些作业由仓库设置决定。

`pnpm test:dev` 通过[开发进程模块](../../scripts/dev.mjs)的命令注入入口，启动真实tsx watcher、Vite和临时HTTP API fixture，验证组合/API单独/Web单独启动、Ctrl+C、父进程SIGTERM、真实Vite端口冲突及最终端口释放。测试不加载生产API，不验证数据库基线、认证或真实API启动；后者由集成与发布验收覆盖。没有给生产API增加测试绕过开关。

## 真实PostgreSQL与安全清理

[隔离运行器](../../scripts/test-isolated.mjs)使用[环境管理](../../scripts/test-environment.mjs)创建独立容器与唯一 `hm_<随机值>_test` 库。也可显式设置 `TEST_DATABASE_ADMIN_URL` 使用测试服务器，但仍由运行器创建唯一库。

- 不读取开发 `DATABASE_URL`，不复用 `.env` 指向的业务库，不自动迁移旧UUID数据。
- 只在 `CREATE DATABASE` 成功后登记清理；成功或失败均只删除自己创建的准确库名。
- 临时容器和卷以唯一名称创建；只删除本作业资源。不会执行旧项目的 `down -v`。
- 测试库名称保护不能替代生命周期隔离。不要启动两个进程共用一个库，也不要拆分为多个并行文件清理同库。
- API严格集成入口缺少测试URL应失败。旧的可选跳过结果不构成本轮真实数据库验收。

生命周期的失败路径由[工具测试](../../tests/test-environment.test.mjs)验证；真实集成入口见[API集成测试](../../apps/api/test/integration.test.ts)。数据库不设外键，删除及关联一致性由业务事务负责，集成测试必须同时检查 `pg_constraint` 无外键和真实删除规则。

## 浏览器验收

先安装浏览器，再使用隔离入口：

```bash
pnpm exec playwright install chromium
pnpm test:browser:isolated
```

运行器创建随机端口、专用管理员、全新数据库、API和Vite，等待 `/api/health/ready` 后执行测试；每个文件重启自有API进程，既避免不同文件共享登录限流窗口，也覆盖发号器重启。

Vite 使用独立的 `node_modules/.cache/vite-browser-isolated` 优化缓存，与日常开发隔离；启动时预构建按需加载的 xlsx，避免首次导出触发依赖发现刷新并中断下载。

[Playwright配置](../../playwright.config.ts)采用单worker、中文默认语言、上海时区及减少动效，失败保留截图和trace。英文、日文关键场景由测试显式切换；不机械复制所有业务用例。配置及所有测试都进入[测试类型检查](../../tsconfig.tests.json)。

直接运行Playwright默认输出到 `test-results/browser`；隔离运行器为每个测试文件分配独立输出目录。浏览器运行不得清理整个 `test-results`，以保留 `test-results/release` 中独立发布演练的证据。

[班级](../../tests/browser/classes.spec.ts)、[出勤](../../tests/browser/attendance.spec.ts)、[工作空间](../../tests/browser/workspace.spec.ts)、[随机点名](../../tests/browser/random-roll-call.spec.ts)覆盖真实写入；[界面](../../tests/browser/ui.spec.ts)与[随机异常](../../tests/browser/random-roll-call-errors.spec.ts)的模拟请求不证明服务器鉴权。

必须观察桌面、手机、英文长文本、日文换行、低高度全屏、弹层焦点、键盘、输入法与减少动效。截图只使用测试数据。UI结构变化要检查全部消费者，不能只看测试进程退出码。

## 发布与恢复

`pnpm test:release` 运行[发布演练](../../scripts/test-release.mjs)：创建唯一Compose项目与卷，使用生产制品执行空库安装、重复迁移、seed、TLS代理、Cookie及未登录访问检查，写入班级、学生和点名快照，停写后备份并恢复到另一新库，逐表比较所有行，再启动恢复库验证会话及新ID。

验收不接触原开发数据库，不包含旧UUID或旧浏览器进度兼容。工具返回成功才代表本轮演练通过；源码存在或曾经通过不代表当前成功。上线前真实域名、证书、备份存储及恢复时间目标仍需按[发布手册](../operations/release.md)核对。

## 文档证据与结果说明

[文档检查器](../../scripts/check-docs.mjs)验证结构和链接，不执行任意代码块。[文档测试](../../tests/docs-check.test.mjs)会从白名单文档提取并执行真实示例。

交付分别列出本次执行、跳过、未执行及环境阻塞；不得把测试文件、历史结果、模拟API或文档链接称为真实数据库或视觉验收结果。
