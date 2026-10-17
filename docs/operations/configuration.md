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

认证配置由 [配置入口](../../apps/api/src/platform/config/index.ts)统一校验：

| 配置                                | 默认值与要求                                                          |
| ----------------------------------- | --------------------------------------------------------------------- |
| `REDIS_URL`                         | 必填，专用 Redis 的 `redis://` 或 `rediss://` 连接串                  |
| `REDIS_KEY_PREFIX`                  | API 默认 `halfacre`；索引维护必须显式指定，部署和测试使用不同命名空间 |
| `AUTH_ACCESS_TOKEN_TTL_SECONDS`     | 默认 900；access 有效秒数                                             |
| `AUTH_REFRESH_TOKEN_TTL_SECONDS`    | 默认 604800；每次 refresh 签发有效秒数                                |
| `AUTH_SESSION_ABSOLUTE_TTL_SECONDS` | 默认 2592000；单次终端登录的绝对期限                                  |
| `AUTH_ROTATION_RECEIPT_TTL_SECONDS` | 默认 30；同次轮换的短期恢复窗口                                       |
| `AUTH_ROTATION_RECEIPT_KEY`         | 必填，32 字节随机密钥的规范 base64 编码；所有 API 实例一致            |
| `REDIS_PORT`                        | 开发 Compose 默认 56379，仅绑定回环地址；生产不映射 Redis 端口        |

密钥可用 `openssl rand -base64 32` 生成，仅写入未跟踪配置。期限必须为不超过 315360000 的正整数秒数，且满足回执窗口 < access < refresh ≤ 终端绝对期限。运行配置在进程启动时加载。调整期限影响后续签发，不追溯修改已有 token deadline，不延长已有终端的绝对到期时间；紧急失效使用注销、停用或改密。

每次签发时，refresh 到期时间取“当前时刻 + refresh TTL”与终端绝对到期时间的较早值；access 到期时间再受 refresh 到期时间限制。Cookie 的 Max-Age 从同一服务端 deadline 计算，Redis 记录不因普通请求延长期限。

两个 HttpOnly Cookie 都设置 `Max-Age`：`hm_access` 使用 `/api`，`hm_refresh` 使用 `/api/auth`，生产启用 Secure，SameSite 为 Strict。关闭浏览器不主动注销；重开后 access 仍有效则恢复，只有 refresh 有效则自动续期。用户清除网站数据、无痕会话结束、终端撤销或 Redis 重建后仍需重新登录。

端口映射可通过 `HTTP_PORT` / `HTTPS_PORT` 调整，`HTTP_BIND` / `HTTPS_BIND` 默认0.0.0.0。验收脚本使用随机回环端口和唯一镜像名，避免与开发或生产服务冲突。

默认 `trustProxy=false`，Caddy后的登录请求按代理源IP共享限流额度。需要逐客户端IP限流时，先配置明确的私有代理地址/网段，再将其加入 `TRUSTED_PROXY_CIDRS`；不能用信任全部来源替代代理边界配置。公开端口仍只保留Caddy。

索引维护只要求显式 `REDIS_URL/REDIS_KEY_PREFIX`，不读取邻近 `.env` 或建立 SQL 连接，不要求回执密钥。它只处理已初始化身份投影下的会话索引；首次安装/状态丢失按投影恢复流程处理，命令与退出码见[命令目录](commands.md#会话索引维护)。

## 测试环境

`TEST_DATABASE_ADMIN_URL`只供[隔离运行器](../../scripts/test-environment.mjs)创建自己的唯一 `_test` 数据库；不设置时创建临时Docker PostgreSQL。该账号需要创建与删除它自己数据库的权限。运行器会设置子进程的 `DATABASE_URL` 与 `TEST_DATABASE_URL`，不会使用开发数据库兜底。无论数据库来源如何，都创建本次作业私有的无持久化 Redis 容器，并提供 `REDIS_URL`、`TEST_REDIS_URL`、唯一 `REDIS_KEY_PREFIX` 和随机回执密钥。运行器不接受共享 Redis 作为清理目标；finally 只销毁本次容器。

`PLAYWRIGHT_CHANNEL`可选择已安装的Chrome，未设置时使用Playwright Chromium。隔离执行设置 `PLAYWRIGHT_ISOLATED=1`，禁止配置重新读取根 `.env`。真实环境缺失、创建失败或清理失败均视为验收失败。

## 配置变更

修改数据库、origin、节点或证书前停止相关写入并核对资源所有权。迁移与seed使用独立发号节点，但不代表可以绕过维护窗口并行修改业务结构。重复活跃节点应拒绝启动；不要删除登记或水位强制接管。

敏感值不进入截图、日志、OpenAPI、错误响应或文档。需要诊断时仅报告配置项是否存在及安全的主机/端口信息，不打印完整连接串。
