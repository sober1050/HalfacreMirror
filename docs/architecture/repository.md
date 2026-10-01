# 目录与架构

[文档导航](../README.md) · [技术栈](technology.md) · [共享契约](contracts.md)

## 产品与部署边界

半亩方塘服务单个学校或团队，教师账户由管理员创建。班级、学生和点名记录归当前账户所有；系统管理员对这些业务数据也没有跨账户访问例外。账户和角色管理属于组织内管理功能。当前没有多租户学校模型、自助注册、成绩或排课模块。

应用由一个 React Web、一个 Fastify API 和 PostgreSQL 组成。开发时 Vite 将 `/api` 转发到 API；部署时由同源反向代理承担这一步。没有独立后台任务队列或跨服务消息总线。

## 仓库目录

```text
apps/
  api/
    src/
      app.ts             HTTP 装配、鉴权入口和事务入口
      store.ts           账户、角色、会话与权限数据操作
      classes.ts         班级、学生归属与名册操作
      attendance.ts      点名快照、进度、完成与重试幂等
      db/                数据库连接、模型、迁移与种子能力
    migrations/          顺序编号 SQL
    scripts/             迁移和种子命令入口
    test/                PostgreSQL 集成测试、密码测试
  web/
    src/
      framework/         页面框架、公共列表、版权
      pages/             业务页面和业务专属组件
      hooks/             可复用状态与请求生命周期
      students/          名册预览、Excel 与 Worker
      random-roll-call/  浏览器随机点名状态、抽样与主题舞台
    public/              静态资源
    test/                名册文件处理测试
packages/contracts/      共享输入校验、类型与权限目录
tests/                   浏览器、开发进程和文档检查器测试
scripts/                 开发进程与文档校验工具
docs/                    开发者手册与能力说明
```

这是按应用和职责划分的仓库；“模块”是文档中的业务边界，并不意味着代码已经采用独立包或模块级容器。

## 依赖方向与请求流程

```mermaid
flowchart LR
  Page[业务页面] --> Request[request / useRemoteList]
  Request --> HTTP[Fastify app.ts]
  HTTP --> Store[store / classes / attendance]
  Store --> DB[(PostgreSQL)]
  Contracts[packages/contracts] --> Page
  Contracts --> HTTP
```

- **Web** 负责输入草稿、交互和展示；通过 `/api` 获取数据，使用共享响应类型。
- **Contracts** 提供 Zod 输入边界与稳定权限标识，不引用 Web、数据库连接或服务端实现。
- **HTTP 装配层** 校验会话、权限和输入，选择事务边界，将业务错误转换为响应。
- **业务数据操作** 接收明确的连接和登录账户 ID，实施归属过滤、持久化与业务约束。
- **数据库** 保证外键、唯一性及事务一致性；迁移与 Drizzle 模型必须同步。

## 谁拥有状态

| 状态                     | 所有者                                 | 扩展时的约束                                     |
| ------------------------ | -------------------------------------- | ------------------------------------------------ |
| 会话身份与菜单权限       | 服务端会话和角色关系；Web 持有展示快照 | 隐藏按钮不能替代服务端权限检查                   |
| 列表查询结果与请求取消   | `useRemoteList`                        | 输入草稿由页面维护，修改资源时显式查询或重新挂载 |
| 表单输入、弹窗和当前页码 | 对应业务页面                           | 切换班级、记录或账户时隔离旧状态                 |
| 班级与学生               | 当前账户及其班级                       | 所有操作按归属过滤，包括管理员访问               |
| 点名历史与名册快照       | 点名记录                               | 修改源名册不重写历史姓名、学号或顺序             |
| 随机点名历史与设置       | 当前浏览器，按账户和班级分区           | 刷新和关闭网页保留，用户手动重新开始；不写数据库 |
| 全局页面布局与列表外观   | `framework/` 及公共样式                | 页面提供业务内容，公共组件负责共同结构           |

## 源码入口

- 服务启动：[index.ts](../../apps/api/src/index.ts)、[app.ts](../../apps/api/src/app.ts)、[config.ts](../../apps/api/src/config.ts)。
- Web 启动：[main.tsx](../../apps/web/src/main.tsx)、[Application.tsx](../../apps/web/src/Application.tsx)。
- 样式来源：[styles.css](../../apps/web/src/styles.css)、[framework.css](../../apps/web/src/framework/framework.css)、[classes.css](../../apps/web/src/pages/classes.css)、[attendance.css](../../apps/web/src/pages/attendance.css)。公共视觉规则目前分布在前两份文件；页面 CSS 只扩展业务布局。
- 工程声明：[根 package.json](../../package.json)、[pnpm-workspace.yaml](../../pnpm-workspace.yaml)、[TypeScript 基础配置](../../tsconfig.base.json)。
- 构建入口：[API tsup 配置](../../apps/api/tsup.config.ts)、[Web Vite 配置](../../apps/web/vite.config.ts)。

新增业务时，沿[功能接入流程](../development/adding-feature.md)更新契约、持久化、鉴权、页面、验证和文档，不通过复制整套公共组件建立平行实现。
