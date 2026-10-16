# 前端公共能力

[文档导航](../README.md) · [前端架构](../architecture/frontend.md) · [开发 CRUD 页面](../guides/crud-page.md)

这里按职责查找仓库内可复用的组件、Hook、服务与纯函数。先从任务选择能力，再读对应页的参数、状态和真实消费者；业务专属组件即使导出，也继续由业务模块维护。界面强制要求统一见[界面规范](../standards/ui.md)。

## 布局与页面入口

| 能力                                    | 接口与作用                                                                                                                | 源码                                                                                                                                                                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [应用壳与路由](app-shell.md)            | Application 连接路由表；ApplicationRoutes 分流登录与业务页；AppShell 提供导航、账户操作和 Outlet；ProtectedRoute 控制展示 | [App](../../apps/web/src/App.tsx)、[路由表](../../apps/web/src/routes/index.tsx)、[路由保护](../../apps/web/src/routes/ProtectedRoute.tsx)、[AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)       |
| [业务容器与页脚](business-page.md)      | BusinessPage 由壳挂载一次；Copyright 与 SidebarFooter 提供页脚                                                            | [BusinessPage](../../apps/web/src/layouts/AppLayout/BusinessPage.tsx)、[Copyright](../../apps/web/src/layouts/AppLayout/Copyright.tsx)、[SidebarFooter](../../apps/web/src/layouts/AppLayout/SidebarFooter.tsx) |
| [品牌与资源图标](branding.md)           | Brand、ResourceIcon 提供显示内容，不判断权限                                                                              | [公共组件入口](../../apps/web/src/components/index.tsx)                                                                                                                                                         |
| [主题与表面接入](app-shell.md#使用示例) | designTokens、cssVariables、theme 统一数值、CSS 变量和 Ant 主题                                                           | [tokens](../../apps/web/src/styles/tokens.ts)、[main](../../apps/web/src/main.tsx)                                                                                                                              |

## 列表、表单与反馈

| 要做的事                           | 先用什么                                                                                                              | 页面仍负责什么                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 组合表格、查询工具栏、列设置和分页 | [DataTable / ListToolbar / TablePagination](data-table.md)；导出 DataTableProps、DataTableColumn、DataTablePagination | 请求、草稿、业务列、操作权限、写入与外层面板   |
| 读取分页表格或完整数组选择器       | [usePagedList / useRemoteList](remote-list.md)                                                                        | 输入草稿、资源身份、表单、成功写入后的刷新策略 |
| 编辑或确认操作                     | [AppModal](modal.md)                                                                                                  | 目标、open、草稿、同步锁、pending、请求及错误  |
| 复用共享字段校验                   | [contractRule](form-validation.md)                                                                                    | Ant Form 绑定、完整对象解析和服务端校验        |
| 展示机器错误、加载或空结果         | [ErrorContent / ErrorNotice / LoadingPage / EmptyState](feedback.md)                                                  | 判断状态、保存错误、清错和重试请求             |

源码入口：[表格](../../apps/web/src/components/DataTable/index.tsx)、[分页 Hook](../../apps/web/src/hooks/usePagedList.ts)、[数组 Hook](../../apps/web/src/hooks/useRemoteList.ts)、[弹窗与反馈](../../apps/web/src/components/index.tsx)、[字段适配](../../apps/web/src/components/form-validation.tsx)、[错误内容](../../apps/web/src/components/ErrorContent.tsx)。`ListToolbarProps`、`ListActions` 目前是实现内类型，调用方通过 TypeScript 推断参数。

## HTTP、会话与显示服务

| 能力                                       | 公开接口                                                                                                                                | 责任边界                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| [登录设备](session-devices.md)             | SessionDevices(account?, onClose)                                                                                                       | 个人与受管账户终端查询、撤销及待同步状态              |
| [HTTP 与会话](session-http.md)             | request、RequestError、advanceSessionGeneration；SessionProvider、useSession；withQuery                                                 | JSON 协议与身份快照；业务资源的迟到响应仍由调用方隔离 |
| [机器错误适配](session-http.md#请求和错误) | AppError、ApplicationError、normalizeError、validationError                                                                             | 保存机器 code/params/issues，由反馈组件渲染当前语言   |
| [三语与偏好](internationalization.md)      | Locale、locales、LANGUAGE_KEY、resolveLocale、i18n、t、LanguageSelector、useDocumentLanguage、LocalizedText、localizedMessage、roleName | 系统文案和偏好；不翻译业务数据、不重置页面状态        |
| [时间格式化](date-time.md)                 | clientTimeZone、formatDateTime、useFormatters                                                                                           | 按客户端时区显示原始时间点，不生成业务时间            |

源码入口：[HTTP](../../apps/web/src/api/client.ts)、[路径 helper](../../apps/web/src/api/paths.ts)、[会话](../../apps/web/src/stores/session.tsx)、[错误](../../apps/web/src/common/errors.ts)、[三语资源](../../apps/web/src/locales/index.ts)、[语言偏好](../../apps/web/src/stores/preferences.tsx)、[动态消息](../../apps/web/src/components/LocalizedText.tsx)、[角色显示](../../apps/web/src/common/roles.ts)、[时间函数](../../apps/web/src/common/date-time.ts)、[时间 Hook](../../apps/web/src/hooks/useFormatters.ts)。`SessionState` 当前保留在实现内部，不需要调用方重新定义。

## 业务导出归属

下列入口只用于定位真实业务。使用、状态机、文件处理与失败恢复到对应模块阅读，不复制为公共能力。

| 源码与符号                                                                                                                                                                                | 业务文档                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [`LoginPage`](../../apps/web/src/pages/login/LoginPage.tsx)                                                                                                                               | [认证与会话](../modules/authentication.md)          |
| [`WorkspacePage`](../../apps/web/src/pages/workspace/WorkspacePage.tsx)                                                                                                                   | [工作台](../modules/workspace.md)                   |
| [`AccountsPage`](../../apps/web/src/pages/accounts/AccountsPage.tsx)                                                                                                                      | [账户管理](../modules/accounts.md)                  |
| [`RolesPage`](../../apps/web/src/pages/roles/RolesPage.tsx)、[`RoleResourcesDrawer`](../../apps/web/src/pages/roles/RoleResourcesDrawer.tsx)                                              | [角色与资源授权](../modules/roles-authorization.md) |
| [`ResourcesPage`](../../apps/web/src/pages/resources/ResourcesPage.tsx)                                                                                                                   | [资源树管理](../modules/resources.md)               |
| [`ClassesPage`](../../apps/web/src/pages/classes/ClassesPage.tsx)、[`ClassStudents`](../../apps/web/src/pages/classes/components/ClassStudents.tsx)                                       | [班级与学生](../modules/classes-students.md)        |
| [`AttendancePage`](../../apps/web/src/pages/attendance/AttendancePage.tsx)、[`AttendanceSession`、`attendanceTime`](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx) | [出勤点名](../modules/attendance.md)                |
| [`StudentImportModal`](../../apps/web/src/pages/classes/components/StudentImportModal.tsx)                                                                                                | [学生导入导出](../modules/student-transfer.md)      |
| [`MAX_WORKBOOK_BYTES`、`ImportRow`、`ImportPreview`、`previewRows`、`previewNames`、`rosterFilename`](../../apps/web/src/pages/classes/transfer/import-preview.ts)                        | [学生导入导出](../modules/student-transfer.md)      |
| [`readStudentWorkbook`、`writeStudentWorkbook`](../../apps/web/src/pages/classes/transfer/workbook.ts)                                                                                    | [学生导入导出](../modules/student-transfer.md)      |
| [`WorkbookJob`、`WorkbookReply`、`runWorkbookJob`、`downloadRoster`](../../apps/web/src/pages/classes/transfer/workbook-job.ts)                                                           | [学生导入导出](../modules/student-transfer.md)      |

[`main.tsx`](../../apps/web/src/main.tsx) 和 [`workbook.worker.ts`](../../apps/web/src/pages/classes/transfer/workbook.worker.ts) 是执行入口，不提供组件导出。

[随机点名模块](../modules/random-roll-call.md)拥有 RandomRollCallPage、DrawStage、本地记录和抽样；[审计模块](../modules/audit.md)拥有 AuditPage 与日期过滤。ChangePassword 归[认证模块](../modules/authentication.md)，由壳调用。

## 修改与验证

修改公共能力从[公共能力修改指南](../guides/shared-capability-change.md)进入，核对所有消费者及失败边界。每篇能力页保留真实源码和测试入口；测试文件存在不等于本次执行通过。独立片段未执行时明确标注，浏览器、数据库与视觉验收的证据按[测试规范](../standards/testing.md)分别报告。

资源展示与按钮判断：[资源能力](access.md)，包括 useAccess、Access、页面/导航投影和资源名称适配。
