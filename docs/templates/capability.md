# 公共封装文档模板

[文档导航](../README.md) · [模板目录](README.md) · [交付标准](../development/documentation.md)

复制下列代码块到 `docs/components/<能力名>.md` 或 `docs/backend/<能力名>.md`。所属目录的相对路径都为 `README.md`。同一页可说明同一职责下的多个符号，接口表必须逐一覆盖。

```markdown
# {{DOC_CAPABILITY_NAME}}

[文档导航](../README.md) · [能力目录](README.md)

## 职责与边界

{{DOC_PURPOSE_OWNERSHIP_AND_LIMITS}}

源码：[公开入口](../../{{DOC_SOURCE_FILE}})。

## 公开接口

| 符号/参数             | 类型         | 必填/默认值                 | 行为、返回值和前置条件     |
| --------------------- | ------------ | --------------------------- | -------------------------- |
| {{DOC_PUBLIC_SYMBOL}} | {{DOC_TYPE}} | {{DOC_REQUIRED_OR_DEFAULT}} | {{DOC_INTERFACE_BEHAVIOR}} |

## 使用示例

{{DOC_MINIMAL_EXAMPLE_IMPORTS_CONTEXT_AND_RESULT}}

{{DOC_EXAMPLE_VERIFICATION_LEVEL_AND_EVIDENCE}}

## 状态与副作用

{{DOC_STATE_OWNER_LIFECYCLE_AND_SIDE_EFFECTS}}

{{DOC_LOADING_FAILURE_CANCEL_RETRY_AND_CLEANUP}}

{{DOC_RESOURCE_OR_ACCOUNT_SWITCH_BOUNDARY}}

## 真实消费者

| 调用方                | 实际源码                                  | 与封装的责任分工                |
| --------------------- | ----------------------------------------- | ------------------------------- |
| {{DOC_CONSUMER_NAME}} | [调用位置](../../{{DOC_CONSUMER_SOURCE}}) | {{DOC_CONSUMER_RESPONSIBILITY}} |

## 验证方式

| 测试文件                            | 运行命令             | 覆盖与未覆盖边界                 |
| ----------------------------------- | -------------------- | -------------------------------- |
| [验证入口](../../{{DOC_TEST_FILE}}) | {{DOC_TEST_COMMAND}} | {{DOC_TEST_COVERAGE_AND_LIMITS}} |

{{DOC_TEST_ENVIRONMENT_AND_SIDE_EFFECTS}}

## 维护清单

- {{DOC_INTERFACE_DEFAULTS_AND_EXAMPLES_UPDATE}}
- {{DOC_ALL_CONSUMERS_AND_SHARED_BEHAVIOR_CHECK}}
- {{DOC_TESTS_DOCUMENTATION_AND_INDEX_UPDATE}}
```

无状态或无副作用时仍要明确说明。仅链接源码不能代替参数和接入说明；链接消费者测试时说明其覆盖层级，不将它描述为该封装的专用单元测试。
