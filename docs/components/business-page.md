# 业务页面与页脚

[返回文档导航](../README.md) · [组件目录](README.md)

`BusinessPage` 统一登录后页面的主滚动区、留白和页脚；`SidebarFooter` 统一导航里的产品说明；`Copyright` 统一版权文字。业务页面直接输出内容，由 [AppShell](app-shell.md) 包装一次。

## 接口、源码与消费者

| 组件            | 参数                       | 源码                                                                  | 实际消费者                                   |
| --------------- | -------------------------- | --------------------------------------------------------------------- | -------------------------------------------- |
| `BusinessPage`  | 必填 `children: ReactNode` | [`BusinessPage.tsx`](../../apps/web/src/framework/BusinessPage.tsx)   | `AppShell`                                   |
| `SidebarFooter` | 无                         | [`SidebarFooter.tsx`](../../apps/web/src/framework/SidebarFooter.tsx) | `AppShell` 的桌面侧栏和移动抽屉              |
| `Copyright`     | 无                         | [`Copyright.tsx`](../../apps/web/src/framework/Copyright.tsx)         | `BusinessPage`、`SidebarFooter`、`LoginPage` |

布局由 [`framework.css`](../../apps/web/src/framework/framework.css) 和 [`styles.css`](../../apps/web/src/styles.css) 共同提供。`BusinessPage` 使用 `useLocation`，必须位于 Router 内；另外两个组件不依赖会话或 Router。

## 组合示例

以下为壳内布局的概念示例，未经独立执行。假定组件位于 `apps/web/src/framework/`，且上层已有 Router；实际完整壳见 [`AppShell.tsx`](../../apps/web/src/framework/AppShell.tsx)。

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

普通业务页面不复制这个壳。独立登录页使用自己的 `main` 与布局，在其 footer 直接调用 `<Copyright />`，实际消费者见 [`LoginPage.tsx`](../../apps/web/src/LoginPage.tsx)。

## 滚动与状态

- `BusinessPage` 渲染唯一的 `main#main-content`，`tabIndex={-1}` 支持跳转到主要内容。内部依次是 `.business-page`、`.business-page-body` 和带 `aria-label="页面版权"` 的 footer。
- pathname 变化时，组件将主滚动区的上下、左右滚动位置归零。只切换 query 参数时不会触发这一效果；班级选择、点名记录等应按自身需要处理局部焦点或滚动。
- 应用壳固定为视口高度；主要内容在 `.main-content` 滚动。侧栏导航自身可滚动，侧栏页脚保留在导航区域底部。页面不应另造全视口滚动容器或重复顶栏/版权。
- `SidebarFooter` 的可访问名称是“关于与版权”，品牌说明与 `Copyright` 一起复用于桌面和移动端。
- `Copyright` 在每次渲染时用浏览器环境的 `new Date().getFullYear()` 生成年份；它不持有定时器，不保证跨年时在没有重渲染的页面上立即更新。
- 三个组件均不请求数据，也不提供加载、失败或取消状态；这些由子页面或壳中的会话反馈负责。

## 修改检查

参考 [`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 中“只滚动业务区域，顶栏与两处版权位置稳定”的测试。检查桌面与移动端：主区可滚动、document 没有额外垂直滚动、顶栏位置稳定、版权可见、页面没有横向溢出。路由跳转与只改 query 的滚动行为应分别验证。
