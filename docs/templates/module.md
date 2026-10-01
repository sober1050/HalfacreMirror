# 业务模块文档模板

[文档导航](../README.md) · [模板目录](README.md) · [交付标准](../development/documentation.md)

复制下列代码块到 `docs/modules/<业务名>.md`。源码与测试路径按仓库根目录填写；没有独立 API 或数据库时，删除不适用的表格行并解释依赖，不删除必需章节。

```markdown
# {{DOC_MODULE_NAME}}

[文档导航](../README.md) · [模块目录](README.md)

## 职责与边界

{{DOC_USERS_AND_PURPOSE}}

{{DOC_OWNERSHIP_AND_EXCLUSIONS}}

## 代码入口

| 职责     | 真实入口                                      | 使用者与责任          |
| -------- | --------------------------------------------- | --------------------- |
| 共享契约 | [契约](../../{{DOC_CONTRACT_SOURCE}})         | {{DOC_CONTRACT_ROLE}} |
| Web      | [页面](../../{{DOC_WEB_SOURCE}})              | {{DOC_WEB_ROLE}}      |
| 服务端   | [接口与业务操作](../../{{DOC_SERVER_SOURCE}}) | {{DOC_SERVER_ROLE}}   |

## 业务规则与流程

1. {{DOC_FLOW_START}}
2. {{DOC_FLOW_WRITE_AND_READ}}
3. {{DOC_FLOW_COMPLETE}}

{{DOC_INVARIANTS_STATES_AND_RETRY}}

## 数据与接口

{{DOC_MODEL_FIELDS_DEFAULTS_CONSTRAINTS_AND_DELETION}}

| 方法与路径               | 权限               | 请求及校验    | 成功响应       |
| ------------------------ | ------------------ | ------------- | -------------- |
| {{DOC_METHOD_AND_ROUTE}} | {{DOC_PERMISSION}} | {{DOC_INPUT}} | {{DOC_OUTPUT}} |

{{DOC_QUERY_SORT_AND_PAGINATION}}

## 权限与异常

{{DOC_AUTHENTICATION_OWNERSHIP_AND_VISIBILITY}}

| 场景                 | 错误响应或反馈         | 状态/事务影响与恢复 |
| -------------------- | ---------------------- | ------------------- |
| {{DOC_FAILURE_CASE}} | {{DOC_ERROR_CONTRACT}} | {{DOC_RECOVERY}}    |

## 使用与扩展

{{DOC_SUCCESS_EXAMPLE_WITH_CONTEXT}}

{{DOC_FAILURE_OR_BOUNDARY_EXAMPLE}}

{{DOC_EXTENSION_POINTS_AND_COMPATIBILITY}}

## 验证方式

| 真实测试入口                        | 运行命令             | 已编写覆盖与限制                 |
| ----------------------------------- | -------------------- | -------------------------------- |
| [行为测试](../../{{DOC_TEST_FILE}}) | {{DOC_TEST_COMMAND}} | {{DOC_TEST_COVERAGE_AND_LIMITS}} |

{{DOC_TEST_ENVIRONMENT_CLEANUP_AND_EXAMPLE_STATUS}}

## 维护清单

- {{DOC_CONTRACT_AND_CONSUMER_UPDATES}}
- {{DOC_SCHEMA_MIGRATION_AND_DATA_UPDATES}}
- {{DOC_UI_PERMISSION_AND_STATE_UPDATES}}
- {{DOC_TEST_DOCUMENTATION_AND_INDEX_UPDATES}}
```

本模板不是可执行示例。完成后的业务文档需要说明示例是否经过真实执行，并链接证据；所有模板提示必须替换为具体内容。
