# API 运行时、配置与 HTTP 边界

[文档首页](../README.md) · [后端目录](README.md)

## 职责与边界

[进程入口](../../apps/api/src/index.ts)加载环境、监听端口和响应关闭信号；[装配入口](../../apps/api/src/bootstrap/application.ts)创建数据库、Redis、发号器和业务模块。[app.ts](../../apps/api/src/app.ts)提供稳定的 `buildApp` 导出。启动不会自动迁移或 seed，旧库和错误基线直接拒绝。

## 公开接口

| 符号                        | 参数与默认值                | 返回值及责任                                                                      |
| --------------------------- | --------------------------- | --------------------------------------------------------------------------------- |
| `readConfig(env)`           | 默认 `process.env`          | 纯解析 `AppConfig`，不加载文件或连接数据库                                        |
| `loadEnvironment()`         | 无参数，仅供可执行入口      | 设置 UTC，再以 non-override 方式读取环境文件；显式 `--env-file` 优先              |
| `buildApp(config, options)` | `options.logger` 默认 false | `Promise<FastifyInstance>`；内部已 await ready，调用者负责 listen/inject 与 close |

[配置解析](../../apps/api/src/platform/config/index.ts)要求 `DATABASE_URL`、`REDIS_URL` 和 `AUTH_ROTATION_RECEIPT_KEY`；迁移与 seed 使用独立的 `readDatabaseUrl(env)`，只要求数据库配置。开发 origin 默认 `http://localhost:5173`，生产必须提供 HTTPS `APP_ORIGIN`。`PORT` 默认 3001，`HOST` 默认 `127.0.0.1`，`SNOWFLAKE_NODE_ID` 默认 10 且限 10–1023。`TRUSTED_PROXY_CIDRS` 为显式可信代理 IP/CIDR 列表，缺省不信任转发地址。单机代理下未配置此项时，客户端共享代理 IP 的登录限流计数。

[环境入口](../../apps/api/src/platform/config/environment.ts)只在 API、迁移和 seed 可执行文件调用。配置和底层模块导入不加载环境文件。现有本地 `.env` 不会被重写；新基线请指向单独的新库。

身份装配通过模块的 `initialize/start/close/checkReady/getBacklog` 管理生命周期，不读取私有 keys。`getBacklog` 是查询数据库的监控接口，不用于普通认证。Redis-only [索引维护 CLI](../../apps/api/scripts/repair-sessions.ts)仅接受显式 `REDIS_URL/REDIS_KEY_PREFIX`，不调用 loadEnvironment、不要求数据库或回执密钥，也不启动 HTTP、发号、迁移或 seed。

## 使用示例

配置由可执行入口调用 `loadEnvironment()` 后交给 `readConfig()`；模块不自行加载 `.env`。应用装配创建的 [Runtime](../../apps/api/src/platform/database/runtime.ts)含 `config/clock/ids/transactions`，只注入需要的模块，不在模块 import 时创建资源。

[集成测试](../../apps/api/test/integration.test.ts)构造测试 `AppConfig`，`await buildApp(config)` 后 `app.inject`，每例末尾关闭应用。这是实际消费者与测试路径，不是独立执行的文档示例。

## 状态与副作用

`loadEnvironment()` 先设置进程 `TZ=UTC`，再用 Node 原生 `process.loadEnvFile()` 依次加载工作目录及上两级目录中存在的 `.env`。已有进程变量不被覆盖，因此显式环境和 Node `--env-file` 优先，其次是工作目录文件；不存在的文件跳过。`readConfig()` 本身不读取文件。

应用持有普通数据库连接池、发号专用连接和 Redis 客户端；构造失败关闭已创建资源。关闭时先停止身份发布任务，再释放 Redis、发号器和数据库。Node 和 PostgreSQL 会话使用 UTC。Redis 及双 token 配置、期限和回执密钥校验见[运行配置](../operations/configuration.md)与[投影](redis-projection.md)。默认 body 上限 16 KiB；学生导入单路由为 2 MiB，[角色资源授权](../modules/roles-authorization.md)的 `PUT /api/roles/:id/resources` 单路由为 256 KiB；请求超时 15 秒不等于数据库事务截止时间。

普通连接池始终监听 idle client 的 `error` 事件，避免连接断开成为未捕获异常。失效连接由 pg 移除，应用通过可选诊断回调记录经过 `safeDiagnostics` 处理的信息，不传递原始 SQL、参数或连接对象；没有回调时也保留监听。连接池仍由原生命周期负责关闭，就绪探测继续实际检查数据库连接。

所有响应带 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY` 与 `X-Trace-Id`。traceId 由服务端随机生成，不接受客户端请求头替代。写请求要求同源 Origin 与 `X-Requested-With: HalfacreMirror`，仍须独立鉴权。登录和改密保留每分钟 10 次限制。

`GET /api/health/live` 仅证明进程响应；`/api/health/ready` 检查数据库、发号占用连接、Redis 连通性与初始投影完整性，失败返回 503，但权限 outbox 积压不阻断 readiness；`/api/health` 保留为 ready 别名。`/api/metrics` 提供总请求数、5xx 数、请求耗时累计、发号就绪状态及权限同步积压，生产代理阻止公网访问，不使用账户或资源 ID 作为指标标签。指标和恢复步骤见[日志与健康](../operations/observability.md)。

[诊断适配](../../apps/api/src/platform/observability/diagnostics.ts)仅输出受限错误类型、数据库错误码、traceId 和堆栈帧；不记录任意异常 message、SQL、绑定参数、Cookie 或密码。CLI 同样捕获异常，输出稳定诊断码。

### 错误与响应

错误体统一为机器 code、可选参数/字段 issues 与必填 traceId，不返回 message；实现和扩展步骤见[错误协议](errors.md)。

## 真实消费者

[API 入口](../../apps/api/src/index.ts)、[迁移 CLI](../../apps/api/scripts/migrate.ts)、[seed CLI](../../apps/api/scripts/seed.ts)分别拥有自己的生命周期。HTTP 路由与 OpenAPI 共同使用[契约描述符](../../apps/api/src/platform/http/contracts.ts)，缺失注册或未声明路由使启动失败，metrics 和自动 HEAD 是显式例外。

## 验证方式

`pnpm --filter @halfacre/api test:unit` 覆盖配置、诊断与契约生成；[配置测试](../../apps/api/test/config-redis.test.ts)还验证环境文件的加载优先级、缺文件行为及加载异常的稳定启动诊断。`pnpm test:integration` 在独立库运行真实 HTTP/数据库验证。生产制品另由发布测试验证，普通构建不证明代理和 TLS。

## 维护清单

- 配置新增项同步环境示例与部署说明；不要在模块导入时读秘密或创建连接。
- 新增路由先登记共享契约描述符，再通过 `registerRoute` 注册，运行 OpenAPI 检查。
- 资源创建、启动失败、信号关闭和发号失效都必须有明确退出路径。
