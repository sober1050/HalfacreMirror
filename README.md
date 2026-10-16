# 半亩方塘 · HalfacreMirror

面向单个学校或团队的教师工具箱，账户由管理员创建。提供账户、角色与资源树管理、个人班级和学生名册、Excel 导入导出、出勤点名与历史、全屏随机点名及组织管理审计，界面支持简体中文、英文和日语。

前端使用 React、Ant Design 与原生 CSS；后端使用 Fastify、Zod、Drizzle、PostgreSQL 和 Redis，前后端共享 `@halfacre/contracts`。教师业务数据按账户隔离，管理员没有跨账户访问例外。产品范围和依赖方向见[系统与仓库架构](docs/architecture/repository.md)。

## 开始开发

1. 按[本地启动](docs/guides/getting-started.md)准备 Node.js 24、pnpm 12.5.1、独立开发数据库和专用 Redis。
2. 阅读[架构](docs/architecture/README.md)与[开发规范](docs/standards/README.md)，确认改动归属。
3. 从[场景指南](docs/guides/README.md)选择任务；第一次做完整功能，从[学生 CRUD 主线](docs/guides/crud-page.md)开始。
4. 按[测试规范](docs/standards/testing.md)验证，并同步[正式文档](docs/README.md)。

| 要查什么                         | 入口                                    |
| -------------------------------- | --------------------------------------- |
| 前后端架构、目录和依赖方向       | [架构目录](docs/architecture/README.md) |
| 公共组件、Hook、请求和会话       | [前端公共能力](docs/frontend/README.md) |
| HTTP、鉴权、事务、数据和模块协作 | [后端公共能力](docs/backend/README.md)  |
| 输入响应、分页、权限和机器协议   | [共享契约](docs/contracts/README.md)    |
| 当前业务规则和扩展入口           | [业务模块](docs/modules/README.md)      |
| 配置、命令、部署和恢复           | [运维目录](docs/operations/README.md)   |
| AI 执行任务                      | [AGENTS.md](AGENTS.md)                  |

## 本地运行

使用冻结锁文件安装依赖：`pnpm install --frozen-lockfile`。按[启动步骤](docs/guides/getting-started.md)另建未跟踪的 `.env.modernized`，设置管理员密码、Redis 连接与续期回执密钥，明确指向新开发库，执行迁移和 seed 后运行 `pnpm dev`。

默认 Web 为 `http://localhost:5173`、API 为 3001、PostgreSQL 为 55437、Redis 为 56379，数据库名为 `halfacre_modernized`。当前 RBAC 基线不提供旧菜单数据库或旧 UUID 数据升级；原数据库与数据卷不自动清理。已有 RBAC 库升级双 token 时应用顺序迁移，旧登录失效，见[发布手册](docs/operations/release.md)。不要直接对未知环境执行迁移或测试。

## 验证与部署

| 命令                                 | 范围                                                          |
| ------------------------------------ | ------------------------------------------------------------- |
| `pnpm check`                         | 格式、lint、边界、类型、无需数据库的测试、OpenAPI、文档与构建 |
| `pnpm test:integration`              | 创建独立 PostgreSQL、Redis 环境执行真实集成测试               |
| `pnpm test:browser:isolated`         | 启动隔离环境执行浏览器验收                                    |
| `pnpm test:release`                  | 生产制品、HTTPS、关闭及备份恢复演练                           |
| `pnpm docs:check` / `pnpm test:docs` | 文档结构与链接、检查器测试及指定可执行示例                    |

快速检查不包含真实数据库、浏览器或发布验收。命令前置条件和副作用见[命令目录](docs/operations/commands.md)。生产使用[单机 Docker Compose](docs/operations/deployment.md)，每次发布按[发布手册](docs/operations/release.md)取得独立验证证据。
