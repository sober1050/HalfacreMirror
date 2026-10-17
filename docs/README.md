# 开发文档

这套文档说明当前架构、已实现的能力和必须遵守的开发规则，面向开发者与 AI。事实依据是当前源码、迁移和测试；待定设计及某次任务的执行记录不属于这里的能力说明。

## 第一次参与开发

[本地启动](guides/getting-started.md) → [系统与目录](architecture/repository.md) → [开发规范](standards/README.md) → [学生 CRUD 主线](guides/crud-page.md) → [测试与交付](standards/testing.md)。

按主要工作继续读[前端架构](architecture/frontend.md)或[后端架构](architecture/backend.md)，再进入对应能力和业务文档。

## 按任务查阅

| 任务                       | 阅读顺序                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 开发一个增删改查页面       | [CRUD 主线](guides/crud-page.md) → [共享契约](contracts/README.md) → [前端能力](frontend/README.md) / [后端能力](backend/README.md) |
| 接入布局、页面和权限       | [页面与权限](guides/page-and-permissions.md) → [界面规范](standards/ui.md)                                                          |
| 调整接口、字段、筛选或分页 | [接口与列表查询](guides/api-and-list-query.md) → 对应[业务模块](modules/README.md)                                                  |
| 批量导入或数据库分批插入   | [批量插入指南](guides/batch-insert.md) → [数据库能力](backend/database.md) → 对应[业务模块](modules/README.md)                      |
| 跨模块读取、写入或删除     | [跨模块变更](guides/cross-module-change.md) → [事务](backend/transactions.md)                                                       |
| 修改公共组件、Hook 或服务  | [公共能力变更](guides/shared-capability-change.md) → 对应能力页和消费者                                                             |
| 配置环境、部署、发布或恢复 | [运维](operations/README.md) → [测试范围](standards/testing.md)                                                                     |
| 编写文档或整理开发经验     | [文档规范](standards/documentation.md) → [模板](templates/README.md)                                                                |

## 目录与内容归属

| 目录                                   | 内容                               | 应在这里找到的答案                       |
| -------------------------------------- | ---------------------------------- | ---------------------------------------- |
| [architecture](architecture/README.md) | 系统、前端、后端、仓库目录与技术栈 | 为什么属于这一层，谁拥有状态和数据？     |
| [standards](standards/README.md)       | 编码、界面、测试和文档规范         | 哪些约束必须遵守，完成条件是什么？       |
| [contracts](contracts/README.md)       | 输入响应与跨端协议                 | Web 和 API 如何保持相同的校验与语义？    |
| [frontend](frontend/README.md)         | 组件、Hook、请求、会话和工具       | 应该复用什么，如何调用并处理状态？       |
| [backend](backend/README.md)           | 平台服务、权限事务与模块公开能力   | 如何接入运行时、数据和模块协作？         |
| [modules](modules/README.md)           | 现有业务规则、接口与流程           | 这个业务现在如何工作，扩展会影响谁？     |
| [guides](guides/README.md)             | 场景开发流程与可复用经验           | 当前任务先看什么、按什么步骤修改和验证？ |
| [operations](operations/README.md)     | 配置、命令、部署和恢复             | 如何运行、观测并维护应用？               |
| [templates](templates/README.md)       | 文档写作模板                       | 新增文档必须回答哪些问题？               |

同一规则只在一个位置完整说明，其他页面链接引用。架构描述责任，规范规定约束，能力页说明接口，业务页说明业务语义，指南把它们组合成步骤。文件归属及维护规则见[文档规范](standards/documentation.md)。

## 如何使用源码与验证入口

能力页和业务页直接链接实际源码、消费者及测试。`pnpm docs:check` 检查结构、链接、导航和源码覆盖，不证明业务描述正确，也不执行任意代码块；`pnpm test:docs` 执行检查器测试和明确登记的文档示例。

阅读到示意代码时先确认其上下文与验证等级。交付只报告实际执行结果，测试文件存在、历史通过或模拟 API 均不能替代本轮真实验收。

[项目首页](../README.md) · [AI 任务入口](../AGENTS.md)
