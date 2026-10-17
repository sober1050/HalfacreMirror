# 发布与回退

[文档导航](../README.md) · [部署](deployment.md) · [备份恢复](backup-restore.md) · [测试](../standards/testing.md)

## 发布前证据

执行并保存本次版本结果：

```bash
pnpm check:fast
pnpm test:integration
pnpm test:browser:isolated
pnpm test:release
```

[CI工作流](../../.github/workflows/quality.yml)分别执行快速、数据库、浏览器、生产恢复作业。浏览器失败上传截图和trace；发布作业上传 `test-results/release/` 的结果或脱敏日志。不可用的Docker、数据库、浏览器或网络必须报告为阻塞，不能替换成跳过成功。

[发布演练](../../scripts/test-release.mjs)使用唯一Compose项目、新卷及两个 `_test` 库验证空库安装、重复迁移、生产HTTPS代理、Cookie、安全访问、无数据库外键、所有表数据备份恢复及恢复后发号。它不会操作原开发库或旧卷，也不包含旧UUID、URL或localStorage兼容。

## 发布步骤

1. 固定待发布Git版本，记录API/Web镜像digest及PostgreSQL/Redis/Caddy/Node版本。使用同一次构建产生前后端，避免ID或错误协议不匹配。
2. 核对独立生产配置、域名、HTTPS、数据库、Redis命名空间、回执密钥、发号节点和持久卷。首次安装只针对空库；旧UUID库误用应直接停止。
3. 已存在新基线数据时进入维护窗口，停止API写入，按[备份手册](backup-restore.md)创建并实际恢复验证备份。
4. 保持数据库运行，以新制品执行 `node dist/migrate.js`；首次安装才需要明确管理员凭据并执行 `node dist/seed.js`。迁移失败不启动新API，不修改历史SQL或checksum。
5. 从存在无期限设备索引的版本升级时，先按下节执行会话索引检查/修复；首次空 Redis 安装跳过这项，身份投影由 API 首次启动初始化。启动API/Web并等待就绪，验证公开域名证书、静态路由刷新、登录Cookie、跨账户隔离及关键写操作。记录版本、迁移版本、节点、时间与验证结果。
6. 观察请求错误、就绪状态、发号故障和审计，确认正常后结束维护窗口。

具体Compose命令见[部署手册](deployment.md)。API启动不自动执行迁移，Caddy依赖API就绪后启动。切换或恢复期间以服务停止控制写入，迁移锁不等于HTTP写入锁。

升级包含 `0006_resource_blank_bindings.sql` 的版本时，先停止全部 API 实例，再迁移数据库，最后启动新版 API。该迁移只把资源中已有的空字符串 path/url 置为 NULL，保留资源 ID、角色关联和表结构；新版输入契约负责将后续空白绑定归一化，响应解析也将已有 Redis 投影中的空白绑定转换为 null。该升级不要求清空健康 Redis；权限派生和增量同步语义保持，不能把数据库清理当作授权变更。此版本的时间输入最多接受三位小数秒，接入方应在发布前核对[时间契约](../contracts/time-and-timezones.md)，超过精度的请求会返回 400，界面仍按秒显示。

## 失败恢复

发布失败时先停止API，保留失败日志、原数据卷和备份。仅在schema与应用明确兼容时直接恢复上一制品；涉及结构或数据变化时，将已验证备份恢复到另一新库，再以对应版本启动并验证。不可将bigint强转UUID作为回退，也不可通过清空库“修复”。

不要覆盖原故障库，便于核对差异与恢复新增数据。恢复后使用空 Redis 重建权限并验证旧终端不能恢复，再检查节点水位和占用、账户归属、历史快照及审计；实际恢复时长、备份时间点后的数据损失由发布负责人记录。

## Redis 会话迁移

顺序迁移 `0005_redis_sessions.sql` 增加账户凭据版本、权限投影状态和 outbox，删除原 PostgreSQL 会话表。升级前停 API 并备份数据库；旧 `hm_session` 不作兼容，全部用户重新登录。发布前配置 Redis 和回执密钥；迁移及 seed 仅需数据库配置，不连接 Redis。API 启动初始化投影后才能接收认证请求。

空库初始化包含终端管理的默认按钮和 API 资源。已有资源树及角色关联不会被迁移或重复 seed 自动补齐；内建管理员及个人登录设备入口可以直接使用。若需向普通维护者委派他人的终端管理，管理员在资源管理中绑定 `accounts.sessions`、`accounts.revoke-sessions` 及注册目录中的对应直属 API，再显式保存角色授权，保留原有“新增资源不自动分配”的规则。

角色和资源保存与 outbox 同事务提交；Redis 增量最终一致，数据库保存不代表撤权已生效。同步失败保留已提交数据并重试，不回滚已经提交的业务，也不阻断其他请求。发布观察须包含积压及 applied revision，不能仅凭保存接口 200 宣称全体会话已应用新权限。

## 会话索引维护

[维护入口](../../apps/api/scripts/repair-sessions.ts)与[私有回收能力](../../apps/api/src/modules/identity/sessions/maintenance.ts)修复旧版本遗漏清理或没有 TTL 的 `account-sessions` 索引；不需要 SQL 迁移，也不改变会话 key/记录协议。健康的当前终端保留，目标不要求全员重新登录。它不修复缺失的权限投影，也不恢复已撤销或不存在的会话。

1. 停止全部旧 API 写入，固定包含新生命周期规则及维护 CLI 的 API 镜像；保持现有专用 Redis 和有效投影运行。
2. 使用明确的生产 `REDIS_URL/REDIS_KEY_PREFIX`，运行无 `--apply` 的命令检查脱敏计数。源码环境使用 `pnpm sessions:repair`，镜像使用 `node dist/repair-sessions.js`。命令不自动加载邻近 `.env`；Compose 注入环境或 Node 显式 `--env-file` 均可。
3. 核对命名空间后加 `--apply`。Compose 调用形式为 `docker compose --env-file .env.production -f compose.production.yaml run --rm --no-deps api node dist/repair-sessions.js --apply`；使用与实际部署相同的项目与镜像配置。不要临时切换前缀或重建 Redis 来掩盖异常。
4. 再次干跑确认没有待修复项，启动新版 API 并验证 readiness、已有有效会话、登录/退出与设备列表。空 Redis 必须先由 API 初始化，维护命令不会代替初始化。

命令以 SCAN 分批定位严格匹配的本应用账户索引；当前 epoch 在原子操作内重读真实会话、归属、期限及代数，移除失效成员、纠正分数并补索引到期时间；确认属于旧 epoch 的索引可删除。未知 key、错误类型、坏记录等只报告异常类别并跳过，不猜测归属，不清其他前缀，不使用 KEYS/FLUSH。只修复已有索引，不扫描会话重建缺失成员。大型单账户索引的原子复核与设备列表一样遍历该账户的全部成员，维护应安排停写窗口；不承诺无界索引下的在线延迟。

输出仅包含 `apply/indexes/removed/corrected/expiryChanged/oldEpochs/skipped/anomalies`；不打印账户、token、摘要或连接串。退出码 2 表示部分异常已跳过，需要排查后重跑；epoch 中途变化或连接失败退出 1，可能已有前面批次完成，恢复环境后可幂等重跑。干跑不会写 Redis；原子复核使正常并发续期不会被旧扫描结果删除，但部署仍须停旧写入，避免旧版本再次产生无 TTL 索引。

回退旧代码不会恢复已经删除的失效索引，会重新引入漏清理；只在兼容性明确时回退，禁止恢复旧 Redis 认证快照或已撤销 token。生产维护是明确的部署步骤，不由应用启动自动运行。[发布演练](../../scripts/test-release.mjs)在自有环境用生产镜像验证命令干跑、应用、重跑及有效会话保留。
