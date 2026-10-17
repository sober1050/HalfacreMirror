# 组织管理审计

[文档导航](../README.md) · [能力目录](README.md)

## 职责与边界

[审计能力](../../apps/api/src/modules/audit/capabilities/AuditCapability.ts)委托 [AuditService](../../apps/api/src/modules/audit/services/service.ts) 保存账户、角色、资源和授权操作的成功事件，与业务写入同事务。查询要求审计 API 资源，可通过普通角色委派；不收集教师班级、学生、出勤或随机点名内容。

## 公开接口

| 符号                                    | 参数/返回值                                                                        | 前提                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------- |
| `AuditCapability.record(context,event)` | AuditInput，返回 Promise<void>                                                     | 必须是当前有效写事务；事件落库失败令业务回滚    |
| `GET /api/audit/events`                 | actorId/action/targetId/from/to/sort/page/pageSize；返回 items/total/page/pageSize | 认证后具备审计查询资源；页大小默认 20、最大 100 |

[公开类型](../../apps/api/src/modules/audit/public.ts)明确 actorId、actorName、action、targetType、targetId、traceId 和 changes。actorId/actorName 来自已认证操作者，traceId 来自服务器请求，targetType 为 account/role/resource；changes 由身份用例显式挑选可审计字段，不能直接复制 body 或数据库行。action 使用共享枚举；ID/时间由能力委托的 AuditService 分配，调用者不注入主键或发生时间。时间过滤使用 `[from,to)`。

## 使用示例

[账户与角色服务](../../apps/api/src/modules/identity/services/service.ts)在修改成功后调用 record，再由发起事务统一提交。改密与重置只记录操作发生，不写明文或摘要。审计异常引发的回滚由实际集成测试覆盖，不将文档描述视为独立示例。

## 状态与副作用

[仓储](../../apps/api/src/modules/audit/repositories/repository.ts)只操作[审计表](../../apps/api/src/modules/audit/models/schema.ts)，不导入账户/角色表。操作者名称与变化内容是操作时快照，不随后续改名改变。角色资源授权的 before/after 包含明确资源 ID；资源变更记录允许的定义字段。管理者撤销账户终端记录 `account.sessions_revocation_requested`，表示请求与 outbox 已提交，不能据此判定 Redis 已完成下线；changes 包含 operationId、scope 和可选 sessionId。个人登录、续期、退出和失败尝试不作为组织成功操作审计事件。

## 真实消费者

[审计模块装配](../../apps/api/src/modules/audit/module.ts)向 bootstrap 提供 capability，并委托[审计路由](../../apps/api/src/modules/audit/routes.ts)注册 HTTP；查询和记录统一通过 AuditService。[identity 装配](../../apps/api/src/modules/identity/module.ts)接收注入的审计 capability，身份服务通过它记录操作。三语审计页面使用相同查询契约。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)。

`pnpm test:integration` 覆盖未授权账户拒绝查询、通过角色明确委派审计能力、过滤/分页、无密码泄漏和人为审计存储失败导致业务回滚。浏览器验收另覆盖三语管理页面。

## 维护清单

- 新事件与业务写入同事务，并限制 changes 的内容，禁止保存秘密。
- 新查询条件、动作和目标类型同步 contracts、三语页面、索引和测试。
- 不把教师业务内容加入组织审计，也不提供通用跨账户业务查询入口。
