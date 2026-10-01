# API 运行时、配置与 HTTP 边界

[文档首页](../README.md) · [后端目录](README.md) · [模块目录](../modules/README.md)

## 配置与进程入口

[config.ts](../../apps/api/src/config.ts) 导入时使用 dotenv 读取仓库根目录 `.env`；`readConfig()` 将环境转换为 `AppConfig`。它不会创建数据库、执行迁移或初始化账户。

| 输入           | 规则                                                                                    | 输出字段      |
| -------------- | --------------------------------------------------------------------------------------- | ------------- |
| `DATABASE_URL` | 必填；此函数不验证数据库连接成功                                                        | `databaseUrl` |
| `NODE_ENV`     | 仅值等于 `production` 时启用生产模式                                                    | `production`  |
| `APP_ORIGIN`   | 开发默认 `http://localhost:5173`；经 `new URL(...).origin` 规范化；生产必填且必须 HTTPS | `appOrigin`   |
| `PORT`         | 默认 3001；转数字后必须为 1–65535 的整数                                                | `port`        |
| `HOST`         | 默认 `127.0.0.1`                                                                        | `host`        |

种子脚本另读取 `ADMIN_USERNAME`（默认 admin）和 `ADMIN_PASSWORD`；数据库容器的端口/密码变量由 [compose.yaml](../../compose.yaml) 使用，不是 `readConfig()` 的配置字段。设置名和本地启动步骤见根 [README](../../README.md)，不要把真实凭据复制进文档。

[index.ts](../../apps/api/src/index.ts) 调用 `readConfig → buildApp({ logger: true }) → app.listen`。SIGINT/SIGTERM 各注册一次关闭回调，调用 `app.close()`；监听失败记录错误、关闭应用并将退出码设为 1。`buildApp` 返回 Fastify 实例，不自行监听，因而 [集成测试](../../apps/api/test/integration.test.ts) 可直接 `app.inject`。

## 应用与资源所有权

[buildApp](../../apps/api/src/app.ts) 调用 `createDatabase` 创建连接池；注册 `onClose` 在应用关闭时 `pool.end()`。构造参数默认关闭 logger，进程入口显式打开。Fastify 默认 body 上限 16 KiB，`requestTimeout` 为 15 秒；该设置不应写成数据库事务的强制执行超时。

Cookie 与 rate-limit 插件注册完成后，在 `app.after` 注册路由，让限流插件的 `onRoute` 看到路由配置。限流不是全局启用，当前仅登录、改密两条路由配置每分钟 10 次。

`GET /api/health` 无需认证，执行 `SELECT 1` 成功后返回 `{ ok: true }`。启动过程没有自动健康检查、自动迁移或 seed；[迁移和种子](database.md#版本化迁移) 使用各自脚本显式执行。

## HTTP 写保护与公共响应

`onRequest` 为所有响应设置：`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`。

对 `POST/PATCH/PUT/DELETE`，无论目标是否要求登录，都要求：

1. `X-Requested-With` 的值精确为 `HalfacreMirror`。
2. `Origin` 精确等于配置解析后的 `appOrigin`。

缺少或不匹配均 `403 FORBIDDEN`。来源检查不替代认证、权限或资源归属检查。浏览器的 [request](../../apps/web/src/api.ts) 自动设置写安全头、JSON body 和同源 credentials；浏览器提供 Origin。集成测试通过 `writeHeaders` 显式给出两者。

应用没有注册跨域 CORS 开放逻辑；前端通过 `/api` 同源入口调用，开发代理配置见 [vite.config.ts](../../apps/web/vite.config.ts)。新增路由应保留公共保护，不为普通业务绕开写头检查。

## 错误与响应

[errors.ts](../../apps/api/src/errors.ts) 定义 `ApiFailure(status, code, message)`、`forbidden`（403）和 `notFound`（404）。`app.setErrorHandler` 统一产生 `{ code, message }`：

| 来源                                      | HTTP / code                  | 行为                                 |
| ----------------------------------------- | ---------------------------- | ------------------------------------ |
| `ApiFailure`                              | 保留指定状态与 code          | 业务可读消息                         |
| `z.ZodError`                              | `400 INVALID_INPUT`          | 只返回首条 issue 消息                |
| PostgreSQL `23505`，含包装在 cause 的情况 | `409 ALREADY_EXISTS`         | 当前统一消息为登录名或角色标识已存在 |
| 状态码 429                                | `429 RATE_LIMITED`           | 当前消息指向登录尝试频繁             |
| 其他带 4xx statusCode 的框架错误          | 原状态码 / `INVALID_REQUEST` | 通用请求格式错误；含 body 超限 413   |
| 其他异常                                  | `500 INTERNAL_ERROR`         | 记录服务端日志，返回通用不可用消息   |
| 无匹配路由                                | `404 NOT_FOUND`              | “接口不存在”                         |

新加唯一约束如果需要不同用户提示，不能假设已有 `23505` 映射能区分领域；应在相关操作中明确处理。业务具体错误和状态看 [模块 API 表](../modules/README.md)。

路径 schema 位于 `app.ts`，输入 body/query schema 位于共享契约。账户、角色、认证 body 的 `z.object` 会移除未知字段，班级/学生/点名 body 和列表 query 多用 `z.strictObject` 拒绝未知字段；新增接口需明确选择，不能在文档中一概写成严格拒绝。

响应目前是返回对象后交给 Fastify JSON 序列化；共享 TypeScript 响应接口没有自动的运行时响应校验或生成 OpenAPI。日期由各查询呈现函数转 ISO 字符串。

## 扩展入口与测试依据

新增接口的真实接入方式是 `app.after` 中登记路由，读接口用 `readUser`，需要事务的写操作用 `mutate`；完整权限机制见 [授权](authorization.md)。先更新共享输入/响应，选定业务操作文件，再补模块文档和相应测试。本文没有可直接复制运行的独立代码示例，请参考现有路由和集成测试调用。

[integration.test.ts](../../apps/api/test/integration.test.ts) 覆盖健康查询、来源头、认证/权限、业务输入和限流等路径；[dev-process.test.mjs](../../tests/dev-process.test.mjs) 面向开发脚本的中断、端口释放与启动失败，不等于覆盖所有 `readConfig` 分支。执行要求和已知跳过条件见 [测试指南](../development/testing.md)。

[返回后端目录](README.md) · [返回文档首页](../README.md) · [数据库](database.md)
