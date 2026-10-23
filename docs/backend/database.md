# 数据库、基线与初始化

[文档首页](../README.md) · [后端目录](README.md) · [发号](identifiers.md)

## 职责与边界

[数据库连接](../../apps/api/src/platform/database/client.ts)提供 UTC 连接池和 Drizzle；[基线验证](../../apps/api/src/platform/database/baseline.ts)拒绝旧库、错误 lineage 与外键。仅支持当前 RBAC 雪花 ID 数据库基线，不提供旧菜单数据库、UUID 数据、旧授权 URL 或旧浏览器进度兼容。不兼容的旧本地库不会自动删除或迁移；已有当前 RBAC 基线的数据库通过新增顺序迁移升级，开发与验收环境分别隔离。

Drizzle ORM 锁定为 0.45.2，修复 [CVE-2026-39356](https://github.com/drizzle-team/drizzle-orm/security/advisories/GHSA-gpj5-g38j-94v9) 中 SQL 标识符及别名的引号转义。动态排序仍须将协议字段映射到明确的列对象，数据值继续使用参数绑定，不将请求原文拼接为 SQL。

## 公开接口

| 符号                                                  | 参数/返回值                                                                                               | 生命周期                                   |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `createDatabase(databaseUrl, reportIdleError?)`       | 返回 db 和 pool；可选回调只接收安全诊断                                                                   | 始终监听池 error，调用者最终 `pool.end()`  |
| `migrateDatabase(databaseUrl, directory?)`            | Promise<void>，默认源码迁移目录                                                                           | 拥有迁移锁、连接与迁移发号节点             |
| `assertCurrentDatabase(client)`                       | 接受可 query 的连接/池                                                                                    | 核对基线固定 SHA、必需迁移记录和零外键     |
| `seedDatabase(databaseUrl, username?, password?)`     | 默认用户名 admin；返回 created/existing                                                                   | 自有连接、节点 2、持锁事务；拒绝不兼容库   |
| `insertInBatches(connection, table, rows, batchSize)` | 所有参数必填；`Connection`、`PgTable`、只读 `InferInsertModel<Table>[]`、正安全整数；返回 `Promise<void>` | 业务指定批大小；顺序写入，事务由调用方拥有 |

连接、基线与初始化接口由 bootstrap、迁移/seed CLI 或测试环境拥有，业务模块通过注入 Runtime 工作，不为一个请求另建连接池。分批插入由本模块仓储使用当前连接调用。`assertCurrentDatabase` 验证当前必需基线，逐文件 checksum 检查由迁移器负责，不能把启动检查当成迁移执行。

`Connection`、`Transaction` 为平台/仓储内部类型，不能进入业务模块 public.ts。跨模块使用[不透明上下文](transactions.md)。[entityId 列适配](../../apps/api/src/platform/database/columns.ts)令 BIGINT 全程作为十进制字符串，禁止 Number 转换。

## 使用示例

[迁移 CLI](../../apps/api/scripts/migrate.ts)先加载显式环境再迁移，[seed CLI](../../apps/api/scripts/seed.ts)只在兼容新库上初始化；生产构建提供 `dist/migrate.js`、`dist/seed.js` 和 `dist/migrations/`。运行进程、迁移及 seed 重新取得发号节点时，都会按[发号水位](identifiers.md#状态与副作用)等待墙钟越过旧预留范围；每次定时器唤醒重算剩余等待，提前唤醒不当作回拨，原有 2000ms 差距/单调预算及墙钟倒退保护保持。命令本身会改配置指向的新库，不能用运行库替代测试库。本页不声称命令示例已独立执行。

[学生导入仓储](../../apps/api/src/modules/classes/repositories/repository.ts)在服务已验证整批人数和班级容量后，传入当前事务连接、students 表、已分配 ID 的行数组和批大小 500。[点名仓储](../../apps/api/src/modules/attendance/repositories/repository.ts)传入 attendanceEntries 表、全部快照行和批大小 500；点名主记录及幂等映射沿用同一事务。两者都是实际调用路径，不是独立执行的文档片段。

## 状态与副作用

### 分批插入

[insertInBatches](../../apps/api/src/platform/database/batch-insert.ts)只负责普通行的分批 INSERT。批大小没有默认值，由调用业务显式决定，与每次 HTTP 导入数量、班级容量等业务限制分别维护。输入行按原顺序切片，每批完成后执行下一批；空数组在参数校验通过后直接完成，不执行 SQL，也不修改输入数组。

`batchSize` 为非正数、小数、非安全整数时抛出 `RangeError('INVALID_BATCH_SIZE')`。方法按目标表全部列数，以每列至多一个绑定参数保守计算 `floor(65535 / 列数)`；超过该批大小时在任何 INSERT 之前抛出 `RangeError('BATCH_INSERT_PARAMETER_LIMIT_EXCEEDED')`。不自动改小调用方给出的批大小。适用数据为 `InferInsertModel<Table>` 普通值；带额外绑定参数的 SQL 表达式、自定义 SQL 默认表达式、冲突处理和 returning 不属于此封装的接口。

方法不创建连接或事务、不提交、不重试，当前批次失败时立即向调用方抛出错误并停止后续批次。只有传入同一事务连接并让异常传出事务回调，才能保证前面批次和其他业务写入一起回滚；传入普通连接不保证跨批次原子性。业务写入仍须先通过 `mutate` 的鉴权、安全锁及用例校验；批量方法不承担人数、归属或权限检查。

### 新基线

[0001_platform.sql](../../apps/api/migrations/0001_platform.sql)创建发号状态和迁移登记；[0002_business.sql](../../apps/api/migrations/0002_business.sql)创建身份、班级、出勤表；[0003_audit.sql](../../apps/api/migrations/0003_audit.sql)创建审计；[0004_resource_presentation.sql](../../apps/api/migrations/0004_resource_presentation.sql)为已有 RBAC 资源补充 icon_key，并仅把自动生成的接口地址名称替换为功能翻译 key，保留自定义名称、角色关联和业务历史。[0005_redis_sessions.sql](../../apps/api/migrations/0005_redis_sessions.sql)增加账户 credential_revision、身份投影版本与事务 outbox，删除旧 PostgreSQL sessions 表；旧单 token 登录在切换时失效，不转换为双 token。所有表以雪花 BIGINT 为主键，保留关系组合唯一性、outbox revision 唯一性和请求幂等唯一性。`request_id` 仍为客户端 UUID，学生 `sort_order` 仍为排序 identity。

[0006_resource_blank_bindings.sql](../../apps/api/migrations/0006_resource_blank_bindings.sql)仅将已有资源的 `path = ''`、`url = ''` 更新为 NULL，使历史数据符合[资源绑定空值契约](../modules/resources.md#数据与接口)。它不修改表结构、资源 ID 或角色关联，也不改变 Redis 权限派生与增量同步语义。升级时先停止 API，执行迁移，再启动新版 API，具体步骤见[发布手册](../operations/release.md#发布步骤)。

所有模块内及跨模块均禁止 FOREIGN KEY、REFERENCES、数据库级联、SET NULL 与模拟级联触发器。只保留主键、唯一约束、普通索引和业务 CHECK。模型分别由[身份](../../apps/api/src/modules/identity/models/schema.ts)、[班级](../../apps/api/src/modules/classes/models/schema.ts)、[出勤](../../apps/api/src/modules/attendance/models/schema.ts)、[审计](../../apps/api/src/modules/audit/models/schema.ts)拥有。

### 迁移执行

[迁移器](../../apps/api/src/platform/database/migrate.ts)以 session advisory lock `(184371,2)` 串行整轮操作。首次引导只接受 public 下没有表、视图、物化视图、序列等持久关系的空库；发现旧非空库直接拒绝并保留对象。

首次元数据 DDL、引导节点水位与首条迁移记录原子提交后，才打开独立发号连接，确保其能够读取元数据。后续迁移先从已提交水位覆盖的范围中取得 ID，再开始逐文件迁移事务；水位由发号连接独立提交，迁移回滚不回收已发 ID。发号范围的预留规则见[发号能力](identifiers.md#状态与副作用)。

每个迁移事务执行 SQL 并记录 name/checksum/applied_at；重跑核对原文 SHA，未知或被修改的已登记文件拒绝继续。没有自动 down 命令。

### 应用维护关系

班级删除在同一安全锁事务内通知出勤能力，将历史 classId、studentId 置空，再删除本班学生和班级；学生删除先置空历史 studentId。历史姓名、学号、班名、时间和结果保留。start request 的原 classId 始终保留，保证删除班级后重试仍定位原记录。角色被账户引用时拒绝删除；删除角色时先清理该角色的 role_resources。删除资源定义则不同：仅有子节点时拒绝，允许删除被角色引用的叶子，只删除 resources 行并保留 role_resources 原始关联，直到显式保存角色授权清理。

所有业务写入先检查可信身份与父资源存在性、归属；数据库安全锁串行父删除与子创建，避免没有数据库外键时的检查/写入竞态。账户、角色和资源管理在同一数据库快照中重建管理范围，并将权限变更同事务写入 outbox；普通接口按已应用的 Redis 投影鉴权，提交到发布之间允许旧权限短暂生效。当前无账户删除或出勤记录删除 API，不增加隐含清理路径。直接 SQL 绕过应用不保证这些关系，运维不得随意删业务记录。

### Seed

[seed 装配](../../apps/api/src/bootstrap/seed.ts)在基线验证后调用[身份初始化](../../apps/api/src/modules/identity/repositories/seed.ts)。新库创建资源目录、内建角色及初始资源关联；重复初始化不改写现有资源目录或补回已撤销的授权。已有同名账户保留密码、状态及角色，首次创建要求显式有效管理员密码，无默认密码。真正新增的账户、角色和资源在同一事务中写入投影 outbox；重复初始化未改变业务时不推进版本。seed 和迁移只读取数据库连接配置，不要求 Redis 在线或提供回执密钥；API 启动再执行[投影初始化和增量发布](redis-projection.md)。

## 真实消费者

[应用装配](../../apps/api/src/bootstrap/application.ts)管理运行池；各模块仓储只访问自己的模型。[Runtime](../../apps/api/src/platform/database/runtime.ts)组合配置、Clock、发号器和事务管理器；不包含其他业务模块。

分批插入目前由学生导入和点名快照两个仓储消费；表仍属于各自模块，helper 不拥有业务表，也不跨模块获取私有模型。调用点与输入说明见本页使用示例。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)、[Redis 投影集成测试](../../apps/api/test/identity-projection.test.ts)。

平台测试在无需数据库的 `pnpm --filter @halfacre/api test:unit` 中验证带引号标识符和别名的 SQL 生成结果，以及别名查询的数据值参数绑定；这项回归不执行 SQL，不替代真实数据库验收。

`pnpm test:integration` 新建唯一 `_test` 库，验证空库安装、重复迁移、全部主键 BIGINT、零外键、错误基线拒绝、引导故障回滚、事务清理和历史快照。测试清理显式列出所有业务表，不使用 CASCADE；测试套件串行执行。恢复制品演练由独立发布测试负责。

平台单测通过模拟查询执行验证调用方批大小、顺序、空数组、非法批大小、参数预算和失败停止；它不证明数据库事务行为。集成测试验证 1000 人导入与点名完整性、10923 人历史名册快照跨越原参数上限，以及学生导入和点名快照的第二批失败时前面批次与主记录全部回滚。

## 维护清单

- 基线发布后的变更新增顺序迁移，保留已应用文件内容与 SHA。
- 新表需要雪花主键、明确模块所有者、存在性/删除用例和并发测试，禁止数据库外键。
- 发号状态不随逐例业务表清理重置；备份恢复需同时保留元数据水位。
- 批量接口变化同步学生导入和点名仓储；新增消费者明确批大小、事务归属、参数预算及失败恢复，不能把 SQL 分批当作业务容量校验。
