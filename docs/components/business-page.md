# 业务页面与页脚

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

`BusinessPage` 统一登录后页面的主滚动区、留白和页脚；`SidebarFooter` 统一导航里的版权区域；`Copyright` 统一版权文字。业务页面直接输出内容，由 [AppShell](app-shell.md) 包装一次。

## 公开接口

| 组件            | 参数                       | 源码                                                                          | 实际消费者                                   |
| --------------- | -------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------- |
| `BusinessPage`  | 必填 `children: ReactNode` | [`BusinessPage.tsx`](../../apps/web/src/layouts/AppLayout/BusinessPage.tsx)   | `AppShell`                                   |
| `SidebarFooter` | 无                         | [`SidebarFooter.tsx`](../../apps/web/src/layouts/AppLayout/SidebarFooter.tsx) | `AppShell` 的桌面侧栏和移动抽屉              |
| `Copyright`     | 无                         | [`Copyright.tsx`](../../apps/web/src/layouts/AppLayout/Copyright.tsx)         | `BusinessPage`、`SidebarFooter`、`LoginPage` |

黑白主调、浅色内容面板、蓝青环境背景与玻璃导航由公共样式统一维护；页面只增加业务所需布局。布局由 [`layout.css`](../../apps/web/src/layouts/AppLayout/layout.css) 和 [`base.css`](../../apps/web/src/styles/base.css) 共同提供。`BusinessPage` 使用 `useLocation`，必须位于 Router 内；另外两个组件不依赖会话或 Router。

## 使用示例

以下为壳内布局的概念示例，未经独立执行。假定组件位于 `apps/web/src/layouts/AppLayout/`，且上层已有 Router；实际完整壳见 [`AppShell.tsx`](../../apps/web/src/layouts/AppLayout/AppShell.tsx)。

```tsx
import { Outlet } from 'react-router-dom';
import { BusinessPage } from './BusinessPage';
import { SidebarFooter } from './SidebarFooter';

export function ShellLayoutExample() {
  return (
    <div className="app-layout">
      <aside className="sidebar">
        <nav className="main-nav" aria-label="主导航">
          导航内容
        </nav>
        <SidebarFooter />
      </aside>
      <div className="main-layout">
        <header className="topbar">教师工作空间</header>
        <BusinessPage>
          <Outlet />
        </BusinessPage>
      </div>
    </div>
  );
}
```

普通业务页面不复制这个壳。独立登录页使用自己的 `main` 与布局，在其 footer 直接调用 `<Copyright />`，实际消费者见 [`LoginPage.tsx`](../../apps/web/src/pages/login/LoginPage.tsx)。

## 状态与副作用

- `BusinessPage` 渲染唯一的 `main#main-content`，`tabIndex={-1}` 支持跳转到主要内容。内部依次是 `.business-page`、`.business-page-body` 和带 `aria-label="页面版权"` 的 footer。
- pathname 变化时，组件将主滚动区的上下、左右滚动位置归零。只切换 query 参数时不会触发这一效果；班级选择、点名记录等应按自身需要处理局部焦点或滚动。
- 应用壳固定为视口高度；主要内容在 `.main-content` 滚动。侧栏导航自身可滚动，侧栏页脚保留在导航区域底部。公共样式为主区、表格和弹层内的原生滚动条提供透明轨道与细圆角滑块；Chromium/Safari 使用 6px 滚动条，其他支持标准属性的浏览器使用 `thin`，仍保留原生滚轮、触摸和拖动行为；强制颜色模式使用系统滚动条。页面不应另造全视口滚动容器或重复顶栏/版权。
- `SidebarFooter` 使用当前语言的版权可访问名称，只渲染 `Copyright`，复用于桌面和移动端；不放产品介绍或宣传语。
- `Copyright` 在每次渲染时用浏览器环境的 `new Date().getFullYear()` 生成年份；它不持有定时器，不保证跨年时在没有重渲染的页面上立即更新。
- 三个组件均不请求数据，也不提供加载、失败或取消状态；这些由子页面或壳中的会话反馈负责。

## 真实消费者

- [`AppShell.tsx`](../../apps/web/src/layouts/AppLayout/AppShell.tsx) 只挂载一层 `BusinessPage`，并在桌面导航与移动抽屉内共用 `SidebarFooter`。
- [`BusinessPage.tsx`](../../apps/web/src/layouts/AppLayout/BusinessPage.tsx) 与 [`SidebarFooter.tsx`](../../apps/web/src/layouts/AppLayout/SidebarFooter.tsx) 调用 `Copyright`。
- [`LoginPage.tsx`](../../apps/web/src/pages/login/LoginPage.tsx) 使用独立登录布局，只复用 `Copyright`。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 中“只滚动业务区域，顶栏与两处版权位置稳定”验证公共布局，覆盖桌面与移动视口；不是三个组件各自的独立单测。

按受影响的消费者执行以下命令；浏览器用例验证实际消费流程，不是各组件的独立单元测试。

```bash
pnpm --filter @halfacre/web typecheck
pnpm --filter @halfacre/web build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/workspace.spec.ts
```

浏览器验收需要已启动的应用、对应数据库和有效管理员凭据；连续登录可能受限流影响。具体准备、分批执行及跳过项报告见[测试指南](../development/testing.md)。文中概念示例未经独立执行。

## 维护清单

1. 页面仍由 AppShell 提供唯一 `main#main-content`，不重复包装业务容器与版权。
2. 检查主区滚动、document 滚动、顶栏位置、侧栏页脚和横向溢出。
3. 分别核对 pathname 跳转与只改 query 的滚动行为。
4. 修改样式时同步核对登录页、桌面侧栏、移动抽屉与业务页脚。
