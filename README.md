# 半亩方塘 · HalfacreMirror

面向单个学校或团队的教师工具箱，账户由管理员创建。当前提供登录与会话、账户管理、角色与菜单授权、个人班级和学生名册、Excel 导入导出、出勤点名与历史记录，以及支持全屏和三种主题的随机点名。

Web 使用 React、Ant Design 和原生 CSS，以黑白主调、清晰内容层、通透玻璃导航和适量功能色统一界面；API 使用 Fastify、Zod、Drizzle 与 PostgreSQL。技术选择及边界见[技术栈文档](docs/architecture/technology.md)。

## 从这里开始

- **开发者**：[文档总导航](docs/README.md) → [目录与架构](docs/architecture/repository.md) → [开发规范](docs/development/conventions.md)。
- **使用已有封装**：[公共组件目录](docs/components/README.md)，包括页面框架、表格、弹窗、请求和会话。
- **修改业务**：[业务模块目录](docs/modules/README.md)，查看完整规则、接口、前后端流程和测试入口。
- **AI 协作**：[AGENTS.md](AGENTS.md) 提供按任务阅读的入口与交付要求。

## 本地启动

需要 Node.js 24+、pnpm 12.5.1 和 Docker。首次执行：

```bash
pnpm install
cp .env.example .env
```

已有 `.env` 时保留，不要覆盖；设置 `ADMIN_PASSWORD` 后启动：

```bash
docker compose up -d --wait postgres
pnpm db:migrate
pnpm db:seed
pnpm dev
```

打开 `http://localhost:5173`。API 使用 3001，PostgreSQL 使用 `127.0.0.1:55436`；默认管理员登录名为 `admin`，种子脚本不会重置已有密码。停止前后端使用 `Ctrl+C`，停止数据库使用 `docker compose stop postgres` 并保留数据卷。

完整环境配置、升级步骤及常见问题见[本地启动](docs/development/getting-started.md)，生产运行边界见[部署与运维](docs/operations/deployment.md)。

## 开发与验证

| 命令                | 用途                                   |
| ------------------- | -------------------------------------- |
| `pnpm check`        | 类型检查、Node 测试、构建和文档检查    |
| `pnpm test:browser` | 对已启动的应用运行 Playwright 验收     |
| `pnpm docs:check`   | 检查文档结构、链接、导航和源码链接覆盖 |
| `pnpm format:check` | 检查格式                               |

真实数据库测试要求专用 `TEST_DATABASE_URL`；缺少配置时会跳过，不能据此宣称数据库已验证。浏览器测试需要有效凭据，连续登录还可能触发限流。命令前置条件和副作用见[命令目录](docs/development/commands.md)，验证范围见[测试指南](docs/development/testing.md)。

## 产品边界

班级、学生和点名记录按账户隔离，管理员也没有跨账户访问例外。菜单控制入口展示，后端逐请求验证权限。当前采用单组织、管理员开户模式，未实现多学校隔离、自助注册、跨账户共享班级、成绩或排课。

新增能力沿[功能接入流程](docs/development/adding-feature.md)同步契约、数据、权限、页面、验证和文档；文档维护规则见[文档规范](docs/development/documentation.md)。
