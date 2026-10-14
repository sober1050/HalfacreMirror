# 目录与架构

[文档导航](../README.md) · [技术栈](technology.md) · [共享契约](contracts.md) · [工程基线决策](decisions/001-engineering-baseline.md)

## 产品与部署边界

半亩方塘服务单个学校或团队，账户由管理员创建。教师班级、学生和点名数据按账户隔离，内建系统管理员也没有跨账户访问例外。账户、角色和审计属于组织管理资源；审计只对内建系统管理员开放，不提供可授予的普通角色权限。

应用采用 React Web、Fastify API、PostgreSQL 模块化单体。生产通过同源代理提供静态站点与 `/api`，没有多租户模型、队列或拆分服务。项目采用新的数据库基线，不兼容旧开发版 UUID、URL、接口和浏览器进度，原开发库不自动清理。

## 后端职责

[app.ts](../../apps/api/src/app.ts) 提供应用构建入口，[bootstrap](../../apps/api/src/bootstrap/application.ts) 创建平台资源与业务模块，注入跨模块能力并注册路由。

| 目录/模块        | 所有权与入口                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `platform/`      | 配置、连接、事务上下文、Clock、雪花 ID、HTTP 错误与安全基础；不反向引用业务模块                                           |
| identity         | 账户、角色、会话、授权和最后管理员约束；[公开类型](../../apps/api/src/modules/identity/public.ts)                         |
| classes          | 班级、学生、名册和导入；[公开能力与删除影响端口](../../apps/api/src/modules/classes/public.ts)                            |
| attendance       | 点名条目、历史快照、幂等请求、完成规则；[受控删除影响能力](../../apps/api/src/modules/attendance/public.ts)               |
| random-roll-call | 使用自身权限读取班级和精简完整名册；[装配入口](../../apps/api/src/modules/random-roll-call/module.ts)，抽取状态仍归浏览器 |
| audit            | 组织管理变更的同事务记录与管理员查询；[公开记录能力](../../apps/api/src/modules/audit/public.ts)                          |

模块的 `routes` 适配 HTTP，`services` 拥有用例与不变量，`repositories` 操作本模块数据，`models` 为私有表定义。其他模块只能从 `public.ts` 导入类型，运行时实例由 bootstrap 注入；`module.ts` 不作为业务调用入口。公开能力不得泄漏 ORM、连接、数据库表或事务实现。

## 事务与关联

写用例在事务中取得安全锁，重新认证授权，再调用所属模块及跨模块能力。调用链传递 [OperationContext](../../apps/api/src/platform/database/context.ts)，由平台解析当前事务；被调用能力不能另开事务或切换连接。上下文过期后拒绝复用。

数据库保留主键、唯一性、普通索引及字段约束，**不使用任何模块内/跨模块外键或数据库级联**。父资源校验与删除影响由应用事务显式处理：班级/学生删除通过点名能力清理可空来源引用，快照和幂等历史仍保留。全局安全锁在本次结构调整中保留，锁粒度优化另行验证。

## 前端职责

| 目录                      | 状态与责任                                       |
| ------------------------- | ------------------------------------------------ |
| routes                    | 路由和访问入口；不承载业务用例                   |
| api                       | HTTP 协议、路径、调用函数和取消；不管理弹窗/表单 |
| stores                    | 会话与语言偏好等跨页面状态                       |
| layouts                   | AppShell、BusinessPage、导航和内容区域           |
| components / hooks        | 跨页面 UI、列表与格式化能力                      |
| pages                     | 表单草稿、筛选、选择、业务交互及页面专属能力     |
| common / locales / styles | 纯函数、三语资源、设计 token 和公共样式          |

[App](../../apps/web/src/App.tsx) 组合应用上下文，[main](../../apps/web/src/main.tsx) 启动 React。页面通过公共请求、列表和会话边界处理取消、迟到响应与身份切换。语言变化不重挂载业务页面，不丢弃草稿或点名进度。

班级页的 `transfer/` 拥有 Excel、Worker 和预览；随机点名页拥有状态、抽样、舞台、全屏及跨标签协调。系统翻译与用户内容分离；原始时间点按客户端时区换算，所有语言沿用[统一日期时间格式](../components/date-time.md)。

## 扩展与验收

从[前端指南](../development/frontend.md)、[后端指南](../development/backend.md)及[功能接入](../development/adding-feature.md)进入真实消费者。公开接口来自 [contracts](../../packages/contracts/src/index.ts)，数据库结构来自新基线与模块模型，文档不能代替源码事实。

[边界检查器](../../scripts/check-boundaries.mjs) 检查跨模块引用、循环、公开类型和外键声明；[测试指南](../development/testing.md) 区分快速检查、真实数据库、浏览器、制品及恢复验收。
