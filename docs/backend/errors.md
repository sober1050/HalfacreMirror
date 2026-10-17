# 机器错误与 HTTP 契约

[文档导航](../README.md) · [能力目录](README.md)

## 职责与边界

[ApiFailure](../../apps/api/src/platform/http/errors.ts)表达状态与机器错误；共享错误 schema 和输入校验问题来自 `@halfacre/contracts`。前端负责所有显示文案，后端不返回 message、SQL、原始 Zod 文案或堆栈。

## 公开接口

| 符号                                               | 参数                             | 行为                                                          |
| -------------------------------------------------- | -------------------------------- | ------------------------------------------------------------- |
| `ApiFailure(status,code,params?)`                  | HTTP 状态、稳定码、机器参数      | Error 子类，公共错误处理归一化                                |
| `forbidden()`                                      | 无参数                           | 抛 403 FORBIDDEN                                              |
| `notFound(resource)`                               | 稳定资源标识                     | 抛 404 NOT_FOUND 与资源参数                                   |
| `registerRoute(app,descriptorId,options?,handler)` | 同源描述符 ID 与 Fastify handler | 从描述符取得协议与访问策略，统一执行认证授权                  |
| `routeContracts` / `contractId(descriptor)`        | 路由描述列表；描述符生成稳定 ID  | 登记方法、路径、输入、响应、访问策略与成功状态；ID 供模块注册 |
| `registerResponseContracts(app)`                   | Fastify 实例                     | 仅由 bootstrap 安装注册检查与响应校验钩子                     |
| `openApiDocument()`                                | 无参数                           | 由同一描述符及共享 Zod schema 生成 OpenAPI                    |

### 请求体与写请求头

`RouteContract.body` 声明请求体 schema；存在 body 时，`bodyRequired?: boolean` 默认按 `true` 生成 OpenAPI 的 `requestBody.required`，显式设为 `false` 表示允许省略整个请求体。没有 body schema 时不生成 requestBody。该字段只描述协议，handler 仍须实现一致的输入处理；例如[出勤完成路由](../../apps/api/src/modules/attendance/routes.ts)将缺省 body 按空对象解析，同时拒绝额外字段，其描述符显式设置 `bodyRequired: false`。

`openApiDocument()` 为所有 POST、PATCH、PUT、DELETE 端点声明两个必填请求头：`X-Requested-With` 是仅允许 `HalfacreMirror` 的字符串，`Origin` 必须等于配置解析得到的 `new URL(APP_ORIGIN).origin`，不包含路径或尾斜线。生成器不读取实际配置，也不将某个部署域名固定在协议中。浏览器自动发送 Origin；非浏览器客户端须按目标部署配置它，并设置 X-Requested-With。缺失或不匹配时，[统一请求守卫](../../apps/api/src/bootstrap/application.ts)返回 `403 FORBIDDEN`，登录等公开写端点同样适用。

### 会话与身份同步头

受保护操作声明可选字符串头 `X-Expected-Session`，值为客户端已知的终端 sid；首次恢复时可以省略。提供的 sid 与当前终端不同，服务端在业务执行前返回 `409 SESSION_CHANGED`。公开登录和健康检查不要求此头。409 仍可表示其他业务冲突，客户端按统一错误体的 code 区分，详见[权限与事务](authorization.md)。

`RouteContract.identitySync?: boolean` 默认不声明同步响应头；会在事务内生成身份投影的操作设为 `true`，用于 OpenAPI 描述成功响应可能携带的头。该字段不启动投影、不改变鉴权或状态码；运行时仅在本次事务实际入队 revision 后返回以下两头：

| 响应头                | 值与含义                                                                     |
| --------------------- | ---------------------------------------------------------------------------- |
| `X-Identity-Revision` | 十进制数字字符串，表示本次已提交的身份投影版本；不转为 JavaScript number     |
| `X-Identity-Sync`     | `applied` 表示投影已应用；`pending` 表示数据库已提交、Redis 同步等待持久重试 |

普通业务写入、只读接口和个人 Redis 终端操作不因使用写方法而携带这两头。普通身份写入即使 pending 仍保持原有 200/201；仅声明 `acceptsPending` 的管理终端撤销操作以 200 表示已应用、202 表示已提交待同步。客户端不能因 pending 自动重复业务写入，Web 消费方式见[HTTP 与会话](../frontend/session-http.md)。

### OpenAPI 引用作用域

生成器将 Zod 转换产生的局部定义移入 `components.schemas`，按路由和输入/输出位置隔离名字，将递归引用改为从整份 OpenAPI 文档解析的路径。前端资源树与管理资源树的同名局部定义互不覆盖；请求体及拆出的参数也使用对应作用域。Fastify 仍使用独立转换的 schema，保持运行时的响应字段约束。

## 使用示例

新增接口先在 `routeContracts` 登记，再把 `contractId` 对应的 ID 交给 `registerRoute`；可选 options 用于 bodyLimit、路由级配置或 prepare；prepare 先经过读鉴权，再于写事务外完成密码摘要等准备，handler 执行前仍在事务内重新鉴权。handler 显式解析输入；创建响应显式设置 `reply.status(201)`。描述符不会自动完成这两步。

[身份路由](../../apps/api/src/modules/identity/routes.ts)按描述符 ID 注册，用共享 schema 解析输入；错误转换为 `{code,params?,issues?,traceId}`，traceId 必填。实际路由中的响应会执行共享 Zod schema 检查，再由 Fastify 序列化。完整步骤与学生创建片段见[接口与列表指南](../guides/api-and-list-query.md)。这里描述真实调用，不是独立示例执行结果。

## 状态与副作用

bootstrap 只调用一次 `registerResponseContracts(app)` 安装注册检查和输出校验。所有业务 handler 的成功响应执行描述符 response.safeParse，并使用解析后的结果序列化；不能直接返回多余数据库字段。错误协议的字段与跨端责任见[共享错误](../contracts/error-protocol.md)。

[HTTP 契约实现](../../apps/api/src/platform/http/contracts.ts)是 URL、方法、输入/响应描述符的唯一登记点；真实模块不重复手写 URL。访问策略统一由 `access` 声明，运行时鉴权与 OpenAPI 安全声明共用该字段。启动检查未登记与遗漏注册，自动 HEAD 与内部 metrics 明确例外。响应不符合契约是服务器错误，不伪装为用户输入错误。

Zod 错误转换为路径、规则码、长度等参数；唯一冲突返回 ALREADY_EXISTS、限流返回 RATE_LIMITED、未知异常返回 INTERNAL_ERROR。发号器抛出的 `ID_*` 错误与显式就绪失败返回 `503 SERVICE_UNAVAILABLE`；预留水位失败时原样抛出的数据库错误仍走通用映射，未匹配专用分支时返回 `500 INTERNAL_ERROR`，见[发号失败边界](identifiers.md#状态与副作用)。详细诊断经脱敏留在日志，traceId 关联客户端失败与服务端请求。

## 真实消费者

[应用错误边界](../../apps/api/src/bootstrap/application.ts)、[类路由](../../apps/api/src/modules/classes/routes.ts)和[OpenAPI CLI](../../apps/api/scripts/openapi.ts)共同消费这套能力；[生成协议](../../apps/api/openapi.json)是检查产物，不能手写另一份协议。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)。

`pnpm openapi:check` 只验证生成文本与保存产物一致。`pnpm --filter @halfacre/api test:unit` 中的平台测试另验证整文档内部引用、输入与参数的递归作用域，并使用 Fastify 已有校验器编译四个资源树响应，验证深层节点字段和前端/管理树隔离；还检查请求头、同步响应头及状态声明。该验证不等于所有外部客户端生成器兼容性验收。

`pnpm test:integration` 验证真实 HTTP 状态、机器错误、可选 sid 及错误 sid 拦截、响应头的 applied/pending、200/201/202 行为和审计异常回滚。纯协议测试不能替代真实数据库与 Redis 验收。

## 维护清单

- 新错误码同步三语翻译与恢复行为，不向 params 放自然语言解释。
- 新增/变更接口更新共享 schema、描述符、真实消费者及 OpenAPI 产物；核对请求体可省略性和写请求的必填头与运行时守卫一致。
- 会产生身份投影的操作同步 `identitySync` 描述及真实响应断言；保留可选 sid、同步状态与业务成功状态码各自的语义。
- 客户端幂等 requestId 与服务端 traceId 分工不同，不能互换。
