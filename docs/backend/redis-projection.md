# Redis 连接与身份增量投影

[文档导航](../README.md) · [后端目录](README.md) · [权限与事务](authorization.md)

## 职责与边界

[Redis 平台连接](../../apps/api/src/platform/redis/index.ts)只管理官方客户端及安全诊断，不认识账户或角色。身份模块拥有[投影发布器](../../apps/api/src/modules/identity/projection/index.ts)、[事务 outbox](../../apps/api/src/modules/identity/projection/outbox.ts)、[增量类型与端点映射](../../apps/api/src/modules/identity/projection/payload.ts)和[原子应用脚本](../../apps/api/src/modules/identity/projection/scripts.ts)。其他业务模块只消费身份公开能力，不读 Redis key。

PostgreSQL 是账户、角色、资源及授权关联的持久来源；Redis 保存其共享投影及终端会话。一个角色的授权变更只替换该角色的投影，不遍历账户或会话。数据库提交与 Redis 应用之间允许延迟，期间继续依据 Redis 当前完整关系鉴权；没有更新屏障或全用户重建。

## 公开接口

装配使用 identity 模块返回的 `initialize()/start()/close()/checkReady()/getBacklog()`；`checkReady()` 检查元数据与关键 HASH 标记，失败抛错，其他方法委托下表对应投影操作。原始投影、会话实例和 keys 留在身份模块内部。下表是内部实现与平台连接接口，不属于跨模块业务 API。

| 符号                                               | 参数和返回值                                                    | 前置条件与行为                                                           |
| -------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `createRedis(url, reportError?)`                   | URL 必填；可选安全诊断回调；返回 `Promise<RedisConnection>`     | 连接失败不缓存认证命令；启动有限重试，运行断线退避重连；不返回未连接实例 |
| `closeRedis(client)`                               | 已创建连接；返回 `Promise<void>`                                | 就绪时等待队列关闭，断线重连中直接销毁连接；允许重复关闭                 |
| `IdentityProjection(runtime, redis, reportError?)` | Runtime、Redis 必填；可选安全诊断回调                           | 由 identity 内部创建；bootstrap 通过模块生命周期操作委托管理             |
| `initialize()`                                     | `Promise<void>`                                                 | 首次构建完整投影并创建 epoch；API 重启复用有效 epoch，随后补发待同步增量 |
| `enqueue(context, change)`                         | 当前事务上下文与 `ProjectionChange`；返回十进制 revision 字符串 | 事务内固化增量和提交版本，不能在业务提交后另开事务补记                   |
| `enqueueProjection(runtime, context, change)`      | 同上，仅需 Runtime 的 transactions、ids、clock                  | seed 等没有 Redis 实例的维护入口使用；不连接 Redis                       |
| `enqueuedRevision(context)`                        | 当前上下文；返回 revision 或 undefined                          | 提交后判定本次请求是否有身份变更；不查询数据库或 Redis                   |
| `publishPending()`                                 | `Promise<string>`                                               | 按版本发布最多 100 条记录，返回本轮 Redis revision；同实例并发调用合并   |
| `getStatus()`                                      | `{ epoch, revision, initialized }`                              | 只读 Redis 元数据；认证还需核对关键结构，不能只凭 PING 判断可用          |
| `getBacklog()`                                     | `{ pending, oldestAgeMs, retryAttempts }`                       | 查询 PostgreSQL，用于运维监控；普通认证、`/me`、续期不得调用             |
| `start()` / `close()`                              | 无参数；close 返回 Promise                                      | 250ms 后台补发，失败退避至最多 10 秒；关闭停止定时器并等待正在发布的批次 |
| `keys`                                             | meta、accounts、roles、resources、endpoints、logoutGenerations  | 全部使用配置专属前缀；仅身份模块内部读取                                 |

`ProjectionChange` 可包含 `accountIds`、`roleIds`、`resourceIds`、`previousResources`、`revocations`。API 更新、移动和删除必须提供变更前的资源定义，用于同时更新旧端点映射。`revocations` 项包含账户 ID 和可选终端 ID；省略终端 ID 表示该账户全部注销。接口映射只保存有效直属菜单／按钮 ID，历史直接 API ID 不产生权限。

## 使用示例

[身份服务](../../apps/api/src/modules/identity/services/service.ts)在持有安全锁的业务事务内完成账户、角色或资源写入，再调用 `enqueue`；返回 revision 后由外层在提交成功后尝试发布。若发布未完成，保存仍已成功，HTTP 同步状态由调用方表达，不将其伪装成业务回滚。

[身份 seed](../../apps/api/src/modules/identity/repositories/seed.ts)与 `enqueueProjection` 只接收 Runtime 的 transactions、ids、clock，不要求 HTTP、Redis 或会话配置；只为本次真正新建的账户、角色和资源固化增量。重复 seed 不补回删除的授权，也不无故推进投影版本。以上为真实源码调用说明，没有独立执行文档代码片段。

## 状态与副作用

### 持久版本与发布

[身份模型](../../apps/api/src/modules/identity/models/schema.ts)保存 `identity_projection_state` 和 `identity_outbox`。版本由安全锁内事务递增，回滚同时撤销业务、审计、版本和增量。payload 保存该次事务完成时的对象内容，发布旧记录不会重新查询数据库最新对象来混合新旧状态。

发布器取得独立 PostgreSQL 发布锁 `(184371, 3)`，按 revision 升序应用。Lua 同时检查 epoch、前置版本和全部 key 类型；重复事件跳过，未来版本缺口拒绝，错误类型在首次写入前拒绝。JSON 字段预先在 TypeScript 编码，脚本保留原文，避免 Lua 空数组重新编码为对象。

Redis 已应用而数据库确认丢失时，下一轮依据 Redis revision 补记发布时间，不重复执行注销命令。失败增加 attempts 并保存固定安全错误码；该事件之后的发布等待重试，普通请求继续使用既有投影。更新角色或资源不会清空投影。

账户投影不拥有 `logoutGenerations`；新账户通过 `HSETNX` 初始化为零，后续资料同步不得覆盖。单终端命令复用[会话生命周期片段](../../apps/api/src/modules/identity/sessions/lifecycle.ts)，先验证实际账户、凭据索引和设备索引，再删除会话与可定位的当前凭据、移除设备成员并重算索引期限；全部注销推进独立注销代数并清空设备索引。凭据版本改变、账户停用或删除投影时同样清空失效设备索引；普通资料/角色变化保留有效终端。所有待维护 key 在首次写入前验证，错误不允许留下部分清理或提前发布的新版本。所有命令与对应 revision 一次原子应用，重复投递不能再次注销后来创建的会话。

### 初始化与恢复

初始化先取得发布锁，再取得安全锁；常规业务不能持有安全锁等待发布。首次构建从一致数据库状态生成完整共享关系和新 epoch；旧 epoch 的终端不恢复。已有有效投影在 API 重启时复用，数据库版本落后于 Redis 时拒绝启动，避免把恢复的旧库当成正常增量继续运行。

各投影 HASH 保留 `_initialized=1` 标记，以区分合法空集合和关键结构缺失；身份消费者聚合时过滤该标记。元数据同时保存协议版本。终端使用 epoch 命名空间，普通权限更新只推进 revision，不改变 epoch。

部署使用专用、无持久化的单主 Redis；Redis 进程重启、状态丢失或数据库灾备恢复必须重建并重新登录。运行中的 API 不自动重建缺失投影，认证和 readiness 保持 503；应按恢复流程准备空的专用 Redis，再重启 API 执行初始化。若元数据仍有效但其他关键 HASH 缺失，启动也会拒绝，不能仅靠重启 API 修复不完整投影。配置与恢复边界见[运行配置](../operations/configuration.md)和[备份恢复](../operations/backup-restore.md)。不能通过恢复旧 Redis 认证快照延续终端。

## 真实消费者

| 调用方   | 实际源码                                                           | 责任分工                                                              |
| -------- | ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| API 装配 | [bootstrap](../../apps/api/src/bootstrap/application.ts)           | 拥有连接，通过 identity 生命周期接口初始化、发布、健康检查和关闭      |
| 身份管理 | [service](../../apps/api/src/modules/identity/services/service.ts) | 当前数据库管理范围、业务和审计；同事务记录增量                        |
| 初始化   | [seed](../../apps/api/src/bootstrap/seed.ts)                       | 只连接数据库；身份 seed 固化新增定义，不要求 Redis 在线               |
| 配置入口 | [config](../../apps/api/src/platform/config/index.ts)              | Redis URL、隔离前缀及有效期校验；`readDatabaseUrl` 独立供维护脚本使用 |

## 验证方式

[投影集成测试](../../apps/api/test/identity-projection.test.ts)通过真实 PostgreSQL 和 Redis 覆盖事务回滚、不扇出到用户、共享端点改绑、乱序与重复发布、确认丢失、key 类型错误、内存不足、初始化代际及大整数版本。内存不足注入仅在 `TEST_REDIS_OWNED=1` 的作业自有 Redis 执行并恢复配置，外部 Redis 环境明确跳过该用例。运行 `pnpm test:integration` 创建并销毁自有测试环境；底层测试缺少环境会明确跳过，不能当作真实验收。

[配置与连接测试](../../apps/api/test/config-redis.test.ts)验证维护命令独立配置、期限顺序和范围、密钥／前缀校验、连接启动失败及安全诊断。它不替代真实 Redis 故障、终端和浏览器并发验收。

## 维护清单

- 每一种身份写入都在原事务中 enqueue；新增影响字段时同步 payload、初始化和原子应用路径。
- 改 API 绑定时记录旧定义，保留同端点其他资源分支。
- 不把账户增量与 Redis 注销代数合并；不从普通请求回源数据库填补坏投影。
- 保持初始化锁顺序及消费者关闭顺序；重复发布与恢复不能复活已撤销终端。
- 新表遵守雪花主键和无外键，变更同步顺序迁移、测试、配置及运维文档。
