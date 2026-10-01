# 数据库、事务、迁移与初始化

[文档首页](../README.md) · [后端目录](README.md) · [模块目录](../modules/README.md)

## 职责与边界

数据库封装负责连接、类型化查询、事务、版本化迁移和初始化。入口为 [`client.ts`](../../apps/api/src/db/client.ts)、[`migrate.ts`](../../apps/api/src/db/migrate.ts)、[`seed.ts`](../../apps/api/src/db/seed.ts)。业务归属与授权由应用操作负责；Connection 类型不代表已持锁，数据库没有自动替代业务权限检查的 RLS 策略。

## 公开接口

| 导出                                                       | 参数 / 返回值                           | 调用责任                                 |
| ---------------------------------------------------------- | --------------------------------------- | ---------------------------------------- |
| `createDatabase(databaseUrl)`                              | URL 字符串，返回 `{ db, pool }`         | 调用者拥有 pool 并最终 end               |
| `Database` / `Transaction` / `Connection`                  | Drizzle db、事务 tx、二者联合类型       | Connection 不保证已在事务内              |
| `migrateDatabase(databaseUrl)`                             | 返回 `Promise<void>`，失败抛错          | 显式运行版本化 SQL，函数管理自己的连接   |
| `seedDatabase(databaseUrl, username = 'admin', password?)` | 返回 `Promise<'created' \| 'existing'>` | 首次创建要求合法密码；函数管理事务和连接 |

Schema 导出 accounts、roles、accountRoles、roleMenus、sessions、classes、students、attendanceSessions、attendanceEntries、attendanceStartRequests，定义见 [`schema.ts`](../../apps/api/src/db/schema.ts)；每张表的字段及约束见“状态与副作用”。

## 使用示例

以下说明真实 CLI 调用顺序，未作为独立示例执行；命令会修改所配置的数据库。

```bash
pnpm db:migrate
pnpm db:seed
```

[`scripts/migrate.ts`](../../apps/api/scripts/migrate.ts) 通过 readConfig 读取 DATABASE_URL，传给 migrateDatabase；成功返回 void，失败抛错并使命令失败。[`scripts/seed.ts`](../../apps/api/scripts/seed.ts) 再把相同连接、ADMIN_USERNAME 和 ADMIN_PASSWORD 传给 seedDatabase，根据 created/existing 打印初始化结果；既有账户分支保留密码与关联。迁移和 seed 分别拥有事务，前一个命令成功不代表后一个命令成功。

HTTP 中的实际组合见 [`app.ts`](../../apps/api/src/app.ts)：buildApp 持有 createDatabase 返回的连接，mutate 将同一个 tx 传入业务函数，应用关闭时释放 pool。

## 状态与副作用

### 连接与事务所有权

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

### 当前表与约束

Drizzle schema 包含 **10 张业务表**，另有迁移器管理的 `schema_migrations`，合计 11 张应用相关表。下面按 SQL 列名列出关键结构；真实定义以 [schema.ts](../../apps/api/src/db/schema.ts) 和 [SQL 迁移](../../apps/api/migrations/) 为准。

| 表                          | 关键字段                                                                                                                            | 主键、约束与索引                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `accounts`                  | UUID `id`、`username varchar(40)`、`display_name varchar(60)`、`password_hash text`、`status varchar(8)`、`created_at`              | id 主键；username 唯一且必须小写；status 仅 active/disabled，默认 active                                                  |
| `roles`                     | UUID `id`、`code varchar(40)`、`name varchar(40)`、`description varchar(200)`、`built_in boolean`                                   | id 主键；code 唯一；说明默认空，built_in 默认 false                                                                       |
| `account_roles`             | `account_id`、`role_id`                                                                                                             | 联合主键；role_id 索引                                                                                                    |
| `role_menus`                | `role_id`、`menu_id varchar(40)`                                                                                                    | 联合主键；menu_id CHECK 限于代码支持的七个菜单                                                                            |
| `sessions`                  | `token_hash varchar(64)`、`account_id`、`expires_at`、`created_at`                                                                  | token_hash 主键；account_id 与 expires_at 各有索引                                                                        |
| `classes`                   | UUID `id`、`owner_id`、`name varchar(60)`、`created_at`                                                                             | id 主键；name trim 后非空；owner_id 索引                                                                                  |
| `students`                  | UUID `id`、identity `sort_order`、`class_id`、`student_number varchar(40)`、`name varchar(60)`、`notes varchar(500)`、`created_at`  | id 主键；name trim 后非空；class_id 索引；学号/备注默认空，无姓名/学号唯一约束                                            |
| `attendance_sessions`       | UUID `id`、`owner_id`、可空 `class_id`、`class_name varchar(60)`、`started_at`、可空 `completed_at`                                 | id 主键；owner_id+started_at 索引；`completed_at IS NULL` 时 class_id 部分唯一索引                                        |
| `attendance_entries`        | UUID `id`、`session_id`、可空 `student_id`、学号/姓名快照、`sort_order integer`、`status varchar(7)`、`absence_reason varchar(500)` | id 主键；session_id+sort_order 唯一；student_id 索引；状态限 pending/present/absent，默认 pending；非 absent 时原因必须空 |
| `attendance_start_requests` | `owner_id`、`request_id`、原 `class_id`、`session_id`                                                                               | owner_id+request_id 联合主键；原 class_id 无外键，保留幂等请求目标                                                        |
| `schema_migrations`         | `name text`、`checksum text`、`applied_at`                                                                                          | name 主键；迁移器创建，不在 Drizzle schema 中                                                                             |

业务实体 UUID 默认 `gen_random_uuid()`；创建时间和点名开始时间为 PostgreSQL `timestamptz`，默认 `now()`。`sessions.expires_at` 由登录操作计算，点名完成时间由完成操作写入 `clock_timestamp()`。`students.sort_order` 为数据库生成 identity，点名条目 sort_order 为开始时按名册生成的顺序索引，不能互换。

#### 外键关系与删除行为

| 父项被删除         | 关系行为                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------- |
| account            | 级联删除 account_roles、sessions、classes、attendance_sessions、attendance_start_requests |
| role               | 有 account_roles 引用时 RESTRICT；role_menus 级联删除                                     |
| class              | students 级联删除；attendance_sessions.class_id 置 null                                   |
| student            | attendance_entries.student_id 置 null                                                     |
| attendance session | attendance_entries 与 attendance_start_requests 级联删除                                  |

这是数据库行为，不能理解为已有删除账户或删除点名的 HTTP 接口；当前没有这两个 API。班级和学生可以删除，但点名历史保留班名、姓名、学号快照。菜单 ID 没有独立菜单表，由 CHECK 与代码枚举约束。

约束只覆盖一部分业务规则：至少保留一个启用管理员、资源归属、完成前无 pending 等由应用事务检查；不是数据库触发器或 RLS 策略。学生和点名的归属规则见 [授权](authorization.md#资源归属与委派边界)。

### 版本化迁移

[migrateDatabase](../../apps/api/src/db/migrate.ts) 由 [scripts/migrate.ts](../../apps/api/scripts/migrate.ts) 调用，根命令为 `pnpm db:migrate`。

1. 开启事务，取得 `pg_advisory_xact_lock(184371, 2)`，创建迁移记录表（若不存在）。
2. 从 `apps/api/migrations/` 读取名称匹配数字开头且以 `.sql` 结束的文件，按名称排序。
3. 为文件原始内容计算 SHA-256。已记录且 checksum 相同则跳过；不同则抛错并回滚。
4. 新文件执行后记录文件名和摘要；整轮成功后提交，任一异常回滚本轮。

已有版本：

| 迁移                                                                                       | 内容                                                                                     |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| [0001_initial.sql](../../apps/api/migrations/0001_initial.sql)                             | 账户、角色、角色菜单、会话                                                               |
| [0002_classes.sql](../../apps/api/migrations/0002_classes.sql)                             | 班级/学生、扩展菜单 CHECK，并向现有内建 admin/teacher 授予 classes                       |
| [0003_student_import_order.sql](../../apps/api/migrations/0003_student_import_order.sql)   | 学生 identity sort_order，保留导入行序                                                   |
| [0004_attendance.sql](../../apps/api/migrations/0004_attendance.sql)                       | 三张点名表、扩展菜单 CHECK，并向现有内建 admin/teacher 授予 attendance                   |
| [0005_random_roll_call_menu.sql](../../apps/api/migrations/0005_random_roll_call_menu.sql) | 扩展菜单 CHECK，并向现有内建 admin/teacher 一次性授予 random-roll-call；不增加随机记录表 |

修改数据库必须新增顺序编号迁移，并同步 Drizzle schema；不要改已执行文件，包括仅改 SQL 注释或格式也会改变 checksum。当前迁移器没有 down 回滚命令、自动差异生成或自动删除迁移记录机制。迁移锁与业务安全锁使用不同 key，不能假设执行迁移时所有 HTTP 写请求自动停住。

### 种子与默认授权

[seedDatabase](../../apps/api/src/db/seed.ts) 由 [scripts/seed.ts](../../apps/api/scripts/seed.ts) 调用，根命令为 `pnpm db:seed`。它在数据库事务和 `lockSecurity(184371, 1)` 内：

1. 以 code 唯一性创建缺失的内建 `admin` / `teacher`；若已有同 code 角色却非 builtIn，则报错。
2. admin 补齐全部代码菜单，teacher 补入 workspace；**仅本次新建 teacher** 时额外授予 classes、attendance 和 random-roll-call。
3. 规范化管理员登录名后，若同名账户已存在，保留其密码、状态和角色关联并返回 `existing`；不会强制将此账户重新提升为管理员。
4. 首次建账户要求有效 `ADMIN_PASSWORD`，无默认密码；哈希后创建账户并关联 admin，返回 `created`。

随机点名记录保存在浏览器，不创建对应数据表；但新增菜单必须先执行 `0005_random_roll_call_menu.sql`，使角色菜单 CHECK 接受新值。

已有环境获得新增默认工具权限靠新迁移；seed 重跑不会恢复曾被撤销的教师 classes/attendance/random-roll-call 权限。工作台和管理员全部菜单属于固定规则，应与这一保留撤销原则分开理解。

## 真实消费者

- [`app.ts`](../../apps/api/src/app.ts) 管应用连接与普通写事务。
- [`store.ts`](../../apps/api/src/store.ts)、[`classes.ts`](../../apps/api/src/classes.ts)、[`attendance.ts`](../../apps/api/src/attendance.ts) 使用 Connection/Transaction 实施业务查询和写入。
- [`scripts/migrate.ts`](../../apps/api/scripts/migrate.ts)、[`scripts/seed.ts`](../../apps/api/scripts/seed.ts) 是数据库命令入口。
- [`integration.test.ts`](../../apps/api/test/integration.test.ts) 管测试库的迁移、seed 和逐例清理。

## 验证方式

[`integration.test.ts`](../../apps/api/test/integration.test.ts) 在 setup 连续执行两次迁移，并检查 seed 保留密码/角色关联、撤权后重复 seed 和点名历史快照等行为；随机点名菜单升级用例在事务内执行真实 `0005` SQL，验证仅内建角色获得默认授权，并保留既有自定义授权、学生和点名快照。当前没有自动 down migration 测试；恢复能力需在部署环境另行验证。

```bash
pnpm --filter @halfacre/api typecheck
pnpm --filter @halfacre/api test
```

运行 API 数据库测试前，须设置指向名称以 `_test` 结尾的独立测试库的 `TEST_DATABASE_URL`。测试会清空业务表；未设置连接时数据库套件跳过，退出成功不能证明这些数据库路径已执行。命令与环境边界见[测试指南](../development/testing.md)。测试文件说明覆盖范围，实际执行结果应在交付说明中记录。

## 维护清单

1. 新增顺序编号 SQL，并同步 Drizzle schema、默认值、既有数据升级与共享响应。
2. 保留所有已应用 SQL 原始内容，注释或格式变化同样会改变 checksum。
3. 改外键或删除操作时核对级联、置空与历史快照；不将底层关系误写成已存在的 HTTP 删除接口。
4. 多步一致性操作传递同一 tx，检查锁 key、等待顺序与并发行为。
5. 连接生命周期、seed 策略或迁移行为变化同步消费者、测试与[部署边界](../operations/deployment.md)。
