# 组织管理审计

[文档导航](../README.md) · [模块目录](README.md)

## 职责与边界

为内建系统管理员提供账户、角色和授权变更的追溯能力。审计成功事件与业务修改处于同一事务，记录失败则业务回滚。没有教师名册或点名内容，也没有审计删除、导出或自动清理功能。

## 代码入口

| 职责            | 入口                                                                                                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 契约            | [audit.ts](../../packages/contracts/src/audit.ts)                                                                                                                                |
| 页面与布局      | [AuditPage](../../apps/web/src/pages/audit/AuditPage.tsx)、[页面样式](../../apps/web/src/pages/audit/audit.css)                                                                  |
| API 请求        | [audit API](../../apps/web/src/api/audit.ts)                                                                                                                                     |
| HTTP 与访问控制 | [审计模块](../../apps/api/src/modules/audit/module.ts)                                                                                                                           |
| 同事务写入      | [AuditCapability](../../apps/api/src/modules/audit/capabilities/AuditCapability.ts)、[公开类型](../../apps/api/src/modules/audit/public.ts)                                      |
| 数据            | [仓储](../../apps/api/src/modules/audit/repositories/repository.ts)、[模型](../../apps/api/src/modules/audit/models/schema.ts)、[迁移](../../apps/api/migrations/0003_audit.sql) |
| 真实记录消费者  | [身份管理用例](../../apps/api/src/modules/identity/services/service.ts)                                                                                                          |

## 业务规则与流程

管理操作在授权事务中完成修改并记录事件，然后一起提交。事件涵盖账户创建/修改/重置密码/本人改密，以及角色创建/修改/删除/菜单授权。登录、失败尝试和教师业务操作不属于这组成功变更审计。

管理员进入 `/audit`，编辑操作者 ID、目标 ID、事件和时间范围后提交查询；分页复用已提交条件。结果按事件时间、ID 倒序，详情展示允许记录的变更和 traceId。语言切换保留筛选；用户名称与自定义内容不翻译。操作时间按客户端时区使用[统一格式](../components/date-time.md)，时间文本和列标题均不显示时区。筛选区和详情只保留字段与值，不增加权限或实现机制介绍。

## 数据与接口

`AuditEvent` 包含雪花 `id`、操作者 `actorId/actorName`、稳定 `action`、`targetType/targetId`、UTC `occurredAt`、`traceId` 与白名单 `changes`。操作者名称为事件时快照，删除目标不会删除审计；数据库不建立外键。

| 方法与路径              | 权限               | 查询与返回                                                                                                    |
| ----------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `GET /api/audit/events` | 当前内建系统管理员 | 可选 actorId/action/targetId/from/to，page 默认 1，pageSize 默认 20、上限 100；返回 items/total/page/pageSize |

`from` 包含、`to` 不包含；接口时间点必须带时区，前端将当地时间转换为 UTC。日期字段使用 Ant Design `DatePicker` 的 `showTime`，显示与输入统一为 `YYYY:MM:DD HH:mm:ss`，复用入口的主题和三语 locale。选择日期与时间或键入有效值后可直接查询，无需额外确认；移动端将日期和时间面板上下排列，并限制弹层高度以保留滚动。

公共查询表单使用 `noValidate` 关闭浏览器原生校验气泡。选择器通过 `preserveInvalidOnBlur` 保留非法或不完整文本，并关闭 `previewValue`，避免日历悬浮预览覆盖手动草稿。提交时从公开 ref 的 `nativeElement` 读取输入框当前可见草稿，以 Day.js `customParseFormat` 严格解析，避免 `onChange` 仅报告有效日期时误用上一次有效值。解析失败阻止请求，并显示当前语言的 `INVALID_FORMAT` 字段错误，不将不完整输入当作未设置条件。清空字段移除对应时间条件；重置筛选同时清除选择器和未完成日期草稿。区间必须正向。查询条件与分页参数由共享 schema 解析，未知字段被拒绝。

## 权限与异常

服务端逐请求验证当前内建管理员身份，浏览器隐藏菜单不能替代鉴权。普通角色即使拥有账户管理或角色授权权限，也不能查询审计；`audit` 不在可授予菜单集合中，伪造授权请求被拒绝。

匿名返回 401，非管理员返回 403，非法 ID/时间/分页返回带字段问题的 400。写审计失败回滚原管理变更，页面不得显示虚假的成功结果。记录不含密码、hash、token、原始请求体或教师数据。

## 使用与扩展

真实写入示例为身份用例的 `record` 调用：传递当前事务上下文、可信操作者、请求 traceId、事件码和显式构造的变更字段。不能直接把整个请求或数据库行放入 changes。

新增事件需一起调整共享 action 枚举、三语事件/详情资源、记录消费者及测试。新读取维度先确定权限与索引，不能为审计绕过教师业务的账户隔离。

## 验证方式

[契约测试](../../packages/contracts/test/contracts.test.ts) 覆盖不可授予菜单、时间区间及分页；[API 集成测试](../../apps/api/test/integration.test.ts) 验证管理事件、查询范围、权限与同事务回滚。[日期筛选浏览器测试](../../tests/browser/audit-filters.spec.ts) 使用模拟接口检查桌面/手机弹层边界、有效当地时间直接查询、非法或未完成日期拦截、清空与重置，不证明真实服务端鉴权。页面和三语验收使用[浏览器入口](../../playwright.config.ts)，完整环境和清理约定见[测试指南](../development/testing.md)。

本文描述实现契约与验证入口，不把未运行的验收视作通过。

## 维护清单

- 同步 action、查询/响应 schema、三语字段与真实消费者。
- 同步模型、顺序迁移、索引及无外键约束。
- 保持内建管理员边界、日志脱敏和审计失败回滚。
- 更新模块、公共能力与测试文档，并运行实际数据库及浏览器验收。
