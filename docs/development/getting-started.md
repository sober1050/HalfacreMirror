# 本地启动与首次开发

[文档导航](../README.md) · [命令目录](commands.md) · [测试与验收](testing.md)

## 准备环境

需要 Node.js 24+、pnpm 12.5.1 和可用的 Docker。版本要求见[根清单](../../package.json)。从仓库根目录执行：

```bash
pnpm install
```

首次创建 `.env` 时复制[配置示例](../../.env.example)；已有文件时保留现值：

```bash
cp .env.example .env
```

在 `.env` 设置 `ADMIN_PASSWORD`（12–128 位）。`ADMIN_USERNAME` 默认 `admin`；种子脚本不会重置已有管理员密码。不要在文档、截图、提交或命令输出中暴露实际密码。

## 初始化并启动

```bash
docker compose up -d --wait postgres
pnpm db:migrate
pnpm db:seed
pnpm dev
```

浏览器打开 `http://localhost:5173`。Web 5173 代理到 API 3001；数据库通过 `127.0.0.1:55436` 暴露。数据库数据保存在 Compose 命名卷中。

| 情况               | 处理方式                                                                          |
| ------------------ | --------------------------------------------------------------------------------- |
| 新环境             | 先迁移，再 seed，最后启动                                                         |
| 拉取了新增迁移     | 执行 `pnpm db:migrate`；已执行 SQL 不应被修改                                     |
| 初始管理员登录失败 | 确认实际账户密码；已有密码可能已修改，重新 seed 不会重置                          |
| 启动提示端口占用   | 检查已有服务，复用正确实例或停止自己启动的进程；不要直接终止无关服务              |
| 修改 Web/API 端口  | 同步检查 `APP_ORIGIN`、Vite 代理及浏览器测试地址；仅改 `WEB_PORT` 不会改 API 代理 |

配置解析及默认值见[服务端运行时](../backend/runtime.md)，代理配置见 [vite.config.ts](../../apps/web/vite.config.ts)。

## 停止和恢复

使用 `Ctrl+C` 停止前后端。开发脚本会等待子进程退出，启动失败时停止同批启动的另一服务；详情见[命令目录](commands.md)。停止数据库并保留数据：

```bash
docker compose stop postgres
```

再次开发时启动 PostgreSQL 与 `pnpm dev` 即可。删除数据卷会删除数据库数据，不应作为日常停止步骤。

## 第一个开发任务

1. 查看 `git status --short`，区分已有工作与本次任务。
2. 阅读[开发规范](conventions.md)以及所改[模块](../modules/README.md)或[组件](../components/README.md)。
3. 沿[功能接入流程](adding-feature.md)明确字段、归属、权限和验证范围，再修改对应层。
4. 执行[测试与验收](testing.md)要求的检查。普通 `pnpm check` 不包含浏览器验收；数据库测试缺少连接配置时会跳过。

浏览器可见的班级、学生和点名记录属于当前登录账户。为了测试跨账户隔离，请使用独立测试环境和临时数据，不能从“管理员能管理账户”推断管理员可以读取他人的班级。
