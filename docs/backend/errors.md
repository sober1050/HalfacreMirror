# 机器错误与 HTTP 契约

[文档导航](../README.md) · [能力目录](README.md)

## 职责与边界

[ApiFailure](../../apps/api/src/platform/http/errors.ts)表达状态与机器错误；共享错误 schema 和输入校验问题来自 `@halfacre/contracts`。前端负责所有显示文案，后端不返回 message、SQL、原始 Zod 文案或堆栈。

## 公开接口

| 符号                                               | 参数                             | 行为                                        |
| -------------------------------------------------- | -------------------------------- | ------------------------------------------- |
| `ApiFailure(status,code,params?)`                  | HTTP 状态、稳定码、机器参数      | Error 子类，公共错误处理归一化              |
| `forbidden()`                                      | 无参数                           | 抛 403 FORBIDDEN                            |
| `notFound(resource)`                               | 稳定资源标识                     | 抛 404 NOT_FOUND 与资源参数                 |
| `registerRoute(app,descriptorId,options?,handler)` | 同源描述符 ID 与 Fastify handler | method/url/成功和错误响应 schema 从描述符取 |
| `openApiDocument()`                                | 无参数                           | 由同一描述符及共享 Zod schema 生成 OpenAPI  |

## 使用示例

[身份路由](../../apps/api/src/modules/identity/routes.ts)按描述符 ID 注册，用共享 schema 解析输入；错误转换为 `{code,params?,issues?,traceId}`，traceId 必填。实际路由中的响应会执行共享 Zod schema 检查，再由 Fastify 序列化。文档未独立执行额外示例。

## 状态与副作用

[HTTP 契约实现](../../apps/api/src/platform/http/contracts.ts)是 URL、方法、输入/响应描述符的唯一登记点；真实模块不重复手写 URL。启动检查未登记与遗漏注册，自动 HEAD 与内部 metrics 明确例外。响应不符合契约是服务器错误，不伪装为用户输入错误。

Zod 错误转换为路径、规则码、长度等参数；唯一冲突返回 ALREADY_EXISTS、限流返回 RATE_LIMITED、未知异常返回 INTERNAL_ERROR。发号不可用与就绪失败返回 SERVICE_UNAVAILABLE。详细诊断经脱敏留在日志，traceId 关联客户端失败与服务端请求。

## 真实消费者

[应用错误边界](../../apps/api/src/bootstrap/application.ts)、[类路由](../../apps/api/src/modules/classes/routes.ts)和[OpenAPI CLI](../../apps/api/scripts/openapi.ts)共同消费这套能力；[生成协议](../../apps/api/openapi.json)是检查产物，不能手写另一份协议。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)。

`pnpm --filter @halfacre/api openapi:check` 检查生成结果；平台测试验证描述符覆盖、诊断脱敏；集成测试验证真实 HTTP 状态、机器错误、响应及审计异常回滚。

## 维护清单

- 新错误码同步三语翻译与恢复行为，不向 params 放自然语言解释。
- 新增/变更接口更新共享 schema、描述符、真实消费者及 OpenAPI 产物。
- 客户端幂等 requestId 与服务端 traceId 分工不同，不能互换。
