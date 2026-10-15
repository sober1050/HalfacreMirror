# 跨端错误协议

[文档导航](../README.md) · [共享契约](README.md) · [后端错误能力](../backend/errors.md)

## 协议与责任

[ApiError](../../packages/contracts/src/errors.ts) 包含稳定 `code`、可选 `params/issues` 及服务端生成的 `traceId`。HTTP 状态保留认证、权限、输入、冲突、限流和内部失败语义。响应不包含 UI `message`、堆栈、SQL 或 Zod 原始解释。

业务层提供错误码和机器参数；HTTP 适配负责状态、关联标识和隐藏内部异常；[Web 错误适配](../../apps/web/src/common/errors.ts) 在当前语言下展示，未知 code 使用安全兜底。网络失败、非 JSON 响应和 Worker 错误同样转为机器对象。页面、列表及会话保存错误对象，切换语言无需重新请求即可更新现有反馈。

## 字段问题

`validationIssues` 把 Zod 错误转换为 `{ path, code, params? }`。路径只包含字符串或数字；限制值用 `min/max` 表达，禁止传入原始字段值。

### 自定义规则接入

新增 Zod 自定义校验规则时，同时完成以下步骤：

1. 在自定义 issue 的 `params.rule` 中提供稳定机器规则码，不以 Zod `message` 作为协议。现有用法见[共享校验](../../packages/contracts/src/common.ts)。
2. 将规则码登记到[错误转换器](../../packages/contracts/src/errors.ts)的 `customRules` 白名单。未登记、缺失或非字符串的规则码都会转换为 `INVALID_VALUE`；只添加 refinement 和翻译不会保留新规则码。当前自定义规则转换只保留 path 和 code，不透传 issue 的其他 params。
3. 在简中、英文、日文资源中补齐 `errors.validation.<规则码>`。[ErrorContent](../../apps/web/src/components/ErrorContent.tsx)按字段 issue 的 code 选择该 key；当前语言缺少时可回退到后备语言，该 key 均不存在时显示通用请求失败反馈。
4. 在[契约测试](../../packages/contracts/test/contracts.test.ts)中添加实际 schema 失败后经 `validationIssues` 转换的断言，检查规则码、字段路径及不泄漏输入值。保留未登记规则降级为 `INVALID_VALUE` 的边界，并在[Web 错误与换语测试](../../apps/web/test/modernization.test.ts)中覆盖新增反馈。

前端字段校验和服务端输入错误都使用同一转换器，必须共同维护白名单与三语反馈。

## 扩展与验证

新增业务错误同时修改产生端、本地化资源和失败恢复流程；客户端不得依赖翻译后的字符串判断业务。服务端 traceId 与点名 requestId 各自承担诊断和重试职责，不互相替代。

[契约测试](../../packages/contracts/test/contracts.test.ts) 断言校验输出无自然语言消息及提交内容；[API 测试](../../apps/api/test/integration.test.ts) 验证真实错误响应。运行方式见[测试指南](../standards/testing.md)。
