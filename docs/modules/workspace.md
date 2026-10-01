# 工作台

[文档首页](../README.md) · [模块目录](README.md) · [公共组件目录](../components/README.md)

## 职责与状态归属

[WorkspacePage](../../apps/web/src/pages/WorkspacePage.tsx) 展示当前账户、角色和可访问入口。它从 [useSession](../../apps/web/src/session.tsx) 读取 `SessionUser`，从 [MENU_DEFINITIONS](../../packages/contracts/src/index.ts) 读取入口文案和路径，不持有独立服务器数据或数据库表。

`workspace` 菜单路径为 `/`，所有已登录账户都可访问，权限码数组为空。页面的入口卡片排除 `workspace` 自身，并按 `user.menuIds` 过滤。账户没有其他菜单时显示空状态；角色列表和可访问菜单数仍来自当前会话快照。

## API 与数据输入

工作台没有独立 API，依赖会话提供者的数据：

| 方法与路径         | 权限                   | 输入         | 响应              |
| ------------------ | ---------------------- | ------------ | ----------------- |
| `GET /api/auth/me` | 有效会话，无额外权限码 | 无业务请求体 | `200 SessionUser` |

`SessionUser` 包含 `id`、`username`、`displayName`、`roles: { id, code, name }[]`、`menuIds`、`permissions`、`isAdmin`；不包含密码摘要或 Cookie token。认证失败为 `401 UNAUTHENTICATED`。会话加载、刷新与失败处理见 [身份认证](authentication.md)。

## 页面流程

1. [SessionProvider](../../apps/web/src/session.tsx) 挂载时调用 `/auth/me`；窗口重新获得焦点时再次刷新。
2. [Application](../../apps/web/src/Application.tsx) 在首次加载时显示 `LoadingPage`，未认证的主框架由 [AppShell](../../apps/web/src/framework/AppShell.tsx) 重定向到 `/login`。
3. `WorkspacePage` 用菜单目录生成卡片，点击后交给 React Router 导航。
4. 目标页面仍须由 `ProtectedPage` 检查菜单，业务 API 再检查服务器权限。工作台隐藏入口不是安全边界。

页面没有独立查询或写入事务。账户菜单中的改密和退出由 `AppShell` 管理，不属于工作台表单。

## 扩展入口

新增教师工具时，在共享 `menuIds` / `MENU_DEFINITIONS` 登记菜单，并完成 [菜单授权扩展](roles-authorization.md#扩展入口) 的服务端、数据库和前端注册。符合条件的卡片会由工作台自动展示，不需要再硬编码一张卡片。

工作台使用 [menuIcons](../../apps/web/src/components.tsx)、HeroUI 卡片和账户头像；页面外壳、顶部账户菜单、滚动容器由公共框架拥有。修改这些结构先查 [公共组件目录](../components/README.md)，避免在工作台重复实现。

## 已有测试边界

[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 有管理员登录、公共框架、管理入口、移动端导航，以及桌面/移动端业务区域滚动的断言。[integration.test.ts](../../apps/api/test/integration.test.ts) 校验菜单并集、撤销权限、教师默认菜单等服务端行为。它们的存在不代表本次文档工作重新执行了测试；执行方式见 [测试指南](../development/testing.md)。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [身份认证](authentication.md)
