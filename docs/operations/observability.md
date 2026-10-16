# 日志、健康与审计

[文档导航](../README.md) · [部署](deployment.md) · [配置](configuration.md)

## 健康状态

| 接口                | 语义                                                             |
| ------------------- | ---------------------------------------------------------------- |
| `/api/health/live`  | 进程存活，不以数据库连接故障代替进程死亡                         |
| `/api/health/ready` | 启动已完成基线检查，持续验证数据库连通、Redis 投影与发号节点占用 |
| `/api/health`       | 就绪检查兼容入口                                                 |
| `/api/metrics`      | 内部指标，公开Caddy入口拒绝访问                                  |

[生产Compose](../../compose.production.yaml)以ready状态控制启动依赖。收到关闭信号、数据库故障或失去发号占用时应停止承接依赖这些资源的写入；不要用重启循环掩盖迁移或重复节点错误。

## 运行日志与指标

API 默认请求日志包含请求 ID、方法、URL、响应状态和耗时；HTTP 响应的 `X-Trace-Id` 与错误体 `traceId` 使用同一请求 ID。业务错误码由响应体 `code` 返回，不会自动作为日志字段输出；运行异常通过[安全诊断](../../apps/api/src/platform/observability/diagnostics.ts)记录错误类型、允许的数据库错误码和堆栈位置。当前没有单独的路由模板日志字段。禁止记录密码、Cookie、Authorization、token摘要、轮换回执密钥、完整数据库或Redis连接串或教师名册请求体。指标只使用低基数类别，不把账户、学生、资源ID或错误文案作为标签。

内部采集器可通过Compose网络访问API指标；[Caddy配置](../../deploy/Caddyfile)不会把它公开到互联网。部署者决定监控后端、告警阈值和日志保留；本仓库没有默认外部监控账号。

## 业务审计

业务审计用于追溯组织管理操作，不能替代运行日志。成功变更与审计记录在同一事务，审计写失败应回滚变更；不记录密码、会话token或完整原始请求。

审计管理页与查询 API 通过普通资源授权开放，可以委派；账户与角色管理能力不自动包含审计权限。界面按中文、英文、日文呈现稳定事件码；审计存储保留机器语义和必要安全参数。教师业务数据仍按账户隔离，审计入口不得扩大管理员对教师数据的访问。

## 故障核对

先检查ready和API日志，再核对部署版本、数据库基线、节点占用与水位。发布演练失败日志保存在 `test-results/release/compose.log`；文件仅包含生成的验收数据且会脱敏本次凭据。实际生产日志和数据库备份应按其敏感级别控制访问。

## 权限同步与终端故障

身份变更响应的 `X-Identity-Revision` 标记提交版本，`X-Identity-Sync` 区分 `applied` 和 `pending`。待发布记录持久保存在 `identity_outbox`，同步失败按序重试，后台以 `identity_projection_failed` 记录脱敏诊断；告警关注安全错误码、重试次数及长时间积压，不记录凭据或完整 payload。积压本身不让 readiness 失败，正常请求继续使用 Redis 当前完整版本。内部指标 `halfacre_identity_outbox_pending`、`halfacre_identity_outbox_oldest_age_ms`、`halfacre_identity_outbox_retry_attempts` 分别表示待发布条数、最早积压毫秒数和待发布记录累计重试次数。

Redis 不可用、关键投影缺失返回 503；与凭据过期的 401、权限不足的 403 分开统计。短暂连接故障且 Redis 数据仍完整时，客户端重连后继续使用原终端。Redis 数据丢失时，现有 API 不在请求内回源；先停止全部 API 实例，核对专用 Redis 为空且无历史持久化输入，再启动 API 初始化新安全代际，旧终端需重新登录。Redis 关键结构损坏也应通过受控重建恢复，不能只反复重试用户请求。不得通过恢复旧 Redis 快照消除登录失败。恢复步骤见[备份恢复](backup-restore.md)。
