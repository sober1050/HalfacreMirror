# 雪花发号与节点占用

[文档导航](../README.md) · [能力目录](README.md) · [ID 契约](../contracts/identifiers.md)

## 职责与边界

[统一发号器](../../apps/api/src/platform/identifiers/index.ts)生成正数 63 位雪花，固定 epoch `2026-01-01T00:00:00Z`、41 位毫秒、10 位节点、12 位序列。算法内部 bigint，模块和 JSON 输出十进制字符串；事务失败不回收 ID。

## 公开接口

| 符号                                                        | 参数与默认值                                        | 返回值/失败                                          |
| ----------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------- |
| `IdGenerator.next()`                                        | 无参数                                              | Promise<string>，无法安全发号时拒绝                  |
| `DatabaseIdGenerator.open(url,nodeId,clock?)`               | 节点 1–1023，默认 systemClock                       | 取得专用连接节点占用；重复活跃节点拒绝               |
| `check()` / `ready`                                         | 无参数                                              | 连接探测/本地占用状态，用于就绪检查                  |
| `close()`                                                   | 无参数                                              | 停止发号并关闭占用连接                               |
| `Snowflake(nodeId,reserve,healthy,clock?)`                  | 测试可注入时钟与水位提交函数                        | 并发请求串行发号；reserve 成功后才使用范围           |
| `waitPastReservation(reservedThrough,clock?,monotonicNow?)` | 已提交槽位水位；默认 systemClock 与 performance.now | 等墙钟越过旧预留范围；越界、倒退或等待预算耗尽时拒绝 |
| `snowflake(timestamp,nodeId,sequence)`                      | 合法时间、0–1023 节点、0–4095 序列                  | 纯布局转换，零和越界拒绝                             |

节点分配固定约定为 0 元数据、1 迁移、2 seed、10 默认 API；3–9 预留，额外 API 使用 11 起不同节点。运行 API 配置只允许 10–1023。

## 使用示例

[账户创建](../../apps/api/src/modules/identity/services/service.ts)从注入的 runtime.ids 分配账户 ID，[批量导入](../../apps/api/src/modules/classes/repositories/repository.ts)为每条学生分配独立 ID。调用方不用管理节点连接。这里链接实际消费者，不提供未验证的替代算法。

## 状态与副作用

节点专用连接持有 session advisory lock `(184372,nodeId)`，普通事务锁不能替代进程占用。普通发号预留未来 1000ms 范围并先提交水位；重启必须等墙钟严格越过旧预留水位。`waitPastReservation` 每次唤醒重新读取墙钟并按剩余差值等待，定时器提前唤醒不能被误判为时钟回拨。初始差距超过 2000ms、等待期间观察到墙钟倒退，或仍未越过水位且耗尽 2000ms 单调时间预算，均拒绝启动并返回 `ID_RESTART_CLOCK_ROLLBACK`；不会提前启用预留范围或放宽回拨条件。运行时回拨不超过 5ms 时异步等待，超过 5ms 拒绝；序列耗尽异步等下一毫秒，不忙循环。

首次 bootstrap 在全局迁移锁内用节点 0 生成节点自身行与首条迁移登记两枚 ID，同时原子提交覆盖两枚 ID 的水位。提交前没有 ID 对外发布，回滚不留下可重用的外部 ID。以后登记节点时锁定节点 0 行，在同事务分配元数据 ID、推进水位、写节点行。普通业务发号没有此引导例外。

连接失效或水位提交失败立即禁止继续发号。水位写入失败时，发号器先标记失效，再原样抛出该次数据库错误；例如未匹配专用错误映射的连接故障，在 HTTP 写入中返回 `500 INTERNAL_ERROR`。后续发号因失效抛出的 `ID_NODE_UNAVAILABLE`，以及其他 `ID_*` 发号错误，映射为 `503 SERVICE_UNAVAILABLE`；就绪探测失败也返回 503。不能假设所有发号失败都只返回 503，具体映射见[HTTP 错误能力](errors.md#状态与副作用)。

新持有人跳过所有旧预留范围，未使用 ID 不补发。应用、迁移和 seed 各自释放占用连接。

## 真实消费者

[应用装配](../../apps/api/src/bootstrap/application.ts)、[迁移器](../../apps/api/src/platform/database/migrate.ts)、[seed 装配](../../apps/api/src/bootstrap/seed.ts)分别拥有运行节点；业务通过 Runtime 注入使用。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)。

`pnpm --filter @halfacre/api test:unit` 验证精度、范围、并发、回拨、序列耗尽与失败，以及重启等待早醒、无进展预算和墙钟倒退；`pnpm test:integration` 验证真实节点冲突、重启、不重用水位、连接丢失和引导事务回滚。真实测试使用专用数据库，不能复用运行库。

## 维护清单

- epoch 和位布局发布后不更改；不从普通业务模块创建生成器。
- 新进程显式分配唯一节点并测试关闭、失败和恢复。
- 备份发号状态；恢复后停止旧进程，使用恢复演练确认节点水位安全。
