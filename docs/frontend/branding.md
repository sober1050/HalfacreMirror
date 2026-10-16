# 品牌与资源图标

[文档导航](../README.md) · [前端公共能力](README.md)

## 职责与边界

`Brand` 提供统一的产品标识；`ResourceIcon` 按资源 iconKey 渲染白名单图标。它们负责视觉内容，不决定路由、权限或可见菜单。

源码：[`components/index.tsx`](../../apps/web/src/components/index.tsx)、[ResourceIcon](../../apps/web/src/components/ResourceIcon.tsx)。标识资源：[`favicon.svg`](../../apps/web/public/favicon.svg)。菜单契约：[`packages/contracts/src/index.ts`](../../packages/contracts/src/index.ts)。版权组件见[业务页面与页脚](business-page.md)。

## 公开接口

| 符号            | API                                                               | 实际消费者                                                |
| --------------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| `Brand`         | `{ compact?: boolean }`，默认 `false`                             | `LoginPage`、`ApplicationRoutes` 的连接失败页、`AppShell` |
| `ResourceIcon`  | `resource: Pick<Resource, iconKey/type>`，`size?: number` 默认 17 | 导航、工作台、资源表、授权树及业务按钮                    |
| `resourceIcons` | `Record<IconKey, LucideIcon>`                                     | 资源表单图标选择器，包含三语名称与预览                    |

`Brand` 默认渲染 `/favicon.svg` 和当前语言的单行产品名：简中为“半亩方塘”、英文为“Halfacre Mirror”、日文为“半畝方塘”。品牌随语言选择即时更新，组件本身不保留固定英文副标题或宣传语。登录页左侧另行维护的品牌主文案、短句、底部诗句和装饰卡片文字属于明确允许的品牌展示，并覆盖三语；它们不进入公共 `Brand`。`compact` 只切换 `.brand-compact` 样式，不改变文字或图片。图片 `alt=""`，旁边已有产品文字。组件本身不是链接；消费者按场景提供链接和可访问名称。

## 使用示例

登录页装饰由 [`LoginPage`](../../apps/web/src/pages/login/LoginPage.tsx) 与[登录样式](../../apps/web/src/pages/login/login.css)维护：右侧蓝卡显示“半亩”，左侧白卡显示“方塘”，沿用居中的宋体竖排，蓝卡使用米白色文字。日文对应“半畝 / 方塘”，英文对应“Halfacre / Mirror”，英文收紧字距以保持文字位于卡片内。装饰整体设置 `aria-hidden="true"`，720px 及以下随品牌面板隐藏。

[AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)将账户资源树、ResourceIcon 与当前语言组合成导航项；[WorkspacePage](../../apps/web/src/pages/workspace/WorkspacePage.tsx)使用同一账户资源树呈现功能入口。分组、菜单和按钮在资源表单选择图标，保存后导航、工作台、授权树和业务按钮随会话刷新更新；功能解释保留在模块文档。审计入口按普通资源授权展示。此处引用真实消费者，不提供独立执行示例。

## 状态与副作用

图标使用 lucide-react 并设置 `aria-hidden="true"`，文字由调用者提供。iconKey 是共享白名单中的可空字段；API 不允许图标，其他类型清空 iconKey 后不显示图标。它不返回菜单，也不检查用户权限。工作台入口通过 `data-page` 按稳定的 pageKey 应用功能强调色，`data-menu` 仍保留资源 ID；改名或改路径不改变配色。默认图标表面为浅蓝渐变，资源管理沿用青色强调；图标内容来自资源 iconKey，外观不改变菜单文字或权限。`Brand` 和图标映射没有加载、错误或取消行为。

## 真实消费者

- [`LoginPage.tsx`](../../apps/web/src/pages/login/LoginPage.tsx) 使用默认 `Brand`，[路由表](../../apps/web/src/routes/index.tsx)在连接失败状态复用它。
- [`AppShell.tsx`](../../apps/web/src/layouts/AppLayout/AppShell.tsx) 使用紧凑 Brand 和菜单图标。
- [`WorkspacePage.tsx`](../../apps/web/src/pages/workspace/WorkspacePage.tsx) 按资源 iconKey 渲染入口；[Access](../../apps/web/src/components/Access.tsx)为获授的直接 Ant Button 子元素应用资源按钮图标，`preserveIcon` 可保留特殊业务图标。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 覆盖登录、工作台入口和导航等真实消费者；其中配色用例使用模拟会话，验证桌面与手机动态路径仍按 pageKey 配色，并保留资源 ID 标记。[资源界面测试](../../tests/browser/resources-ui.spec.ts)覆盖三语、桌面/手机图标选择和导航实际图标。品牌本身没有专用单测；标识尺寸、文字换行和紧凑模式仍需对照这些页面实际观察。

按变更选择 Web 类型检查、纯测试和对应浏览器消费者；环境与运行入口见[测试规范](../standards/testing.md)及[命令目录](../operations/commands.md)。真实业务用例与模拟 API 用例的证据边界分别报告，测试链接不表示本次执行结果。

## 维护清单

修改品牌时检查登录桌面/移动视图、侧栏和连接失败页，分别切换简中、英文和日文，核对产品名、文档标题与导航；防止紧凑模式文字溢出。修改菜单时检查共享定义、图标映射、路由、授权说明和服务端权限；完成 Web 类型检查并验证导航及工作台入口。只需要单个业务图标时可直接从 lucide-react 引入，不必登记成可配置资源图标。

修改公共视觉后同步核对[前端公共能力](README.md)与受影响消费者，不把业务图标误登记为新的菜单权限。
