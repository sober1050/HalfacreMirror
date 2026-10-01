# 出勤点名

[文档首页](../README.md) · [模块目录](README.md) · [班级与学生](classes-students.md)

## 职责、入口与数据归属

[AttendancePage](../../apps/web/src/pages/AttendancePage.tsx) 管理班级选择、开始请求和历史列表；[AttendanceSession](../../apps/web/src/pages/AttendanceSession.tsx) 管理本次点名、快捷键、原因编辑与完成操作。同文件导出的 `attendanceTime` 用浏览器的 `Intl.DateTimeFormat('zh-CN')` 格式化时间，格式化不改变数据库时间，时区取浏览器环境。

服务端路由位于 [app.ts](../../apps/api/src/app.ts)，事务内业务操作位于 [attendance.ts](../../apps/api/src/attendance.ts)，共享接口位于 [contracts](../../packages/contracts/src/index.ts)。`attendance_sessions.owner_id` 独立持有当前账户归属；删除原班级后仍能查询历史。管理员没有跨账户特例。

`attendance` 菜单路径 `/attendance`，授予 `attendance.read` / `attendance.manage`。点名有自己的班级选择 API，不要求另有 `classes.read`；仅具备点名菜单的账户可以使用自己的既有班级。

## 完整 API

| 方法与路径                                   | 权限                | 输入                                                                 | 成功响应                               |
| -------------------------------------------- | ------------------- | -------------------------------------------------------------------- | -------------------------------------- |
| `GET /api/attendance/classes`                | `attendance.read`   | 可选 query `search`，规则同班级查询                                  | `200 Classroom[]`                      |
| `GET /api/attendance`                        | `attendance.read`   | 可选 query `classId: UUID`、`status=in_progress\|completed`          | `200 AttendanceRecord[]`               |
| `POST /api/attendance`                       | `attendance.manage` | `{ classId: UUID, requestId: UUID }`                                 | `201 AttendanceDetail`，复用时也是 201 |
| `GET /api/attendance/:id`                    | `attendance.read`   | 点名记录 UUID                                                        | `200 AttendanceDetail`                 |
| `PATCH /api/attendance/:id/entries/:entryId` | `attendance.manage` | `{ status?: 'present'\|'absent', absenceReason?: string }`，至少一项 | `200 AttendanceDetail`                 |
| `POST /api/attendance/:id/complete`          | `attendance.manage` | 无 body 或空对象；拒绝额外字段                                       | `200 AttendanceDetail`                 |

所有 ID 路径均校验 UUID。开始、修改 body 和记录列表 query 是严格 schema，不能指定 owner、时间、名册或未知字段。缺勤原因先 trim、拒绝 NUL、最多 500 字符；允许空字符串。不存在点名、访问他人记录、条目与记录不匹配均为 `404 NOT_FOUND`。

### 返回类型

| 类型               | 字段                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `AttendanceRecord` | `id, classId: string\|null, className, startedAt, completedAt: string\|null, totalCount, presentCount, absentCount, pendingCount` |
| `AttendanceEntry`  | `id, studentId: string\|null, studentNumber, name, status, absenceReason`                                                         |
| `AttendanceDetail` | `AttendanceRecord` 的全部字段，加 `entries: AttendanceEntry[]`                                                                    |

`status` 为 `pending / present / absent`；`startedAt` 和非空 `completedAt` 为 ISO 字符串。列表不带 `entries`，按开始时间、ID 倒序；详情条目按快照顺序。列表统计用 SQL 聚合，详情统计从其返回的 entries 计算，不保存可独立漂移的计数列。无服务端分页；页面历史和明细在浏览器分页。

## 开始、重试与快照

`startAttendance` 在 `mutate` 提供的事务和全局安全锁内执行：

1. 先查询 `attendance_start_requests` 的 `(owner_id, request_id)`。存在且原 classId 相同则返回原详情；不同则 `409 ATTENDANCE_REQUEST_CONFLICT`。
2. 新请求先确认班级归属，再查询该班是否有 `completed_at IS NULL` 的点名；已有记录直接复用。
3. 没有进行中记录时读取有序名册；空名册返回 `400 EMPTY_CLASS`。插入点名和全部待点名条目，复制班名、学生姓名、学号与顺序。
4. 无论新建还是复用，保存本次请求 key 到原记录的映射，再返回详情。这样复用时产生的新 key 在点名完成后重试，也不会误建下一次记录。

数据库部分唯一索引进一步限制同一非空 classId 只能有一个进行中记录。`started_at` 使用数据库默认 `now()`，属于服务器事务时间，不接受客户端时钟。原学生备注不进入点名快照。

班级改名、学生改名/学号变化、后续增删学生都不改变已有快照。删除班级/学生仅将相关外键置空；记录列表通过“全部点名记录”仍可访问，已被置空 classId 的历史不会命中原 classId 筛选。保留的原请求 key 也能返回已删除班级的原点名。

## 状态变更与完成

- 条目只能提交 `present` 或 `absent`，不能改回 `pending`。同一 PATCH 可同时提交状态和原因，也可只补原因。
- 非空原因只能写给最终状态为 `absent` 的条目，否则 `400 INVALID_ABSENCE_REASON`。改为 `present` 自动清空原原因；空字符串可用于清空原因。
- 完成前必须 `pendingCount === 0`，否则 `409 ATTENDANCE_INCOMPLETE`。原因可留空，不影响完成。
- 首次完成用数据库 `clock_timestamp()` 写入 `completedAt`；重复完成保留原时间。
- 完成后仍允许更正出勤和原因，保持原开始/完成时间。没有取消点名、删除历史、撤销完成或审计修改历史的 API。

写操作重新检查当前账户和权限；条目查询同时限定 recordId、entryId 和 owner 对应的点名集合。事务/安全锁规则见 [后端授权](../backend/authorization.md)。此外使用 [通用认证与输入错误](../backend/runtime.md#错误与响应)。

## Web 状态和快捷键

页面用 URL `?class=<id>&record=<id>` 保存选择，`AttendanceSession` 按 recordId 重新挂载；上层页面按当前账户 ID 挂载。开始请求的 UUID 在该页面实例中按班级暂存，失败重试复用；成功后移除。若返回时页面 URL 已变化或实例已卸载，不进行迟到导航。

详情 GET 使用 AbortController 和 generation；旧详情不能覆盖新记录。逐条保存使用同步 `pendingRef` 防止连按重入，成功后才选下一位 pending 学生，失败保留当前学生并提供相同操作重试。保存期间本页切班/返回操作禁用，卸载后不再把写回包应用到 UI；取消读取不代表撤销已经提交的写请求。

进行中且有当前学生时，Y/y 表示来了、N/n 表示没来。快捷键忽略自动连发、输入法组合、修饰键、输入框/可编辑区域和打开的对话框/菜单。原因编辑使用独立弹窗，保存期间禁止关闭；改成来了会发送空原因。全部记录后由用户显式点击完成。

历史状态筛选切换即查询，班级选择隔离历史组件状态；明细编辑与点名卡片状态由 Session 页面拥有。公共表格和工具栏入口见 [组件目录](../components/README.md)。

## 扩展入口与已有测试

增加“迟到”等状态时，需要同时更新共享联合类型与 schema、数据库 varchar 长度/CHECK 和迁移、计数 SQL/详情计算、完成规则、按键/编辑表单、历史显示及测试。增加历史字段先决定快照语义；不能从实时学生表读取姓名来替换既有快照。

[integration.test.ts](../../apps/api/test/integration.test.ts) 包含服务器时间、逐条恢复、完成后原因和更正、并发开始与多个 key 重试、源班级/学生删除后保留、跨账户隔离、点名专用角色、撤权/seed 和输入边界。[attendance.spec.ts](../../tests/browser/attendance.spec.ts) 包含 Y/N、刷新续点、原因输入保护、长按/保存失败、迟到详情、重复开始和移动端；其中将浏览器时钟置为过去检查服务器时间。测试数据清理与运行方式见 [测试指南](../development/testing.md)，此处不报告本轮执行结果。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [数据库与迁移](../backend/database.md)
