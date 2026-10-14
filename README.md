# 半亩方塘 · HalfacreMirror

面向单个学校或团队的教师工具箱，账户由管理员创建。当前提供登录与会话、账户管理、角色与菜单授权、个人班级和学生名册、Excel 导入导出、出勤点名与历史记录，支持全屏和三种主题的随机点名，以及仅内建系统管理员可访问的组织管理审计。系统界面支持简体中文、英文和日语。

Web 使用 React、Ant Design 和原生 CSS，以黑白主调、清晰内容层、通透玻璃导航和适量功能色统一界面；API 使用 Fastify、Zod、Drizzle 与 PostgreSQL。技术选择及边界见[技术栈文档](docs/architecture/technology.md)。

## 从这里开始

- **开发者**：[文档总导航](docs/README.md) → [目录与架构](docs/architecture/repository.md) → [开发规范](docs/development/conventions.md)。
- **使用已有封装**：[公共组件目录](docs/components/README.md)，包括页面框架、表格、弹窗、请求和会话。
- **修改业务**：[业务模块目录](docs/modules/README.md)，查看完整规则、接口、前后端流程和测试入口。
- **AI 协作**：[AGENTS.md](AGENTS.md) 提供按任务阅读的入口与交付要求。

## 本地启动

需要 Node.js 24、pnpm 12.5.1 和 Docker。按[本地启动指南](docs/development/getting-started.md)安装依赖，另建 `.env.modernized`，明确指向新的开发数据库并设置管理员密码，再迁移、seed 和启动。

当前开发 PostgreSQL 默认端口 `55437`、数据库 `halfacre_modernized`；Web 为 `http://localhost:5173`，API 为 3001。原 `.env`、数据库及数据卷保留，不自动清理。项目尚未上线，新基线不支持旧 UUID 数据升级；误连旧库时迁移和 API 会拒绝启动。

生产采用[单机 Docker Compose](docs/operations/deployment.md)，发布与备份恢复需在独立环境验证。

## 开发与验证

| 命令                         | 用途                                           |
| ---------------------------- | ---------------------------------------------- |
| `pnpm check`                 | 格式、lint、边界、类型、单元、契约、文档与构建 |
| `pnpm test:integration`      | 在新建独立 PostgreSQL 库运行真实集成测试       |
| `pnpm test:browser:isolated` | 自动启动独立环境运行 Playwright 验收           |
| `pnpm test:release`          | 生产制品、HTTPS、关闭与备份恢复演练            |
| `pnpm docs:check`            | 检查文档结构、链接、导航和源码链接覆盖         |
| `pnpm format:check`          | 检查格式                                       |

快速检查不包含真实数据库和浏览器。严格隔离入口自行创建测试数据库，环境不可用时直接失败；底层数据库套件缺少显式测试连接仍可能跳过，不能把这种成功当作真实数据库验收。命令前置条件和副作用见[命令目录](docs/development/commands.md)，验证范围见[测试指南](docs/development/testing.md)。

## 产品边界

班级、学生和点名记录按账户隔离，管理员也没有跨账户访问例外。菜单控制入口展示，后端逐请求验证权限。当前采用单组织、管理员开户模式，未实现多学校隔离、自助注册、跨账户共享班级、成绩或排课。

数据库禁止所有模块内与跨模块外键及级联行为，主键、唯一约束和索引保留；关联完整性由应用事务显式维护。

新增能力沿[功能接入流程](docs/development/adding-feature.md)同步契约、数据、权限、页面、验证和文档；文档维护规则见[文档规范](docs/development/documentation.md)。
