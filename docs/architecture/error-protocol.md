# 跨端错误协议

[文档导航](../README.md) · [共享契约](contracts.md) · [后端错误能力](../backend/errors.md)

## 协议与责任

[ApiError](../../packages/contracts/src/errors.ts) 包含稳定 `code`、可选 `params/issues` 及服务端生成的 `traceId`。HTTP 状态保留认证、权限、输入、冲突、限流和内部失败语义。响应不包含 UI `message`、堆栈、SQL 或 Zod 原始解释。

业务层提供错误码和机器参数；HTTP 适配负责状态、关联标识和隐藏内部异常；[Web 错误适配](../../apps/web/src/common/errors.ts) 在当前语言下展示，未知 code 使用安全兜底。网络失败、非 JSON 响应和 Worker 错误同样转为机器对象。页面、列表及会话保存错误对象，切换语言无需重新请求即可更新现有反馈。

## 字段问题

`validationIssues` 把 Zod 错误转换为 `{ path, code, params? }`。路径只包含字符串或数字；限制值用 `min/max` 表达，禁止传入原始字段值。自定义规则必须使用明确的机器规则标识，并在三种语言资源中提供对应反馈。

## 扩展与验证

新增业务错误同时修改产生端、本地化资源和失败恢复流程；客户端不得依赖翻译后的字符串判断业务。服务端 traceId 与点名 requestId 各自承担诊断和重试职责，不互相替代。

[契约测试](../../packages/contracts/test/contracts.test.ts) 断言校验输出无自然语言消息及提交内容；[API 测试](../../apps/api/test/integration.test.ts) 验证真实错误响应。运行方式见[测试指南](../development/testing.md)。
