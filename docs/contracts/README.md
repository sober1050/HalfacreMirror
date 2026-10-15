# 前后端共享契约

[文档导航](../README.md) · [业务模块](../modules/README.md) · [接口开发指南](../guides/api-and-list-query.md)

## 从问题进入

`@halfacre/contracts` 是前后端业务协议的唯一来源。[公开入口](../../packages/contracts/src/index.ts)导出 Zod schema、推导类型和稳定目录，不依赖 React、Fastify、数据库或 ORM。Web 复用规则和响应类型，API 再次解析输入并校验响应。

| 问题                                             | 阅读入口                            |
| ------------------------------------------------ | ----------------------------------- |
| 字段怎么定义，缺省/空值/未知字段怎么处理         | [输入校验与响应类型](validation.md) |
| 列表怎样筛选、全量排序、分页，怎样保留完整选择器 | [查询与分页](pagination.md)         |
| 菜单、权限、角色身份和管理员如何关联             | [菜单与权限](permissions.md)        |
| API 错误怎样传到当前语言的界面                   | [机器错误协议](error-protocol.md)   |
| ID 怎样在数据库、HTTP 和浏览器之间传递           | [标识与关联](identifiers.md)        |
| 时间由谁产生、如何传输和显示                     | [时间与时区](time-and-timezones.md) |

## 契约源码目录

| 来源                                                        | 公开内容                                                                                                                                                                                                                                                     | 主要消费者                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| [common.ts](../../packages/contracts/src/common.ts)         | `entityIdSchema`、`EntityId`、`MAX_ENTITY_ID`、`instantSchema`、`utcInstantSchema`、`successSchema`、`Success`、`idParamsSchema`、`textSchema`、`listSearchSchema`；`paginationQueryShape`、`sortQuerySchema`、`parseSort`、`PageResult`、`pageResultSchema` | HTTP 路径、文本输入、时间、分页查询和响应       |
| [access.ts](../../packages/contracts/src/access.ts)         | `menuIds`、`grantableMenuIds`、`permissionIds`、`MENU_DEFINITIONS`、`menuDefinitionSchema`、`grantMenusSchema` 及对应类型                                                                                                                                    | 菜单、路由保护、授权编辑和服务器权限计算        |
| [errors.ts](../../packages/contracts/src/errors.ts)         | `apiErrorSchema`、`validationIssueSchema`、`errorParamsSchema`、`validationIssues`、`ApiError`、`ValidationIssue`、`ErrorParams`                                                                                                                             | HTTP 错误、字段问题与 Web 当前语言反馈          |
| [identity.ts](../../packages/contracts/src/identity.ts)     | 登录、密码、账户、角色输入和列表查询；`roleSummarySchema`、`roleSchema`、`accountSchema`、`sessionUserSchema` 及分页响应                                                                                                                                     | 身份、账户、角色和菜单授权                      |
| [classes.ts](../../packages/contracts/src/classes.ts)       | 班级、学生、查询与导入输入；`classroomSchema`、`studentResponseSchema`、`studentsPageSchema`、`randomRollCallStudentSchema`、`importStudentsResultSchema`                                                                                                    | 学生 CRUD、文件导入导出、完整名册和随机精简响应 |
| [attendance.ts](../../packages/contracts/src/attendance.ts) | 开始、筛选、条目更新、状态、记录、条目、详情和分页响应                                                                                                                                                                                                       | 出勤操作与历史                                  |
| [audit.ts](../../packages/contracts/src/audit.ts)           | `auditActions`、`listAuditEventsQuerySchema`、`auditEventSchema`、`auditEventsResultSchema`                                                                                                                                                                  | 管理员审计筛选、排序和分页                      |

业务字段、默认值、错误状态和流程的具体解释由[模块文档](../modules/README.md)维护。使用 `@halfacre/contracts` 导入，不从前端复制类型给后端，也不在公共包引入数据库实现。

## HTTP 与 OpenAPI 的关系

共享包定义数据语义；[HTTP 描述符](../../apps/api/src/platform/http/contracts.ts)登记方法、路径、输入、响应和成功状态。模块用 `registerRoute` 引用描述符 ID，handler 显式调用共享 schema 的 `parse`，公共响应钩子校验并返回输出 schema 的解析结果。

OpenAPI 从同一描述符生成到 [openapi.json](../../apps/api/openapi.json)。输入用 Zod 的 input 视角，响应用 output 视角；JSON Schema 不能替代运行时 transform/refine。新增端点、设置创建状态和生成步骤见[HTTP 契约能力](../backend/errors.md)与[接口指南](../guides/api-and-list-query.md)。

## 修改与验证

字段变化同步生产者、响应映射、Web 请求与表单、数据库持久化、三语错误和模块说明。业务输入与数据库模型之间仍有显式映射，不能因为类型相近直接暴露数据库行。

运行 `pnpm test:contracts` 验证[通用契约](../../packages/contracts/test/contracts.test.ts)和[分页契约](../../packages/contracts/test/pagination.test.ts)，运行 `pnpm openapi:check` 检查生成产物。契约测试无需数据库，不证明权限或持久化；相关变更使用 `pnpm test:integration` 验证真实 HTTP 与数据库，环境规则见[测试规范](../standards/testing.md)。
