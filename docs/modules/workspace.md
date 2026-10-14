# 工作台

[文档首页](../README.md) · [模块目录](README.md) · [公共组件目录](../components/README.md)

## 职责与边界

### 职责与状态归属

[WorkspacePage](../../apps/web/src/pages/workspace/WorkspacePage.tsx) 展示当前账户、角色和可访问入口。它从 [useSession](../../apps/web/src/stores/session.tsx) 读取 `SessionUser`，从 [MENU_DEFINITIONS](../../packages/contracts/src/index.ts) 读取入口机器标识和路径，菜单名称由当前语言资源翻译，不持有独立服务器数据或数据库表。

`workspace` 菜单路径为 `/`，所有已登录账户都可访问，权限码数组为空。页面的入口卡片排除 `workspace` 自身，并按 `user.menuIds` 过滤。账户没有其他菜单时显示空状态；角色列表和可访问菜单数仍来自当前会话快照。

## 代码入口

| 入口                                                                                                              | 当前消费者与责任                                     |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [WorkspacePage](../../apps/web/src/pages/workspace/WorkspacePage.tsx)                                             | 由 Application 的 index 路由消费，组合入口与账户概览 |
| [SessionProvider / useSession](../../apps/web/src/stores/session.tsx)                                             | 为工作台提供服务器会话快照                           |
| [MENU_DEFINITIONS](../../packages/contracts/src/index.ts) 与 [menuIcons](../../apps/web/src/components/index.tsx) | 工作台与 AppShell 共用菜单标识、路径和图标           |

[工作台局部样式](../../apps/web/src/pages/workspace/workspace.css)维护功能卡片与个人概览。

## 业务规则与流程

### 页面流程

1. [SessionProvider](../../apps/web/src/stores/session.tsx) 挂载时调用 `/auth/me`；窗口重新获得焦点时再次刷新。
2. [Application](../../apps/web/src/App.tsx) 在首次加载时显示 `LoadingPage`，未认证的主框架由 [AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx) 重定向到 `/login`。
3. `WorkspacePage` 用菜单目录生成卡片，点击后交给 React Router 导航。
4. 目标页面仍须由 `ProtectedRoute` 检查菜单，业务 API 再检查服务器权限。工作台隐藏入口不是安全边界。

入口卡片只显示图标、名称和进入操作；账户概览只展示真实会话数据。不显示功能描述、宣传副标题、改密操作提示或新手教程。无额外菜单时显示简短空状态。

页面没有独立查询或写入事务。账户菜单中的改密和退出由 `AppShell` 管理，不属于工作台表单。

## 数据与接口

### API 与数据输入

工作台没有独立 API，依赖会话提供者的数据：

| 方法与路径         | 权限                   | 输入         | 响应              |
| ------------------ | ---------------------- | ------------ | ----------------- |
| `GET /api/auth/me` | 有效会话，无额外权限码 | 无业务请求体 | `200 SessionUser` |

`SessionUser` 包含 `id`、`username`、`displayName`、`roles: { id, code, name, builtIn }[]`、`menuIds`、`permissions`、`isAdmin`；不包含密码摘要或 Cookie token。认证失败为 `401 UNAUTHENTICATED`。会话加载、刷新与失败处理见 [身份认证](authentication.md)。

## 权限与异常

工作台只展示当前会话允许的入口，不拥有独立授权规则。未登录交由 `AppShell` 跳转，初始会话读取失败由 `Application` 展示重试页；后续刷新失败、401 和旧响应处理见[身份认证](authentication.md)。新增入口仍必须在目标 API 校验权限与资源归属，不能依赖卡片是否可见。

## 使用与扩展

### 扩展入口

新增教师工具时，在共享 `menuIds` / `MENU_DEFINITIONS` 登记菜单，并完成 [菜单授权扩展](roles-authorization.md#扩展入口) 的服务端、数据库和前端注册。符合条件的卡片会由工作台自动展示，不需要再硬编码一张卡片。

工作台使用清晰浅色卡片、近黑文字和按功能区分的图标强调色，入口通过 `data-menu` 关联公共样式；图标来自 [menuIcons](../../apps/web/src/components/index.tsx)，卡片与账户头像使用 Ant Design。页面外壳、玻璃导航、顶部账户菜单和滚动容器由公共框架拥有。修改这些结构先查 [公共组件目录](../components/README.md)，避免在工作台重复实现。

### 成功接入与边界场景

以下为说明性调用流程，不是独立可执行示例；HTTP 写入沿用本页的会话、权限和来源检查要求。

| 场景             | 真实调用与结果                                                                                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 成功接入班级入口 | `SessionProvider` 成功取得 `GET /api/auth/me` 的 `SessionUser`，其中 `menuIds` 包含 `classes` 时，`WorkspacePage` 从共享目录生成 `/classes` 卡片。用户点击卡片进入受 `ProtectedRoute` 保护的班级页，名册读取仍走班级 API。 |
| 没有工具权限     | 账户只有 `workspace` 时，工作台展示无其他入口的空状态，不创建班级卡片。即使手工请求 `GET /api/classes`，服务端仍因缺少 `classes.read` 返回 `403 FORBIDDEN`；不能靠工作台自行添加菜单绕过它。                               |

## 验证方式

### 已有测试边界

[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 有管理员登录、公共框架、管理入口、移动端导航，以及桌面/移动端业务区域滚动的断言。[integration.test.ts](../../apps/api/test/integration.test.ts) 校验菜单并集、撤销权限、教师默认菜单等服务端行为。执行方式见 [测试指南](../development/testing.md)。

[ui.spec.ts](../../tests/browser/ui.spec.ts) 使用模拟会话检查桌面与手机的工作台布局、账户菜单和导航，并保存截图；只需启动 Web，不证明真实授权或登录接口行为。

命令：`pnpm --filter @halfacre/api test` 检查会话菜单契约；`PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/workspace.spec.ts` 检查实际工作台与导航。运行数据库用例前，按[测试指南](../development/testing.md)设置名称以 `_test` 结尾的专用 `TEST_DATABASE_URL`；该组测试会清表，未配置会跳过。浏览器用例需要已启动服务和有效测试凭据。

这些用例未穷举所有菜单组合对应的卡片展示。

## 维护清单

- 新增或修改入口时，同步共享菜单目录、图标、Application 路由、权限校验与[角色授权文档](roles-authorization.md)。
- 调整会话概览字段时，同步 `SessionUser`、`userForAccount` 和工作台展示，避免前端凭空生成服务器身份。
- 改变布局或卡片行为时，更新本页与相关浏览器断言，并按[公共组件文档](../components/README.md)核对桌面和移动端。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [身份认证](authentication.md)
