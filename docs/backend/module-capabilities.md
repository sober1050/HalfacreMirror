# 模块公共能力与删除影响

[文档导航](../README.md) · [后端能力](README.md) · [跨模块变更](../guides/cross-module-change.md)

## 职责与边界

公共业务能力让调用方在不访问其他模块表的情况下完成协作。类型从各模块 `public.ts` 导入，实例由 [bootstrap](../../apps/api/src/bootstrap/application.ts)注入；调用方不能导入 capability 实现、service、repository 或模型。

业务 capability 在目标模块内委托同一应用服务：班级适配进入 `ClassesService`，点名删除影响进入 `AttendanceService`，审计适配进入 `AuditService`。HTTP 路由也通过本模块服务进入这些用例；能力适配不另建事务或自行取得数据库连接。统一身份认证/事务入口的职责另见[后端架构](../architecture/backend.md)。

本页说明班级名册与点名删除影响。身份入口见[认证与授权](authorization.md)，审计记录见[审计能力](audit.md)。运行时连接、Clock、发号器等平台能力由装配注入，不是跨模块业务 DTO。

身份模块是会话状态的统一所有者。业务需要当前账户、本人快照/设备或退出时，注入[身份公开能力](../../apps/api/src/modules/identity/public.ts)，按[授权能力表](authorization.md#公开接口)传凭据和预期终端；无需知道 Redis 的联合清理项。管理别人终端仍走身份管理服务的资源鉴权、数据库范围、审计与 outbox。装配仅使用生命周期操作，不向业务模块传 SessionStore 或投影发布器。

## 公开接口

| 符号                                                               | 参数与结果                                                                         | 调用前提                                                                                   |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `ClassesCapability.listOwnedClasses(ownerId, query)`               | 可信账户 ID、已解析的 `ListClassesQuery`；返回 `Promise<Classroom[]>`              | 调用方已认证并按自身用例授权；使用普通读连接，返回完整班级数组                             |
| `ClassesCapability.getOwnedRoster(context, ownerId, classId)`      | `OperationContext \| undefined`、可信账户和班级 ID；返回 `{ classroom, students }` | 校验班级属于 owner；返回完整学生名册。写用例传当前 context，独立只读请求显式传 `undefined` |
| `ClassDeletionEffects.classDeleted(context, ownerId, classId)`     | 当前写事务及已确认归属的班级；返回 `Promise<void>`                                 | 由 ClassesService 在删除当前学生和班级之前调用                                             |
| `ClassDeletionEffects.studentDeleted(context, ownerId, studentId)` | 当前写事务及已确认归属的学生；返回 `Promise<void>`                                 | 由 ClassesService 在删除当前学生之前调用                                                   |
| `AttendanceCapability.classDeleted(context, ownerId, classId)`     | 与班级删除端口相同；返回 `Promise<void>`                                           | 清理点名记录的班级来源和条目学生来源引用，保留快照和开始请求映射                           |
| `AttendanceCapability.studentDeleted(context, ownerId, studentId)` | 与学生删除端口相同；返回 `Promise<void>`                                           | 仅清理相应历史学生来源引用，保留条目快照                                                   |

类型来源：[classes/public.ts](../../apps/api/src/modules/classes/public.ts)、[attendance/public.ts](../../apps/api/src/modules/attendance/public.ts)。这些能力不接收 Cookie，也不替调用方选择 HTTP 权限；owner 必须来自 `IdentityCapability` 返回的可信用户，不能来自请求体。

## 使用示例

**独立名册读取。** [随机点名路由](../../apps/api/src/modules/random-roll-call/routes.ts)通过注册守卫完成身份与资源鉴权，解析 classId 和空查询，再调用[随机点名服务](../../apps/api/src/modules/random-roll-call/services/service.ts)。服务通过 `getOwnedRoster(undefined, user.id, classId)` 取得完整名册并投影 `id/name/studentNumber`。它不要求班级管理页面授权，也不返回备注和创建时间。

**写入快照。** [出勤服务](../../apps/api/src/modules/attendance/services/service.ts)由已通过开始出勤端点资源鉴权的 `mutate` 回调调用；`start(context, ownerId, input)` 把同一个 context 传给 `getOwnedRoster`，随后将班名、学生姓名/学号保存为自身快照。

**删除来源。** [班级服务](../../apps/api/src/modules/classes/services/service.ts)先查找自身资源，再调用 `effects.studentDeleted` 或 `effects.classDeleted`，最后删除本模块实体。bootstrap 用转发函数将班级声明的端口连接到点名能力，班级源码无需反向导入点名实现。

以上为真实消费者的调用说明，不是独立可运行代码块。

## 状态与副作用

班级名册读取不保存状态。是否使用同一事务由传入的 context 决定；普通读取不承诺跨请求一致快照。`identity.mutate` 委托 `Transactions.run` 创建写入 context，并在回调结束后使它失效；所有下游仓储通过同一 Transactions 实例解析它。

删除影响在当前事务里执行 SQL，既不另开事务也不独立提交。历史引用清理失败时，原班级/学生删除也回滚。班名、姓名、学号、时间和结果快照保持；开始请求的历史 classId 不置空，以便源班级删除后相同 requestId 仍返回原出勤记录。

## 真实消费者

| 调用方        | 源码                                                                                     | 责任                                                   |
| ------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 出勤创建      | [AttendanceService](../../apps/api/src/modules/attendance/services/service.ts)           | 权限已由路由取得，在同一写事务内读取名册并保存快照     |
| 随机名册      | [RandomRollCallService](../../apps/api/src/modules/random-roll-call/services/service.ts) | 使用工具自身权限、可信 owner 和精简响应投影            |
| 班级/学生删除 | [ClassesService](../../apps/api/src/modules/classes/services/service.ts)                 | 先确认源资源，再调用影响端口，最后删本模块数据         |
| 实例装配      | [bootstrap](../../apps/api/src/bootstrap/application.ts)                                 | 连接班级端口和点名能力，注册 identity 保护的 HTTP 路由 |

## 验证方式

`pnpm boundaries:check` 检查依赖方向与 public 类型闭包；`pnpm test:integration` 在独立临时库运行[集成测试](../../apps/api/test/integration.test.ts)和[分页测试](../../apps/api/test/list-pagination.test.ts)。覆盖工具独立授权、账户隔离含管理员、删除后快照保留、删除与创建并发、完整名册不被分页截断。

这些测试通过 HTTP 与数据库观察行为，不是各 capability 的独立单元测试。环境、清理及跳过声明见[测试规范](../standards/testing.md)。

## 维护清单

- 修改公开参数或 DTO 时同步生产者、全部注入点和消费者；不得将 ORM 或连接加入 public 类型。
- 修改删除影响时同步源模块用例、目标模块能力与历史语义，并验证失败回滚和并发。
- 修改名册时同步出勤快照、随机精简投影和完整导出；保持各调用方自身权限与账户归属检查。
