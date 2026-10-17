# 事务上下文与跨模块协作

[文档导航](../README.md) · [能力目录](README.md)

## 职责与边界

[OperationContext](../../apps/api/src/platform/database/context.ts)是无 ORM 依赖的不透明令牌，[Transactions](../../apps/api/src/platform/database/transactions.ts)用私有 WeakMap 绑定当前连接。跨模块公开能力只接收令牌和业务 DTO，不能取得 SQL 构造器或提交事务。

## 公开接口

| 符号                   | 参数                               | 返回值及前提                                                                     |
| ---------------------- | ---------------------------------- | -------------------------------------------------------------------------------- |
| `Transactions(db)`     | 应用拥有的 Drizzle 实例            | 事务管理器，构造不建立事务                                                       |
| `run(action)`          | `(OperationContext) => Promise<T>` | 正常提交、异常回滚；最终销毁令牌                                                 |
| `readSnapshot(action)` | `(OperationContext) => Promise<T>` | REPEATABLE READ READ ONLY 事务；身份管理读取的操作者、目标及资源定义使用同一快照 |
| `connection(context?)` | 内部仓储适配，省略为普通读连接     | 传入过期/伪造上下文抛错，不能自动回退全局连接                                    |
| `OperationContext`     | 纯类型品牌                         | 不包含方法、ORM、连接和业务数据                                                  |

## 使用示例

业务 HTTP 写入通过 [IdentityCapability.mutate](authorization.md)获得 context，不能直接用 `Transactions.run` 绕过鉴权和安全锁。`run` 是平台事务机制；登录、seed 等自有入口显式处理其身份与锁规则。`connection()` 不带参数只用于不需要当前写事务的独立读取。

[出勤服务](../../apps/api/src/modules/attendance/services/service.ts)在发起请求持有的 context 上调用[班级能力](../../apps/api/src/modules/classes/capabilities/ClassesCapability.ts)，完整名册与新出勤快照处于同一个持锁事务。集成测试包含该流程的 HTTP 与持久化断言；此处没有独立示例执行声明。

## 状态与副作用

普通 `IdentityCapability.read` 使用 Redis 原子鉴权，不建立数据库事务。身份管理读取由 IdentityService 的管理读取入口使用 readSnapshot，从一个一致 PostgreSQL 快照取得操作者与目标。业务写入的 mutate 在 READ COMMITTED 事务中先取得安全锁，再读取 Redis 当前权限；身份管理用例进一步从当前数据库事务构建管理范围，不沿用旧身份快照。公开能力不能自行提交或逃离上下文。

身份管理变更将投影版本、outbox 和审计一起提交，再由独立发布锁串行更新 Redis。普通写事务不能持有安全锁等待发布锁；只有首次初始化按发布锁→安全锁协调。同步失败不回滚已提交业务，不阻断普通请求。撤权等待测试以 Redis 事件应用时间为边界，详见[授权](authorization.md)和[投影](redis-projection.md)。

没有数据库外键时，[班级服务](../../apps/api/src/modules/classes/services/service.ts)通过本模块定义的删除影响 port 通知出勤能力。bootstrap 连接 port 与实例，班级不导入出勤模型或实现，出勤原有名册依赖不形成反向源码依赖环。历史引用清理和实体删除共同回滚。端口签名、调用前提和实例连线见[模块公共能力](module-capabilities.md)及[跨模块指南](../guides/cross-module-change.md)。

管理写入由 `IdentityService.managementScope(context, actor)` 在当前连接重建私有范围，管理读取由 `managementRead` 使用一致快照。`IdentityCapability.mutate` 的回调始终取得相同结构的请求身份，不按端点路径填入额外资源字段。

## 真实消费者

[身份能力](../../apps/api/src/modules/identity/capabilities/IdentityCapability.ts)、[出勤服务](../../apps/api/src/modules/attendance/services/service.ts)和[审计服务](../../apps/api/src/modules/audit/services/service.ts)使用同一事务管理器；出勤和审计的公开业务能力委托各自服务复用当前 context。实例由[bootstrap](../../apps/api/src/bootstrap/application.ts)注入。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)。

`pnpm test:integration` 验证审计失败回滚业务、删除与创建并发、撤权等待、点名并发与最后管理员保护。`pnpm boundaries:check` 检查 public 类型闭包、跨模块导入和循环依赖。

## 维护清单

- 公共类型文件不可导入带 ORM 的实现文件。
- 锁顺序维持事务→安全锁→认证授权→用例；改变锁粒度需独立评估。
- 新跨模块写入增加真实回滚和并发测试，不增加全局事务变量。
