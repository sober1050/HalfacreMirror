# 运行配置

[文档导航](../README.md) · [部署](deployment.md) · [服务端运行时](../backend/runtime.md)

## 配置来源

开发示例见[根环境示例](../../.env.example)，生产示例见[部署环境示例](../../deploy/production.env.example)。真实值保存在未跟踪的 `.env` 或 `.env.*` 中。进程环境显式提供的值优先；生产Compose使用 `--env-file .env.production`，不要依赖当前shell碰巧加载的旧开发设置。

| 配置                                                  | 责任与要求                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------------- |
| `DATABASE_URL`                                        | 明确的新基线数据库；密码需URL编码，不能在日志输出                    |
| `APP_ORIGIN`                                          | 浏览器真实origin，生产必须HTTPS，含非标准端口；写请求来源校验依据    |
| `NODE_ENV`                                            | 生产设置production，启用Secure Cookie                                |
| `TZ`                                                  | API、迁移、seed及数据库统一UTC                                       |
| `HOST` / `PORT`                                       | 容器API为0.0.0.0:3001；开发默认回环                                  |
| `SNOWFLAKE_NODE_ID`                                   | API默认10，同一数据库内每个活跃发号进程独占节点                      |
| `SNOWFLAKE_MIGRATION_NODE_ID`                         | 迁移默认1，与API独立                                                 |
| `SNOWFLAKE_SEED_NODE_ID`                              | seed默认2，与迁移独立                                                |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD`                   | 首次初始化管理员，seed不会重置已有账户密码                           |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | 仅初始化新PostgreSQL数据卷；修改环境不会自动修改已存在库的账户或密码 |
| `COMPOSE_PROJECT_NAME`                                | 生产资源隔离命名，默认halfacre-production-v2；不可无意指向旧项目     |
| `SITE_ADDRESS`                                        | Caddy站点域名，需与APP_ORIGIN一致                                    |
| `TLS_CONFIG`                                          | 正式域名留空自动证书；隔离本地验收可设tls internal                   |
| `API_IMAGE` / `WEB_IMAGE`                             | 发布镜像标识；正式发布记录不可变digest便于恢复同一制品               |
| `TRUSTED_PROXY_CIDRS`                                 | 可选的逗号分隔可信代理IP/网段；默认不信任转发头                      |

端口映射可通过 `HTTP_PORT` / `HTTPS_PORT` 调整，`HTTP_BIND` / `HTTPS_BIND` 默认0.0.0.0。验收脚本使用随机回环端口和唯一镜像名，避免与开发或生产服务冲突。

默认 `trustProxy=false`，Caddy后的登录请求按代理源IP共享限流额度。需要逐客户端IP限流时，先配置明确的私有代理地址/网段，再将其加入 `TRUSTED_PROXY_CIDRS`；不能用信任全部来源替代代理边界配置。公开端口仍只保留Caddy。

## 测试环境

`TEST_DATABASE_ADMIN_URL`只供[隔离运行器](../../scripts/test-environment.mjs)创建自己的唯一 `_test` 数据库；不设置时创建临时Docker PostgreSQL。该账号需要创建与删除它自己数据库的权限。运行器会设置子进程的 `DATABASE_URL` 与 `TEST_DATABASE_URL`，不会使用开发数据库兜底。

`PLAYWRIGHT_CHANNEL`可选择已安装的Chrome，未设置时使用Playwright Chromium。隔离执行设置 `PLAYWRIGHT_ISOLATED=1`，禁止配置重新读取根 `.env`。真实环境缺失、创建失败或清理失败均视为验收失败。

## 配置变更

修改数据库、origin、节点或证书前停止相关写入并核对资源所有权。迁移与seed使用独立发号节点，但不代表可以绕过维护窗口并行修改业务结构。重复活跃节点应拒绝启动；不要删除登记或水位强制接管。

敏感值不进入截图、日志、OpenAPI、错误响应或文档。需要诊断时仅报告配置项是否存在及安全的主机/端口信息，不打印完整连接串。
