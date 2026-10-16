# 数据备份与恢复

[文档导航](../README.md) · [部署](deployment.md) · [发布](release.md)

## 备份范围与责任

备份包含整个应用数据库：账户和授权、投影版本与 outbox、教师业务数据、点名快照、审计、迁移登记和发号水位。不得只导出业务表后重新初始化发号元数据。备份也包含敏感数据和密码hash，应以严格文件权限保管，正式部署自行配置独立加密存储、保留周期及访问控制。

Redis 终端、token、轮换回执不在备份范围内，不导出或恢复历史 Redis 数据。数据库恢复必须配合空 Redis 和新安全代际，旧登录全部失效；不得让恢复库继续消费原部署的 Redis 权限投影。

本仓库不提供托管备份服务或自动定时任务。首次上线前必须确定备份位置、保留周期、可接受丢失时间与恢复时长，不能把手动示例当成持续备份已启用。

## 创建备份

以下是生产操作示意，须在已核对的环境中执行；不会由文档检查器运行。先停写，再导出到权限受控的位置：

```bash
umask 077
docker compose --env-file .env.production -f compose.production.yaml stop api
docker compose --env-file .env.production -f compose.production.yaml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > backup.dump
```

`pg_dump`应与服务器主版本一致，Compose内使用PostgreSQL17工具。保留应用镜像digest、迁移版本、备份时间与校验和。验证导出成功后按发布流程启动API；不要误把空文件或命令失败视为备份成功。

## 恢复到新库

恢复始终创建另一个库，不覆盖故障库。下面的库名为示意，实际操作必须选择尚未使用的明确名称：

```bash
docker compose --env-file .env.production -f compose.production.yaml exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" halfacre_restore_review'
docker compose --env-file .env.production -f compose.production.yaml exec -T postgres sh -c 'pg_restore --exit-on-error -U "$POSTGRES_USER" -d halfacre_restore_review' < backup.dump
```

恢复成功后核对所有表行数、归属、关系、快照、审计与发号水位。数据库没有外键；恢复验证必须检查逻辑关系和业务读取。将API的 `DATABASE_URL` 明确指向恢复库，停止全部 API 实例，重新创建本部署专用的无持久化 Redis 服务，确认没有历史卷或备份输入；使用备份对应的应用版本启动并等待投影就绪，验证旧 access 和 refresh 均被拒绝，再通过新登录验证名册、历史、权限及新的雪花ID。原库保持原样，清理由独立运维决定。

## 自动演练

`pnpm test:release`执行[真实演练](../../scripts/test-release.mjs)：以测试数据运行pg_dump/pg_restore、逐表比较行内容、启动恢复库和空 Redis，验证旧双 token 无效、新登录、账户隔离和发号。所有数据库与卷由本次唯一Compose项目创建，finally只清理这些资源。检查通过证明当前制品可完成该演练，不证明正式备份存储、真实数据量与恢复时长已达标。
