# 本地启动与首次开发

[文档导航](../README.md) · [命令目录](../operations/commands.md) · [测试与验收](../standards/testing.md)

本文命令是操作步骤，不属于文档测试自动执行的示例；运行前先核对目标环境。

## 准备环境

需要Node.js 24、pnpm 12.5.1和Docker。具体版本见[根清单](../../package.json)，使用冻结锁文件安装：

```bash
pnpm install --frozen-lockfile
```

当前使用独立 RBAC 数据库基线，不升级旧菜单数据库或旧 UUID 库。已有 `.env`、数据库和卷全部保留，另建未跟踪的 `.env.modernized`：

```bash
cp .env.example .env.modernized
```

在新文件中核对 `DATABASE_URL` 指向 `127.0.0.1:55437/halfacre_modernized`，`POSTGRES_PORT=55437`，设置12–128位的 `ADMIN_PASSWORD`，将 `openssl rand -base64 32` 生成的值填入 `AUTH_ROTATION_RECEIPT_KEY`，核对 `REDIS_URL=redis://127.0.0.1:56379`。不要复制原开发库URL。密码含URL保留字符时须在连接串中编码；不得把实际秘密写入提交或日志。

显式加载新环境后运行以下命令。已导出的配置优先于原 `.env`；不要开启shell命令回显。

```bash
set -a
. ./.env.modernized
set +a
docker compose --env-file .env.modernized up -d --wait postgres redis
pnpm db:migrate
pnpm db:seed
pnpm dev
```

## 服务和数据归属

浏览器打开 `http://localhost:5173`，Web代理到API3001。[开发Compose](../../compose.yaml)使用独立项目 `halfacre-modernized-development`、库 `halfacre_modernized` 和卷 `modernized_postgres_data`，不复用旧项目卷。PostgreSQL及API运行采用UTC，界面按浏览器时区显示时间。

迁移入口只接受空schema或已登记的新基线，不会清空不匹配的库。遇到旧库拒绝时检查URL并新建环境，不修改历史数据库。seed初始化内建角色和首个管理员，重复执行不重置密码。

| 情况           | 处理                                               |
| -------------- | -------------------------------------------------- |
| 全新环境       | 先迁移、seed，再启动服务                           |
| 新增顺序迁移   | 停止相关写入并执行迁移；不要修改已应用文件         |
| 管理员登录失败 | 核对正在运行的环境和当前密码；不要靠seed重置       |
| 发号节点占用   | 查找自己启动的同节点进程并正常停止；不删除水位记录 |
| 端口占用       | 使用独立端口或停止自己启动的服务，不终止无关进程   |
| 切换端口       | 同步 `APP_ORIGIN`、Vite代理与浏览器地址            |

配置详情见[运行时](../backend/runtime.md)和[配置手册](../operations/configuration.md)。教师业务数据始终按账户隔离，系统管理员也不例外。

## 停止与验证

`Ctrl+C`停止同批前后端进程。停止数据库并保留数据：

```bash
docker compose --env-file .env.modernized stop postgres redis
```

Redis 不挂载持久卷且禁用 RDB/AOF；Redis 停止再启动后，需要重新启动 API 才会重建权限投影，所有旧终端重新登录。仅重启 API 而 Redis 仍有效时保留登录。再次开发时先启动同一数据库及 Redis，再运行 `pnpm dev`；普通停止不删除数据卷。原开发数据库不属于当前开发环境，不能顺手清理。

快速验证使用 `pnpm check`；真实数据库、浏览器及生产恢复分别使用 `pnpm test:integration`、`pnpm test:browser:isolated`、`pnpm test:release`。隔离入口自行创建测试库，不使用当前开发连接。完整要求见[测试指南](../standards/testing.md)。

## 第一个开发任务

先查看 `git status --short`，保留已有改动；阅读[开发规范](../standards/coding.md)、对应[模块](../modules/README.md)或[公共组件](../frontend/README.md)，沿[功能接入](crud-page.md)明确契约、权限、事务、翻译、文档和验证范围。新增表保留主键、唯一约束和索引，禁止数据库外键及级联约束。
