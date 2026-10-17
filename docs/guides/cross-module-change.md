# 修改跨模块能力与删除流程

[场景指南](README.md) · [后端架构](../architecture/backend.md) · [模块公共能力](../backend/module-capabilities.md)

## 先确认变化属于哪个模块

适用于一个用例需要其他模块的数据或写入，以及删除源资源会影响历史记录的场景。先找表所有者、现有 public 类型和真实消费者；能复用已有能力就扩展其业务语义，不为调用方便共享 repository、模型或 SQL 连接。

当前出勤需要班级完整名册，班级删除需要点名清理历史来源。两者通过公开类型、删除影响端口和 bootstrap 注入协作，数据库没有任何外键或自动级联。

## 1. 确定公开接口与调用前提

公共签名只放业务 DTO 和必要的不透明 OperationContext。写入必须传当前 context；普通独立读取只有在接口明确允许时才传 `undefined`。身份、权限和 owner 从调用方已经通过的 `IdentityCapability` 取得，能力不会自动替调用方选择 HTTP 权限。

现有 [ClassesCapability](../../apps/api/src/modules/classes/public.ts)暴露完整班级与名册。HTTP 路由先进入本模块 service，再由服务调用目标公开能力；目标能力在模块内委托其 service，不直接访问仓储。出勤和随机点名分别按自己的注册端点资源授权，再读取当前账户的资源；不额外要求班级页面授权，也不允许管理员跨 owner。

删除影响由源模块声明 `ClassDeletionEffects`，目标模块提供 `AttendanceCapability`。先定义需要保留和清理的内容：当前实体删除，历史 classId/studentId 可置空，班名、姓名、学号和点名结果快照保留，开始请求的历史 classId 保留以支持重试。

## 2. 把协作放进同一用例事务

写入口遵守[认证与授权](../backend/authorization.md)：建立事务 → 安全锁 → Redis 当前身份与接口权限 → 业务动作 → 提交。身份管理范围另在同一数据库事务中重建；数据库已提交但尚未发布的权限变更不阻断请求。service 从 `runtime.transactions.connection(context)` 取得连接，并将同一 context 传给其他模块。不能拿事务外的用户快照跳过重验，也不能在下游重新开事务、切连接或自行提交。

**开始出勤的真实顺序**见[AttendanceService.start](../../apps/api/src/modules/attendance/services/service.ts)：

1. 查询当前 owner 的 requestId 映射；命中时检查 classId 一致，直接返回原记录。
2. 在当前 context 读取所属班级的完整名册，并查找当前活动记录。
3. 没有活动记录时拒绝空班级，使用注入的发号器和 Clock 保存班名/学生快照。
4. 保存本次 requestId 到记录的映射，统一提交；相同请求重试不能生成新的开始记录。

这条路径没有额外分页，也不从当前实时学生行替换已保存的历史姓名。

## 3. 显式处理删除影响

**学生删除的真实顺序**见[ClassesService.deleteStudent](../../apps/api/src/modules/classes/services/service.ts)：先通过 owner、classId 和 studentId 查明资源 → 调用 `effects.studentDeleted(context, ownerId, studentId)` → 删除当前学生。

班级删除同理，先确认所属班级，通知 classDeleted 清理历史来源，再显式删除本班学生和班级。目标模块只修改自己拥有的表；所有动作共享事务，任一失败整体回滚。当前全局安全锁还串行化父删除与子创建，避免无外键时的检查/写入竞态。

不能用数据库外键、CASCADE、SET NULL 或触发器替代这些步骤；也不能把清理安排为事务外补偿。角色被使用时采用拒绝删除规则，当前无账户删除或出勤记录删除 API，不能按班级场景推导出不存在的删除行为。

## 4. 在 bootstrap 连接实现

[application.ts](../../apps/api/src/bootstrap/application.ts)先创建 audit、identity 和 classes；classes 接收两个转发函数作为删除影响端口。随后用 classes.capability 创建 attendance，再把其 capability 绑定到转发目标；最后创建 random 并注册路由。

这使 classes 不必导入 attendance 实现，attendance 仍可依赖 classes 的 public 类型。调用发生在所有实例装配完成之后；运行时可双向协作，源码依赖方向保持可检查。添加新依赖时只在 bootstrap 构造和注入，不在模块内部自行创建另一个业务模块实例。

组织管理变更另通过[AuditCapability](../backend/audit.md)在当前 context 保存事件。actor/traceId 来自可信请求上下文，changes 显式选字段，不能传原始 body、密码或完整数据库行。审计失败必须让管理变更回滚。

## 5. 验收接口、数据与失败路径

| 场景                                              | 现有证据与验证                                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 只授予出勤或随机菜单也能使用自己的名册            | [integration.test.ts](../../apps/api/test/integration.test.ts)的工具独立权限与账户隔离用例 |
| 删除学生/班级后历史仍可读，requestId 仍定位原记录 | 同文件的出勤快照与开始幂等用例                                                             |
| 父删除与子创建同时发生                            | 同文件的 class deletion / student creation 并发用例                                        |
| 等锁期间撤权                                      | 同文件的 waiting writer 用例，Redis 已应用撤权后，锁内重验必须拒绝旧权限请求               |
| 审计存储失败                                      | 同文件的管理变更审计用例，业务与事件共同回滚                                               |
| 名册不被默认页大小截断                            | [list-pagination.test.ts](../../apps/api/test/list-pagination.test.ts)的完整数组兼容用例   |

运行 `pnpm boundaries:check`、`pnpm typecheck` 和 `pnpm test:integration`。新的跨模块行为还需有对应真实失败回滚与并发用例，不能只断言函数被调用。测试库由隔离入口创建，清理边界见[测试规范](../standards/testing.md)。

同步生产者、全部消费者、public 类型、装配、模型/新迁移、业务模块和公共能力说明；场景步骤只解释已确定的接入方式。最后运行 `pnpm docs:check`，分别记录实际执行、跳过和未执行的验收。
