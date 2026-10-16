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

## 模块与数据所有权

| 模块             | 拥有的业务与数据                                               | 其他模块如何协作                                                       |
| ---------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------- |
| identity         | 账户、角色、资源树、关联、Redis 会话、权限投影与最后管理员约束 | 提供 `IdentityCapability.read/mutate`；注入审计记录能力                |
| classes          | 班级、学生、完整名册与批量导入                                 | 提供 `ClassesCapability`；声明 `ClassDeletionEffects` 接收删除影响实现 |
| attendance       | 点名记录、条目快照、开始请求映射、完成规则                     | 注入班级能力读取完整名册；提供历史来源引用清理能力                     |
| random-roll-call | 使用自身权限读取班级和精简完整名册                             | 只组合班级能力，无服务端随机历史表                                     |
| audit            | 管理操作快照、事件记录与获授账户查询                           | 提供当前事务内的 `record`，不读取身份模块表                            |

仓储只访问所属模块模型。班级、学生和点名按可信账户 ID 隔离，管理员也不能跨账户；账户、角色和审计使用组织管理授权规则。详细输入、状态和删除语义见[业务模块](../modules/README.md)。

## 读写调用路径

路由负责描述符注册、HTTP 参数解析、身份入口和响应状态。当前简单读取或修改可以在路由中直接调用本模块仓储；需要组织多个操作、审计、快照或跨模块影响时使用 service。不要为一个转发操作机械增加层，也不要把已有业务不变量搬到页面。

- **学生分页读取：** [班级路由](../../apps/api/src/modules/classes/routes.ts)通过注册层的资源鉴权，使用 `requestActor` 取得当前账户，解析共享查询 schema，再把 `user.id` 和父班级 ID 传给本模块仓储。仓储检查归属，对完整匹配集计数、排序并分页。
- **学生修改：** 同一路由由注册层创建 `identity.mutate` 写事务，在 `requestMutation` 回调内使用 `transactions.connection(context)` 调仓储；回调外不能持有已认证用户快照代替锁内验证。
- **删除学生：** [ClassesService](../../apps/api/src/modules/classes/services/service.ts)先确认归属，调用删除影响端口，再删除学生。历史来源引用和当前实体共同提交或回滚。
- **开始出勤：** [AttendanceService](../../apps/api/src/modules/attendance/services/service.ts)在当前 context 读取完整名册，创建快照并保存幂等请求映射；该调用不额外要求班级管理页面授权。

[HTTP 契约能力](../backend/errors.md)负责响应校验与统一错误；handler 仍需显式执行共享 schema 的 `parse`。具体接入步骤见[接口与列表查询](../guides/api-and-list-query.md)。

## 事务、关联与资源

业务写入采用事务 → 全局安全锁 → Redis 当前认证授权 → 用例及审计 → 提交的顺序。身份管理范围使用当前数据库状态；权限变更通过事务 outbox 增量发布，更新期间普通请求不暂停。个人终端操作及续期在 Redis 原子执行，不套用数据库事务。跨模块传递不透明 `OperationContext`；当前能力不能另开事务、提交或在上下文过期后退回普通连接。登录和 seed 的特殊入口、Redis 会话操作边界见[认证与授权](../backend/authorization.md)。

数据库不建立模块内或跨模块外键，不使用数据库级联、自动置空或模拟触发器。父资源校验、关联清理、历史来源置空由应用用例显式执行。班级/学生删除保留点名快照与幂等历史；当前没有账户删除或出勤记录删除 API。

所有表主键使用注入的发号器；显式事件时间使用 Clock，数据库默认创建时间由数据库生成。启动不自动迁移或 seed；连接和发号资源在关闭及构造失败时释放。生命周期参数见[运行时](../backend/runtime.md)，迁移、模型与 seed 见[数据库](../backend/database.md)。

## 从架构进入开发

- 完成列表与表单功能，读[学生 CRUD 指南](../guides/crud-page.md)，再按需查[契约](../contracts/README.md)和[公共能力](../backend/README.md)。
- 新增跨模块调用或改变删除影响，读[跨模块变更指南](../guides/cross-module-change.md)和[模块公共能力](../backend/module-capabilities.md)。
- 通过 [PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)验证权限、回滚、快照与并发，通过[分页集成测试](../../apps/api/test/list-pagination.test.ts)验证真实 SQL 查询；使用[测试规范](../standards/testing.md)中的隔离入口。
