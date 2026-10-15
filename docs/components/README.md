# Web 公共封装目录

[返回文档导航](../README.md) · [组件目录](README.md)

新增页面、列表、弹窗或异步请求时，先从下面的职责找到现有封装。这里的“公共”指仓库内多个功能可复用的接口；业务页面即使使用 `export`，仍由对应业务模块维护。

界面文案必须遵守[开发规范](../development/conventions.md#界面文案强规范)，公共组件的可选文字参数不得承载页面副标题、弹窗导语或表尾说明。组件基于 Ant Design，入口配置当前语言 locale、黑白主调、语义状态色和消息上下文；公共 CSS 为导航、内容面板、弹窗/遮罩与控件提供统一的半透明毛玻璃表面，语言选择器的触发器、焦点与下拉选中态复用相同视觉变量，功能入口保留适量强调色。`DataTable<T>` 使用 `columns` / `dataSource`，`ListToolbar` 支持可选搜索，`DataTable` 内部组合 `TablePagination`，提供多条件排序浮层、可拖拽排序的列设置浮层、左右固定按钮、独立表头拖宽、常驻分页计数与可选缓存；外部边框和尺寸由页面容器决定。文中代码块为概念说明，未经独立执行；实际消费者及现有测试是核验入口，不能据此声称文档示例已被测试。

## 按任务查找

| 要做的事                                  | 先读                                 | 责任边界                                         |
| ----------------------------------------- | ------------------------------------ | ------------------------------------------------ |
| 接入路由、菜单或账户操作                  | [应用壳与路由](app-shell.md)         | 页面输出业务内容；壳提供导航、账户入口和路由出口 |
| 调整业务区滚动、页面留白或版权            | [业务页面与页脚](business-page.md)   | 页面使用壳内已有的 `BusinessPage`                |
| 创建列表、筛选和分页                      | [表格组合](data-table.md)            | 组件负责表格交互与列偏好；页面持有请求和业务草稿 |
| 展示加载、错误或空结果                    | [反馈状态](feedback.md)              | 反馈组件不发请求、不持有错误状态                 |
| 创建表单或确认弹窗                        | [应用弹窗](modal.md)                 | 父组件持有开关、草稿、保存锁和错误               |
| 校验业务表单字段                          | [表单与契约校验](form-validation.md) | 共享契约提供规则；Ant 展示当前语言的字段错误     |
| 使用品牌或菜单图标                        | [品牌与图标](branding.md)            | 菜单定义来自共享契约，图标映射来自 Web           |
| 加载数组/分页接口、提交查询、处理迟到响应 | [远程列表 Hook](remote-list.md)      | Hook 管读取生命周期；页面管业务修改与资源身份    |
| 读取登录态、登录/退出、调用 JSON API      | [会话与 HTTP](session-http.md)       | 会话管理与请求响应保护分层，服务端负责最终授权   |

新增能力：[三语与偏好](internationalization.md)、[时间格式化](date-time.md)。错误对象与动态反馈见[反馈状态](feedback.md)。

## 公共导出符号全量清单

| 源码                                                                                            | 导出符号                                                                                                  | 使用文档                             |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| [`App.tsx`](../../apps/web/src/App.tsx)                                                         | `Application`                                                                                             | [应用入口](app-shell.md)             |
| [`layouts/AppLayout/AppShell.tsx`](../../apps/web/src/layouts/AppLayout/AppShell.tsx)           | `AppShell`                                                                                                | [应用壳](app-shell.md)               |
| [`layouts/AppLayout/BusinessPage.tsx`](../../apps/web/src/layouts/AppLayout/BusinessPage.tsx)   | `BusinessPage`                                                                                            | [业务页面](business-page.md)         |
| [`layouts/AppLayout/Copyright.tsx`](../../apps/web/src/layouts/AppLayout/Copyright.tsx)         | `Copyright`                                                                                               | [版权](business-page.md)             |
| [`layouts/AppLayout/SidebarFooter.tsx`](../../apps/web/src/layouts/AppLayout/SidebarFooter.tsx) | `SidebarFooter`                                                                                           | [侧栏页脚](business-page.md)         |
| [`components/DataTable/index.tsx`](../../apps/web/src/components/DataTable/index.tsx)           | `DataTable`、`DataTableProps`、`DataTableColumn`、`DataTablePagination`、`ListToolbar`、`TablePagination` | [表格组合](data-table.md)            |
| [`components.tsx`](../../apps/web/src/components/index.tsx)                                     | `Brand`、`menuIcons`                                                                                      | [品牌与图标](branding.md)            |
| [`components.tsx`](../../apps/web/src/components/index.tsx)                                     | `ErrorNotice`、`LoadingPage`、`EmptyState`                                                                | [反馈状态](feedback.md)              |
| [`components.tsx`](../../apps/web/src/components/index.tsx)                                     | `AppModal`                                                                                                | [应用弹窗](modal.md)                 |
| [`form-validation.tsx`](../../apps/web/src/components/form-validation.tsx)                      | `contractRule`                                                                                            | [表单与契约校验](form-validation.md) |
| [`hooks/useRemoteList.ts`](../../apps/web/src/hooks/useRemoteList.ts)                           | `useRemoteList`                                                                                           | [远程列表](remote-list.md)           |
| [`hooks/usePagedList.ts`](../../apps/web/src/hooks/usePagedList.ts)                             | `usePagedList`                                                                                            | [远程列表](remote-list.md)           |
| [`session.tsx`](../../apps/web/src/stores/session.tsx)                                          | `SessionProvider`、`useSession`                                                                           | [会话接口](session-http.md)          |
| [`api.ts`](../../apps/web/src/api/client.ts)                                                    | `request`、`RequestError`、`advanceSessionGeneration`                                                     | [HTTP 接口](session-http.md)         |

`ProtectedRoute`、`PageResult` 位于 routes，`ChangePassword` 位于登录业务目录，属于应用内部组合，见[应用壳](app-shell.md)。`ListToolbarProps`、`ListActions`、`SessionState` 是实现文件内类型，当前没有单独导出；调用组件或 Hook 时由 TypeScript 推断参数和返回值。

其他公共导出集中说明于[三语与偏好](internationalization.md)、[时间格式化](date-time.md)及[HTTP/机器错误](session-http.md)，包括 LanguageSelector、LocalizedText、角色显示、ApplicationError、normalizeError、validationError 与 withQuery。

[路由注册](../../apps/web/src/routes/index.tsx)提供 ApplicationRoutes，[路由保护](../../apps/web/src/routes/ProtectedRoute.tsx)提供 ProtectedRoute/PageResult；[设计 token](../../apps/web/src/styles/tokens.ts)导出 designTokens、cssVariables、theme，提供统一数值与主题映射，详见[应用壳](app-shell.md)。

## 业务导出归属

下列符号可以搜索和定位，但不作为跨业务的公共组件使用。

| 源码与符号                                                                                                                                                                                | 业务文档                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [`LoginPage`](../../apps/web/src/pages/login/LoginPage.tsx)                                                                                                                               | [认证与会话](../modules/authentication.md)          |
| [`WorkspacePage`](../../apps/web/src/pages/workspace/WorkspacePage.tsx)                                                                                                                   | [工作台](../modules/workspace.md)                   |
| [`AccountsPage`](../../apps/web/src/pages/accounts/AccountsPage.tsx)                                                                                                                      | [账户管理](../modules/accounts.md)                  |
| [`RolesPage`](../../apps/web/src/pages/roles/RolesPage.tsx)、[`AuthorizationPage`](../../apps/web/src/pages/authorization/AuthorizationPage.tsx)                                          | [角色与菜单授权](../modules/roles-authorization.md) |
| [`ClassesPage`](../../apps/web/src/pages/classes/ClassesPage.tsx)、[`ClassStudents`](../../apps/web/src/pages/classes/components/ClassStudents.tsx)                                       | [班级与学生](../modules/classes-students.md)        |
| [`AttendancePage`](../../apps/web/src/pages/attendance/AttendancePage.tsx)、[`AttendanceSession`、`attendanceTime`](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx) | [出勤点名](../modules/attendance.md)                |
| [`StudentImportModal`](../../apps/web/src/pages/classes/components/StudentImportModal.tsx)                                                                                                | [学生导入导出](../modules/student-transfer.md)      |
| [`MAX_WORKBOOK_BYTES`、`ImportRow`、`ImportPreview`、`previewRows`、`previewNames`、`rosterFilename`](../../apps/web/src/pages/classes/transfer/import-preview.ts)                        | [学生导入导出](../modules/student-transfer.md)      |
| [`readStudentWorkbook`、`writeStudentWorkbook`](../../apps/web/src/pages/classes/transfer/workbook.ts)                                                                                    | [学生导入导出](../modules/student-transfer.md)      |
| [`WorkbookJob`、`WorkbookReply`、`runWorkbookJob`、`downloadRoster`](../../apps/web/src/pages/classes/transfer/workbook-job.ts)                                                           | [学生导入导出](../modules/student-transfer.md)      |

[`main.tsx`](../../apps/web/src/main.tsx) 和 [`workbook.worker.ts`](../../apps/web/src/pages/classes/transfer/workbook.worker.ts) 是执行入口，不提供组件导出。

## 修改公共封装的完成条件

[随机点名模块](../modules/random-roll-call.md)维护 `RandomRollCallPage`、`DrawStage` 与本地状态函数；这些是业务专属能力，不作为公共页面或动画封装。

1. 核对本文列出的实际消费者，并补充相应参数、行为和示例说明。
2. UI 变更同时核对桌面与移动端，公共表格的工具栏、行操作、状态、分页和 CSS 应一并一致。
3. 生命周期变更验证卸载、迟到响应、取消、失败恢复和账户切换中受影响的路径。
4. 运行与改动匹配的类型检查和行为测试；交付时分别说明实际运行、跳过和仅静态审阅的内容。
