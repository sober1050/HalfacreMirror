# 客户端时间格式化

[文档导航](../README.md) · [组件目录](README.md) · [时间契约](../architecture/time-and-timezones.md)

## 职责与边界

[date-time.ts](../../apps/web/src/common/date-time.ts)为不依赖 React 的格式化函数；[useFormatters](../../apps/web/src/hooks/useFormatters.ts)把当前语言和客户端时区注入页面。只负责显示，不修改原始时间、不生成服务端业务时间，也不将纯日期转换为时间点。

## 公开接口

| 接口                                                  | 参数、默认值和返回                                                                                               |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `clientTimeZone()`                                    | 从 Intl 读取当前 IANA 时区，无法读取时返回 UTC                                                                   |
| `formatDateTime(value, locale, timeZone?, dateOnly?)` | value 为 ISO 时间点或 null/undefined，locale 为支持语言；时区默认客户端、dateOnly 默认 false；返回本地化显示文本 |
| `useFormatters()`                                     | 返回 timeZone、date(value)、dateTime(value)；语言变化时重新生成对应 formatter                                    |

空值或非法时间显示 `—`，无效时区回退 UTC；dateOnly 只省略时间显示，不把输入当作纯日期。dateTime 同时显示时区名称，帮助辨认详情时间。

## 使用示例

[账户列表](../../apps/web/src/pages/accounts/AccountsPage.tsx)展示创建日期；[出勤页面](../../apps/web/src/pages/attendance/AttendancePage.tsx)和[随机舞台](../../apps/web/src/pages/random-roll-call/RandomRollCallPage.tsx)展示原始事件时间。[审计页面](../../apps/web/src/pages/audit/AuditPage.tsx)还明确标示筛选使用的客户端时区。这些消费者可构建，未另行声明独立文档代码片段已执行。

## 状态与副作用

纯函数没有存储或网络副作用。Hook 订阅语言，读取浏览器时区，不保存格式化结果。切换日语不会选择东京时区，组件保存的原始 ISO 值保持不变。

## 真实消费者

账户、出勤、随机点名与审计共用上述入口。新增时间显示应通过 date/dateTime 调用，不在页面写 `toLocaleString('zh-CN')` 或手动平移时差。

## 验证方式

[modernization.test.ts](../../apps/web/test/modernization.test.ts)验证 UTC、上海、东京、纽约跨日与夏令时、非法时区及空值；运行 `pnpm --filter @halfacre/web test`，无需数据库。浏览器布局见[测试指南](../development/testing.md)。

## 维护清单

- 新时间字段同步 UTC schema、持久化责任与显示消费者。
- 日期区间使用当地边界转换的 UTC 半开区间，不固定按 24 小时推算所有当地日界。
- 修改显示精度、时区标签及非法值行为时同步测试和文档。
