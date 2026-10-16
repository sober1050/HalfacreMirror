# 业务模块导航

[文档首页](../README.md) · [仓库结构](../architecture/repository.md) · [公共组件](../frontend/README.md)

服务端模块拥有自身数据与用例，通过 `public.ts` 的能力类型和 bootstrap 注入协作，不跨模块访问表。工作台没有独立服务端模块，随机点名只组合名册读取能力；不要求每项前端业务都有一套持久化层。入口与边界见[后端架构](../architecture/backend.md)和[公共能力](../backend/module-capabilities.md)。Web 页面按业务归入 `apps/web/src/pages/`，API 调用集中于 `api/`。

## 从任务找到入口

| 任务                               | 模块说明                                 | 主要 Web 消费者                            | 主要数据与归属                           |
| ---------------------------------- | ---------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| 调整工作台入口、个人概览           | [工作台](workspace.md)                   | `WorkspacePage`                            | 当前 `SessionUser`，无独立业务表         |
| 登录、续期、终端注销与改密         | [身份认证](authentication.md)            | `LoginPage`、`SessionProvider`、`AppShell` | PostgreSQL 账户、Redis 终端与权限投影    |
| 创建账户、角色分配、停用、重置密码 | [账户管理](accounts.md)                  | `AccountsPage`                             | 全局账户与 `account_roles`               |
| 维护角色名称、删除角色             | [角色管理](roles-authorization.md)       | `RolesPage`                                | 全局 `roles`                             |
| 授予资源、维护权限边界             | [资源授权](roles-authorization.md)       | `RoleResourcesDrawer`                      | `role_resources` 与持久化资源树          |
| 维护分组、菜单、按钮与接口         | [资源管理](resources.md)                 | `ResourcesPage`                            | 全局 `resources`                         |
| 班级 CRUD 与查询                   | [班级管理](classes-students.md#班级管理) | `ClassesPage`                              | `classes.owner_id` 为当前账户            |
| 学生 CRUD 与查询                   | [学生名册](classes-students.md#学生名册) | `ClassStudents`                            | 通过班级继承归属                         |
| Excel、姓名换行导入、名册导出      | [学生文件处理](student-transfer.md)      | `StudentImportModal`、Workbook Worker      | 读取名册或调用学生批量导入接口           |
| 开始点名、快捷键、历史、缺勤原因   | [出勤点名](attendance.md)                | `AttendancePage`、`AttendanceSession`      | 点名归当前账户；班名与名册保留快照       |
| 随机抽取、不重复、全屏与主题动画   | [随机点名](random-roll-call.md)          | `RandomRollCallPage`、`DrawStage`          | 当前浏览器按账户与班级保存，手动重新开始 |

审计入口：[组织管理审计](audit.md)，页面与查询 API 均通过可委派资源授权。完成新功能时从[学生 CRUD](../guides/crud-page.md)、[接口与列表](../guides/api-and-list-query.md)或[跨模块变更](../guides/cross-module-change.md)选择对应阅读路径。

## HTTP 契约的共同读法

每篇接口表列出完整 `/api` 路径。Web 的 [request](../../apps/web/src/api/client.ts) 自动加 `/api` 前缀，调用方使用 `/classes` 等相对 API 路径。类型和输入校验来自 [共享契约](../../packages/contracts/src/index.ts)，响应类型由 schema 推导，路由描述与同源 schema 生成 OpenAPI。

- 业务接口返回 JSON。账户、角色、学生、出勤历史和条目表格使用独立 `/page` 端点，审计使用 `/audit/events`，统一返回 `{ items, total, page, pageSize }`；完整数组保留给选择器、导出、名册与快照，详见[分页契约](../contracts/pagination.md)。
- 创建账户、角色、资源、班级、学生、批量导入、开始点名返回 `201`；其余成功操作一般为 `200`。管理账户终端的注销命令已提交但尚未同步时返回 `202`，详见[账户管理](accounts.md)。
- `Success` 为 `{ ok: true }`。错误体为 `{ code, params?, issues?, traceId }`，详见 [错误协议](../contracts/error-protocol.md)。
- API 实体路径 ID 使用雪花十进制字符串校验；返回时间字段为 ISO 字符串。请求中的“可选”与 PATCH 的“部分修改”并不等价，具体以各模块 schema 为准。
- `POST/PATCH/PUT/DELETE` 均要求可信 `Origin` 和 `X-Requested-With: HalfacreMirror`；Cookie、权限、归属由服务端检查。详见 [后端授权](../backend/authorization.md)。
- 班级、学生、点名按账户隔离，包括管理员；账户和角色属于全局管理资源，不套用教师业务数据的归属规则。

## 修改前后的检查路径

先看模块的契约、状态归属和扩展入口，再查看对应源码与测试。涉及菜单时同时检查共享契约、路由、图标、授权说明、资源模型、初始化和角色依赖；涉及表结构时遵循 [数据库与迁移](../backend/database.md)。

本文档中的测试段落说明现有测试文件断言什么，不代表文档编写时运行过这些测试。执行环境、数据库清理边界和检查命令统一见 [测试指南](../standards/testing.md)。未独立运行的代码片段会标为调用示意；优先使用链接所指的真实调用和测试。

[返回文档首页](../README.md) · [后端目录](../backend/README.md) · [公共组件目录](../frontend/README.md)
