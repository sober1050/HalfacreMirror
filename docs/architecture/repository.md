# 系统与仓库目录

[文档导航](../README.md) · [架构目录](README.md) · [技术栈](technology.md)

## 产品与部署边界

半亩方塘服务单个学校或团队，由管理员开户。教师班级、学生和点名数据按账户隔离，内建系统管理员也没有跨账户访问例外。账户、角色、资源和审计属于组织管理资源，均按 RBAC 授权；资源维护与审计可以在管理范围内委派。

系统采用 React Web、Fastify API、PostgreSQL 和 Redis 的模块化单体。生产由 Caddy 提供静态站点和 `/api` 同源代理；没有多租户、外部消息队列或独立微服务；身份增量同步使用数据库 outbox。当前数据库基线不支持旧开发版 UUID 数据升级，旧 URL、接口与浏览器进度不作兼容；原数据库不自动清理。运行结构见[部署](../operations/deployment.md)。

```mermaid
flowchart LR
  Browser[浏览器 React Web] -->|HTTPS| Caddy[Caddy 静态站点与同源代理]
  Caddy -->|/api| API[Fastify 模块化单体]
  API --> DB[(PostgreSQL)]
  API --> Redis[(Redis 会话与权限投影)]
```

## 仓库目录与依赖方向

| 目录                            | 职责                                            | 边界                                                |
| ------------------------------- | ----------------------------------------------- | --------------------------------------------------- |
| `apps/web`                      | 浏览器入口、页面、公共 UI、请求、会话及三语资源 | 不依赖 API 私有模块或数据库模型                     |
| `apps/api`                      | HTTP、认证授权、业务用例、模块数据与平台资源    | 业务模块不互相读取私有实现和表                      |
| `packages/contracts`            | 跨端输入输出、资源权限及机器协议                | 不依赖 Web 或 API 实现                              |
| `scripts`                       | 开发进程、质量检查及隔离验收                    | 测试只管理自有资源                                  |
| `tests`                         | 浏览器、开发进程、边界与文档验证                | API/Web/contracts 的专属测试也保留在各工作区        |
| `deploy`、Compose 与 Dockerfile | 单机生产装配及配置示例                          | 不保存真实秘密                                      |
| `docs`                          | 当前架构、规范、能力、业务、指南和运维事实      | 内容分类见[文档总目录](../README.md#目录与内容归属) |

依赖方向是 Web → contracts、API → contracts。API 内部由 bootstrap 注入模块公开能力；platform 不反向依赖业务模块。[边界检查器](../../scripts/check-boundaries.mjs)检查模块引用、公开类型、循环、表所有权及外键禁令。

当前模块的 Drizzle `pgTable` 声明须在[所有权清单](../../scripts/table-ownership.json)登记为所属模块；门禁检查漏登记、错误归属和已登记表的跨模块静态 SQL 引用。平台原始 SQL 与动态 SQL 的覆盖边界见[质量门禁说明](../operations/commands.md#质量门禁)，历史迁移不作为当前表集合的等集依据。

## 后端模块所有权

| 模块             | 拥有的业务与公开入口                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| identity         | 账户、角色、资源、会话、授权、最后管理员约束；[公开类型](../../apps/api/src/modules/identity/public.ts)     |
| classes          | 班级、学生、完整名册、导入和删除协作；[公开类型](../../apps/api/src/modules/classes/public.ts)              |
| attendance       | 出勤、历史快照、幂等开始及来源引用清理；[公开类型](../../apps/api/src/modules/attendance/public.ts)         |
| random-roll-call | 以自身权限读取班级名册；[装配入口](../../apps/api/src/modules/random-roll-call/module.ts)，抽取状态归浏览器 |
| audit            | 组织管理变更记录与授权查询；[公开类型](../../apps/api/src/modules/audit/public.ts)                          |

`routes` 适配 HTTP，所有业务入口包括简单读写均委托本模块 `services`；服务组织用例并调用 `repositories`，`models` 定义私有表。公开业务 capability 在模块内复用服务，module 只装配并委托路由注册。无自有数据的模块不建立空仓储或模型；身份认证/事务基础入口及内部会话、投影职责见[后端架构](backend.md)。

其他模块只从 `public.ts` 导入类型，运行时实例由[bootstrap](../../apps/api/src/bootstrap/application.ts)注入；`module.ts` 是装配入口。公开接口不泄漏 ORM、连接或表。写协作共用当前事务，关联与删除规则见[后端架构](backend.md)、[事务](../backend/transactions.md)及[数据库](../backend/database.md)。

## 前端状态归属

[main](../../apps/web/src/main.tsx)安装 Provider 并启动 React，[Application](../../apps/web/src/App.tsx)连接[路由](../../apps/web/src/routes/index.tsx)，应用壳包裹业务内容。

路由拥有访问入口，API 层拥有协议调用，stores 拥有会话等跨页状态，layouts 拥有页面框架，components/hooks 提供公共能力，pages 拥有业务草稿、选择与交互。页面专属导入导出和随机点名实现留在相应业务目录。完整状态及请求链路见[前端架构](frontend.md)。

## 开发入口

从[CRUD 主线](../guides/crud-page.md)开始组合能力；跨端协议查[共享契约](../contracts/README.md)，业务细节查[模块目录](../modules/README.md)，验证边界查[测试规范](../standards/testing.md)。文档说明责任和使用方式，最终核对所链接的当前源码与测试。
