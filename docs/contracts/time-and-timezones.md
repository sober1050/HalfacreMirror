# 时间与时区契约

[文档导航](../README.md) · [共享契约](README.md) · [Clock 能力](../backend/clock.md)

## 时间点与显示

Node API、迁移、seed 和 PostgreSQL 会话使用 UTC；数据库时间点使用 `timestamptz`，响应由 [UTC 时间 schema](../../packages/contracts/src/common.ts) 校验为带 `Z` 的 ISO 字符串。共享时间契约最多接受三位小数秒，即毫秒精度；不带小数秒及一、二、三位小数秒均有效。时间点输入必须带 `Z` 或明确的时区偏移，不接收含糊的本地时间字符串。`instantSchema` 保留合法输入原文，仓储再用 `new Date` 解析，输出时用 `toISOString()` 表达为 UTC。超过三位小数秒的请求输入返回 `400 VALIDATION_FAILED` 与 `INVALID_FORMAT` 字段问题，不能截断后继续查询；UTC 响应 schema 同样限制到毫秒精度。

[日期纯函数](../../apps/web/src/common/date-time.ts) 和 [useFormatters](../../apps/web/src/hooks/useFormatters.ts) 使用 `Intl.DateTimeFormat` 换算客户端当地时间，统一显示 `YYYY:MM:DD HH:mm:ss`（24 小时制、精确到秒）。所有语言沿用这一格式，界面不显示时区名称、UTC 偏移或 ISO 字符串；日语不会改变客户端时区。无法识别时区时回退 UTC。页面状态与 `time` 元素的 `dateTime` 属性保留原始时间点，不存格式化结果，不手动加减八小时。

## 责任来源

业务用例通过注入的 Clock 取时间；数据库默认值由数据库时钟产生；日志时间归日志系统；随机抽取的 `drawnAt` 来自浏览器并保存为 UTC ISO。雪花 ID 的时间部分不代替业务时间字段。纯日期与时间点不同，不机械转成 UTC。

审计日期筛选把客户端当地边界转为 UTC 半开区间；夏令时地区不能用固定 24 小时计算所有当地日界。

## 验证

[契约测试](../../packages/contracts/test/contracts.test.ts) 验证带时区输入与 UTC 响应；Web 单元测试及浏览器验收覆盖 UTC、上海、东京、跨日、空值、非法值和夏令时。具体入口和环境见[测试指南](../standards/testing.md)，没有执行过的场景不能作为完成依据。
