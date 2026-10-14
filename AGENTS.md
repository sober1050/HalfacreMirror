# 仓库贡献指南（Repository Guidelines）

本文件是开发者与 AI 的任务入口。完整规范在 [docs/README.md](docs/README.md)；沿用此 `AGENTS.md`，不建立内容重复的 `AGENT.md`。

## 开始工作

1. 查看 `git status --short`，保留已有改动与无关文件。
2. 阅读[开发规范](docs/development/conventions.md)；首次实现功能或调整边界时，再读[目录与架构](docs/architecture/repository.md)。
3. 按下表阅读任务对应文档，核对链接中的实际源码、消费者和测试。文档不能替代当前代码事实。
4. 说明改动范围与验证计划，再实施已授权工作。范围不明确时先推进独立可做的检查，不擅自扩充业务。

## 按任务必读

| 涉及的工作                       | 阅读入口                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 本地环境、开发命令、依赖         | [启动](docs/development/getting-started.md)、[命令](docs/development/commands.md)、[技术栈](docs/architecture/technology.md)          |
| 页面、表格、弹窗、样式           | [组件目录](docs/components/README.md)、[页面框架](docs/components/app-shell.md)、[表格组合](docs/components/data-table.md)            |
| 请求、会话、列表、取消与迟到响应 | [会话与 HTTP](docs/components/session-http.md)、[远程列表](docs/components/remote-list.md)                                            |
| API、输入类型、菜单、权限        | [共享契约](docs/architecture/contracts.md)、[运行时](docs/backend/runtime.md)、[权限与事务](docs/backend/authorization.md)            |
| 数据模型、迁移、种子与删除规则   | [数据库](docs/backend/database.md)，再读对应[业务模块](docs/modules/README.md)                                                        |
| 新增或修改业务流程               | [模块目录](docs/modules/README.md)、[功能接入](docs/development/adding-feature.md)、[文档交付标准](docs/development/documentation.md) |
| 测试、部署或文档变更             | [测试](docs/development/testing.md)、[部署](docs/operations/deployment.md)、[文档维护](docs/development/documentation.md)中对应部分   |

## 必须保持的边界

- 产品采用单组织、管理员开户模式；班级、学生和点名数据按账户隔离，管理员也不例外。账户与角色管理按授权规则处理。
- 服务端逐请求验证权限；Web 的菜单和按钮展示不能替代鉴权。业务输入与响应复用 `@halfacre/contracts`。
- 页面复用 Ant Design 和仓库公共封装，保持黑白主调、清晰内容层与通透玻璃导航，保留功能强调色和语义状态色。`AppShell` 提供 `BusinessPage`；表格、工具栏、分页、筛选和行操作共同遵循公共约定，避免再次出现独立表格风格。
- 后台管理界面禁止描述性、解释性或宣传性文案，包括页面副标题、功能介绍、教学步骤、权限/实现机制说明和表单/弹窗导语；不得移入 Tooltip 或折叠区规避。仅保留必要标题、字段与操作名、业务数据、精简状态/校验错误、破坏性操作必要后果和无障碍名称；用户填写的描述与备注属于业务数据，必须保留。登录页左侧品牌展示是明确例外，可保留品牌主文案、短句、底部诗句和装饰卡片文字，并覆盖三语；例外不延伸到登录表单或后台业务页面。详细边界见[界面文案强规范](docs/development/conventions.md#界面文案强规范)。
- 数据库变更新增顺序迁移并同步 Drizzle schema；保留已应用迁移内容及历史点名快照。
- 禁止使用或创建任何数据库外键（包括模块内和跨模块）及数据库级联、自动置空，也不使用触发器模拟这些行为。保留主键、唯一约束和普通索引；关联校验、删除清理与历史引用置空由应用用例在同一事务内显式完成，并通过受控能力保持模块表所有权。
- 秘密留在未跟踪的 `.env`，配置示例维护在 `.env.example`。数据库测试只能清理独立测试库，具体要求见测试文档。

## 验证与完成

遵循严格 TypeScript 和 Prettier，具体命名、格式和异步状态规则见开发规范。按变更选择验证：`pnpm check` 包含类型检查、Node 测试、构建和文档检查；浏览器验收另行执行。没有设置 `TEST_DATABASE_URL` 时数据库测试会跳过，必须如实报告。

新业务必须按[业务模板](docs/templates/module.md)编写模块文档；新增公共封装按[能力模板](docs/templates/capability.md)编写说明。实现前列出受影响的文档，代码与文档在同一次交付中完成；文档缺失、占位未替换或检查失败时，不得宣称业务已完成。内部重构的文档例外按[交付标准](docs/development/documentation.md)说明理由，新业务不得豁免。

交付前同步受影响的公共接口、消费者、测试、模块/组件文档及导航，完成[文档检查清单](docs/development/documentation.md#交付检查清单)，运行 `pnpm docs:check` 并检查最终 diff。代码块未经真实执行不得称为“已验证示例”。输出说明本次文档更新、行为变化、实际检查结果、跳过项和迁移要求；UI 改动附桌面与移动端验证。

仅在用户要求时提交或推送；提交使用 Conventional Commits，只暂存本次任务路径。当前用户要求优先于本文件中的一般工作约定。
