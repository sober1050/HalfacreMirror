# 事务上下文与跨模块协作

[文档导航](../README.md) · [能力目录](README.md)

## 职责与边界

[OperationContext](../../apps/api/src/platform/database/context.ts)是无 ORM 依赖的不透明令牌，[Transactions](../../apps/api/src/platform/database/transactions.ts)用私有 WeakMap 绑定当前连接。跨模块公开能力只接收令牌和业务 DTO，不能取得 SQL 构造器或提交事务。

## 公开接口

| 符号                   | 参数                               | 返回值及前提                                  |
| ---------------------- | ---------------------------------- | --------------------------------------------- |
| `Transactions(db)`     | 应用拥有的 Drizzle 实例            | 事务管理器，构造不建立事务                    |
| `run(action)`          | `(OperationContext) => Promise<T>` | 正常提交、异常回滚；最终销毁令牌              |
| `connection(context?)` | 内部仓储适配，省略为普通读连接     | 传入过期/伪造上下文抛错，不能自动回退全局连接 |
| `OperationContext`     | 纯类型品牌                         | 不包含方法、ORM、连接和业务数据               |

## 使用示例

[出勤服务](../../apps/api/src/modules/attendance/services/service.ts)在发起请求持有的 context 上调用[班级能力](../../apps/api/src/modules/classes/capabilities/ClassesCapability.ts)，完整名册与新出勤快照处于同一个持锁事务。该流程由真实集成测试验证，文档没有额外独立示例代码。

## 状态与副作用

IdentityCapability 在 `run` 中先取得安全锁再认证授权，之后执行用例；它不允许拿事务外的旧认证快照替代锁内检查。公开能力不能自行开事务、提交或用普通池连接逃离上下文。

没有数据库外键时，[班级服务](../../apps/api/src/modules/classes/services/service.ts)通过本模块定义的删除影响 port 通知出勤能力。bootstrap 连接 port 与实例，班级不导入出勤模型或实现，出勤原有名册依赖不形成反向源码依赖环。历史引用清理和实体删除共同回滚。

## 真实消费者

[身份能力](../../apps/api/src/modules/identity/capabilities/IdentityCapability.ts)、[出勤 capability 适配](../../apps/api/src/modules/attendance/module.ts)、[审计能力](../../apps/api/src/modules/audit/capabilities/AuditCapability.ts)使用同一管理器；实例由[bootstrap](../../apps/api/src/bootstrap/application.ts)注入。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)。

`pnpm test:integration` 验证审计失败回滚业务、删除与创建并发、撤权等待、点名并发与最后管理员保护。`pnpm boundaries:check` 检查 public 类型闭包、跨模块导入和循环依赖。

## 维护清单

- 公共类型文件不可导入带 ORM 的实现文件。
- 锁顺序维持事务→安全锁→认证授权→用例；改变锁粒度需独立评估。
- 新跨模块写入增加真实回滚和并发测试，不增加全局事务变量。
