# 业务模块导航

[文档首页](../README.md) · [仓库结构](../architecture/repository.md) · [公共组件](../components/README.md)

这里的“模块”是阅读和修改入口，当前源码没有同名的 DDD 模块目录。HTTP 路由集中在 [app.ts](../../apps/api/src/app.ts)，身份和授权查询在 [store.ts](../../apps/api/src/store.ts)，班级和点名操作分别在 [classes.ts](../../apps/api/src/classes.ts)、[attendance.ts](../../apps/api/src/attendance.ts)。页面按业务拆在 `apps/web/src/pages/`。

## 从任务找到入口

| 任务                               | 模块说明                                    | 主要 Web 消费者                            | 主要数据与归属                           |
| ---------------------------------- | ------------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| 调整工作台入口、个人概览           | [工作台](workspace.md)                      | `WorkspacePage`                            | 当前 `SessionUser`，无独立业务表         |
| 登录、退出、改密、会话失效         | [身份认证](authentication.md)               | `LoginPage`、`SessionProvider`、`AppShell` | `accounts`、`sessions`                   |
| 创建账户、角色分配、停用、重置密码 | [账户管理](accounts.md)                     | `AccountsPage`                             | 全局账户与 `account_roles`               |
| 维护角色名称、删除角色             | [角色管理](roles-authorization.md#角色管理) | `RolesPage`                                | 全局 `roles`                             |
| 授予菜单、维护权限边界             | [菜单授权](roles-authorization.md#菜单授权) | `AuthorizationPage`                        | `role_menus` + 代码中的菜单目录          |
| 班级 CRUD 与查询                   | [班级管理](classes-students.md#班级管理)    | `ClassesPage`                              | `classes.owner_id` 为当前账户            |
| 学生 CRUD 与查询                   | [学生名册](classes-students.md#学生名册)    | `ClassStudents`                            | 通过班级继承归属                         |
| Excel、姓名换行导入、名册导出      | [学生文件处理](student-transfer.md)         | `StudentImportModal`、Workbook Worker      | 读取名册或调用学生批量导入接口           |
| 开始点名、快捷键、历史、缺勤原因   | [出勤点名](attendance.md)                   | `AttendancePage`、`AttendanceSession`      | 点名归当前账户；班名与名册保留快照       |
| 随机抽取、不重复、全屏与主题动画   | [随机点名](random-roll-call.md)             | `RandomRollCallPage`、`DrawStage`          | 当前浏览器按账户与班级保存，手动重新开始 |

## HTTP 契约的共同读法

每篇接口表列出完整 `/api` 路径。Web 的 [request](../../apps/web/src/api.ts) 自动加 `/api` 前缀，调用方使用 `/classes` 等相对 API 路径。类型和输入校验来自 [共享契约](../../packages/contracts/src/index.ts)，不是由 OpenAPI 生成；当前没有 OpenAPI 生成流程。

- 所有接口返回 JSON。列表直接返回数组，没有统一分页信封；现有页面在浏览器切片分页。
- 创建账户、角色、班级、学生、批量导入、开始点名返回 `201`；其余成功操作一般为 `200`。
- `Success` 为 `{ ok: true }`。错误体为 `{ code, message }`，详见 [运行时错误映射](../backend/runtime.md#错误与响应)。
- API 路径 ID 使用 UUID 校验；返回时间字段为 ISO 字符串。请求中的“可选”与 PATCH 的“部分修改”并不等价，具体以各模块 schema 为准。
- `POST/PATCH/PUT/DELETE` 均要求可信 `Origin` 和 `X-Requested-With: HalfacreMirror`；Cookie、权限、归属由服务端检查。详见 [后端授权](../backend/authorization.md)。
- 班级、学生、点名按账户隔离，包括管理员；账户和角色属于全局管理资源，不套用教师业务数据的归属规则。

## 修改前后的检查路径

先看模块的契约、状态归属和扩展入口，再查看对应源码与测试。涉及菜单时同时检查共享契约、路由、图标、授权说明、数据库菜单 CHECK、迁移和 seed；涉及表结构时遵循 [数据库与迁移](../backend/database.md)。

本文档中的测试段落说明现有测试文件断言什么，不代表文档编写时运行过这些测试。执行环境、数据库清理边界和检查命令统一见 [测试指南](../development/testing.md)。未独立运行的代码片段会标为调用示意；优先使用链接所指的真实调用和测试。

[返回文档首页](../README.md) · [后端目录](../backend/README.md) · [公共组件目录](../components/README.md)
