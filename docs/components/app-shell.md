# 应用壳与路由

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

`ApplicationRoutes` 决定当前会话应显示哪条路由；`AppShell` 为登录后的页面提供导航、顶栏、账户操作和统一业务容器。新增业务页应接入这条组合链，页面组件只输出自己的业务内容。

源码：[`App.tsx`](../../apps/web/src/App.tsx)、[`AppShell.tsx`](../../apps/web/src/layouts/AppLayout/AppShell.tsx)、[`main.tsx`](../../apps/web/src/main.tsx)。实际消费者：`main.tsx` 使用 `Application`；`Application` 调用 routes 中的 `ApplicationRoutes`，后者把 `AppShell` 作为嵌套路由布局。

## 公开接口

| 符号                                      | 参数                                    | 职责                                                     |
| ----------------------------------------- | --------------------------------------- | -------------------------------------------------------- |
| `Application` / `ApplicationRoutes`，导出 | 无                                      | 初次会话加载、连接失败页、登录路由、业务路由、未知路径页 |
| `AppShell`，导出                          | 无                                      | 未登录跳转、可见菜单、移动抽屉、顶栏、账户菜单、`Outlet` |
| `ProtectedRoute`，路由组合                | `menuId: MenuId`、`children: ReactNode` | 依据 `user.menuIds` 决定是否显示已开通页面；工作台例外   |
| `PageResult`，路由组合                    | `title: string`                         | 无权限或未知路径提示，提供返回工作台操作                 |
| `ChangePassword`，业务组件                | `open: boolean`、`onClose: () => void`  | 改密表单、请求状态与成功后清除会话                       |

这些组件依赖入口安装的 Ant Design `ConfigProvider` / `App`、[SessionProvider](session-http.md) 和 React Router 上下文。导航使用 Ant Design `Menu`，移动侧栏使用 `Drawer`，账户菜单使用 `Dropdown`。[ProtectedRoute/PageResult](../../apps/web/src/routes/ProtectedRoute.tsx) 由[路由注册](../../apps/web/src/routes/index.tsx)组合；[ChangePassword](../../apps/web/src/pages/login/ChangePassword.tsx)由壳调用。审计保护层额外要求当前用户 isAdmin；服务端仍独立验证内建管理员。

## 使用示例

真实接入见 [`main.tsx`](../../apps/web/src/main.tsx)：最外层保留 React `StrictMode`，Ant Design `ConfigProvider` 提供当前语言 locale 和统一主题，`App` 提供消息上下文；内部安装 `BrowserRouter` 与 `SessionProvider` 后渲染 `Application`。页面在这一上下文内调用 `App.useApp()` 取得 `message`，让成功、失败提示使用同一主题。

全局主题由[设计 token](../../apps/web/src/styles/tokens.ts)统一定义并映射到 Ant Design 与 CSS 变量；[Ant Design 适配](../../apps/web/src/styles/antd-overrides.css)集中维护表格密度、焦点与玻璃浮层的覆盖。主色、文字、背景、边框及成功/警告/错误 token 由入口应用；表面与布局由 [`base.css`](../../apps/web/src/styles/base.css) 与 [`layout.css`](../../apps/web/src/layouts/AppLayout/layout.css) 维护。界面以近黑文字、半透明浅色内容面板为主，蓝青环境色衬托侧栏、顶栏、业务面板和浮层的毛玻璃质感；玻璃使用半透明背景、低对比边线、柔和阴影、背景模糊和饱和度；侧栏、顶栏、登录表单卡片、业务表面与浮层共用低对比边线和 `--shadow-glass`，避免纯白描边叠加内侧高光。登录页左侧品牌面板与装饰卡片以渐变和柔和外阴影区分层次，不加描边或内侧高光；水波轨道只保留单层低对比细线。该区域保留三语品牌主文案、短句、底部诗句和装饰卡片文字，作为[界面文案规范](../development/conventions.md#界面文案强规范)的明确例外。表格、卡片与表单使用同一套分层玻璃 token，保持内容清晰，成功用绿、警告用琥珀、错误与危险操作用红。业务页不重复创建 Provider 或改变整站配色。完整入口即为实际接入示例，未额外提供或执行独立启动片段。

调用页面用 `.surface` 提供业务面板的边框、圆角和背景模糊；DataTable 本身没有外部卡片背景或边框。导航使用 `--glass-surface`，内容使用 `--surface`，嵌套按钮、输入、分页和选项使用 `--glass-control` / `--glass-inset`，浮层使用 `--glass-elevated`。表格普通单元格保持透明，不逐格增加背景模糊；固定列使用 `--glass-fixed` 的高不透明度和模糊遮住横向滚动内容。选中与悬停使用 `--glass-selected` / `--glass-hover`，避免遮盖语义状态色。Ant Design 的 Popover、筛选、选择、日期、账户菜单、消息和弹窗共享浮层表面。

应用弹窗的遮罩使用 `--glass-mask`，保持半透明内容浅色；语言选择器使用导航玻璃边线，键盘聚焦保留清晰轮廓。Select 的选中与激活组合态在组件主题和公共 CSS 中一起适配，避免黑色主色自动派生出深灰选项底色。具体边界见[应用弹窗](modal.md)与[三语和偏好](internationalization.md)。

不支持 `backdrop-filter` 时公共面板、控件和浮层回退为实体浅色。支持减少透明度、高对比或强制颜色模式的浏览器中，公共表面与弹层使用实体背景并关闭背景模糊；降级变量设置在 `body`，覆盖从根元素继承的入口 token，并传给挂载在 body 的浮层。随机点名舞台继续保留各主题的场景背景，周围控制栏和名册使用公共玻璃表面；动态偏好仍由入口 token 和公共 CSS 分别处理。

内容页的四边留白、面板内距与区块间隔统一使用壳定义的布局变量，桌面 16px、手机 12px；完整边界见[业务页面与页脚](business-page.md)。页面不再单独增加宽屏边距或限制主栏内容宽度。

添加菜单页时，在共享契约中登记菜单与权限，在 [`menuIcons`](branding.md) 中登记图标，再于 `ApplicationRoutes` 的 `AppShell` 子路由内使用 `ProtectedRoute`。例如当前 `attendance` 路由将 `AttendancePage` 包在 `menuId="attendance"` 的保护层内，并以 `user?.id` 作为页面 key。菜单标题须覆盖三语资源，功能与权限说明维护在模块文档，业务接口继续在服务端校验权限。

`random-roll-call` 路由同样以账户 ID 作为页面 key，挂载 [RandomRollCallPage](../../apps/web/src/pages/random-roll-call/RandomRollCallPage.tsx)。切换账户销毁旧页面、定时器和名册请求；浏览器持久记录另按账户与班级分区，规则见[随机点名](../modules/random-roll-call.md)。

登录表单、工作台和壳只显示品牌、入口、账户数据与必要状态，不显示功能介绍、操作教程或权限机制解释；登录页左侧品牌展示遵循上述例外；受限路由只提供状态标题和返回操作。语言选择位于登录页和顶栏，业务弹窗沿用当前应用语言。改变语言只刷新显示，不重挂载业务页或清空草稿。

## 状态与副作用

- `Application` 在 `loading` 时显示 `LoadingPage`；没有用户且存在连接错误时显示重连页。已经登录时的刷新错误由壳内的 `ErrorNotice` 提示，页面可以保留。
- `/login` 在已登录时跳转工作台；`AppShell` 在没有用户时跳转 `/login`。未知业务路径显示 `PageResult`。
- 菜单来源是共享 `MENU_DEFINITIONS`，工作台始终显示，其余菜单按 `user.menuIds` 筛选。桌面侧栏与移动抽屉复用同一份 JSX；点菜单会关闭抽屉。
- 顶栏当前页面名按菜单 `path === location.pathname` 查找。新增嵌套路径时应一并核对顶栏匹配规则，query 参数不改变 pathname。
- `ProtectedRoute` 控制展示，不能替代服务端授权或账户数据隔离。壳也不提供业务表单未保存提示、导航拦截或写入锁。
- 退出登录先请求 `/auth/logout`，成功才 `clear()`；失败通过 Ant Design `message` 提示并保留会话。
- 改密弹窗每次打开重建表单并清错误；先检查两次新密码一致，再请求 `/auth/change-password`。成功后关闭弹窗、清会话并提示重新登录；失败在弹窗内显示错误。`pending` 传给 `AppModal.busy`，同时禁用表单和取消按钮。

## 真实消费者

- [`main.tsx`](../../apps/web/src/main.tsx) 安装 Provider 和 Router 后渲染 `Application`。
- [`App.tsx`](../../apps/web/src/App.tsx) 委托 routes 组合 `AppShell`、`ProtectedRoute` / `PageResult`。
- [`AppShell.tsx`](../../apps/web/src/layouts/AppLayout/AppShell.tsx) 组合 `ChangePassword`、`BusinessPage`、导航和账户操作；业务页经 `Outlet` 进入。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 提供登录、菜单、移动抽屉与公共布局的消费者验收；改密、退出失败等修改场景应按实际受影响行为补充检查。

[`ui.spec.ts`](../../tests/browser/ui.spec.ts) 使用模拟 API 检查桌面/手机的登录键盘提交、账户弹窗关闭、移动导航与业务容器宽度，并保存页面截图；只需启动 Web，运行方式与覆盖限制见[测试指南](../development/testing.md)。

按受影响的消费者执行以下命令；浏览器用例验证实际消费流程，不是各组件的独立单元测试。

```bash
pnpm --filter @halfacre/web typecheck
pnpm --filter @halfacre/web build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/workspace.spec.ts
```

浏览器验收需要已启动的应用、对应数据库和有效管理员凭据；连续登录可能受限流影响。具体准备、分批执行及跳过项报告见[测试指南](../development/testing.md)。文中概念示例未经独立执行。

## 维护清单

1. 新增路由同步菜单、图标、授权说明和服务端权限。
2. 检查已登录、未登录、无对应菜单和未知路径四种状态；嵌套路径还要核对顶栏名称。
3. 账户操作调整时验证改密失败/成功、退出失败和窗口聚焦后的权限变化。
4. 保持业务页面仅输出业务内容，更新本页与[组件目录](README.md)中的实际消费者。
