# 组织管理审计

[文档导航](../README.md) · [模块目录](README.md)

## 职责与边界

为拥有审计资源的账户提供账户、角色、资源和授权变更的追溯能力。审计成功事件与业务修改处于同一事务，记录失败则业务回滚。没有教师名册或点名内容，也没有审计删除、导出或自动清理功能。

## 代码入口

| 职责            | 入口                                                                                                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 契约            | [audit.ts](../../packages/contracts/src/audit.ts)                                                                                                                                                                 |
| 页面与布局      | [AuditPage](../../apps/web/src/pages/audit/AuditPage.tsx)、[页面样式](../../apps/web/src/pages/audit/audit.css)                                                                                                   |
| API 请求        | [audit API](../../apps/web/src/api/audit.ts)                                                                                                                                                                      |
| HTTP 与访问控制 | [审计路由](../../apps/api/src/modules/audit/routes.ts)、[模块装配](../../apps/api/src/modules/audit/module.ts)                                                                                                    |
| 同事务写入      | [AuditCapability](../../apps/api/src/modules/audit/capabilities/AuditCapability.ts)、[AuditService](../../apps/api/src/modules/audit/services/service.ts)、[公开类型](../../apps/api/src/modules/audit/public.ts) |
| 数据            | [仓储](../../apps/api/src/modules/audit/repositories/repository.ts)、[模型](../../apps/api/src/modules/audit/models/schema.ts)、[迁移](../../apps/api/migrations/0003_audit.sql)                                  |
| 真实记录消费者  | [身份管理用例](../../apps/api/src/modules/identity/services/service.ts)                                                                                                                                           |

## 业务规则与流程

管理操作在授权事务中完成修改、记录事件与不可变 outbox，然后一起提交。审计保存失败全部回滚；数据库已提交但 Redis 发布失败时，审计仍保留已提交事实，发布器继续重试。事件涵盖账户创建/修改/重置密码/本人改密，以及角色创建/修改/删除/资源授权，以及资源创建/修改/删除。管理员指定终端或全部下线另记录 `account.sessions_revocation_requested`，changes 只包含 operationId、scope 和可选 sessionId；事件表示撤销请求已提交，不代表 Redis 已确认下线。outbox 应用结果决定生效时间，重试不重复新增撤销请求审计。个人登录、续期、终端退出、失败尝试和教师业务操作不属于这组组织管理审计。

具备审计查询能力的账户进入审计菜单配置路径（初始为 `/audit`），编辑操作者 ID、目标 ID、事件和时间范围后提交查询；分页复用已提交条件。结果默认按事件时间、ID 倒序；独立排序浮层可设置多条件顺序，条件提交到服务端，在完整筛选结果中排序后分页。详情展示允许记录的变更和 traceId，资源图标变更包含 iconKey 的前后值，字段标签随当前语言翻译。语言切换保留筛选；用户名称与自定义内容不翻译。操作时间按客户端时区使用[统一格式](../frontend/date-time.md)，时间文本和列标题均不显示时区。筛选区和详情只保留字段与值，不增加权限或实现机制介绍。

## 数据与接口

`AuditEvent` 包含雪花 `id`、操作者 `actorId/actorName`、稳定 `action`、`targetType/targetId`、UTC `occurredAt`、`traceId` 与白名单 `changes`。操作者名称为事件时快照，删除目标不会删除审计；数据库不建立外键。

| 方法与路径              | 权限                  | 查询与返回                                                                                                                       |
| ----------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/audit/events` | 对应审计查询 API 资源 | 可选 actorId/action/targetId/from/to/sort，page 默认 1、上限 1000000，pageSize 默认 20、上限 100；返回 items/total/page/pageSize |

`sort` 使用按优先级排列的 `字段:asc` / `字段:desc`，以逗号分隔，例如 `actor:asc,occurredAt:desc`。最多五个不重复字段；审计允许以下四个字段，字段名称与方向严格区分大小写，未知字段、重复字段及非法方向返回 400。省略或空串使用默认顺序。排序仅使用预定义 SQL 列，不能把客户端字段名拼接进 SQL。

| 排序字段     | SQL 语义                                                                |
| ------------ | ----------------------------------------------------------------------- |
| `occurredAt` | 事件 UTC 时间                                                           |
| `actor`      | 操作者名称快照 `actorName`，不按当前账户名称或翻译文字排序              |
| `action`     | 稳定事件码                                                              |
| `target`     | 先目标类型 `targetType`，再 bigint 目标 ID `targetId`，二者使用同一方向 |

多条件按传入顺序依次比较，最后始终以 bigint 事件 ID 倒序打破平局，保证相同排序值跨页时次序稳定。计数与分页读取使用相同筛选条件，先排序再执行 `LIMIT/OFFSET`；超出最后一页的有效页码收敛至最后一页，空结果返回 `items: []`、`total: 0`、`page: 1`。响应的 `page` 是实际展示页码。

`from` 包含、`to` 不包含；接口时间点必须带时区，最多三位小数秒，遵守[毫秒精度契约](../contracts/time-and-timezones.md#时间点与显示)。不带小数秒或带一、二、三位小数秒的正向区间均可查询，超过精度返回 `400 VALIDATION_FAILED`，不会截断后改变筛选边界。前端将当地时间转换为 UTC；日期字段使用 Ant Design `DatePicker` 的 `showTime`，显示与输入仍统一为 `YYYY:MM:DD HH:mm:ss`，复用入口的主题和三语 locale。选择日期与时间或键入有效值后可直接查询，无需额外确认；移动端将日期和时间面板上下排列，并限制弹层高度以保留滚动。

公共查询表单使用 `noValidate` 关闭浏览器原生校验气泡。选择器通过 `preserveInvalidOnBlur` 保留非法或不完整文本，并关闭 `previewValue`，避免日历悬浮预览覆盖手动草稿。提交时从公开 ref 的 `nativeElement` 读取输入框当前可见草稿，以 Day.js `customParseFormat` 严格解析，避免 `onChange` 仅报告有效日期时误用上一次有效值。解析失败阻止请求，并显示当前语言的 `INVALID_FORMAT` 字段错误，不将不完整输入当作未设置条件。清空字段移除对应时间条件；重置筛选同时清除选择器和未完成日期草稿。区间必须正向。查询条件与分页参数由共享 schema 解析，未知字段被拒绝。

## 权限与异常

服务端从 Redis 逐请求验证审计查询端点资源，浏览器隐藏菜单不能替代鉴权。审计可以通过普通角色委派；账户管理或角色授权能力本身不隐含审计权限。

匿名返回 401，没有对应 API 资源返回 403，非法 ID/时间/分页/排序返回带字段问题的 400。写审计失败回滚原管理变更，页面不得显示虚假的成功结果。记录不含密码、hash、token、原始请求体或教师数据。

## 使用与扩展

表格的外部边框由页面容器提供；列顺序、左右固定、宽度和显隐通过[公共列设置](../frontend/data-table.md)管理，按账户与表格用途保存到浏览器。审计使用服务端多条件排序与分页，页面将排序条件与已提交筛选一同发送；表格不对当前页二次筛选、排序或切片；公共分页显示服务端总数，零条或单页仍保留统计与禁用的翻页按钮。筛选继续使用外部查询表单。

真实写入示例为身份用例的 `record` 调用：传递当前事务上下文、可信操作者、请求 traceId、事件码和显式构造的变更字段。不能直接把整个请求或数据库行放入 changes。

新增事件需一起调整共享 action 枚举、三语事件/详情资源、记录消费者及测试。新读取维度先确定权限与索引，不能为审计绕过教师业务的账户隔离。

## 验证方式

[契约测试](../../packages/contracts/test/contracts.test.ts) 覆盖资源输入、时间区间及分页；[分页契约测试](../../packages/contracts/test/pagination.test.ts) 覆盖全部分页端点的排序白名单、优先顺序、重复字段和页码边界；[SQL 分页集成测试](../../apps/api/test/list-pagination.test.ts) 使用真实 PostgreSQL 与 HTTP 验证审计多条件、数值 ID 顺序、跨页稳定性、时间边界、筛选计数、实际页码及非法请求；[API 集成测试](../../apps/api/test/integration.test.ts) 验证管理事件、查询范围、权限与同事务回滚。[日期筛选浏览器测试](../../tests/browser/audit-filters.spec.ts) 使用模拟接口检查桌面/手机弹层边界、有效当地时间直接查询、非法或未完成日期拦截、清空与重置，不证明真实服务端鉴权。页面和三语验收使用[浏览器入口](../../playwright.config.ts)，完整环境和清理约定见[测试指南](../standards/testing.md)。

运行 `pnpm test:integration`，由隔离运行器创建独立临时数据库，串行执行原集成测试与分页集成测试，结束后清理本作业拥有的库和容器；不连接开发数据库。本文描述实现契约与验证入口，不把未运行的验收视作通过。

[三语浏览器测试](../../tests/browser/modernization.spec.ts)覆盖账户字段与状态的本地化、用户内容保留，以及桌面和手机上的资源图标变更前后值；图标字段标签覆盖简中、英文和日文。使用模拟审计响应，仅验证前端详情呈现。

## 维护清单

- 同步 action、查询/响应 schema、三语字段与真实消费者。
- 同步模型、顺序迁移、索引及无外键约束。
- 保持审计资源授权、日志脱敏和审计失败回滚。
- 更新模块、公共能力与测试文档，并运行实际数据库及浏览器验收。
