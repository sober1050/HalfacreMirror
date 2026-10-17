# 后端架构

[文档导航](../README.md) · [仓库结构](repository.md) · [后端公共能力](../backend/README.md)

## 入口、装配与依赖方向

API 是 Fastify、PostgreSQL 与 Redis 组成的模块化单体。[进程入口](../../apps/api/src/index.ts)加载环境、监听端口并处理关闭信号；[app.ts](../../apps/api/src/app.ts)导出 `buildApp`；[bootstrap](../../apps/api/src/bootstrap/application.ts)创建数据库与 Redis 连接、发号器、Clock、事务管理器和业务模块。`buildApp` 返回前已完成 `app.ready()`，调用者拥有后续 `listen`、`inject` 和 `close` 的生命周期。

| 层                    | 拥有的职责                                                   | 依赖边界                                     |
| --------------------- | ------------------------------------------------------------ | -------------------------------------------- |
| `platform/`           | 配置、数据库连接与上下文、Clock、发号、密码、HTTP 契约和诊断 | 不引用业务模块                               |
| `modules/<name>/`     | 本模块用例、数据、HTTP 适配及对外业务能力                    | 跨模块只从 `public.ts` 导入类型              |
| `bootstrap/`          | 创建资源、构造模块、连接能力与删除影响端口、注册路由         | 可以导入各模块 `module.ts`，统一拥有运行实例 |
| `@halfacre/contracts` | 输入校验、响应 schema、业务 DTO、菜单与机器标识              | 不依赖 Fastify、React、ORM 或数据库          |

模块实例通过参数注入。`module.ts` 是装配入口，不是其他模块调用业务的入口；公开能力不能泄漏模型、仓储、SQL、数据库连接或 ORM 事务对象。[边界检查器](../../scripts/check-boundaries.mjs)检查跨模块引用、类型闭包、依赖环和外键声明。

业务模块内部按以下职责分层，简单读取和转发也保留统一应用入口：

| 入口                       | 责任与依赖                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `module.ts`                | 构造服务和能力、连接依赖、委托 `registerRoutes`；不编写 HTTP handler 或业务查询                                                                |
| `routes.ts`                | 解析共享输入、提取可信身份与 context、调用本模块 service、适配状态码和 Cookie；不依赖仓储、模型、数据库 Runtime/Connection、会话存储或投影实现 |
| `services/`                | 业务用例，包括简单查询、管理范围、结果组装和跨模块协作；解析当前事务连接并调用所属仓储，不反向依赖 HTTP handler 或 Fastify                     |
| 公开业务 capability        | 对外保持 `public.ts` 契约，在模块内委托 service；调用方通过注入访问，不越过目标模块应用入口                                                    |
| `repositories/`、`models/` | 所属数据的持久化、归属过滤和私有表；不承担 HTTP 适配                                                                                           |

`IdentityCapability` 是统一认证与事务基础入口，保留安全锁、当前身份重验、业务回调和提交后发布职责。身份模块的 `SessionStore` 是唯一的内部会话生命周期服务，拥有终端、凭据及索引；projection/outbox 拥有持久权限同步，并在应用版本时组合会话私有 Lua 规则。它们只由身份应用服务和统一身份入口使用，模块不返回原始实例；普通路由不能直接调用它们。管理范围在 IdentityService 的管理入口重建，不由鉴权入口根据 URL 暗中改变身份类型。refresh/logout 的守卫已经执行认证协议，handler 只适配 Cookie 和响应。`seedIdentity` 由 identity module 显式重导出供 bootstrap 维护，不作为 HTTP 业务捷径。服务可以读取 `routeContracts` 的声明式端点元数据，但不能依赖其 HTTP 注册执行器。

`pnpm boundaries:check` 使用 TypeScript 解析路径与符号，检查上述入口的静态依赖及连接、事务、HTTP 注册调用，并沿中间辅助文件追踪别名和重导出；合法 service 入口终止上层持久化依赖追踪。允许与违规案例见[边界测试](../../tests/boundaries.test.mjs)。门禁不能判断任意业务逻辑是否放在正确层，事务使用和用例归属仍须结合真实消费者评审。

装配通过 identity 的 `initialize/start/close/checkReady/getBacklog` 管理启动、后台发布、健康和监控，Redis 连接仍由 bootstrap 创建/关闭；装配不读取身份 key。其他模块使用公开 `read/mutate/snapshot/listOwnSessions/revokeOwnSessions/logout` 等能力；具体凭据前提见[认证与授权](../backend/authorization.md)。

## 模块与数据所有权

| 模块             | 拥有的业务与数据                                               | 其他模块如何协作                                                       |
| ---------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------- |
| identity         | 账户、角色、资源树、关联、Redis 会话、权限投影与最后管理员约束 | 提供经过凭据校验的 `IdentityCapability`；注入审计记录能力              |
| classes          | 班级、学生、完整名册与批量导入                                 | 提供 `ClassesCapability`；声明 `ClassDeletionEffects` 接收删除影响实现 |
| attendance       | 点名记录、条目快照、开始请求映射、完成规则                     | 注入班级能力读取完整名册；提供历史来源引用清理能力                     |
| random-roll-call | 使用自身权限读取班级和精简完整名册                             | 只组合班级能力，无服务端随机历史表                                     |
| audit            | 管理操作快照、事件记录与获授账户查询                           | 提供当前事务内的 `record`，不读取身份模块表                            |

仓储只访问所属模块模型。班级、学生和点名按可信账户 ID 隔离，管理员也不能跨账户；账户、角色和审计使用组织管理授权规则。详细输入、状态和删除语义见[业务模块](../modules/README.md)。

## 读写调用路径

业务调用遵循 `routes → service → repository`；跨模块调用为 `service → 目标公开 capability → 目标 service`。路由负责描述符注册、HTTP 参数解析、身份入口和响应状态；应用服务拥有统一用例入口，不因当前方法只有转发就跳过该层。模块无自有数据时不建立空仓储，例如随机点名服务只组合班级公开能力。

- **学生分页读取：** [班级路由](../../apps/api/src/modules/classes/routes.ts)通过注册层的资源鉴权，使用 `requestActor` 取得当前账户，解析共享查询 schema，再调用 `ClassesService.listStudentsPage`。服务取得读连接并传递 owner/classId，仓储检查归属，对完整匹配集计数、排序并分页。
- **学生修改：** 同一路由由注册层创建 `identity.mutate` 写事务，在 `requestMutation` 回调内调用 `ClassesService.updateStudent`；服务通过 `transactions.connection(context)` 使用当前事务。回调外不能持有已认证用户快照代替锁内验证。
- **删除学生：** [ClassesService](../../apps/api/src/modules/classes/services/service.ts)先确认归属，调用删除影响端口，再删除学生。历史来源引用和当前实体共同提交或回滚。
- **开始出勤：** [AttendanceService](../../apps/api/src/modules/attendance/services/service.ts)在当前 context 读取完整名册，创建快照并保存幂等请求映射；该调用不额外要求班级管理页面授权。

[HTTP 契约能力](../backend/errors.md)负责响应校验与统一错误；handler 仍需显式执行共享 schema 的 `parse`。具体接入步骤见[接口与列表查询](../guides/api-and-list-query.md)。

身份管理读取由 `IdentityService` 在一致数据库快照内重建操作者和目标范围；个人会话读取经服务委托 Redis，不为分层引入数据库访问。[审计服务](../../apps/api/src/modules/audit/services/service.ts)统一查询与当前事务写入；[随机点名服务](../../apps/api/src/modules/random-roll-call/services/service.ts)组合完整名册并投影精简响应。

## 事务、关联与资源

业务写入采用事务 → 全局安全锁 → Redis 当前认证授权 → 用例及审计 → 提交的顺序。身份管理范围使用当前数据库状态；权限变更通过事务 outbox 增量发布，更新期间普通请求不暂停。个人终端操作及续期在 Redis 原子执行，不套用数据库事务。跨模块传递不透明 `OperationContext`；当前能力不能另开事务、提交或在上下文过期后退回普通连接。登录和 seed 的特殊入口、Redis 会话操作边界见[认证与授权](../backend/authorization.md)。

数据库不建立模块内或跨模块外键，不使用数据库级联、自动置空或模拟触发器。父资源校验、关联清理、历史来源置空由应用用例显式执行。班级/学生删除保留点名快照与幂等历史；当前没有账户删除或出勤记录删除 API。

所有表主键使用注入的发号器；显式事件时间使用 Clock，数据库默认创建时间由数据库生成。启动不自动迁移或 seed；连接和发号资源在关闭及构造失败时释放。生命周期参数见[运行时](../backend/runtime.md)，迁移、模型与 seed 见[数据库](../backend/database.md)。

## 从架构进入开发

- 完成列表与表单功能，读[学生 CRUD 指南](../guides/crud-page.md)，再按需查[契约](../contracts/README.md)和[公共能力](../backend/README.md)。
- 新增跨模块调用或改变删除影响，读[跨模块变更指南](../guides/cross-module-change.md)和[模块公共能力](../backend/module-capabilities.md)。
- 通过 [PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)验证权限、回滚、快照与并发，通过[分页集成测试](../../apps/api/test/list-pagination.test.ts)验证真实 SQL 查询；使用[测试规范](../standards/testing.md)中的隔离入口。
