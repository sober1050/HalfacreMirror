# 工作台

[文档首页](../README.md) · [模块目录](README.md) · [公共组件目录](../frontend/README.md)

## 职责与边界

### 职责与状态归属

[WorkspacePage](../../apps/web/src/pages/workspace/WorkspacePage.tsx) 展示当前账户、角色和可访问入口。它从 [useSession](../../apps/web/src/stores/session.tsx) 读取 `SessionUser`，从会话资源树读取入口绑定和路径，内建名称 key 按当前语言翻译，自建资源名称保留原文，不持有独立服务器数据或数据库表。

工作台页面通过 workspace pageKey 绑定菜单路径，初始路径为 `/workspace`；根路径按已授权入口导航。页面的入口卡片排除工作台自身，并按资源的明确授权过滤。账户没有其他菜单时显示空状态；角色列表和可访问菜单数仍来自当前会话快照。

## 代码入口

| 入口                                                                                                                 | 当前消费者与责任                                    |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [WorkspacePage](../../apps/web/src/pages/workspace/WorkspacePage.tsx)                                                | 由动态路由的 workspace 绑定消费，组合入口与账户概览 |
| [SessionProvider / useSession](../../apps/web/src/stores/session.tsx)                                                | 为工作台提供服务器会话快照                          |
| [资源契约](../../packages/contracts/src/access.ts) 与 [ResourceIcon](../../apps/web/src/components/ResourceIcon.tsx) | 工作台与 AppShell 共用菜单标识、路径和图标          |

[工作台局部样式](../../apps/web/src/pages/workspace/workspace.css)维护功能卡片与个人概览。

## 业务规则与流程

### 页面流程

1. [SessionProvider](../../apps/web/src/stores/session.tsx) 挂载时调用 `/auth/me`；窗口重新获得焦点时再次刷新。
2. [ApplicationRoutes](../../apps/web/src/routes/index.tsx) 在首次加载时显示 `LoadingPage`，未认证的主框架由 [AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx) 重定向到 `/login`。
3. `WorkspacePage` 用菜单目录生成卡片，点击后交给 React Router 导航。
4. 目标页面仅在动态路由筛选出明确获授的页面资源后注册，业务 API 再检查服务器权限。工作台隐藏入口不是安全边界。

入口卡片只显示图标、名称和进入操作；账户概览只展示真实会话数据。不显示功能描述、宣传副标题、改密操作提示或新手教程。无额外菜单时显示简短空状态。

页面没有独立查询或写入事务。账户菜单中的登录设备、改密和退出由 `AppShell` 管理，不属于工作台表单。

## 数据与接口

### API 与数据输入

工作台没有独立 API，依赖会话提供者的数据：

| 方法与路径         | 权限                     | 输入         | 响应                  |
| ------------------ | ------------------------ | ------------ | --------------------- |
| `GET /api/auth/me` | 有效会话，无额外资源授权 | 无业务请求体 | `200 SessionSnapshot` |

`SessionSnapshot` 包含 `user`、`authorizationRevision` 和 `session`。其中 `user` 含 id/username/displayName/roles/resources/actionKeys/isAdmin；resources 只含分组、菜单和按钮，结构祖先不获得页面权限。不会返回 API、method/url 或原始 resourceIds。session 含终端 ID、tokenRevision 和 access/refresh/absolute 到期时间，不含 Cookie token 或摘要。

`/me` 从 Redis 当前共享关系与按版本生成的前端投影返回数据，不为工作台查询数据库。access 失效先由浏览器协调器续期，再决定展示登录页；网络或 503 保留已有身份。角色或资源变化在 Redis 应用后通过下一次 `/me` 更新入口，不把页面卡片当接口权限依据。详见[身份认证](authentication.md)。

## 权限与异常

工作台只展示当前会话允许的入口，不拥有独立授权规则。未登录交由 `AppShell` 跳转，初始会话读取失败由 `ApplicationRoutes` 展示重试页；后续刷新失败、401 和旧响应处理见[身份认证](authentication.md)。新增入口仍必须在目标 API 校验权限与资源归属，不能依赖卡片是否可见。

## 使用与扩展

### 扩展入口

新增教师工具时，登记页面/按钮绑定和模块接口，再通过后台维护资源树并完成[资源授权](roles-authorization.md)。符合条件的卡片会由工作台自动展示，不需要再硬编码一张卡片。

工作台使用清晰浅色卡片、近黑文字和按页面绑定区分的图标强调色；`data-page` 对应 pageKey，`data-menu` 保留资源 ID，路径和名称变更不影响配色。默认表面为浅蓝，资源管理使用青色；图标来自 [ResourceIcon](../../apps/web/src/components/ResourceIcon.tsx)，卡片与账户头像使用 Ant Design。页面外壳、玻璃导航、顶部账户菜单和滚动容器由公共框架拥有。修改这些结构先查 [公共组件目录](../frontend/README.md)，避免在工作台重复实现。

### 成功接入与边界场景

以下为说明性调用流程，不是独立可执行示例；HTTP 写入沿用本页的会话、权限和来源检查要求。

| 场景             | 真实调用与结果                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 成功接入班级入口 | `SessionProvider` 成功取得 `GET /api/auth/me` 的 `SessionSnapshot.user`，其中 resources 明确授予 classes 页面资源时，`WorkspacePage` 从该资源的 path 生成班级卡片。用户点击卡片进入按当前资源授权生成的班级页，名册读取仍走班级 API。 |
| 没有工具权限     | 普通账户只有 `workspace` 时，工作台展示无其他入口的空状态，不创建班级卡片。即使手工请求 `GET /api/classes`，服务端仍因缺少对应 API 资源 返回 `403 FORBIDDEN`；不能靠工作台自行添加菜单绕过它。                                        |

## 验证方式

### 已有测试边界

[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 有管理员登录、公共框架、管理入口、移动端导航，以及桌面/移动端业务区域滚动的断言；另用模拟会话验证动态路径下的入口配色和资源标记，不将该配色检查视为真实授权验证。[integration.test.ts](../../apps/api/test/integration.test.ts) 校验资源并集、撤销权限、教师默认资源等服务端行为。执行方式见 [测试指南](../standards/testing.md)。

[ui.spec.ts](../../tests/browser/ui.spec.ts) 使用模拟会话检查桌面与手机的工作台布局、账户菜单和导航，并保存截图；只需启动 Web，不证明真实授权或登录接口行为。

运行 `pnpm test:integration` 验证真实 HTTP 与数据库，运行 `pnpm test:browser:isolated` 验证本页链接的浏览器场景。隔离运行器创建自有临时库、服务和凭据，结束后只清理本作业资源；不复用开发数据库。执行范围和环境要求见[测试规范](../standards/testing.md)。

这些用例未穷举所有菜单组合对应的卡片展示。

## 维护清单

- 新增或修改入口时，同步资源目录、页面图标、动态路由、权限校验与[角色授权文档](roles-authorization.md)。
- 调整会话概览字段时，同步 `SessionUser`、Redis 会话投影和工作台展示，避免前端凭空生成服务器身份。
- 改变布局或卡片行为时，更新本页与相关浏览器断言，并按[公共组件文档](../frontend/README.md)核对桌面和移动端。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [身份认证](authentication.md)
