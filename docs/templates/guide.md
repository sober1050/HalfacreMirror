# 场景指南模板

[文档导航](../README.md) · [模板目录](README.md) · [文档规范](../standards/documentation.md)

复制下面的 Markdown 到 `docs/guides/<场景>.md`，填入当前仓库已实现的用法。指南组织步骤，不重复完整接口表；没有必要代码时用真实调用链接说明输入、输出和上下文。

```markdown
# {{DOC_SCENARIO}}

[文档导航](../README.md) · [场景目录](README.md)

## 适用场景

{{DOC_WHEN_AND_LIMITS}}

## 前置阅读

{{DOC_RULES_CAPABILITIES_AND_MODULES}}

## 操作步骤

{{DOC_STEPS_WITH_SOURCE_LINKS_AND_SHORT_EXAMPLES}}

## 常见错误

{{DOC_FAILURE_BOUNDARIES_AND_RECOVERY}}

## 完成检查

{{DOC_CHECKS_COMMANDS_AND_DOCUMENTATION_UPDATES}}
```

填写后替换全部 `{{DOC_*}}` 并登记到场景目录。节选标明来源及“未独立执行”；只有被测试直接执行的片段才可声明已验证。不可写入待定方案、任务进度或历史验收结果。
