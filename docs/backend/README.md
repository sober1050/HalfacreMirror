# 后端公共能力

[文档首页](../README.md) · [模块目录](../modules/README.md) · [仓库结构](../architecture/repository.md)

后端是通过显式能力注入装配的模块化单体。平台提供连接、事务上下文、发号、Clock、HTTP 契约与诊断；各模块独占自己的数据模型，跨模块只引用 public.ts 类型。所有数据库关系由受控事务用例维护，禁止数据库外键和级联。

| 要解决的问题                  | 阅读入口                           | 主要责任                                 |
| ----------------------------- | ---------------------------------- | ---------------------------------------- |
| 配置、启动、关闭、HTTP 和健康 | [运行时](runtime.md)               | bootstrap 拥有资源，入口拥有进程         |
| 连接、分批插入、基线和 seed   | [数据库](database.md)              | 调用方控制批大小与事务；基线验证及初始化 |
| 认证、权限、归属、最后管理员  | [授权](authorization.md)           | 锁内重新认证，不信任浏览器展示权限       |
| Redis 连接、身份缓存与同步    | [增量投影](redis-projection.md)    | 共享关系、事务 outbox、无阻断发布        |
| 跨模块原子性和删除影响        | [事务](transactions.md)            | 不透明 context，发起用例拥有提交         |
| 雪花与节点生命周期            | [发号](identifiers.md)             | 专用连接占用，先提交水位再发号           |
| 事件时间与测试时钟            | [Clock](clock.md)                  | UTC 时间点、明确来源                     |
| 错误码、响应校验、OpenAPI     | [错误协议](errors.md)              | 同源描述符，前端本地化                   |
| 跨模块名册和删除影响          | [模块能力](module-capabilities.md) | 可信 owner、当前事务与 bootstrap 注入    |
| 组织管理变更追溯              | [审计](audit.md)                   | 同事务落库，审计资源授权查询             |

入门调用路径见[后端架构](../architecture/backend.md)；实际接入见[接口与列表](../guides/api-and-list-query.md)和[跨模块变更](../guides/cross-module-change.md)。能力页区分平台资源接口和业务公开能力：前者由入口/装配或本模块适配使用，后者才是跨模块调用边界。

## 模块源码索引

装配入口只能由 [bootstrap](../../apps/api/src/bootstrap/application.ts)导入。表模型与仓储是私有实现，以下链接用于维护定位，不构成跨模块调用授权。

| 模块             | 公开入口与装配                                                                                                                                                                                         | 用例与持久化                                                                                                                                                                                                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| identity         | [public](../../apps/api/src/modules/identity/public.ts)、[module](../../apps/api/src/modules/identity/module.ts)、[capability](../../apps/api/src/modules/identity/capabilities/IdentityCapability.ts) | [routes](../../apps/api/src/modules/identity/routes.ts)、[service](../../apps/api/src/modules/identity/services/service.ts)、[repository](../../apps/api/src/modules/identity/repositories/repository.ts)、[seed](../../apps/api/src/modules/identity/repositories/seed.ts)、[models](../../apps/api/src/modules/identity/models/schema.ts) |
| classes          | [public](../../apps/api/src/modules/classes/public.ts)、[module](../../apps/api/src/modules/classes/module.ts)、[capability](../../apps/api/src/modules/classes/capabilities/ClassesCapability.ts)     | [routes](../../apps/api/src/modules/classes/routes.ts)、[service](../../apps/api/src/modules/classes/services/service.ts)、[repository](../../apps/api/src/modules/classes/repositories/repository.ts)、[models](../../apps/api/src/modules/classes/models/schema.ts)                                                                       |
| attendance       | [public](../../apps/api/src/modules/attendance/public.ts)、[module](../../apps/api/src/modules/attendance/module.ts)                                                                                   | [routes](../../apps/api/src/modules/attendance/routes.ts)、[service](../../apps/api/src/modules/attendance/services/service.ts)、[repository](../../apps/api/src/modules/attendance/repositories/repository.ts)、[models](../../apps/api/src/modules/attendance/models/schema.ts)                                                           |
| random-roll-call | [public](../../apps/api/src/modules/random-roll-call/public.ts)、[module](../../apps/api/src/modules/random-roll-call/module.ts)                                                                       | [routes](../../apps/api/src/modules/random-roll-call/routes.ts)、[service](../../apps/api/src/modules/random-roll-call/services/service.ts) 组合班级名册能力；浏览器拥有抽取进度，无服务器随机状态表                                                                                                                                        |
| audit            | [public](../../apps/api/src/modules/audit/public.ts)、[module](../../apps/api/src/modules/audit/module.ts)、[capability](../../apps/api/src/modules/audit/capabilities/AuditCapability.ts)             | [routes](../../apps/api/src/modules/audit/routes.ts)、[service](../../apps/api/src/modules/audit/services/service.ts)、[repository](../../apps/api/src/modules/audit/repositories/repository.ts)、[models](../../apps/api/src/modules/audit/models/schema.ts)                                                                               |

开发时先读实际消费者与模块文档，再调整公共接口。`pnpm boundaries:check` 检查公开类型闭包、依赖环与表所有权；`pnpm test:integration` 使用新建独立库验证关系和并发；`pnpm docs:check` 检查链接与源码索引。示例是否执行与测试是否通过分别记录，不以链接存在替代验证。
