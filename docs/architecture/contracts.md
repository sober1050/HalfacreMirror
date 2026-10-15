# 共享契约与菜单目录

[文档导航](../README.md) · [模块目录](../modules/README.md) · [错误协议](error-protocol.md)

## 职责与入口

`@halfacre/contracts` 是前后端唯一的业务协议来源。[公开入口](../../packages/contracts/src/index.ts) 按职责重导出 schema、推导类型和稳定目录，不依赖 React、Fastify、数据库或 ORM。服务端解析输入并校验响应，Web 复用输入规则及响应类型。

## 契约索引

| 来源                                                 | 公开能力                                                                                                                                                           | 消费者与规则                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| [通用契约](../../packages/contracts/src/common.ts)   | `entityIdSchema`、`EntityId`、`MAX_ENTITY_ID`、`instantSchema`、`utcInstantSchema`、`successSchema`、`Success`、`idParamsSchema`、`textSchema`、`listSearchSchema` | HTTP 路径、实体响应、文本查询；雪花 ID 始终以十进制字符串传递          |
| [菜单权限](../../packages/contracts/src/access.ts)   | `menuIds`、`grantableMenuIds`、`permissionIds`、`MENU_DEFINITIONS`、`menuDefinitionSchema`、`grantMenusSchema` 及对应类型                                          | 导航、路由、身份权限计算；审计只对内建管理员开放，不在可授予菜单集合中 |
| [机器错误](../../packages/contracts/src/errors.ts)   | `apiErrorSchema`、`validationIssueSchema`、`errorParamsSchema`、`validationIssues`、`ApiError`、`ValidationIssue`、`ErrorParams`                                   | HTTP 错误映射和客户端校验；不传 Zod 原始文案或输入值                   |
| [身份账户](../../packages/contracts/src/identity.ts) | 登录、密码、账户及角色输入 schema；`roleSummarySchema`、`roleSchema`、`accountSchema`、`sessionUserSchema` 和推导类型                                              | 认证、账户、角色及授权页面                                             |
| [班级学生](../../packages/contracts/src/classes.ts)  | 班级/学生/查询/导入 schema；`classroomSchema`、`studentResponseSchema`、`randomRollCallStudentSchema`、`importStudentsResultSchema` 和推导类型                     | 名册管理、导入导出、出勤和随机点名完整候选名单                         |
| [出勤](../../packages/contracts/src/attendance.ts)   | 开始/筛选/条目更新 schema；`attendanceStatusSchema`、条目/记录/详情 schema 和推导类型                                                                              | 开始点名、历史、结果修改与完成                                         |
| [审计](../../packages/contracts/src/audit.ts)        | `auditActions`、`listAuditEventsQuerySchema`、`auditEventSchema`、`auditEventsResultSchema` 和推导类型                                                             | 管理员审计筛选与服务端分页                                             |

具体请求字段、状态码及业务规则由[模块文档](../modules/README.md)说明。共享包的 [TypeScript 配置](../../packages/contracts/tsconfig.json) 同时覆盖源码与契约测试。

## 输入、响应与类型

- 输入输出类型均从 Zod schema 推导。`studentSchema` 保留必填姓名、可选学号/备注默认空串、trim、长度和 NUL 检查；严格输入拒绝未知字段。账户等原先允许剔除未知字段的输入继续采用 `z.object`。
- `roleIds` 仍用于账户编辑；返回的 `roles: RoleSummary[]` 提供 `id/code/name/builtIn`，显示层按内建 code 翻译，不能用中文名称判断身份。自定义角色与用户输入不翻译。
- `MenuDefinition.label/description` 是翻译 key，`group` 是 `workspace/administration`；URL、菜单 ID 和权限码不随语言改变。`adminOnly` 由服务端身份规则执行，不能只隐藏按钮。
- `EntityId` 拒绝数字型 JSON、UUID、前导零、空白和超出有符号 64 位上限的值。`requestId` 和 `drawId` 是客户端重试/抽取标识，继续采用 UUID，不当作实体主键。
- 时间响应统一为带 `Z` 的 UTC ISO 字符串；时间输入必须显式提供时区。显示格式和客户端时区不进入持久化模型。
- 表格分页接口统一返回 `{ items, total, page, pageSize }`，由 `pageResultSchema` 定义；账户、角色、学生、出勤历史和明细使用独立 `/page` 读取，审计保留 `/audit/events`。完整数组接口继续用于选择器、Excel 导出与点名快照，不用于这些服务器表格的前端分页。`Success` 是 `{ ok: true }`，错误是 `{ code, params?, issues?, traceId }`。

分页查询复用 `paginationQueryShape`：page 默认为 1、上限 1,000,000；pageSize 默认为 10、上限 100，审计默认 20。`sortQuerySchema` 接受按优先级排列的 `字段:asc,字段:desc` 字符串，最多五个不重复的白名单字段，空值恢复端点默认顺序。未知字段、重复字段、非法方向和分页参数返回校验错误；`parseSort` 仅用于已验证输入，仓储通过预定义列映射生成 SQL，不拼接输入为列名。后端先对完整匹配集过滤、排序，再 LIMIT/OFFSET，并返回相同过滤条件的 total；同值用稳定 ID 兜底，越界页码收敛到末页，空结果返回第 1 页。各字段含义由模块文档与 OpenAPI 定义，文本按数据库字段排序，不按界面翻译后的标签排序。

## HTTP 与 OpenAPI

输入 schema 保留运行时 `parse`，JSON Schema 不能替代 transform/refine 的语义。生成输入文档时使用 Zod 的 input 视角，响应使用 output 视角；路由注册与 OpenAPI 使用同一份接口描述，避免手写第二份路径/响应清单。生成产物是 [openapi.json](../../apps/api/openapi.json)，相关命令见[命令目录](../development/commands.md)。

## 使用与验证

真实输入消费者为[班级学生页面](../../apps/web/src/pages/classes/components/ClassStudents.tsx)及[班级路由](../../apps/api/src/modules/classes/routes.ts)。新增字段需同步 schema、请求函数、响应映射、数据库持久化、翻译、真实 HTTP 测试和模块文档。

[契约测试](../../packages/contracts/test/contracts.test.ts) 验证 ID 精度、UUID 重试键区分、文本默认值、机器错误、审计权限目录、时间区间、响应过滤及 JSON Schema 输入输出语义。运行 `pnpm --filter @halfacre/contracts test`，无需数据库；HTTP 和持久化行为另见 [API 集成测试](../../apps/api/test/integration.test.ts)。
