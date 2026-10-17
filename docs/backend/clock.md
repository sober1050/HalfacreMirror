# 时钟与时间责任

[文档导航](../README.md) · [能力目录](README.md)

## 职责与边界

[Clock](../../apps/api/src/platform/clock/index.ts)提供可替换的当前时间与异步等待，供业务事件、会话期限和发号测试使用。PostgreSQL 时间点保存为 timestamptz，Redis 会话时间保存为毫秒时间戳，HTTP 响应输出带 Z 的 UTC ISO；ID 中的时间不代替事件字段。

## 公开接口

| 符号                        | 参数与返回            | 默认                       |
| --------------------------- | --------------------- | -------------------------- |
| `Clock.now()`               | 无参数，返回新的 Date | systemClock 使用系统时间   |
| `Clock.sleep(milliseconds)` | 返回 Promise<void>    | setTimeout 异步等待        |
| `systemClock`               | Clock 实例            | bootstrap 注入，无持久状态 |

## 使用示例

[会话存储](../../apps/api/src/modules/identity/sessions/store.ts)用 Clock 计算终端创建、token 到期与活动时间；[出勤服务](../../apps/api/src/modules/attendance/services/service.ts)注入 Clock 决定开始与完成时间；[审计服务](../../apps/api/src/modules/audit/services/service.ts)在公开能力委托的当前事务中记录事件时间。此处为真实消费者说明，不是独立示例执行声明。

## 状态与副作用

Node 入口设置 UTC，所有 PostgreSQL 连接设置会话 timezone=UTC。数据库 `created_at` 默认 now 仍由数据库负责；显式业务开始/完成/审计时间由 Clock 负责。浏览器随机抽取时间仍是客户端时钟，后端不重写或平移时区。

## 真实消费者

[Runtime](../../apps/api/src/platform/database/runtime.ts)持有 Clock，[发号器](../../apps/api/src/platform/identifiers/index.ts)接受测试假时钟，生产装配统一使用 systemClock。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)。

平台单测通过假时钟覆盖回拨和等待；集成测试检查服务器出勤开始/完成时间及持久化。前端跨时区格式化验收另见时间契约，不能由后端测试替代。

## 维护清单

- 新时间字段明确是时间点还是纯日期、来源是哪一个时钟。
- 时间点必须包含时区；纯日期不机械转换。
- 不手动补偿八小时时差，不使用 ID 推导业务日期。
