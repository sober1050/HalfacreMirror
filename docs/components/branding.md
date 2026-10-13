# 品牌与菜单图标

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

`Brand` 提供统一的产品标识；`menuIcons` 将共享菜单 ID 映射为 Web 图标。它们负责视觉内容，不决定路由、权限或可见菜单。

源码：[`components.tsx`](../../apps/web/src/components.tsx)。标识资源：[`favicon.svg`](../../apps/web/public/favicon.svg)。菜单契约：[`packages/contracts/src/index.ts`](../../packages/contracts/src/index.ts)。版权组件见[业务页面与页脚](business-page.md)。

## 公开接口

| 符号        | API                                   | 实际消费者                                          |
| ----------- | ------------------------------------- | --------------------------------------------------- |
| `Brand`     | `{ compact?: boolean }`，默认 `false` | `LoginPage`、`Application` 的连接失败页、`AppShell` |
| `menuIcons` | `Record<MenuId, ReactNode>`           | `AppShell`、`WorkspacePage`、`AuthorizationPage`    |

`Brand` 默认渲染 `/favicon.svg`、中文产品名和英文名。`compact` 只切换 `.brand-compact` 样式，不改变文字或图片。图片 `alt=""`，旁边已有产品文字。组件本身不是链接；消费者按场景提供链接和可访问名称。

## 使用示例

以下为导航项的概念示例，未经独立执行；假定文件在 `apps/web/src/pages/`，并位于 Router 中。实际组合见 [`AppShell.tsx`](../../apps/web/src/framework/AppShell.tsx) 与 [`WorkspacePage.tsx`](../../apps/web/src/pages/WorkspacePage.tsx)。

```tsx
import { Link } from 'react-router-dom';
import type { MenuDefinition } from '@halfacre/contracts';
import { Brand, menuIcons } from '../components';

export function BrandAndMenuExample({ menu }: { menu: MenuDefinition }) {
  return (
    <>
      <Link to="/" className="brand-link" aria-label="半亩方塘工作台">
        <Brand compact />
      </Link>
      <Link to={menu.path}>
        {menuIcons[menu.id]}
        <span>{menu.label}</span>
      </Link>
    </>
  );
}
```

## 状态与副作用

图标使用 lucide-react 并设置 `aria-hidden="true"`，文字由调用者提供。`menuIcons` 是静态映射，新增 `MenuId` 后 TypeScript 会要求补足映射；它不返回菜单，也不检查用户权限。工作台按 `data-menu` 用公共 CSS 为入口图标添加功能强调色，不改变图标映射、菜单文字或权限。`Brand` 和图标映射没有加载、错误或取消行为。

## 真实消费者

- [`LoginPage.tsx`](../../apps/web/src/LoginPage.tsx) 使用默认 `Brand`，[`Application.tsx`](../../apps/web/src/Application.tsx) 在连接失败状态复用它。
- [`AppShell.tsx`](../../apps/web/src/framework/AppShell.tsx) 使用紧凑 Brand 和菜单图标。
- [`WorkspacePage.tsx`](../../apps/web/src/pages/WorkspacePage.tsx) 与 [`AuthorizationPage.tsx`](../../apps/web/src/pages/AuthorizationPage.tsx) 按菜单 ID 读取 `menuIcons`。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 覆盖登录、工作台入口和导航等真实消费者。品牌本身没有专用单测；标识尺寸、文字换行和紧凑模式仍需对照这些页面实际观察。

按受影响的消费者执行以下命令；浏览器用例验证实际消费流程，不是各组件的独立单元测试。

```bash
pnpm --filter @halfacre/web typecheck
pnpm --filter @halfacre/web build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/workspace.spec.ts
```

浏览器验收需要已启动的应用、对应数据库和有效管理员凭据；连续登录可能受限流影响。具体准备、分批执行及跳过项报告见[测试指南](../development/testing.md)。文中概念示例未经独立执行。

## 维护清单

修改品牌时检查登录桌面/移动视图、侧栏和连接失败页，防止紧凑模式文字溢出。修改菜单时检查共享定义、图标映射、路由、授权说明和服务端权限；完成 Web 类型检查并验证导航及工作台入口。只需要单个业务图标时可直接从 lucide-react 引入，不必把非菜单图标塞入 `menuIcons`。

修改公共视觉后同步核对[组件目录](README.md)与受影响消费者，不把业务图标误登记为新的菜单权限。
