# 场景开发指南

[文档导航](../README.md) · [开发规范](../standards/README.md)

按正在做的任务选择入口。指南复用当前仓库的真实实现，组织阅读顺序、改动步骤和验证方法；接口详情仍以所链接的能力或契约文档为主。

| 场景                         | 先读                                                                        | 路线                                        |
| ---------------------------- | --------------------------------------------------------------------------- | ------------------------------------------- |
| 首次运行项目                 | [系统架构](../architecture/repository.md)                                   | [本地启动](getting-started.md)              |
| 开发增删改查页面             | [编码](../standards/coding.md)、[界面](../standards/ui.md)                  | [学生 CRUD 主线](crud-page.md)              |
| 批量导入、容量检查和分批插入 | [数据库](../backend/database.md)、[事务](../backend/transactions.md)        | [批量插入](batch-insert.md)                 |
| 新页面、布局、菜单和权限     | [前端架构](../architecture/frontend.md)、[共享契约](../contracts/README.md) | [页面与权限](page-and-permissions.md)       |
| 字段、API、筛选、排序和分页  | 对应[业务模块](../modules/README.md)                                        | [接口与列表查询](api-and-list-query.md)     |
| 跨模块协作与删除关联         | [后端架构](../architecture/backend.md)、[事务](../backend/transactions.md)  | [跨模块变更](cross-module-change.md)        |
| 公共组件、Hook 或服务变更    | 对应[前端能力](../frontend/README.md)或[后端能力](../backend/README.md)     | [公共能力变更](shared-capability-change.md) |

## 如何积累开发经验

可复用的经验在本目录按场景维护：明确适用条件、具体步骤、常见错误、源码依据和完成检查，使用[指南模板](../templates/guide.md)。与已有场景相同的经验优先补入原页，避免重复教程。

本目录不保存待定方案、任务进度、实施日志或某次测试运行结果。经验只有在核对当前实现并明确边界后才进入正式指南，不把曾经采用的临时做法写成通用规则。维护要求见[文档规范](../standards/documentation.md)。
