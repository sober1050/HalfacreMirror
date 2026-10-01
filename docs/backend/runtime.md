# API 运行时、配置与 HTTP 边界

[文档首页](../README.md) · [后端目录](README.md) · [模块目录](../modules/README.md)

## 职责与边界

[`config.ts`](../../apps/api/src/config.ts) 负责把环境转换为 AppConfig；[`app.ts`](../../apps/api/src/app.ts) 的 buildApp 装配 Fastify、数据库连接与 HTTP 公共边界；[`index.ts`](../../apps/api/src/index.ts) 拥有监听与进程退出。运行时不自动迁移、seed 或提供跨域开放策略，业务授权和资源归属见[授权能力](authorization.md)。

## 公开接口

| 导出                                | 参数 / 返回值                                                | 调用责任                                       |
| ----------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| `AppConfig`                         | `databaseUrl`、`appOrigin`、`production`、`port`、`host`     | 运行配置数据，不包含数据库连接                 |
| `readConfig()`                      | 无参数，返回 `AppConfig`，非法配置时抛错                     | 在服务或数据库脚本入口调用                     |
| `buildApp(config, options = {})`    | `AppConfig` 与可选 `{ logger?: boolean }`；返回 Fastify 实例 | 调用者负责 listen/ready/inject 与 close        |
| `ApiFailure(status, code, message)` | Error 子类，保存 HTTP status 和业务 code                     | 交给公共 error handler 呈现                    |
| `forbidden(message?)`               | 默认消息“你没有执行此操作的权限。”；返回 `never`             | 抛出 403 FORBIDDEN                             |
| `notFound(entity)`                  | `entity: string`；返回 `never`                               | 抛出 404 NOT_FOUND，消息为 `${entity}不存在。` |

错误工具源码见 [`errors.ts`](../../apps/api/src/errors.ts)。

### 配置输入

[config.ts](../../apps/api/src/config.ts) 导入时使用 dotenv 读取仓库根目录 `.env`；`readConfig()` 将环境转换为 `AppConfig`。它不会创建数据库、执行迁移或初始化账户。

| 输入           | 规则                                                                                    | 输出字段      |
| -------------- | --------------------------------------------------------------------------------------- | ------------- |
| `DATABASE_URL` | 必填；此函数不验证数据库连接成功                                                        | `databaseUrl` |
| `NODE_ENV`     | 仅值等于 `production` 时启用生产模式                                                    | `production`  |
| `APP_ORIGIN`   | 开发默认 `http://localhost:5173`；经 `new URL(...).origin` 规范化；生产必填且必须 HTTPS | `appOrigin`   |
| `PORT`         | 默认 3001；转数字后必须为 1–65535 的整数                                                | `port`        |
| `HOST`         | 默认 `127.0.0.1`                                                                        | `host`        |

种子脚本另读取 `ADMIN_USERNAME`（默认 admin）和 `ADMIN_PASSWORD`；数据库容器的端口/密码变量由 [compose.yaml](../../compose.yaml) 使用，不是 `readConfig()` 的配置字段。设置名和本地启动步骤见根 [README](../../README.md)，不要把真实凭据复制进文档。

## 使用示例

以下为实际调用流程说明，未作为独立示例执行。

[index.ts](../../apps/api/src/index.ts) 调用 `readConfig → buildApp({ logger: true }) → app.listen`。SIGINT/SIGTERM 各注册一次关闭回调，调用 `app.close()`；监听失败记录错误、关闭应用并将退出码设为 1。`buildApp` 返回 Fastify 实例，不自行监听，因而 [集成测试](../../apps/api/test/integration.test.ts) 可直接 `app.inject`。

测试中的另一条实际流程是 [`integration.test.ts`](../../apps/api/test/integration.test.ts) 使用专用数据库 URL 和开发 origin 构造 AppConfig，调用 buildApp、await app.ready()，再通过 app.inject 发送 `/api/health`。输入为模拟 HTTP 请求，输出为包含 statusCode 和 JSON body 的响应；测试结束调用 app.close() 释放本实例资源。

## 状态与副作用

### 应用与资源所有权

[buildApp](../../apps/api/src/app.ts) 调用 `createDatabase` 创建连接池；注册 `onClose` 在应用关闭时 `pool.end()`。构造参数默认关闭 logger，进程入口显式打开。此应用设置默认 body 上限为 16 KiB，学生批量导入路由单独覆盖为 2 MiB；`requestTimeout` 为 15 秒，该设置不应写成数据库事务的强制执行超时。

Cookie 与 rate-limit 插件注册完成后，在 `app.after` 注册路由，让限流插件的 `onRoute` 看到路由配置。限流不是全局启用，当前仅登录、改密两条路由配置每分钟 10 次。

`GET /api/health` 无需认证，执行 `SELECT 1` 成功后返回 `{ ok: true }`。启动过程没有自动健康检查、自动迁移或 seed；[迁移和种子](database.md#版本化迁移) 使用各自脚本显式执行。

### HTTP 写保护与公共响应

`onRequest` 为所有响应设置：`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`。

对 `POST/PATCH/PUT/DELETE`，无论目标是否要求登录，都要求：

1. `X-Requested-With` 的值精确为 `HalfacreMirror`。
2. `Origin` 精确等于配置解析后的 `appOrigin`。

缺少或不匹配均 `403 FORBIDDEN`。来源检查不替代认证、权限或资源归属检查。浏览器的 [request](../../apps/web/src/api.ts) 自动设置写安全头、JSON body 和同源 credentials；浏览器提供 Origin。集成测试通过 `writeHeaders` 显式给出两者。

应用没有注册跨域 CORS 开放逻辑；前端通过 `/api` 同源入口调用，开发代理配置见 [vite.config.ts](../../apps/web/vite.config.ts)。新增路由应保留公共保护，不为普通业务绕开写头检查。

### 错误与响应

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

路径 schema 位于 `app.ts`，输入 body/query schema 位于共享契约。随机点名提供 `GET /api/random-roll-call/classes`（可选 `search`）与 `GET /api/random-roll-call/classes/:classId/students`（必须无 query，返回整个名册的 ID、姓名和学号）；两者逐请求校验 `random-roll-call.use` 和账户归属，不提供随机结果的写入端点。账户、角色、认证 body 的 `z.object` 会移除未知字段，班级/学生/点名 body 和列表 query 多用 `z.strictObject` 拒绝未知字段；新增接口需明确选择，不能在文档中一概写成严格拒绝。

响应目前是返回对象后交给 Fastify JSON 序列化；共享 TypeScript 响应接口没有自动的运行时响应校验或生成 OpenAPI。日期由各查询呈现函数转 ISO 字符串。

## 真实消费者

- [`index.ts`](../../apps/api/src/index.ts) 是监听型进程入口。
- [`scripts/migrate.ts`](../../apps/api/scripts/migrate.ts) 与 [`scripts/seed.ts`](../../apps/api/scripts/seed.ts) 复用 readConfig，但分别调用数据库能力。
- [`integration.test.ts`](../../apps/api/test/integration.test.ts) 通过 buildApp 创建可注入的应用实例。
- [`Web api.ts`](../../apps/web/src/api.ts) 是 JSON 响应、401 事件及写安全头约定的直接消费者。

## 验证方式

[`integration.test.ts`](../../apps/api/test/integration.test.ts) 覆盖健康查询、来源头、认证/权限、业务输入和限流；[`dev-process.test.mjs`](../../tests/dev-process.test.mjs) 验证开发脚本中断、端口释放与启动失败，不能据此声称覆盖 readConfig 的全部分支。

```bash
pnpm --filter @halfacre/api typecheck
pnpm --filter @halfacre/api test
pnpm test:dev
```

运行 API 数据库测试前，须设置指向名称以 `_test` 结尾的独立测试库的 `TEST_DATABASE_URL`。测试会清空业务表；未设置连接时数据库套件跳过，退出成功不能证明这些数据库路径已执行。命令与环境边界见[测试指南](../development/testing.md)。测试文件说明覆盖范围，实际执行结果应在交付说明中记录。

## 维护清单

1. 新路由在 app.after 内登记，读接口复用 readUser，需要事务的写操作复用 mutate，并核对[授权规则](authorization.md)。
2. 输入/响应变化同步共享契约、Web 消费者和相应模块文档。
3. 保留写来源保护与统一错误响应；新唯一约束不能依赖现有 23505 消息表达所有领域冲突。
4. 配置变化同步 .env.example、启动/部署说明和失败路径；资源变化验证 app.close 后的连接释放。
5. 构建、启动、迁移和 seed 保持明确边界，不把 requestTimeout 解释为数据库事务超时。
