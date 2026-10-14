# 发布与回退

[文档导航](../README.md) · [部署](deployment.md) · [备份恢复](backup-restore.md) · [测试](../development/testing.md)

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

1. 固定待发布Git版本，记录API/Web镜像digest及PostgreSQL/Caddy/Node版本。使用同一次构建产生前后端，避免ID或错误协议不匹配。
2. 核对独立生产配置、域名、HTTPS、数据库、发号节点和持久卷。首次安装只针对空库；旧UUID库误用应直接停止。
3. 已存在新基线数据时进入维护窗口，停止API写入，按[备份手册](backup-restore.md)创建并实际恢复验证备份。
4. 保持数据库运行，以新制品执行 `node dist/migrate.js`；首次安装才需要明确管理员凭据并执行 `node dist/seed.js`。迁移失败不启动新API，不修改历史SQL或checksum。
5. 启动API/Web并等待就绪，验证公开域名证书、静态路由刷新、登录Cookie、跨账户隔离及关键写操作。记录版本、迁移版本、节点、时间与验证结果。
6. 观察请求错误、就绪状态、发号故障和审计，确认正常后结束维护窗口。

具体Compose命令见[部署手册](deployment.md)。API启动不自动执行迁移，Caddy依赖API就绪后启动。切换或恢复期间以服务停止控制写入，迁移锁不等于HTTP写入锁。

## 失败恢复

发布失败时先停止API，保留失败日志、原数据卷和备份。仅在schema与应用明确兼容时直接恢复上一制品；涉及结构或数据变化时，将已验证备份恢复到另一新库，再以对应版本启动并验证。不可将bigint强转UUID作为回退，也不可通过清空库“修复”。

不要覆盖原故障库，便于核对差异与恢复新增数据。恢复后检查节点水位和占用、会话、账户归属、历史快照及审计；实际恢复时长、备份时间点后的数据损失由发布负责人记录。
