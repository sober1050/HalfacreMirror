# 班级管理与学生名册

[文档首页](../README.md) · [模块目录](README.md) · [学生文件处理](student-transfer.md)

## 职责与边界

### 责任与数据归属

[ClassesPage](../../apps/web/src/pages/classes/ClassesPage.tsx) 管理班级选择、搜索、创建、改名和删除；[ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx) 管理选中班级的学生列表、编辑表单和文件功能入口。API 集中在 [路由入口](../../apps/api/src/modules/classes/routes.ts)，业务入口集中在 [班级服务](../../apps/api/src/modules/classes/services/service.ts)，数据库操作集中在 [班级仓储](../../apps/api/src/modules/classes/repositories/repository.ts)，输入和返回类型在 [共享契约](../../packages/contracts/src/index.ts)。

班级持有 `owner_id`，取自服务端认证结果 `user.id`；学生没有独立 owner 字段，只经由 `class_id` 继承归属。管理员也不能读取或修改其他账户的班级、学生。写请求不能通过 payload 选择 owner、创建时间或学生所属班级。

`classes` 页面菜单初始路径为 `/classes`，可在资源管理中调整。页面与操作按钮分别明确授权，其直属 API 随父节点派生。班级选择器与完整名册接口返回数组；学生表格使用独立的服务端分页查询接口。

## 代码入口

班级选择、学生列表和编辑表单使用 Ant Design 与[公共组件](../frontend/README.md)；学生表格通过 `columns` / `dataSource` 描述，页面持有查询、请求及受控页码，服务端先筛选和排序再分页，公共表格展示当前页并提供列设置，公共样式统一清晰内容表面与功能强调色。班级选择器的独立加载区域仅在首次请求显示，后续查询或更新人数时保留原列表与高度，通过查询按钮和忙碌状态反馈，避免推动手机上的学生表格。

| 入口                                                                                                                  | 当前消费者与责任                                             |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| [ClassesPage](../../apps/web/src/pages/classes/ClassesPage.tsx)                                                       | Application 的 classes 路由；拥有班级选择、班级查询和操作    |
| [ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx)                                        | ClassesPage 按选中班级挂载；拥有学生表单、查询和导入导出入口 |
| [班级仓储](../../apps/api/src/modules/classes/repositories/repository.ts)                                             | 班级服务调用；其他模块不能直接访问仓储                       |
| [共享契约](../../packages/contracts/src/index.ts) 与 [schema.ts](../../apps/api/src/modules/classes/models/schema.ts) | 页面/路由的输入输出与数据库结构                              |

[ClassesService](../../apps/api/src/modules/classes/services/service.ts) 统一拥有班级/学生查询、修改、创建、导入、完整名册组合与显式删除影响；HTTP 和公开能力都委托该服务。[模块装配](../../apps/api/src/modules/classes/module.ts) 注入点名来源清理端口。班级页面通过[集中 API](../../apps/web/src/api/classes.ts)调用，页面布局在[classes.css](../../apps/web/src/pages/classes/classes.css)。

## 业务规则与流程

### 班级前端流程

班级与学生页面只显示业务标题、名册、控件和必要状态，不展示账户隔离解释、欢迎教学、字段教程或表单导语。学生备注和其他用户内容继续完整保留；删除确认保留受影响对象与必要后果。

`ClassesPage` 用 `useRemoteList('/classes')` 读取左侧班级，用 URL `?class=<id>` 记录选择。查询只在提交时执行；创建或改名成功后清除班级搜索并重新查全部班级，让保存结果仍可见。删除后清空 URL 选择并重查最近提交条件；没有匹配的选择 ID 时使用结果中的第一个班级。

`ClassStudents` 使用 `key={selected.id}` 挂载，切班后旧实例卸载，搜索草稿、表单和在途操作不会转移到新班级。上层 [ApplicationRoutes](../../apps/web/src/routes/index.tsx) 用 `user.id` 为班级页设 key，应用壳另以 session.id 隔离登录终端；切换账户或同账户重新登录都会重建页面状态。

### 学生前端流程与导入出口

每班容量由共享 `MAX_CLASS_STUDENTS` 限制为 1000 人，单次导入 `MAX_STUDENT_IMPORT_ROWS` 同为 1000 人。单个新增和整批导入都由 `ClassesService` 在当前写事务取得安全锁之后，确认归属并查询全班实际人数，再检查“当前人数 + 本次全部新增人数”是否超限；通过后才分配学生 ID 和写入。计数不使用前端缓存、搜索结果或当前页。并发请求取得同一安全锁后按最新数据检查，超限返回 `409 CLASS_STUDENT_LIMIT_EXCEEDED` 与 `{ max: 1000 }`，整批不写入，也不自动截取剩余名额。

人数限制适用于后续新增，不删除历史数据；已有超过 1000 人的班级仍可读取、编辑、删除和点名，新增前必须有足够容量。满员班级允许编辑学生，删除后释放容量。此规则由应用事务维护，不需要数据库结构迁移或清理旧名册。

`ClassStudents` 使用 [usePagedList](../../apps/web/src/hooks/usePagedList.ts) 保存已提交查询、多条件排序和服务端页码，每页展示 10 条；请求取消和迟到响应保护由该 Hook 负责。班级与学生表单使用 Ant `Form` / `Form.Item`，通过[契约规则适配](../frontend/form-validation.md)逐字段校验，显式关闭浏览器校验气泡；字段错误随当前语言显示。提交前再次解析完整 `classSchema` / `studentSchema`，保存 trim 后的数据，用户内容不做翻译。保存或删除成功后重查当前学生查询，并通知父页重查班级人数；失败保留草稿和错误。

导入成功会清空学生搜索、返回第一页并重新查询学生；完整名册导出仍单独请求不带 search 的完整学生列表，不只导出当前页或筛选结果。Excel 解析、预览、取消、Worker 和文件格式边界见 [学生文件处理](student-transfer.md)，此处只维护服务端落库契约。

## 数据与接口

### 班级管理

| 方法与路径                | 权限          | 输入                     | 成功响应           |
| ------------------------- | ------------- | ------------------------ | ------------------ |
| `GET /api/classes`        | 对应 API 资源 | 可选 query `search`      | `200 Classroom[]`  |
| `GET /api/classes/:id`    | 对应 API 资源 | 班级雪花 ID              | `200 Classroom`    |
| `POST /api/classes`       | 对应 API 资源 | `{ name }`               | `201 Classroom`    |
| `PATCH /api/classes/:id`  | 对应 API 资源 | `{ name }`               | `200 Classroom`    |
| `DELETE /api/classes/:id` | 对应 API 资源 | 班级雪花 ID，无业务 body | `200 { ok: true }` |

`Classroom` 为 `{ id, name, studentCount, createdAt }`。`studentCount` 由当前名册聚合，`createdAt` 为 ISO 字符串。名称先 trim，长度 1–60，拒绝 NUL。班名不要求唯一。

`listClasses` 按当前账户筛选，左连接名册计算人数，按创建时间、ID 升序。`search` 仅匹配班名；为不区分大小写的字面子串搜索，不将 `%`、`_` 视为通配符。

删除班级时，应用用例在同一事务内显式删除学生和班级，并通过点名能力将历史 `class_id` 和被删除学生的 `student_id` 置为 null；数据库不使用外键或级联。班名、学生姓名与学号快照保留，详见 [出勤点名](attendance.md)。

### 学生名册

| 方法与路径                                    | 权限          | 输入                                                   | 成功响应                                          |
| --------------------------------------------- | ------------- | ------------------------------------------------------ | ------------------------------------------------- |
| `GET /api/classes/:id/students`               | 对应 API 资源 | 班级雪花 ID；可选 query `search`                       | `200 Student[]`                                   |
| `GET /api/classes/:id/students/page`          | 对应 API 资源 | 班级雪花 ID；可选 `search`、`sort`、`page`、`pageSize` | `200 { items: Student[], total, page, pageSize }` |
| `GET /api/classes/:id/students/:studentId`    | 对应 API 资源 | 两个雪花 ID                                            | `200 Student`                                     |
| `POST /api/classes/:id/students`              | 对应 API 资源 | `{ name, studentNumber?, notes? }`                     | `201 Student`                                     |
| `PATCH /api/classes/:id/students/:studentId`  | 对应 API 资源 | `{ name, studentNumber?, notes? }`                     | `200 Student`                                     |
| `DELETE /api/classes/:id/students/:studentId` | 对应 API 资源 | 两个雪花 ID，无业务 body                               | `200 { ok: true }`                                |
| `POST /api/classes/:id/students/import`       | 对应 API 资源 | `{ students: StudentInput[] }`，1–1000 条              | `201 { importedCount }`                           |

`Student` 返回 `id, classId, studentNumber, name, notes, createdAt`；内部 `sortOrder` 不返回。`StudentInput` 的所有字符串先 trim、拒绝 NUL：姓名必填 1–60，学号最多 40，备注最多 500；省略学号或备注会解析为空字符串。

因此学生 PATCH 必须有姓名，且省略学号/备注会清空原值；它不是只修改给定字段的通用部分补丁。姓名、学号没有唯一约束，同名同学号可以重复，导入是追加而非合并去重。

学生查询先确认班级属于当前账户，然后对学号、姓名、备注的拼接文本做字面 `ILIKE` 搜索。返回按 `createdAt`、内部 identity `sortOrder` 升序；同批导入创建时间相同，`sortOrder` 保证原始行序。编辑不修改排序序号。

表格专用 `/students/page` 复用相同的归属与字面搜索规则。`page` 默认 1、最大 1000000，`pageSize` 默认 10、最大 100；均为正整数。`sort` 是按优先级排列的逗号分隔条件，例如 `name:asc,studentNumber:desc`，字段白名单为 `studentNumber / name / notes`，最多 5 条且不得重复，方向仅 `asc / desc`。文本按数据库排序规则比较，不按界面译文或浏览器自然数排序。未指定排序时保留创建时间和名册顺序；所有分页排序追加 ID 升序，保证相同字段值下的顺序稳定。

数据库先应用筛选和全部排序条件，再执行 `LIMIT / OFFSET`；`total` 使用同一归属和筛选条件单独计数，返回页码收敛至有效范围，零条结果返回第 1 页。每个计数和取页语句均限定班级与当前账户，查询其他账户班级或不存在班级仍返回 404。完整 `/students` 接口和 [ClassesCapability.getOwnedRoster](../backend/module-capabilities.md) 不分页，继续服务导出、随机点名完整候选名单及出勤创建快照。

## 权限与异常

### 验证、错误与事务

班级/学生 body、批量导入外层和元素均为 `z.strictObject`，拒绝未知字段。完整列表 query 只接受可选 `search`，分页接口另外接受上述页码与排序参数；search trim 后最多 200，拒绝 NUL、未知键和重复成数组的值。路径雪花 ID 在入口校验。

每个写接口通过 `mutate` 在一个事务中取得安全锁、重新认证权限，然后调用本模块用例与仓储。[ClassesService](../../apps/api/src/modules/classes/services/service.ts) 的用例接收当前 `OperationContext`，通过 `runtime.transactions.connection(context)` 取得连接；仓储接收该 `Connection`。用例和仓储均不自行另开事务，跨模块调用继续传递同一 context，保持入口提供的事务边界。

`ownedClass` 将班级查询限定到 owner；`studentScope` 同时约束学生 ID、请求的班级 ID，以及该班级属于当前 owner 的子查询。不能只查学生 ID，或只在列表隐藏别人的数据。其他账户资源与不存在资源均返回 `404 NOT_FOUND`。

批量导入路由允许最高 2 MiB body（普通接口为 16 KiB），逐行用相同学生 schema 校验；错误消息尽可能带第几条学生信息。整批字段、数量和班级容量校验通过后，仓储调用[公共分批插入](../backend/database.md#分批插入)，显式传入每批 500 条。所有批次沿用同一事务，失败不保留部分学生；客户端仍只提交一次完整导入请求。

常见错误为 `400 VALIDATION_FAILED`、`409 CLASS_STUDENT_LIMIT_EXCEEDED`（整批新增将超出班级容量）、`404 NOT_FOUND`、`413 INVALID_REQUEST`（body 超限）、`403 FORBIDDEN`。未登录或会话失效使用 `401 ACCESS_TOKEN_*`、`SESSION_REVOKED` 等认证错误，具体恢复边界见[错误协议](../contracts/error-protocol.md)；数据库错误处理见 [后端运行时](../backend/runtime.md#错误与响应)。

## 使用与扩展

从零接入同类列表与表单，按[学生 CRUD 指南](../guides/crud-page.md)串联契约、API、布局、表格、表单与验证；改变跨模块删除影响时按[跨模块指南](../guides/cross-module-change.md)核对快照保留。

表格的外部边框由页面容器提供；列顺序、左右固定、宽度和显隐通过[公共列设置](../frontend/data-table.md)管理，按账户与表格用途保存到浏览器。学生表格通过 `/students/page` 提交搜索、多条件排序和页码，公共表格使用服务端分页模式，不在当前页重复排序或切片。学生总数使用响应的 `total` 显示在公共分页区，零条或单页仍保留统计与禁用的翻页按钮。独立班级选择器的班级数与班级人数不属于表格分页，继续原位显示；接口查询和写入规则保持在业务页面。

### 扩展入口与已有测试

增加学生字段时同步共享输入/返回类型、schema 和新迁移、`presentStudent`、创建/修改/导入操作、Web 表单、文件导入导出；若历史点名也需要该字段，应明确其是否需要快照。跨班移动当前没有专门接口，不应靠提交伪造 `classId` 实现。

新增名册消费者优先调用已有学生查询接口，并明确是否需要完整班级、当前筛选结果或开始时快照。文件功能复用[学生文件处理](student-transfer.md)，历史名册使用[出勤点名](attendance.md)已有快照，不从实时名册反推历史。

### 成功接入与边界场景

以下为说明性调用流程，不是独立可执行示例；HTTP 写入沿用本页的会话、权限和来源检查要求。

| 场景                        | 真实调用与结果                                                                                                                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 建班后添加学生              | 有 对应 API 资源 的账户向 `POST /api/classes` 提交 `{ name: '三年级一班' }`，用返回的班级 id 调用 `POST /api/classes/:id/students` 并提交 `{ name: '张三' }`。学生接口返回 `201 Student`，学号和备注为空字符串；`ClassStudents` 刷新名册并通知父页更新人数。 |
| 学生 PATCH 不是任意部分更新 | 向 `PATCH /api/classes/:id/students/:studentId` 只提交 `{ studentNumber: '001' }` 会因缺少姓名返回 `400 VALIDATION_FAILED`。编辑器应像真实 `ClassStudents` 一样提交姓名、学号和备注；如果省略后两项，它们会按 schema 默认值清空，不能指望自动保留旧值。      |

## 验证方式

[integration.test.ts](../../apps/api/test/integration.test.ts) 检查所有班级/学生操作的账户隔离（含管理员）、CRUD、计数、可选字段、字面搜索、显式关联清理、伪造输入、Redis 投影应用后的撤权与 seed 保留撤销，以及批量原子性/顺序/大小限制。容量用例覆盖整批超限零写入、单个新增与导入并发、两次批量导入并发、满员后编辑/删除和容量恢复；另验证后续批次失败时前面批次回滚，以及历史超限名册保持可读且可生成完整快照。[classes.spec.ts](../../tests/browser/classes.spec.ts) 检查浏览器 CRUD、刷新、切班迟到响应、失败重试和文件流程，以及桌面/移动端数量与容量错误、草稿保留。运行及环境边界见 [测试指南](../standards/testing.md)。

[分页契约测试](../../packages/contracts/test/pagination.test.ts) 检查分页输入边界、排序字段白名单和响应结构；[真实数据库分页测试](../../apps/api/test/list-pagination.test.ts) 检查学生多条件排序、总数、页码收敛、账户隔离，以及完整名册接口不被默认页大小截断。两者分别证明协议和数据库行为，不能用仅运行契约测试替代数据库验收。

运行 `pnpm test:integration` 验证真实 HTTP 与数据库，运行 `pnpm test:browser:isolated` 验证本页链接的浏览器场景。隔离运行器创建自有临时库、服务和凭据，结束后只清理本作业资源；不复用开发数据库。执行范围和环境要求见[测试规范](../standards/testing.md)。

当前测试覆盖功能边界，不覆盖任意超大名册下的性能；文件 Worker 的取消/超时边界还需按[学生文件处理](student-transfer.md)单独验证。

## 维护清单

- 班级/学生字段变化同步 schema、新迁移、共享契约、所有查询呈现、创建/修改/导入和前端表单。
- 归属或删除规则变化同步 `ownedClass/studentScope`、应用事务内的显式清理行为与点名历史快照，不能只改列表过滤。
- 排序、查询、文件格式变化同步学生文件处理、点名开始名册读取和对应集成/浏览器用例，并更新本页接口表。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [出勤点名](attendance.md)
