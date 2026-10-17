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
5. 启动API/Web并等待就绪，验证公开域名证书、静态路由刷新、登录Cookie、跨账户隔离及关键写操作。记录版本、迁移版本、节点、时间与验证结果。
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
