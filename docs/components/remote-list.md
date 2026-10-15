# 远程列表 Hook

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

`useRemoteList<T>` 为返回 JSON 数组的读取接口管理首次加载、已提交查询、刷新、错误、取消和迟到响应；`usePagedList<T>` 为服务器表格持有已提交过滤条件、排序与页码，并验证分页响应。输入草稿、筛选控件、编辑弹窗及写请求属于调用页面。

源码：[`hooks/useRemoteList.ts`](../../apps/web/src/hooks/useRemoteList.ts)、[`hooks/usePagedList.ts`](../../apps/web/src/hooks/usePagedList.ts)。依赖：[`request`、`normalizeError`](session-http.md)。实际消费者与职责见下表，源码链接见[组件目录](README.md)。

两个 Hook 都不适用于单对象详情、流式响应或写入队列。点名工作流详情使用自己的对象读取生命周期，明细表使用独立的分页读取，见[出勤点名模块](../modules/attendance.md)。

## 公开接口

```ts
useRemoteList<T>(initialPath: string)
```

`initialPath` 是不含 `/api` 前缀的接口路径，例如 `/classes`。泛型 `T` 表示数组元素，组件假定服务端返回 `T[]`；当前没有运行时响应解码。

| 返回项          | 类型 / 初值                       | 含义                                                                 |
| --------------- | --------------------------------- | -------------------------------------------------------------------- |
| `items`         | `T[]` / `[]`                      | 最近一次有效成功响应；开始新请求或失败时保留原值                     |
| `loading`       | `boolean` / `true`                | 当前读取是否正在进行                                                 |
| `error`         | `AppError \| null` / `null`       | 当前有效请求的机器错误对象，在渲染时翻译；每次读取开始清空           |
| `hasLoaded`     | `boolean` / `false`               | 至少有一次有效请求成功；后续失败不会重置                             |
| `submittedPath` | `string` / `initialPath`          | 最近提交的路径；`search` 调用时更新，不代表现有 items 必然来自该路径 |
| `search`        | `(path: string) => Promise<void>` | 提交新路径并读取；更新后续 reload 使用的路径                         |
| `reload`        | `() => Promise<void>`             | 再次读取最近提交的路径                                               |

`search` 与 `reload` 在 Hook 未挂载/已卸载时直接返回。它们内部捕获读取失败并设置 `error`，一般不会用 Promise rejection 通知请求失败；调用者通过返回状态呈现结果。

### usePagedList

`usePagedList<T>(path, responseSchema, initialFilters = {}, pageSize = 10)` 接收不含 `/api` 的分页路径、共享包导出的响应 schema、初始字符串过滤条件和初始每页条数。schema 使用稳定的模块导出对象；资源切换须像学生/点名页面一样按资源身份重新挂载。

- 返回 `items/total/page/pageSize`、`loading/error/hasLoaded` 和已提交的 `filters`；请求开始和失败时保留最近一次有效结果。
- `search(filters)` 提交完整过滤条件并回第一页，保留已选排序；`reload()` 重读当前已提交条件、页码和排序。
- `pagination` 直接交给 DataTable，可扩展 `summary`；`onChange` 同样交给 DataTable，只处理排序事件，分页通过 `pagination.onPageChange` 发起，避免一次操作产生两次请求。
- 多条件排序按浮层顺序序列化为 `sort=字段:asc,字段:desc`，排序变化回到第一页。响应中的收敛页码成为后续刷新页码；前端不重排、不二次切片响应的 items。
- 成功响应必须通过共享分页 schema，非法结构显示 `INVALID_RESPONSE`。每次新请求取消前次读取并递增 generation；只有仍挂载、未取消且代数匹配的响应能写回。

这两个 Hook 不互相转换数组/分页协议，也不会为了填满一页下载全部页面。随机点名历史是明确的本地数据：由浏览器对完整历史筛选、排序后交给客户端分页，不使用此 Hook。

## 使用示例

[ClassesPage](../../apps/web/src/pages/classes/ClassesPage.tsx)将输入草稿保存在本地 state，通过集中 API 路径 helper 构建查询，提交时调用 search(path)，保存后调用 reload() 刷新已提交条件；返回的 error 交给 ErrorNotice。初始路径仅用于首次挂载，切换资源需提交新路径或用资源 key 重挂载，不能只改变 Hook 参数。消费者源码可构建，不声明独立文档片段已执行。

## 状态与副作用

### 查询生命周期

1. 挂载后设置 active 并调用 `reload()`。开发模式 React StrictMode 可能触发 effect 的重建，清理会取消前一次读取。
2. 新读取先取消旧 AbortController，创建新的 controller，递增 generation，捕获本次 path，然后清 error 并设置 loading。
3. 响应仅在“仍挂载、未取消、generation 一致、提交路径未变”全部成立时更新状态。
4. 有效成功替换 `items` 并置 `hasLoaded=true`；有效失败保存 `normalizeError(cause)`。过时或取消的失败不显示错误。
5. 有效请求结束后关闭 loading。卸载会置 inactive、递增 generation 并取消当前读取。

`initialPath` 只初始化首次挂载的 ref 和 state。父组件变更参数时，使用 `search(newPath)` 明确提交，或让持有 Hook 的子组件按资源身份重挂载。例如班级页实际使用 `<ClassStudents key={selected.id} ... />`，避免上一个班级的查询草稿和表单留到新班级。

### 修改、失败与数据归属

写请求成功后可以 `await list.reload()` 保留当前已提交查询。若创建/重命名后必须显示被旧查询排除的对象，应像 `ClassesPage` 一样清除输入草稿，再 `search('/classes')`。Hook 不决定该产品行为，也不自动回到第一页。

它不提供 `setItems`、乐观更新、共享缓存或页面写入锁。写请求完成后的 toast、关闭弹窗和其他列表刷新，仍需由页面确认自己仍挂载且属于原资源。会话 generation 也不会代替这种业务响应保护，见[会话与 HTTP](session-http.md)。

## 真实消费者

- [`AccountsPage.tsx`](../../apps/web/src/pages/accounts/AccountsPage.tsx)、[`RolesPage.tsx`](../../apps/web/src/pages/roles/RolesPage.tsx) 使用 usePagedList 加载表格；账户编辑用角色选择器仍使用 useRemoteList 取得完整角色。
- [`AuthorizationPage.tsx`](../../apps/web/src/pages/authorization/AuthorizationPage.tsx) 同时读取角色和菜单，并独立持有授权草稿。
- [`ClassesPage.tsx`](../../apps/web/src/pages/classes/ClassesPage.tsx) 使用数组读取选择器；[`ClassStudents.tsx`](../../apps/web/src/pages/classes/components/ClassStudents.tsx) 按班级隔离 usePagedList 与表单，Excel 导出独立读取完整名册。
- [`AttendancePage.tsx`](../../apps/web/src/pages/attendance/AttendancePage.tsx) 使用 useRemoteList 读取班级、usePagedList 读取历史；[`AttendanceSession.tsx`](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx) 的明细表使用 usePagedList，完整详情继续服务下一位学生与全量统计。
- [`AuditPage.tsx`](../../apps/web/src/pages/audit/AuditPage.tsx) 使用 usePagedList 保留已提交的日期/ID/事件过滤与服务器排序分页，日期草稿验证仍由页面持有。
- [`RandomRollCallPage.tsx`](../../apps/web/src/pages/random-roll-call/RandomRollCallPage.tsx) 使用它读取随机点名班级和精简名册；按班级 key 重建请求，抽签与动画期间禁用名册刷新。抽签历史由独立本地状态持有，不属于 Hook 缓存。

## 验证方式

分页行为由 [ui.spec.ts](../../tests/browser/ui.spec.ts) 验证请求携带排序/过滤/页码、保持服务端返回顺序及迟到响应隔离；实际 SQL 的完整集排序、跨页稳定性、过滤总数与归属由 [list-pagination.test.ts](../../apps/api/test/list-pagination.test.ts) 在隔离 PostgreSQL 中验证。模拟接口不能代替数据库证据。

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 检查提交查询与迟到结果，[`classes.spec.ts`](../../tests/browser/classes.spec.ts) 检查切班读取与失败重试；点名消费者另见 [`attendance.spec.ts`](../../tests/browser/attendance.spec.ts)。以下覆盖查询提交路径。

按受影响的消费者执行以下命令；浏览器用例验证实际消费流程，不是各组件的独立单元测试。

```bash
pnpm --filter @halfacre/web typecheck
pnpm --filter @halfacre/web build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/workspace.spec.ts
```

浏览器验收需要已启动的应用、对应数据库和有效管理员凭据；连续登录可能受限流影响。具体准备、分批执行及跳过项报告见[测试指南](../development/testing.md)。文中概念示例未经独立执行。

## 维护清单

1. 验证首次成功/失败、失败后重试、重复提交相同查询以及旧响应晚于新响应。
2. 资源改变时显式 search 或 key 重挂载，保留 abort/generation/active/path 四项有效性条件。
3. 确认草稿变化、清空输入与实际提交仍分离；reset 与保存后的查询策略由业务决定。
4. 保留失败时的旧 items 与 hasLoaded 语义；需要改变返回形状时同步所有消费者。
