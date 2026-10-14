# 标识与数据库关联

[文档导航](../README.md) · [共享契约](contracts.md) · [发号能力](../backend/identifiers.md)

## 跨端表示

项目表主键使用服务端生成的正 63 位雪花 ID：41 位时间、10 位节点、12 位序列，epoch 固定 `2026-01-01T00:00:00.000Z`。算法内部使用 bigint，PostgreSQL 使用 BIGINT，公开能力与 HTTP/URL/浏览器状态统一使用十进制字符串。不能经过 Number、parseInt 或科学计数法转换，也不能直接 JSON 序列化 bigint。

[entityIdSchema](../../packages/contracts/src/common.ts) 负责语法及上限；[发号器](../../apps/api/src/platform/identifiers/index.ts) 负责节点、时钟和水位。默认节点 0 用于引导元数据，1 用于迁移，2 用于 seed，10 用于单机 API。运行节点需显式分配，不能重复启动同一节点。

## 无数据库外键

**不使用任何模块内或跨模块数据库外键，也不使用数据库级联、自动置空或模拟这些行为的触发器。** 主键、唯一约束、非空、字段 CHECK 和普通索引仍由数据库保证；关联 ID 仅是普通字段。

父资源存在性、归属、关联写入和删除影响由应用用例在同一事务和安全锁下显式维护。被使用的角色不可删除；删除班级/学生显式清理当前实体并置空历史来源引用，保留历史快照和幂等请求的历史班级标识。跨模块影响通过注入能力协作，不能跨模块访问表。

## 初始化与验证

项目尚未上线，采用全新迁移基线，不支持旧 UUID 库升级或旧客户端兼容。迁移、seed、API 必须识别基线；未知非空库拒绝操作。开发与验收使用新数据库，不能自动删除旧库。

[契约测试](../../packages/contracts/test/contracts.test.ts) 覆盖超过 JavaScript 安全整数的精确往返及非法表示；[数据库测试](../../apps/api/test/integration.test.ts) 另行验证外键数量为零、应用完整性、发号并发与节点生命周期。运行要求见[测试指南](../development/testing.md)。
