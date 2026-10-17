# 单机部署

[文档导航](../README.md) · [配置](configuration.md) · [发布](release.md) · [备份恢复](backup-restore.md) · [可观测性](observability.md)

## 生产拓扑

[生产Compose](../../compose.production.yaml)提供PostgreSQL17、Redis8、API、Caddy四个服务。Caddy提供Web静态文件和 `/api` 同源反向代理，自动处理公开域名TLS；数据库、Redis与API只在Compose内部网络监听，宿主机只公开80/443。`/api/metrics`在代理侧返回404，内部采集器可直接访问API容器。

[Dockerfile](../../Dockerfile)固定Node与Caddy版本，以冻结锁文件构建；API运行镜像只部署生产依赖，以非root用户运行。Web镜像包含构建后的静态目录和[Caddy配置](../../deploy/Caddyfile)。API制品含 `dist/index.js`、`dist/migrate.js`、`dist/seed.js`、`dist/repair-sessions.js` 及 `dist/migrations/`；会话索引维护的明确配置和停写顺序见[发布手册](release.md#会话索引维护)。

API与数据库统一UTC；客户端显示时区不改变原时间点。API使用节点10，迁移和seed分别使用节点1、2；部署多个发号进程必须分配不同节点，禁止复制水位或绕过占用检查。

## 首次安装

按[配置示例](../../deploy/production.env.example)创建未跟踪的 `.env.production`，设置新数据库名、强密码、公开HTTPS origin、域名、首个管理员密码和 `AUTH_ROTATION_RECEIPT_KEY`。新项目名默认 `halfacre-production-v2`，与旧开发项目隔离。当前不提供旧 UUID 库升级。

```bash
docker compose --env-file .env.production -f compose.production.yaml build
docker compose --env-file .env.production -f compose.production.yaml up -d --wait postgres redis
docker compose --env-file .env.production -f compose.production.yaml run --rm --no-deps api node dist/migrate.js
docker compose --env-file .env.production -f compose.production.yaml run --rm --no-deps api node dist/seed.js
docker compose --env-file .env.production -f compose.production.yaml up -d --wait
```

这些命令会写入明确配置的新生产库，应先核对 `.env.production`。启动API不自动迁移或seed；迁移拒绝非空且不属于新基线的schema，不会自动清理旧数据库。

Caddy公开域名需要解析到服务器、80/443可达且可签发证书。`TLS_CONFIG=tls internal`仅供独立本机验收；真实生产保留为空使用正常受信任证书，或自行配置正式证书管理。

## 持久化与停止

PostgreSQL、Caddy证书与配置分别使用项目所属卷。普通停止保留卷：

```bash
docker compose --env-file .env.production -f compose.production.yaml stop
```

Redis 为专用单主，明确设置 `--save "" --appendonly no`，`/data` 使用 tmpfs，不挂载历史数据卷，不从 RDB/AOF 恢复终端，也不做透明旧副本接管。Redis 重启会丢失会话和权限投影。现有 API 进程重连后不会在请求中回源重建，仍返回 503；必须重启全部 API 实例，由启动流程从 PostgreSQL 重建投影，然后全部用户重新登录。API 自身重启保留仍有效的 Redis 终端。不能把 Redis 无持久化改成自动恢复旧快照，否则已撤销的凭据可能复活。

API收到SIGTERM后停止服务并关闭 Redis、数据库与发号占用连接。不要在普通停止、部署或修复过程中执行 `down --volumes`，也不要通过删除发号水位解决节点占用。

## 验收边界

`pnpm test:release`创建自己唯一的Compose项目与卷，使用相同生产制品完成HTTPS、安装、备份恢复和重启后发号，最终只清理本次项目。入口见[发布演练脚本](../../scripts/test-release.mjs)。演练使用 Caddy 内部证书，测试客户端关闭证书信任校验；它验证 HTTPS 代理和响应行为，不验证证书信任链或真实域名。线上证书、公网入口及每次发布证据按[发布手册](release.md)单独核对。
