# 仓库贡献指南

本文件是开发者与 AI 的任务入口。完整文档从 [docs/README.md](docs/README.md) 进入；沿用 `AGENTS.md`，不建立重复的 `AGENT.md`。

## 开始工作

1. 查看 `git status --short`，保留已有改动与无关文件。
2. 阅读[编码规范](docs/standards/coding.md)。首次开发或调整边界时读[系统与目录](docs/architecture/repository.md)，再读对应前端或后端架构。
3. 根据下表选择场景、能力和业务文档，核对实际源码、消费者与测试。文档不能替代当前代码事实。
4. 实现前说明改动范围、受影响文档和验证计划；范围不明确时先做独立检查，不擅自扩充业务。

## 按任务必读

| 任务                       | 阅读入口                                                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 本地环境、依赖或命令       | [启动](docs/guides/getting-started.md)、[命令](docs/operations/commands.md)、[技术栈](docs/architecture/technology.md)           |
| 完整增删改查功能           | [CRUD 主线](docs/guides/crud-page.md)、对应[业务模块](docs/modules/README.md)、[共享契约](docs/contracts/README.md)              |
| 页面、表格、表单或样式     | [界面规范](docs/standards/ui.md)、[前端架构](docs/architecture/frontend.md)、[公共能力](docs/frontend/README.md)                 |
| 页面入口、菜单或权限       | [页面与权限](docs/guides/page-and-permissions.md)、[权限与事务](docs/backend/authorization.md)                                   |
| 请求、会话、列表与迟到响应 | [HTTP 与会话](docs/frontend/session-http.md)、[远程列表](docs/frontend/remote-list.md)                                           |
| API、输入响应、筛选或分页  | [接口与列表查询](docs/guides/api-and-list-query.md)、[共享契约](docs/contracts/README.md)、[运行时](docs/backend/runtime.md)     |
| 批量导入或数据库分批插入   | [批量插入](docs/guides/batch-insert.md)、[数据库](docs/backend/database.md)、[权限与事务](docs/backend/authorization.md)         |
| 跨模块调用、数据或删除规则 | [后端架构](docs/architecture/backend.md)、[跨模块变更](docs/guides/cross-module-change.md)、[数据库](docs/backend/database.md)   |
| 公共组件、Hook 或服务变更  | [公共能力变更](docs/guides/shared-capability-change.md)、对应[前端](docs/frontend/README.md)或[后端能力](docs/backend/README.md) |
| 测试、部署或文档           | [测试](docs/standards/testing.md)、[运维](docs/operations/README.md)、[文档规范](docs/standards/documentation.md)中的对应部分    |

## 必须保持的边界

- 单组织、管理员开户；班级、学生与点名数据按账户隔离，管理员也不例外。账户、角色、资源和审计通过 RBAC 授权，资源维护与审计可以委派；资源改绑不能超出操作者能力和受影响角色范围；删除共享定义按删除 API 及普通节点的原始关系或 API 的直属父节点派生关系授权，不额外检查其他引用角色范围。模块注册声明接口访问策略，服务端逐请求基于 Redis 鉴权，菜单与按钮展示不能替代鉴权。权限增量同步不设置请求阻断；数据库提交到 Redis 应用之间允许旧权限窗口，必须持久重试。普通鉴权、/me 和续期不访问数据库，前端会话不返回 API。
- 资源树由后台维护，前端只加载已注册页面与按钮能力。角色授权只选择并保存分组、菜单、按钮，保持页面入口和父链完整；API 不展示或单独授权，运行时自动继承直属已授菜单/按钮，新增直属 API 在 Redis 投影应用后生效；资源修改和删除都不自动增删角色关联；删除仅移除无子节点的定义，失效 ID 聚合时不展示，原始授权保留到显式清理并保存。既有有效页面或按钮缺少接口依赖仍保持展示，由服务端对未授权接口返回 403。
- 业务输入与响应复用 `@halfacre/contracts`，服务端再次解析输入并返回声明字段。跨模块只依赖公开类型与注入能力；写协作复用当前事务上下文，不越过模块表所有权。
- 业务 HTTP 统一经过本模块 service，包括简单读写；routes 只做 HTTP 适配，不直接访问仓储、模型或数据库连接。module 只装配与委托注册，公开业务 capability 复用 service。统一身份鉴权/事务入口及内部 Redis 会话、权限投影的职责按[后端架构](docs/architecture/backend.md)保留，不以减少行数绕过分层。
- 使用 Ant Design 和公共封装。`AppShell` 提供 `BusinessPage`；表格、工具栏、筛选、行操作与分页遵循公共组合。保持黑白主调、清晰内容层、通透玻璃表面及功能与语义状态色。
- 后台和登录表单禁止描述性、解释性、宣传性文案，不得转入 Tooltip 或折叠区规避。保留必要标题、字段、操作、业务数据、精简状态与错误、破坏性操作后果及无障碍名称。用户描述与备注保留。登录页左侧品牌区是唯一品牌展示例外，允许主文案、短句、诗句及装饰卡片文字并覆盖三语；不延伸到后台。详见[界面文案强规范](docs/standards/ui.md#界面文案强规范)。
- 请求、资源切换、写入防重及错误换语遵守[异步规则](docs/standards/coding.md#请求查询与异步状态)和[表单规则](docs/standards/ui.md#表单与输入校验)，不能仅依赖按钮 loading 或会话刷新避免迟到回包。
- 新增顺序 SQL 迁移并同步 Drizzle schema，保留已应用迁移及历史点名快照。禁止任何模块内或跨模块数据库外键、级联、自动置空及模拟触发器。保留主键、唯一约束和索引；关联校验、删除清理及历史引用置空由同一应用事务显式完成。
- 秘密保存在未跟踪的 `.env` 或 `.env.*`，只维护配置示例。数据库测试使用独立测试库，只清理由本次作业创建并拥有的资源。

## 验证与完成

新业务按[模块模板](docs/templates/module.md)交付文档，公共能力按[能力模板](docs/templates/capability.md)说明接口与使用方式，稳定开发经验按[场景模板](docs/templates/guide.md)整理。代码、消费者、测试、文档及导航在同一次交付中同步。新业务缺文档、必需章节未完成或检查失败时，不能宣称完成；内部重构例外遵守[文档标准](docs/standards/documentation.md)。

按变更选择验证。`pnpm check` 是不依赖数据库的快速门禁，不能替代真实数据库、浏览器及发布验收。真实数据库使用 `pnpm test:integration` 隔离入口；底层测试缺 `TEST_DATABASE_URL` 可能跳过，严格隔离入口环境缺失会失败，两者分别报告。

交付前运行 `pnpm docs:check`；修改检查器、模板或可执行示例时运行 `pnpm test:docs`。完成[文档检查清单](docs/standards/documentation.md#交付检查清单)，检查最终 diff 和状态。代码片段未经真实执行不能称为已验证；交付说明写清行为与文档变化、实际检查、跳过/未执行项及迁移要求。UI 改动附桌面和移动端验证。

仅在用户要求时提交或推送。提交使用 Conventional Commits，只暂存本次任务路径。当前用户要求优先于一般工作约定。
