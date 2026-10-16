# 前端架构

[文档导航](../README.md) · [仓库架构](repository.md) · [前端公共能力](../frontend/README.md) · [开发 CRUD 页面](../guides/crud-page.md)

## 启动、路由与页面

Web 是 React 单页应用。浏览器通过同源 `/api` 访问 Fastify；业务输入与响应来自 `@halfacre/contracts`。启动链如下，页面组件登记在 `routes/pages.tsx`，`routes/index.tsx` 根据会话资源生成路由，`App.tsx` 只委托路由入口：

```text
main.tsx
  StrictMode → ConfigProvider → Ant App → BrowserRouter → SessionProvider
    Application → ApplicationRoutes
      /login → LoginPage
      AppShell（以终端 session.id 为 key）
        导航、顶栏、账户操作
        BusinessPage → Outlet → 业务页
```

[main.tsx](../../apps/web/src/main.tsx)初始化三语资源、CSS 变量和 Ant locale/theme/message 上下文；[App.tsx](../../apps/web/src/App.tsx)只委托[ApplicationRoutes](../../apps/web/src/routes/index.tsx)。首次会话读取期间显示全页加载；无身份且连接失败时显示重连入口；登录后普通后台复核或 access 过期恢复均保留业务树；同一终端、同一页面的弹窗与草稿不会因续期被销毁，临时失败由壳显示错误。确认身份失效、切换终端或主动切换业务页面时仍按正常生命周期卸载，不提供跨页面草稿持久化。

[AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)根据当前会话的资源树组织导航与页面入口，提供一次性的 [BusinessPage](../../apps/web/src/layouts/AppLayout/BusinessPage.tsx)。业务页只输出自己的内容，不重复安装 Provider、主滚动区、导航或版权。`ApplicationRoutes` 仅为明确获授的页面资源生成路由；服务端仍逐请求验证权限和账户归属。审计和资源维护都通过普通资源授权展示。

## 目录与依赖职责

| 位置                             | 拥有的职责                                   | 调用边界                                      |
| -------------------------------- | -------------------------------------------- | --------------------------------------------- |
| `routes/`                        | 登录状态分流、业务路由、展示保护             | 组合页面，不持有业务用例                      |
| `layouts/`                       | 导航、账户操作、业务滚动区、页脚             | 页面通过 `Outlet` 进入，不复制壳              |
| `api/`                           | 同源 JSON 协议、领域路径和请求函数           | 消费共享契约；不持有弹窗、表单或查询草稿      |
| `stores/`                        | 会话快照、语言偏好与 document 同步           | 只存跨页面状态，不吸收所有页面数据            |
| `components/`、`hooks/`          | 跨页面 UI、列表读取、格式化                  | 公共 UI 不决定业务权限、不发业务写请求        |
| `pages/<业务>/`                  | 草稿、选择、业务操作、专属组件与资源生命周期 | 专属能力由本业务维护；`export` 不代表公共接口 |
| `common/`、`locales/`、`styles/` | 纯函数、三语资源、设计 token 和公共样式      | 不反向承载某个业务页面状态                    |

例如 [ClassesPage](../../apps/web/src/pages/classes/ClassesPage.tsx)拥有班级选择和班级编辑，[ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx)拥有当前班级的学生查询与表单。Excel/Worker/预览留在该业务的 `transfer/`，详见[学生导入导出](../modules/student-transfer.md)。随机点名的抽样、舞台、全屏和浏览器持久记录留在[随机点名模块](../modules/random-roll-call.md)。

## 请求与状态归属

```text
列表：输入草稿 → 点击查询/回车 → 列表 Hook 已提交条件 → request → API
                                                    ← 有效响应、机器错误
写入：Ant Form → 完整 schema 解析 → 领域 API → API 事务
                                             → 活动页面处理成功/失败与刷新
```

- **查询草稿归页面。** 输入、清空输入不自动请求；查询和重置才提交条件。服务器表格使用 `usePagedList`，完整数组选择器使用 `useRemoteList`；单对象详情仍由业务实现读取生命周期。
- **已提交列表状态归 Hook。** Hook 管取消、代数、加载、失败和重试；`DataTable` 管表格呈现、列偏好和交互。服务器返回的当前页不再排序或切片，本地随机历史才对完整记录处理后分页。
- **写操作归页面。** 页面持有同步 ref 锁、pending、目标和错误；成功后确认当前组件/资源仍有效，再关闭弹窗、提示并刷新。失败保留可修改草稿。取消请求不能证明服务器事务未提交。
- **身份与资源隔离。** 壳以终端 session.id 为 key，学生子页以班级 ID 为 key；切换时销毁旧页面状态。请求层的身份代数、预期 sid 与认证锁避免旧响应影响新身份；双 token 续期独立于身份代数，业务仍需取消旧读取并隔离迟到成功响应。

完整接口和状态约定分别见[会话与 HTTP](../frontend/session-http.md)、[远程列表](../frontend/remote-list.md)、[表格](../frontend/data-table.md)与[弹窗](../frontend/modal.md)。

## 显示、错误与样式

错误状态保存[机器对象](../../apps/web/src/common/errors.ts)，由 `ErrorContent` 在渲染时翻译；字段规则用 `contractRule` 复用共享 schema。Ant 表单显式 `noValidate`，字段通过后仍解析完整对象再提交，服务端独立校验。详见[字段校验](../frontend/form-validation.md)与[反馈](../frontend/feedback.md)。

[i18n 与偏好](../frontend/internationalization.md)统一处理中英日系统文案、Ant locale 和动态消息；换语不改变业务页面 key，不清空草稿、选择和历史。姓名、班级名、备注、自定义角色等用户内容保持原文。[useFormatters](../../apps/web/src/hooks/useFormatters.ts)按客户端时区显示原始时间点，语言不改变固定数字格式，见[时间格式化](../frontend/date-time.md)。

设计 token、Ant 主题、公共 CSS 提供统一玻璃表面、功能色与语义状态色；页面使用公共布局变量并给业务样式明确作用域。表面 token 的职责在[应用壳](../frontend/app-shell.md)，尺寸和滚动在[业务页面](../frontend/business-page.md)。界面文案、表单与布局的强制要求统一见[界面规范](../standards/ui.md)，不在每个页面重新定义。

## 开发与验证入口

开发完整页面从[学生 CRUD](../guides/crud-page.md)开始；只新增入口时读[页面、菜单与权限](../guides/page-and-permissions.md)；修改公共能力时读[消费者回归指南](../guides/shared-capability-change.md)。新增能力按[能力模板](../templates/capability.md)说明参数、状态、实际消费者和失败边界。

[测试规范](../standards/testing.md)区分 Web 纯测试、模拟接口浏览器测试与真实数据库/浏览器验收；[命令目录](../operations/commands.md)列出执行入口。界面交付还需实际观察桌面、移动端、长英文、日文、焦点、输入法与减少动效，不以源码存在或进程退出码代替这些结果。

认证热路径由浏览器[会话协调器](../frontend/session-http.md)统一处理：同页 singleflight、同源 Web Locks、锁后原始 /me、双 token 轮换、有限业务重发与广播通知。Cookie 凭据不进入 React、localStorage 或广播。正常会话只返回前端资源，API 定义只存在于资源管理目录；[登录设备](../frontend/session-devices.md)是复用公共组件的认证领域界面，拥有自己的领域 API 和生命周期。
