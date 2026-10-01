# 部署与运维边界

[文档导航](../README.md) · [本地启动](../development/getting-started.md) · [运行时配置](../backend/runtime.md)

## 当前交付形态

[compose.yaml](../../compose.yaml)仅提供本地 PostgreSQL，使用开发凭据并绑定回环地址。仓库没有生产容器编排、自动部署流水线或现成备份服务。部署目标需要自行提供 Node.js 运行环境、PostgreSQL、TLS 与静态文件/反向代理服务。

## 构建与服务组合

```bash
pnpm build
pnpm --filter @halfacre/api start
```

以上第二条需要先提供真实运行配置。Web 静态目录是 `apps/web/dist`；API 入口是 `apps/api/dist/index.js`。生产设置 `NODE_ENV=production`、HTTPS 的 `APP_ORIGIN` 和独立 `DATABASE_URL`。

- Web 和 `/api` 对外保持同源；`/api` 转发到 API，页面路由回退到 `index.html`。
- Cookie 在生产带 `Secure`，写请求同时校验 `Origin` 与 `X-Requested-With`，代理需要保持这些语义。
- `APP_ORIGIN` 使用浏览器访问的真实 origin，包含需要的端口；Vite 本地代理不参与生产部署。
- `pnpm build` 和 API `start` 均不自动迁移或 seed 数据库。发布时先明确迁移窗口，再运行数据库命令。

## 数据与升级

发布前备份数据库并验证可恢复性。迁移由 [migrateDatabase](../../apps/api/src/db/migrate.ts) 在事务中执行并记录 checksum；仓库没有自动 down migration。涉及不可逆数据变化时，应在发布方案中写明恢复方式，而不是修改已应用 SQL。

[种子入口](../../apps/api/scripts/seed.ts)用于初始化，不是改密或恢复权限的通用工具。首次初始化管理员需要明确的强密码。运行中的真实密码和连接串不写入 Git，配置项与默认本地示例放在 [.env.example](../../.env.example)。

停止 API 会关闭连接池；开发进程停止策略见[命令目录](../development/commands.md)。清理数据卷、删除记录或恢复备份都有独立数据影响，不能混入普通服务重启操作。

## 变更检查

部署变更需核对：同源访问、登录 Cookie、写请求来源校验、已授权/未授权接口、静态路由刷新、数据库迁移版本、备份和停止流程。不要把本地浏览器通过等同于生产 TLS、代理或恢复能力已验收。

迁移 CLI 源码见 [migrate.ts](../../apps/api/scripts/migrate.ts)，API 构建与 Web 构建分别见 [tsup.config.ts](../../apps/api/tsup.config.ts)和 [vite.config.ts](../../apps/web/vite.config.ts)。
