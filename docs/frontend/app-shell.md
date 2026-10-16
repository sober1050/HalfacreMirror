# 应用壳与路由

[文档导航](../README.md) · [前端公共能力](README.md) · [接入页面与权限](../guides/page-and-permissions.md)

## 职责与边界

`ApplicationRoutes` 决定当前会话显示哪条路由；`AppShell` 为登录后的页面提供导航、顶栏、账户操作和统一业务容器。页面只输出自己的业务内容。路由注册在 [routes/index.tsx](../../apps/web/src/routes/index.tsx)，[App.tsx](../../apps/web/src/App.tsx)只返回 `ApplicationRoutes`。

[main.tsx](../../apps/web/src/main.tsx)安装 Provider 和 Router；[AppShell.tsx](../../apps/web/src/layouts/AppLayout/AppShell.tsx)组合导航、业务容器和账户操作。整体职责见[前端架构](../architecture/frontend.md)，页面不重复初始化上下文。

## 公开接口

| 符号                                | 参数                                        | 职责                                                 |
| ----------------------------------- | ------------------------------------------- | ---------------------------------------------------- |
| Application                         | 无                                          | 应用组件入口，委托 ApplicationRoutes                 |
| ApplicationRoutes                   | 无                                          | 首次会话加载、连接错误、登录路由、业务路由和未知路径 |
| AppShell                            | 无                                          | 未登录跳转、菜单、移动抽屉、顶栏、账户入口和 Outlet  |
| ProtectedRoute                      | `resourceId: string`、`children: ReactNode` | 检查对应资源明确获授，不推断 API 依赖                |
| PageResult                          | `title: string`                             | 无权限/未知路径状态及返回工作台操作                  |
| designTokens / cssVariables / theme | 模块导出常量                                | 统一设计数值、CSS 变量映射及 Ant 主题                |

[ProtectedRoute / PageResult](../../apps/web/src/routes/ProtectedRoute.tsx)用于应用内部路由组合。它们依赖 Ant `ConfigProvider` / `App`、React Router 和 [SessionProvider](session-http.md)。[ChangePassword](../../apps/web/src/pages/login/ChangePassword.tsx)是壳使用的认证业务组件，参数为 `open` 与 `onClose`，业务规则归[认证模块](../modules/authentication.md)。

## 使用示例

入口 [main.tsx](../../apps/web/src/main.tsx)按 `StrictMode → ConfigProvider → Ant App → BrowserRouter → SessionProvider → Application` 组合。`ConfigProvider` 选取当前语言 locale 和统一 theme，`Ant App` 提供消息上下文；业务组件用 `App.useApp()` 取得 message。真实入口是完整参考，不另行复制一套启动代码。

新增独立页面在 pageRegistry 登记组件，通过会话资源生成 `AppShell` 子路由并包 `ProtectedRoute`，以当前终端 session.id 为壳 key；具体步骤见[页面、菜单与权限](../guides/page-and-permissions.md)。[随机点名页面](../../apps/web/src/pages/random-roll-call/RandomRollCallPage.tsx)也按账户隔离，其本地持久记录另按账户和班级分区，见[业务模块](../modules/random-roll-call.md)。

设计数值来自 [tokens.ts](../../apps/web/src/styles/tokens.ts)；[base.css](../../apps/web/src/styles/base.css)维护公共表面与降级，[antd-overrides.css](../../apps/web/src/styles/antd-overrides.css)集中适配 Ant 控件，[layout.css](../../apps/web/src/layouts/AppLayout/layout.css)维护壳与留白。页面调用 `.surface` 提供外层面板；DataTable 本身不提供外部卡片。

| 使用位置                                          | 表面变量                                      |
| ------------------------------------------------- | --------------------------------------------- |
| 侧栏、顶栏                                        | `--glass-surface`                             |
| 业务内容面板                                      | `--surface`                                   |
| 嵌套输入、按钮、分页、选项、页内提示与状态标签    | `--glass-control`、`--glass-inset`            |
| Popover、Select、日期、账户菜单、消息、弹窗与抽屉 | `--glass-elevated`                            |
| 表格固定列                                        | `--glass-fixed`，同色系不透明底色且不叠加模糊 |
| 悬停与选中                                        | `--glass-hover`、`--glass-selected`           |
| 弹窗与抽屉遮罩                                    | `--glass-mask`                                |

表面共用低对比边线、柔和阴影、模糊与饱和度；普通单元格保持透明，不逐格叠加模糊。无背景模糊支持、减少透明度、高对比及强制颜色模式由公共 CSS 回退实体表面；body 上的降级变量也传给挂载在 body 的浮层。随机舞台继续保留自身场景背景。Select 选中/激活和弹窗遮罩的细节分别见[三语与偏好](internationalization.md)、[应用弹窗](modal.md)。

手机导航与[角色资源授权](../modules/roles-authorization.md)的 Ant Drawer 均设置 `rootClassName="app-drawer-root"`，共享 `--glass-mask` 轻遮罩和 4px 背景模糊。内容表面使用 `--glass-elevated` 与 `--glass-blur`，仅外层内容 wrapper 使用 `--shadow-glass`，不叠加内层阴影或描边。抽屉标题区保持透明且无底部横线；授权工具条同样通过留白区分树形内容。公共降级规则同时覆盖抽屉内容与遮罩。

桌面侧栏与手机导航共用 Ant Menu：分组使用较小的标题和组间留白，展开的子菜单通过递进缩进和细引导线表达归属，背景沿用侧栏或抽屉的玻璃表面。当前页面使用 `--glass-inset` 轻透底色、细边线及较深文字；悬停保持可读。叶子项与子菜单标题共用图标间距、行高和长名称换行规则；图标通过原生容器承接 Ant 的图标类，未配置图标时不占图标位置。这些规则归公共导航样式，不依赖资源管理页的样式加载。

子菜单容器整体缩进并收窄，行背景和点击区域随层级向内移动、右侧保持对齐；Ant 的 `inlineIndent` 设为 0，行内间距由导航 CSS 统一控制。引导线使用容器背景绘制，保留 Ant 的 `::before/::after` clearfix，使动画测量与自然展开高度包含相同的行外边距，避免展开结束后回缩。

页面留白与滚动用[业务容器](business-page.md)；色彩、文案和布局强制规则由[界面规范](../standards/ui.md)统一定义。登录左侧品牌展示是该规范的明确例外，具体视觉由[品牌能力](branding.md)和登录业务维护，不能扩展到业务页。

## 状态与副作用

- `ApplicationRoutes` 初次 loading 时显示 `LoadingPage`；无身份且有连接错误时提供重试。登录后的刷新错误由壳显示，保留业务页面。
- 已登录访问 `/login` 回根路径，根路径优先导航至当前工作台资源，再回退首个可用页面；壳无身份时跳登录。当前身份已访问过、后被撤权的路径显示无权限状态，其他未知路径显示 `PageResult`。
- 内建管理员账户菜单另保留固定 `/_system/resources` 修复入口，避免动态目录误配导致无法恢复；该保留路径不可由资源定义占用，普通资源维护者使用自己的动态菜单入口。
- 菜单来自 `SessionUser.resources`，按明确授予的菜单 path/pageKey 生成路由；结构祖先只提供层级，不取得页面授权。审计与资源管理都按普通资源展示。桌面和移动导航共用同一份树，点击链接后关闭抽屉。
- 菜单同时有页面和子菜单时，标题链接打开页面，右侧箭头展开/收起；无页面目录只展开/收起。选中底色只标记当前页面；子页所在父目录保持普通目录样式，进入路由时自动展开其祖先。长名称换行并保留箭头空间，不挤压展开入口。链接的 Enter 只执行导航，目录的 Enter 由 Ant 切换收展。
- 当前标题按资源 path 与 location.pathname 查找；query 不影响 pathname，新增嵌套路径需核对匹配规则。
- 壳不提供业务草稿导航拦截或写入锁。ProtectedRoute 只控制展示，API 独立验证最新权限和归属。
- 退出通过认证协调器持有同源 Web Lock，先核对当前终端，再完成服务端退出和本地清理；不能通过页面取消提前释放认证锁。AppShell 按终端 session.id 挂载，同账户重新登录也隔离旧页面状态。
- 改密由 ChangePassword 持有表单和同步锁，认证协调器同锁内保存密码并退出；若密码已保存但退出失败，只提供退出重试，不重复改密。
- 账户菜单提供[登录设备](session-devices.md)，只在打开后查询；目标终端和全部下线均需确认。语言切换只重新翻译，不改变页面身份。

## 真实消费者

- [main.tsx](../../apps/web/src/main.tsx)安装上下文并渲染 [Application](../../apps/web/src/App.tsx)。
- [ApplicationRoutes](../../apps/web/src/routes/index.tsx)根据 [pageRegistry](../../apps/web/src/routes/pages.tsx) 组合 AppShell、ProtectedRoute、PageResult 和业务页；[资源展示 helper](../../apps/web/src/common/access.ts)计算页面和导航结构，[resourceName](../../apps/web/src/common/resource-name.ts)翻译初始化名称 key 或保留自建原文。
- [AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)组合 ChangePassword、BusinessPage、导航和账户操作，业务页经 Outlet 进入。

## 验证方式

[workspace.spec.ts](../../tests/browser/workspace.spec.ts)验证登录、菜单、移动抽屉与公共布局；[ui.spec.ts](../../tests/browser/ui.spec.ts)用模拟 API 检查桌面/手机键盘提交、弹窗、导航和容器宽度。后者只需 Web，不证明服务器权限。

[rbac.spec.ts](../../tests/browser/rbac.spec.ts)还用模拟资源树覆盖桌面、窄桌面与手机的分组和多级菜单、父页与展开操作分离、当前页选中、无图标和长名称、键盘及三语切换，并保存导航截图。导航用例显式开启正常动画，逐帧采样重复展开的高度，检查没有末尾回缩，以及子菜单整行递进收窄、右侧对齐、选中背景不跨越引导线；这些展示检查不替代服务端授权验收。

修改后运行 Web 类型检查及匹配的浏览器用例；安全环境与命令见[测试规范](../standards/testing.md)和[命令目录](../operations/commands.md)。实际观察截图中的宽度、焦点、长英文与日文换行；测试链接和源码不代表本次已执行。

## 维护清单

1. 新路由同步菜单、图标、三语标题、服务端权限和模块说明。
2. 检查未登录、已登录、无菜单、未知路径以及嵌套路径标题。
3. 账户操作检查改密成功/失败、退出失败、聚焦刷新与权限变化。
4. 壳仍只提供一次 BusinessPage；更新能力索引和受影响消费者。
