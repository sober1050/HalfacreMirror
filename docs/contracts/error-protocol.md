# 跨端错误协议

[文档导航](../README.md) · [共享契约](README.md) · [后端错误能力](../backend/errors.md)

## 协议与责任

[ApiError](../../packages/contracts/src/errors.ts) 包含稳定 `code`、可选 `params/issues` 及服务端生成的 `traceId`。HTTP 状态保留认证、权限、输入、冲突、限流和内部失败语义。响应不包含 UI `message`、堆栈、SQL 或 Zod 原始解释。

业务层提供错误码和机器参数；HTTP 适配负责状态、关联标识和隐藏内部异常；[Web 错误适配](../../apps/web/src/common/errors.ts) 在当前语言下展示，未知 code 使用安全兜底。网络失败、非 JSON 响应和 Worker 错误同样转为机器对象。页面、列表及会话保存错误对象，切换语言无需重新请求即可更新现有反馈。

## 会话恢复与同步结果

登录错误 INVALID_CREDENTIALS 不触发自动续期。普通认证失败只有在注册鉴权层确认业务尚未执行时，客户端才可进入一次恢复并最多重发一次原请求；结果不明的写入不自动重发。

| HTTP / code                                                                            | 语义与客户端处理                                                                                                                   |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 401 ACCESS_TOKEN_MISSING / ACCESS_TOKEN_INVALID / ACCESS_TOKEN_EXPIRED                 | 锁内复核当前 Cookie，必要时尝试 refresh；索引已清除时不强行区分过期与未知                                                          |
| 401 SESSION_REVOKED / ACCOUNT_DISABLED / REFRESH_TOKEN_EXPIRED / REFRESH_TOKEN_INVALID | 锁内确认没有更新的有效会话后清本地身份                                                                                             |
| 409 REFRESH_STALE                                                                      | 旧 refresh 已消费；复核当前 Cookie 或同次回执，不直接注销新终端                                                                    |
| 409 SESSION_CHANGED                                                                    | X-Expected-Session 与真实会话不符；业务未执行，取消旧意图，不以新身份重放                                                          |
| 403 FORBIDDEN                                                                          | 无当前 API 能力、管理范围不足或来源检查失败；不直接轮换或重发；业务 403 可合并复核前端权限，复核中 access 失效仍按正常恢复流程处理 |
| 503 SERVICE_UNAVAILABLE                                                                | Redis 不可用、初始化缺失或认证协调不可用；保留本地身份和草稿，不回退到旧缓存                                                       |
| 429 RATE_LIMITED                                                                       | 稍后重试，不当作注销                                                                                                               |
| NETWORK_ERROR                                                                          | 网络结果不明，保留身份，不自动重复业务写入                                                                                         |

普通 401、403、409 与 refresh 失败不发送清 Cookie 响应。只有显式注销清准确 name/path/domain；避免旧失败响应删除另一个标签页刚换好的 Cookie。Web Locks 串行认证 Cookie 操作，广播只发送非敏感元数据，具体边界见[HTTP 与会话](../frontend/session-http.md)。

身份管理成功响应可附 `X-Identity-Revision: <数字版本>` 和 `X-Identity-Sync: applied|pending`。pending 不是错误：数据库业务、审计与增量记录已经提交，Redis 尚未确认应用；不阻断同期请求，也不能提示“保存失败”让用户重复提交。前端只在 pending 时显示精简同步状态，`/me` 的 authorizationRevision 追上后移除。

管理员终端撤销成功应用返回 `{ ok: true }`；尚待应用返回 `202 { operationId, status: 'pending' }`。此状态与业务错误体分开，终端 UI 显示处理中，审计记录的是撤销请求。本人改密后的“密码已修改，退出未完成”是客户端组合操作状态，不伪造一个服务器密码保存失败码。

## 字段问题

`validationIssues` 把 Zod 错误转换为 `{ path, code, params? }`。路径只包含字符串或数字；限制值用 `min/max` 表达，禁止传入原始字段值。

### 自定义规则接入

新增 Zod 自定义校验规则时，同时完成以下步骤：

1. 在自定义 issue 的 `params.rule` 中提供稳定机器规则码，不以 Zod `message` 作为协议。现有用法见[共享校验](../../packages/contracts/src/common.ts)。
2. 将规则码登记到[错误转换器](../../packages/contracts/src/errors.ts)的 `customRules` 白名单。未登记、缺失或非字符串的规则码都会转换为 `INVALID_VALUE`；只添加 refinement 和翻译不会保留新规则码。当前自定义规则转换只保留 path 和 code，不透传 issue 的其他 params。
3. 在简中、英文、日文资源中补齐 `errors.validation.<规则码>`。[ErrorContent](../../apps/web/src/components/ErrorContent.tsx)按字段 issue 的 code 选择该 key；当前语言缺少时可回退到后备语言，该 key 均不存在时显示通用请求失败反馈。
4. 在[契约测试](../../packages/contracts/test/contracts.test.ts)中添加实际 schema 失败后经 `validationIssues` 转换的断言，检查规则码、字段路径及不泄漏输入值。保留未登记规则降级为 `INVALID_VALUE` 的边界，并在[Web 错误与换语测试](../../apps/web/test/modernization.test.ts)中覆盖新增反馈。

前端字段校验和服务端输入错误都使用同一转换器，必须共同维护白名单与三语反馈。

排序校验的 `INVALID_SORT` 已按此流程接入；[分页契约测试](../../packages/contracts/test/pagination.test.ts)检查真实 schema 经转换后的规则码与路径，[分页集成测试](../../apps/api/test/list-pagination.test.ts)检查六类分页端点的 HTTP 错误，[Web 测试](../../apps/web/test/modernization.test.ts)检查三语展示。非法类型和字符串长度仍使用各自规则，具体边界见[查询契约](pagination.md)。

## 扩展与验证

新增业务错误同时修改产生端、本地化资源和失败恢复流程；客户端不得依赖翻译后的字符串判断业务。服务端 traceId 与点名 requestId 各自承担诊断和重试职责，不互相替代。

[契约测试](../../packages/contracts/test/contracts.test.ts) 断言校验输出无自然语言消息及提交内容；[API 测试](../../apps/api/test/integration.test.ts) 验证真实错误响应。运行方式见[测试指南](../standards/testing.md)。
