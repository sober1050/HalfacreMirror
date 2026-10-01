# 数据库、事务、迁移与初始化

[文档首页](../README.md) · [后端目录](README.md) · [模块目录](../modules/README.md)

## 连接与事务所有权

[createDatabase](../../apps/api/src/db/client.ts) 创建 `pg.Pool({ connectionString, max: 10 })`，将 [schema.ts](../../apps/api/src/db/schema.ts) 交给 Drizzle，并返回 `{ db, pool }`。

| 类型/调用         | 含义                                    | 生命周期                         |
| ----------------- | --------------------------------------- | -------------------------------- |
| `Database`        | `createDatabase` 返回的 Drizzle db 类型 | 应用或调用者持有                 |
| `Transaction`     | `db.transaction` 回调获得的 tx 类型     | 回调正常结束提交，抛错回滚       |
| `Connection`      | `Database \| Transaction`               | 统一查询参数，不自动保证在事务内 |
| `buildApp`        | 创建应用连接池                          | Fastify `onClose` 关闭 pool      |
| `seedDatabase`    | 自己创建连接并开启事务                  | finally 关闭 pool                |
| `migrateDatabase` | 自建 max=1 的 pg 池和 client            | finally 释放 client、关闭 pool   |

[store.ts](../../apps/api/src/store.ts) 和 [classes.ts](../../apps/api/src/classes.ts) 操作接收 `Connection`；[attendance.ts](../../apps/api/src/attendance.ts) 的写操作明确要求 `Transaction`。普通 HTTP 写操作由 `app.ts` 的 `mutate` 建立事务并获得全局安全锁。不要在需要一致性的子操作中改用另一个 db 连接，或把 `Connection` 类型等同于已持锁事务。

## 当前表与约束

Drizzle schema 包含 **10 张业务表**，另有迁移器管理的 `schema_migrations`，合计 11 张应用相关表。下面按 SQL 列名列出关键结构；真实定义以 [schema.ts](../../apps/api/src/db/schema.ts) 和 [SQL 迁移](../../apps/api/migrations/) 为准。

| 表                          | 关键字段                                                                                                                            | 主键、约束与索引                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `accounts`                  | UUID `id`、`username varchar(40)`、`display_name varchar(60)`、`password_hash text`、`status varchar(8)`、`created_at`              | id 主键；username 唯一且必须小写；status 仅 active/disabled，默认 active                                                  |
| `roles`                     | UUID `id`、`code varchar(40)`、`name varchar(40)`、`description varchar(200)`、`built_in boolean`                                   | id 主键；code 唯一；说明默认空，built_in 默认 false                                                                       |
| `account_roles`             | `account_id`、`role_id`                                                                                                             | 联合主键；role_id 索引                                                                                                    |
| `role_menus`                | `role_id`、`menu_id varchar(40)`                                                                                                    | 联合主键；menu_id CHECK 限于代码支持的六个菜单                                                                            |
| `sessions`                  | `token_hash varchar(64)`、`account_id`、`expires_at`、`created_at`                                                                  | token_hash 主键；account_id 与 expires_at 各有索引                                                                        |
| `classes`                   | UUID `id`、`owner_id`、`name varchar(60)`、`created_at`                                                                             | id 主键；name trim 后非空；owner_id 索引                                                                                  |
| `students`                  | UUID `id`、identity `sort_order`、`class_id`、`student_number varchar(40)`、`name varchar(60)`、`notes varchar(500)`、`created_at`  | id 主键；name trim 后非空；class_id 索引；学号/备注默认空，无姓名/学号唯一约束                                            |
| `attendance_sessions`       | UUID `id`、`owner_id`、可空 `class_id`、`class_name varchar(60)`、`started_at`、可空 `completed_at`                                 | id 主键；owner_id+started_at 索引；`completed_at IS NULL` 时 class_id 部分唯一索引                                        |
| `attendance_entries`        | UUID `id`、`session_id`、可空 `student_id`、学号/姓名快照、`sort_order integer`、`status varchar(7)`、`absence_reason varchar(500)` | id 主键；session_id+sort_order 唯一；student_id 索引；状态限 pending/present/absent，默认 pending；非 absent 时原因必须空 |
| `attendance_start_requests` | `owner_id`、`request_id`、原 `class_id`、`session_id`                                                                               | owner_id+request_id 联合主键；原 class_id 无外键，保留幂等请求目标                                                        |
| `schema_migrations`         | `name text`、`checksum text`、`applied_at`                                                                                          | name 主键；迁移器创建，不在 Drizzle schema 中                                                                             |

业务实体 UUID 默认 `gen_random_uuid()`；创建时间和点名开始时间为 PostgreSQL `timestamptz`，默认 `now()`。`sessions.expires_at` 由登录操作计算，点名完成时间由完成操作写入 `clock_timestamp()`。`students.sort_order` 为数据库生成 identity，点名条目 sort_order 为开始时按名册生成的顺序索引，不能互换。

### 外键关系与删除行为

| 父项被删除         | 关系行为                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------- |
| account            | 级联删除 account_roles、sessions、classes、attendance_sessions、attendance_start_requests |
| role               | 有 account_roles 引用时 RESTRICT；role_menus 级联删除                                     |
| class              | students 级联删除；attendance_sessions.class_id 置 null                                   |
| student            | attendance_entries.student_id 置 null                                                     |
| attendance session | attendance_entries 与 attendance_start_requests 级联删除                                  |

这是数据库行为，不能理解为已有删除账户或删除点名的 HTTP 接口；当前没有这两个 API。班级和学生可以删除，但点名历史保留班名、姓名、学号快照。菜单 ID 没有独立菜单表，由 CHECK 与代码枚举约束。

约束只覆盖一部分业务规则：至少保留一个启用管理员、资源归属、完成前无 pending 等由应用事务检查；不是数据库触发器或 RLS 策略。学生和点名的归属规则见 [授权](authorization.md#资源归属与委派边界)。

## 版本化迁移

[migrateDatabase](../../apps/api/src/db/migrate.ts) 由 [scripts/migrate.ts](../../apps/api/scripts/migrate.ts) 调用，根命令为 `pnpm db:migrate`。

1. 开启事务，取得 `pg_advisory_xact_lock(184371, 2)`，创建迁移记录表（若不存在）。
2. 从 `apps/api/migrations/` 读取名称匹配数字开头且以 `.sql` 结束的文件，按名称排序。
3. 为文件原始内容计算 SHA-256。已记录且 checksum 相同则跳过；不同则抛错并回滚。
4. 新文件执行后记录文件名和摘要；整轮成功后提交，任一异常回滚本轮。

已有版本：

| 迁移                                                                                     | 内容                                                                   |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [0001_initial.sql](../../apps/api/migrations/0001_initial.sql)                           | 账户、角色、角色菜单、会话                                             |
| [0002_classes.sql](../../apps/api/migrations/0002_classes.sql)                           | 班级/学生、扩展菜单 CHECK，并向现有内建 admin/teacher 授予 classes     |
| [0003_student_import_order.sql](../../apps/api/migrations/0003_student_import_order.sql) | 学生 identity sort_order，保留导入行序                                 |
| [0004_attendance.sql](../../apps/api/migrations/0004_attendance.sql)                     | 三张点名表、扩展菜单 CHECK，并向现有内建 admin/teacher 授予 attendance |

修改数据库必须新增顺序编号迁移，并同步 Drizzle schema；不要改已执行文件，包括仅改 SQL 注释或格式也会改变 checksum。当前迁移器没有 down 回滚命令、自动差异生成或自动删除迁移记录机制。迁移锁与业务安全锁使用不同 key，不能假设执行迁移时所有 HTTP 写请求自动停住。

## 种子与默认授权

[seedDatabase](../../apps/api/src/db/seed.ts) 由 [scripts/seed.ts](../../apps/api/scripts/seed.ts) 调用，根命令为 `pnpm db:seed`。它在数据库事务和 `lockSecurity(184371, 1)` 内：

1. 以 code 唯一性创建缺失的内建 `admin` / `teacher`；若已有同 code 角色却非 builtIn，则报错。
2. admin 补齐全部代码菜单，teacher 补入 workspace；**仅本次新建 teacher** 时额外授予 classes 和 attendance。
3. 规范化管理员登录名后，若同名账户已存在，保留其密码、状态和角色关联并返回 `existing`；不会强制将此账户重新提升为管理员。
4. 首次建账户要求有效 `ADMIN_PASSWORD`，无默认密码；哈希后创建账户并关联 admin，返回 `created`。

已有环境获得新增默认工具权限靠新迁移；seed 重跑不会恢复曾被撤销的教师 classes/attendance 权限。工作台和管理员全部菜单属于固定规则，应与这一保留撤销原则分开理解。

## 测试依据与扩展检查

[integration.test.ts](../../apps/api/test/integration.test.ts) 在 setup 中执行迁移两次，beforeEach 对专用测试库执行 `TRUNCATE ... CASCADE`；还包含 seed 不改密码/关联、权限撤销后重跑 seed、不影响历史点名等断言。没有配置 `TEST_DATABASE_URL` 时整组数据库测试跳过，不能用普通测试退出成功证明迁移和约束已跑过。

新增字段或关系时检查：schema/新 SQL 迁移、默认值和现存数据、查询呈现字段、共享输入/响应、所有消费者及删除/快照行为。运行环境、数据库名称保护和测试清理要求见 [测试指南](../development/testing.md)。

[返回后端目录](README.md) · [返回文档首页](../README.md) · [授权与事务](authorization.md)
