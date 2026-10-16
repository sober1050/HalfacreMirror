# 客户端时间格式化

[文档导航](../README.md) · [前端公共能力](README.md) · [时间契约](../contracts/time-and-timezones.md)

## 职责与边界

[date-time.ts](../../apps/web/src/common/date-time.ts)为不依赖 React 的格式化函数；[useFormatters](../../apps/web/src/hooks/useFormatters.ts)把客户端时区注入页面。所有语言统一显示 `YYYY:MM:DD HH:mm:ss`，使用 24 小时制并补齐两位月、日、时、分、秒，不显示时区名称或 UTC 偏移。只负责显示，不修改原始时间、不生成服务端业务时间，也不将纯日期转换为时间点。

## 公开接口

| 接口                               | 参数、默认值和返回                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| `clientTimeZone()`                 | 从 Intl 读取当前 IANA 时区，无法读取时返回 UTC                                       |
| `formatDateTime(value, timeZone?)` | value 为 ISO 时间点或 null/undefined；时区默认客户端；返回固定格式的当地日期时间文本 |
| `useFormatters()`                  | 返回 dateTime(value)，按当前客户端时区展示时间点                                     |

空值或非法时间显示 `—`，无效时区回退 UTC。时区仅参与换算，不进入显示文本或列标题；`time` 元素的 `dateTime` 属性仍保留原始 ISO 时间点。

审计日期筛选使用 Ant Design `DatePicker` 的 `showTime`，按浏览器本地时区显示和输入 `YYYY:MM:DD HH:mm:ss`。选择器复用入口的主题与三语 locale；移动端将日期和时间面板上下排列，并限制弹层高度以保留滚动。选择器值与严格格式解析由 Day.js 提供，查询转换和输入草稿归审计页面所有，不属于上述显示函数的职责。

## 使用示例

[账户列表](../../apps/web/src/pages/accounts/AccountsPage.tsx)展示完整创建时间；[出勤页面](../../apps/web/src/pages/attendance/AttendancePage.tsx)、[点名详情](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx)、[随机舞台](../../apps/web/src/pages/random-roll-call/RandomRollCallPage.tsx)和[审计页面](../../apps/web/src/pages/audit/AuditPage.tsx)统一展示当地事件时间。审计筛选在提交时严格解析输入框中当前可见的草稿，将有效的当地时间转换为 UTC 查询参数；非法或不完整文本保留供修改并阻止查询，不回退使用上次有效值。清空字段移除对应条件，重置同时清除日期草稿。这里链接真实消费者，不另行声明独立文档代码片段已执行。

## 状态与副作用

纯函数没有存储或网络副作用。Hook 读取浏览器时区，不保存格式化结果。界面语言不改变时间格式或时区，切换日语不会选择东京时区，组件保存的原始 ISO 值保持不变。

## 真实消费者

账户、出勤、随机点名与审计共用上述入口；[登录设备](../../apps/web/src/components/SessionDevices/SessionDevices.tsx)同样用 dateTime 显示登录、最近活动和有效期。新增时间点显示应通过 dateTime 调用，不在页面直接显示 ISO、写 `toLocaleString('zh-CN')` 或手动平移时差。版权年份等非时间点字段维持自身语义。

## 验证方式

[modernization.test.ts](../../apps/web/test/modernization.test.ts)验证固定格式、UTC、上海、东京、加德满都、纽约跨日与夏令时、跨年、非法时区及空值；运行 `pnpm --filter @halfacre/web test`，无需数据库。[审计日期浏览器测试](../../tests/browser/audit-filters.spec.ts)使用模拟接口覆盖选择器弹层、当地时间转换、非法或不完整输入拦截、清空与重置；桌面和手机布局的运行方式见[测试指南](../standards/testing.md)。

## 维护清单

- 新时间字段同步 UTC schema、持久化责任与显示消费者。
- 日期区间使用当地边界转换的 UTC 半开区间，不固定按 24 小时推算所有当地日界。
- 修改固定显示格式、时区换算及非法值行为时同步测试和文档。
