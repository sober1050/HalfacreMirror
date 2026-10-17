# 出勤点名

[文档首页](../README.md) · [模块目录](README.md) · [班级与学生](classes-students.md)

## 职责与边界

本模块按当前账户的班级名册创建点名快照，逐条保存出勤、支持恢复和历史更正；开始/完成时间归服务端，当前学生和编辑草稿归页面。它不管理实时学生名册，也没有删除历史、撤销完成或修改审计 API。

## 代码入口

历史和明细使用公共 Ant Design 表格组合，班级与状态筛选使用 `Select`，缺勤原因使用公共弹窗；清晰内容面板与语义状态色复用[表格与分页](../frontend/data-table.md)，点名状态、快捷键和持久化规则保持在本模块。

### 职责、入口与数据归属

[AttendancePage](../../apps/web/src/pages/attendance/AttendancePage.tsx) 管理班级选择、开始请求和历史列表；[AttendanceSession](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx) 管理本次点名、快捷键、原因编辑与完成操作。时间使用[公共 formatter](../frontend/date-time.md)按浏览器时区展示，所有语言使用同一格式且不显示时区标签，不改变数据库时间。

服务端路由位于 [路由入口](../../apps/api/src/modules/attendance/routes.ts)，查询、跨模块班级选择及事务内用例位于 [点名服务](../../apps/api/src/modules/attendance/services/service.ts)，持久化由 [点名仓储](../../apps/api/src/modules/attendance/repositories/repository.ts)负责，共享接口位于 [contracts](../../packages/contracts/src/index.ts)。`attendance_sessions.owner_id` 独立持有当前账户归属；删除原班级后仍能查询历史。管理员没有跨账户特例。

`attendance` 页面菜单初始路径为 `/attendance`，可在资源管理中调整。页面与操作按钮分别明确授权，查询和写入 API 从各自直属父节点派生。点名有自己的班级选择 API，无须授予班级管理菜单或其 API；仅具备点名菜单的账户可以读取自己的既有班级与点名历史，写操作仍需对应按钮能力。

[AttendanceService](../../apps/api/src/modules/attendance/services/service.ts) 通过班级公开能力取得完整名册，再在当前事务保存快照；[点名模型](../../apps/api/src/modules/attendance/models/schema.ts) 不定义外键。页面使用[集中 API](../../apps/web/src/api/attendance.ts)与[局部样式](../../apps/web/src/pages/attendance/attendance.css)。

## 业务规则与流程

### 开始、重试与快照

`AttendanceService.start` 在 `mutate` 提供的事务和全局安全锁内执行：

1. 先查询 `attendance_start_requests` 的 `(owner_id, request_id)`。存在且原 classId 相同则返回原详情；不同则 `409 ATTENDANCE_REQUEST_CONFLICT`。
2. 新请求通过班级 capability 确认归属并取得完整有序名册，再查询该班是否有 `completed_at IS NULL` 的点名；已有记录直接复用。
3. 没有进行中记录时，空名册返回 `400 EMPTY_CLASS`；否则插入点名和全部待点名条目，复制班名、学生姓名、学号与顺序。仓储调用[公共分批插入](../backend/database.md#分批插入)，本业务显式指定每批 500 条；全部批次、点名主记录和请求映射处于同一事务，任一批失败全部回滚。
4. 无论新建还是复用，保存本次请求 key 到原记录的映射，再返回详情。这样复用时产生的新 key 在点名完成后重试，也不会误建下一次记录。

数据库部分唯一索引进一步限制同一非空 classId 只能有一个进行中记录。`started_at` 由服务端 `runtime.clock.now()` 显式传入，不接受客户端时钟；模型中的数据库默认值不改变当前用例的时间来源。原学生备注不进入点名快照。

当前新增名册执行每班 1000 人容量限制；已有超限班级仍保留完整名册并允许点名，快照不截断。分批写入避免将历史大名册拼成一条超出 PostgreSQL 参数上限的 INSERT；它仍会在同一事务中处理完整名册，不构成任意规模的性能承诺。

班级改名、学生改名/学号变化、后续增删学生都不改变已有快照。删除班级/学生时，应用通过受控能力在同一事务内显式置空历史来源引用；数据库不建立外键；记录列表通过“全部点名记录”仍可访问，已被置空 classId 的历史不会命中原 classId 筛选。保留的原请求 key 也能返回已删除班级的原点名。

### 状态变更与完成

- 条目只能提交 `present` 或 `absent`，不能改回 `pending`。同一 PATCH 可同时提交状态和原因，也可只补原因。
- 非空原因只能写给最终状态为 `absent` 的条目，否则 `400 INVALID_ABSENCE_REASON`。改为 `present` 自动清空原原因；空字符串可用于清空原因。
- 完成前必须 `pendingCount === 0`，否则 `409 ATTENDANCE_INCOMPLETE`。原因可留空，不影响完成。
- 首次完成用服务端 `runtime.clock.now()` 写入 `completedAt`；重复完成保留原时间。
- 完成后仍允许更正出勤和原因，保持原开始/完成时间。没有取消点名、删除历史、撤销完成或审计修改历史的 API。

写操作重新检查当前账户和权限；条目查询同时限定 recordId、entryId 和 owner 对应的点名集合。事务/安全锁规则见 [后端授权](../backend/authorization.md)。此外使用 [通用认证与输入错误](../backend/runtime.md#错误与响应)。

### Web 状态和快捷键

页面保留班级/学生数据、出勤状态、操作、保存中反馈与校验错误，不展示数据隔离及历史快照的机制说明、自动保存或纠错教程。Y/N 快捷键直接标在对应按钮上。缺勤原因保留为业务字段；已有原因将被清空时才显示必要后果提示。

页面用 URL `?class=<id>&record=<id>` 保存选择，`AttendanceSession` 按 recordId 重新挂载；上层页面按当前账户 ID 挂载，应用壳另以 session.id 隔离登录终端。开始请求的 UUID 在该页面实例中按班级暂存，失败重试复用；成功后移除。若返回时页面 URL 已变化或实例已卸载，不进行迟到导航。

详情 GET 使用 AbortController 和 generation；旧详情不能覆盖新记录。逐条保存使用同步 `pendingRef` 防止连按重入，成功后才选下一位 pending 学生，失败保留当前学生并提供相同操作重试。保存期间本页切班/返回操作禁用，卸载后不再把写回包应用到 UI；取消读取不代表撤销已经提交的写请求。

进行中且有当前学生时，Y/y 表示来了、N/n 表示没来。快捷键忽略自动连发、输入法组合、修饰键、输入框/可编辑区域和打开的对话框/菜单。原因编辑使用独立弹窗，保存期间禁止关闭；改成来了会发送空原因。全部记录后由用户显式点击完成。

更正表单使用 Ant `Form` / `Form.Item` 和[契约规则适配](../frontend/form-validation.md)，原因按共享 schema 校验并在字段下显示当前语言错误；提交前解析完整状态与原因，禁止依赖浏览器原生校验。选择出勤时隐藏原因，提交出勤会清空服务端原因；提交前切回缺勤保留当前表单草稿，关闭重开重新读取记录。

历史与明细均通过公共工具栏维护搜索和状态草稿，点击查询或按 Enter 后提交；重置清空草稿并回到第一页，班级选择隔离历史组件状态。历史搜索班名，明细搜索学号、姓名和缺勤原因；刷新沿用已提交的条件与排序，不提交未确认草稿。明细编辑与点名卡片状态由 Session 页面拥有，保存条目或完成成功后刷新独立的明细分页查询。班级选择器仅首次读取插入加载区域，后续读取保留原列表位置；表格的刷新提示在内部延迟显示，不推动表头、行和分页。记录状态和学生出勤状态使用公共 `Tag.status-tag` 与语义状态色。公共表格和工具栏入口见 [组件目录](../frontend/README.md)。

## 数据与接口

### 完整 API

| 方法与路径                                   | 权限          | 输入                                                                 | 成功响应                                                   |
| -------------------------------------------- | ------------- | -------------------------------------------------------------------- | ---------------------------------------------------------- |
| `GET /api/attendance/classes`                | 对应 API 资源 | 可选 query `search`，规则同班级查询                                  | `200 Classroom[]`                                          |
| `GET /api/attendance`                        | 对应 API 资源 | 可选 query `classId: EntityId`、`status=in_progress\|completed`      | `200 AttendanceRecord[]`                                   |
| `GET /api/attendance/page`                   | 对应 API 资源 | 可选 `classId`、`status`、`search`、`sort`、`page`、`pageSize`       | `200 { items: AttendanceRecord[], total, page, pageSize }` |
| `POST /api/attendance`                       | 对应 API 资源 | `{ classId: EntityId, requestId: UUID }`                             | `201 AttendanceDetail`，复用时也是 201                     |
| `GET /api/attendance/:id`                    | 对应 API 资源 | 点名记录雪花 ID                                                      | `200 AttendanceDetail`                                     |
| `GET /api/attendance/:id/entries/page`       | 对应 API 资源 | 点名记录 ID；可选 `search`、`status`、`sort`、`page`、`pageSize`     | `200 { items: AttendanceEntry[], total, page, pageSize }`  |
| `PATCH /api/attendance/:id/entries/:entryId` | 对应 API 资源 | `{ status?: 'present'\|'absent', absenceReason?: string }`，至少一项 | `200 AttendanceDetail`                                     |
| `POST /api/attendance/:id/complete`          | 对应 API 资源 | 无 body 或空对象；拒绝额外字段                                       | `200 AttendanceDetail`                                     |

所有实体 ID 路径均校验正十进制雪花 ID。开始、修改 body 和记录列表 query 是严格 schema，不能指定 owner、时间、名册或未知字段。缺勤原因先 trim、拒绝 NUL、最多 500 字符；允许空字符串。不存在点名、访问他人记录、条目与记录不匹配均为 `404 NOT_FOUND`。

#### 返回类型

| 类型               | 字段                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `AttendanceRecord` | `id, classId: string\|null, className, startedAt, completedAt: string\|null, totalCount, presentCount, absentCount, pendingCount` |
| `AttendanceEntry`  | `id, studentId: string\|null, studentNumber, name, status, absenceReason`                                                         |
| `AttendanceDetail` | `AttendanceRecord` 的全部字段，加 `entries: AttendanceEntry[]`                                                                    |

`status` 为 `pending / present / absent`；`startedAt` 和非空 `completedAt` 为 ISO 字符串。完整列表不带 `entries`，按开始时间、ID 倒序；完整详情条目按快照顺序。列表统计用 SQL 聚合，详情统计从其返回的全部 entries 计算，不保存可独立漂移的计数列。

历史和明细表格使用两个独立的分页查询接口：

- `/attendance/page` 的 `search` 对历史班名快照执行字面、大小写不敏感的子串搜索，保留可选班级 ID 与完成状态筛选。排序字段为 `className / startedAt / status`；状态按是否完成比较，升序时进行中在前、已完成在后。未指定排序时按开始时间倒序，所有排序追加记录 ID 倒序。每个结果中的人数统计仍来自该记录的全部条目，不受历史分页影响。
- `/attendance/:id/entries/page` 的 `search` 匹配学号、姓名和缺勤原因的拼接快照文本，`status` 可为 `pending / present / absent`。排序字段为 `studentNumber / name / status / absenceReason`；文本和状态按数据库字段排序规则比较，不依赖界面翻译。未指定排序时沿用快照 `sortOrder`，所有排序追加条目 ID 升序。归属检查只读取父记录标识，每个计数和取页语句同时限定记录与 owner，不为了分页读取全部条目。

两者均接受正整数 `page`（默认 1、最大 1000000）、`pageSize`（默认 10、最大 100），以及如 `name:asc,status:desc` 的 `sort` 字符串；条件按书写顺序决定优先级，最多 5 条，不允许重复或白名单以外字段，方向仅 `asc / desc`。数据库先筛选、排序，再 `LIMIT / OFFSET`；`total` 使用相同筛选条件计数，页码收敛到有效范围，空结果返回第 1 页。分页查询的 `%`、`_` 作为搜索字面字符处理。

分页响应只服务表格，不替代完整 `AttendanceDetail`：开始、详情读取、逐条更新和完成响应继续返回完整快照及全量统计。当前学生、原始序号、下一位 pending 和是否允许完成都依赖工作流详情，不能从表格当前页推算；表格筛选和排序也不改变实际点名顺序。

## 权限与异常

所有点名 API 分别要求对应端点资源，不要求开放班级管理页面。服务端按记录 owner 隔离，并对条目同时匹配记录和条目 ID，管理员也无例外；错误、未知或不匹配的资源返回 404。

开始空班、无效原因、未点完完成、请求 key 复用于其他班级分别使用 `EMPTY_CLASS`、`INVALID_ABSENCE_REASON`、`ATTENDANCE_INCOMPLETE`、`ATTENDANCE_REQUEST_CONFLICT`，精确状态和触发规则见上面的业务流程。公共认证、来源和输入错误见[后端运行时](../backend/runtime.md#错误与响应)。取消或离开页面只影响客户端读取/回包处理，不能保证已提交写入被撤销。

## 使用与扩展

跨模块名册和删除影响的参数前提见[模块公共能力](../backend/module-capabilities.md)；开始快照与源资源删除的完整调用链见[跨模块变更指南](../guides/cross-module-change.md)。

表格的外部边框由页面容器提供；列顺序、左右固定、宽度和显隐通过[公共列设置](../frontend/data-table.md)管理，按账户与表格用途保存到浏览器。历史与明细分别通过上述分页接口提交筛选、多条件排序和页码，公共表格使用服务端分页模式，不对已返回的当前页再次排序或切片。历史记录数与明细筛选结果数使用各自响应的 `total` 显示在公共分页区，零条或单页仍保留统计与禁用的翻页按钮；记录摘要继续展示完整点名的统计。接口查询、表格刷新和写入规则保持在业务页面。

### 扩展入口与已有测试

增加“迟到”等状态时，需要同时更新共享联合类型与 schema、数据库 varchar 长度/CHECK 和迁移、计数 SQL/详情计算、完成规则、按键/编辑表单、历史显示及测试。增加历史字段先决定快照语义；不能从实时学生表读取姓名来替换既有快照。

开始请求重试应复用同一 `requestId`；修改条目后消费服务器返回的完整详情，以服务器计数和下一位 pending 学生更新页面。完整真实调用见 `AttendancePage.start` 与 `AttendanceSession.saveEntry`，不要在公共 HTTP 封装里加入点名专用状态。

### 成功接入与边界场景

以下为说明性调用流程，不是独立可执行示例；HTTP 写入沿用本页的会话、权限和来源检查要求。

| 场景                 | 真实调用与结果                                                                                                                                                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 完成一次点名         | 对自己的非空班级向 `POST /api/attendance` 提交 `{ classId, requestId }`，取得 `201 AttendanceDetail` 后，逐条调用 `PATCH /api/attendance/:id/entries/:entryId` 提交 `present` 或 `absent`。每次以返回详情更新进度，直到 `pendingCount === 0` 再调用 `POST /api/attendance/:id/complete`，收到含 `completedAt` 的详情。 |
| 未点完或开始响应丢失 | 还有 pending 学生时调用完成接口会返回 `409 ATTENDANCE_INCOMPLETE`，调用者应继续点名，不能把其余人自动标成缺勤。若开始请求的响应丢失，重试应复用原 `requestId`，服务器返回原记录；不要为同一次重试另生成 key。                                                                                                          |

## 验证方式

[integration.test.ts](../../apps/api/test/integration.test.ts) 包含服务器时间、逐条恢复、完成后原因和更正、并发开始与多个 key 重试、源班级/学生删除后保留、跨账户隔离、点名专用角色、撤权/seed 和输入边界。[attendance.spec.ts](../../tests/browser/attendance.spec.ts) 包含 Y/N、刷新续点、原因输入保护、长按/保存失败、迟到详情、重复开始和移动端；其中将浏览器时钟置为过去检查服务器时间。测试数据清理与运行方式见 [测试指南](../standards/testing.md)。

[分页契约测试](../../packages/contracts/test/pagination.test.ts) 检查历史和条目查询的字段白名单、输入边界及响应结构；[真实数据库分页测试](../../apps/api/test/list-pagination.test.ts) 检查完整结果上的多条件排序、稳定 ID 次序、筛选计数与页码收敛、跨账户隔离，并确认完整详情仍包含全部快照。数据库测试需要独立测试库，缺环境跳过不算通过。

运行 `pnpm test:integration` 验证真实 HTTP 与数据库，运行 `pnpm test:browser:isolated` 验证本页链接的浏览器场景。隔离运行器创建自有临时库、服务和凭据，结束后只清理本作业资源；不复用开发数据库。执行范围和环境要求见[测试规范](../standards/testing.md)。

现有测试未覆盖真实多客户端同时更正同一条目的完整交互，也不是大规模历史数据的性能测试。

浏览器 fixture 使用[专用清理能力](../../tests/browser/attendance-cleanup.ts)在持锁事务中清理自己的开始请求、条目、点名、学生与班级，并在提交前确认零残留；这不改变产品删除班级后保留历史快照的规则。清理本身由[数据库回归](../../apps/api/test/attendance-cleanup.test.ts)覆盖，安全范围见[测试规范](../standards/testing.md)。

## 维护清单

- 状态或计数变化同步共享联合类型/schema、数据库 CHECK/长度、新迁移、聚合 SQL、详情统计和完成规则。
- 快照字段或删除行为变化同步点名表、班级/学生显式引用清理能力、历史响应和测试；保留请求 key 映射的幂等语义。
- 快捷键/更正/导航变化同步读写锁、取消与迟到响应保护、桌面/移动浏览器用例和本页。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [数据库与迁移](../backend/database.md)
