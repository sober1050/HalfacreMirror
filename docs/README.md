# 开发文档导航

这套文档面向新加入的开发者和在仓库内工作的 AI。内容以当前源码、迁移和测试为依据；文档说明职责、使用方式与开发约束，具体实现以所链接的代码为准。

## 第一次参与开发

1. 阅读[目录与架构](architecture/repository.md)，确认改动属于哪一层、谁拥有数据和状态。
2. 阅读[技术栈与选择依据](architecture/technology.md)，了解现有技术的职责和使用边界。
3. 按[本地启动](development/getting-started.md)运行应用，再阅读[开发规范](development/conventions.md)。
4. 从下方找到对应组件和业务模块，按[新增或修改功能](development/adding-feature.md)完成一个前后端闭环。
5. 按[测试与验收](development/testing.md)验证，按[文档维护](development/documentation.md)同步文档。

## 按任务查阅

| 任务                           | 必读资料                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| 配置环境、启动和停止服务       | [本地启动](development/getting-started.md)、[命令目录](development/commands.md)                                       |
| 修改目录、依赖或共享类型       | [目录与架构](architecture/repository.md)、[技术栈](architecture/technology.md)、[共享契约](architecture/contracts.md) |
| 新增页面、表格、弹窗或公共组件 | [组件目录](components/README.md)、[开发规范](development/conventions.md)                                              |
| 修改请求、会话和异步状态       | [会话与 HTTP](components/session-http.md)、[远程列表](components/remote-list.md)                                      |
| 新增接口、调整鉴权或事务       | [服务端运行时](backend/runtime.md)、[权限与事务](backend/authorization.md)、[数据库](backend/database.md)             |
| 修改具体业务                   | [模块目录](modules/README.md)，再进入对应模块页                                                                       |
| 添加测试或排查验收失败         | [测试与验收](development/testing.md)、[命令目录](development/commands.md)                                             |
| 发布运行环境                   | [部署与运维](operations/deployment.md)                                                                                |
| 新增或调整文档                 | [文档交付标准](development/documentation.md)、[写作模板](templates/README.md)                                         |
| AI 执行开发需求                | 根目录 [AGENTS.md](../AGENTS.md)，再按其中任务入口读取文档                                                            |

## 跨端约定与指南

- [雪花 ID 与无外键关联](architecture/identifiers.md)
- [时间与时区](architecture/time-and-timezones.md)
- [机器错误协议](architecture/error-protocol.md)
- [工程基线 ADR](architecture/decisions/001-engineering-baseline.md)
- [前端指南](development/frontend.md) · [后端指南](development/backend.md)

## 公共封装

[组件目录](components/README.md)按导出能力列出说明与消费者，包含页面框架、表格工具栏和分页、弹窗反馈、品牌与版权、远程列表、HTTP 和会话。业务专属组件在对应模块页说明，不能仅因为位于 TSX 文件中就当作通用组件复用。

服务端基础能力分为[运行时与 HTTP](backend/runtime.md)、[权限与事务](backend/authorization.md)、[数据库与迁移](backend/database.md)。共享的输入校验、菜单和响应类型见[契约目录](architecture/contracts.md)。

## 业务模块

- [工作台](modules/workspace.md)
- [认证与会话](modules/authentication.md)
- [账户管理](modules/accounts.md)
- [角色与菜单授权](modules/roles-authorization.md)
- [班级与学生](modules/classes-students.md)
- [学生导入与导出](modules/student-transfer.md)
- [出勤点名](modules/attendance.md)
- [随机点名](modules/random-roll-call.md)
- [组织管理审计](modules/audit.md)

## 实施方案

改造范围与实施要求见[方案目录](../plan/README.md)及[工程化整体改造方案](../plan/engineering-modernization.md)。方案中的目标能力不代表当前实现，实施后再同步对应架构、能力和业务文档。

## 文档的验证边界

`pnpm docs:check` 检查相对链接、锚点、导航、源码索引，以及模块/能力页的必需章节、正文、模板占位符和源码/测试证据链接。新业务必须按[交付标准](development/documentation.md)同步文档，缺少文档不能标记完成。

自动检查不证明业务描述正确，也不执行任意代码片段；内容须人工对照源码审查。各能力页标注真实消费者和测试入口，交付时只报告本次实际执行的结果。

[返回项目首页](../README.md)
