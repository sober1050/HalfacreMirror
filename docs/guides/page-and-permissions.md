# 接入页面、菜单与权限

[文档导航](../README.md) · [场景指南](README.md) · [前端架构](../architecture/frontend.md)

## 适用场景与前置阅读

用于增加独立业务入口，或调整已有页面的布局与可访问范围。先读[共享菜单与权限](../contracts/permissions.md)、[应用壳](../frontend/app-shell.md)、[业务容器](../frontend/business-page.md)及[界面规范](../standards/ui.md)。只修改已有班级中的学生表单时，沿用现有 `classes` 菜单，无需创建新权限体系。

本指南以当前 `/classes` 为普通入口，`/audit` 为仅内建管理员入口的对照。菜单可见、路由可见与 API 可执行是不同检查点；成功标准是三处与既定业务授权一致。

## 接入步骤

### 1. 定义稳定菜单与权限

[access.ts](../../packages/contracts/src/access.ts)拥有 `menuIds`、`grantableMenuIds`、`permissionIds`、`MENU_DEFINITIONS` 和授权输入 schema。普通菜单登记稳定 ID、路径、分组、三语标题 key 和对应权限；只在确有独立能力时新增权限。菜单定义中的 description key 不授权把说明文案展示到后台页面。

审计的既定边界是 `adminOnly: true`，不在 `grantableMenuIds`，不可通过给普通角色授菜单取得访问。不要将此例外机械复制到普通业务。

新增可授予菜单需同步[角色菜单模型 CHECK](../../apps/api/src/modules/identity/models/schema.ts)、新的顺序迁移和[种子策略](../../apps/api/src/modules/identity/repositories/seed.ts)。显式规定已有角色如何升级，并保留之后的主动撤权；修改 seed 不等于已升级存量数据库。完整规则见[角色授权模块](../modules/roles-authorization.md)与[数据库](../backend/database.md)。

### 2. 先落实服务端访问边界

各路由按[身份能力](../backend/authorization.md)执行 `identity.read` 或 `identity.mutate`，明确 anyOf/allOf。owner 取当前认证用户，不接受请求体指定归属。班级、学生和点名按账户隔离，内建管理员也无跨账户例外。

验证直接访问 API、会话保留但权限已撤销、他人资源 ID 三种路径。接口开发接法见[接口与列表查询](api-and-list-query.md)，公共能力调用见[跨模块修改](cross-module-change.md)。

### 3. 把页面放入现有路由壳

业务组件放在 `apps/web/src/pages/<业务>/`，在[ApplicationRoutes](../../apps/web/src/routes/index.tsx)的 `AppShell` 子路由中登记。[App.tsx](../../apps/web/src/App.tsx)仅委托路由表；无需向其中加入路由或创建新的 Provider。

当前班级入口的接线节选如下，已有 `user`、组件 import 和上层 `Routes` 上下文，未独立执行：

```tsx
<Route
  path="classes"
  element={
    <ProtectedRoute menuId="classes">
      <ClassesPage key={user?.id} />
    </ProtectedRoute>
  }
/>
```

[`ProtectedRoute`](../../apps/web/src/routes/ProtectedRoute.tsx)检查菜单快照，并对 audit 单独检查 `isAdmin`；没有访问范围时显示简短状态和返回工作台操作。以账户 ID 为 key 隔离旧页面状态，不能以语言为 key。

[AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)已经安装 `BusinessPage`、主滚动区和页脚。页面只组合业务面板；不要重新包主框架、设置整页最大宽度或重复添加页面大标题。列表直接组合公共 DataTable/工具栏/分页，间距使用公共变量。

### 4. 让导航、图标与三语一致

[menuIcons](../../apps/web/src/components/index.tsx)按 `MenuId` 提供图标；壳与[工作台](../../apps/web/src/pages/workspace/WorkspacePage.tsx)共同消费菜单目录，不另建页面专属导航表。标题同时维护[中文](../../apps/web/src/locales/zh-CN/messages.json)、[英文](../../apps/web/src/locales/en-US/messages.json)和[日文](../../apps/web/src/locales/ja-JP/messages.json)。普通图标无需进入菜单映射。

壳通过 `menu.path === location.pathname` 选取当前标题；新增嵌套路径时必须同步核对匹配，不能假设任意子路径会自动继承标题。移动导航与桌面侧栏共用内容，选择链接后关闭抽屉；完整行为见[应用壳参考](../frontend/app-shell.md)。

## 失败与边界

- 无登录访问业务页跳转登录；已登录访问 `/login` 返回工作台；未知路径显示未找到状态。
- 菜单隐藏或路由拒绝不替代 API 403/归属检查；后台撤权后服务端立即按最新授权处理，会话展示在后续刷新更新。
- 首次会话连接失败可重试，已登录刷新失败保留内容并显示错误；旧身份 401 不清除新登录，业务旧成功响应另行隔离。
- 文案只放标题、必要操作和状态，不添加页面介绍、权限机制解释、Tooltip 教学。登录品牌区例外不扩展到业务页面。
- 换语不重挂载页面；桌面/移动导航都保留可访问名称和键盘操作。

## 验收与文档同步

参考[工作空间浏览器测试](../../tests/browser/workspace.spec.ts)检查菜单、移动抽屉与登录状态，[UI 测试](../../tests/browser/ui.spec.ts)检查桌面/手机布局、横向溢出和弹窗，[三语测试](../../tests/browser/modernization.spec.ts)检查语言与状态保留。真实权限、撤权和资源隔离通过[API 集成测试](../../apps/api/test/integration.test.ts)验证；执行入口见[测试规范](../standards/testing.md)。

同步共享菜单/权限、消费者、业务模块说明及导航。新增业务按[模块模板](../templates/module.md)完成文档，授权与迁移要求写明当前行为；交付如实报告实际检查和跳过项。
