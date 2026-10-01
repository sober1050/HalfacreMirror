# 应用壳与路由

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

`Application` 决定当前会话应显示哪条路由；`AppShell` 为登录后的页面提供导航、顶栏、账户操作和统一业务容器。新增业务页应接入这条组合链，页面组件只输出自己的业务内容。

源码：[`Application.tsx`](../../apps/web/src/Application.tsx)、[`AppShell.tsx`](../../apps/web/src/framework/AppShell.tsx)、[`main.tsx`](../../apps/web/src/main.tsx)。实际消费者：`main.tsx` 使用 `Application`；`Application` 把 `AppShell` 作为嵌套路由布局。

## 公开接口

| 符号                   | 参数                                    | 职责                                                     |
| ---------------------- | --------------------------------------- | -------------------------------------------------------- |
| `Application`，导出    | 无                                      | 初次会话加载、连接失败页、登录路由、业务路由、未知路径页 |
| `AppShell`，导出       | 无                                      | 未登录跳转、可见菜单、移动抽屉、顶栏、账户菜单、`Outlet` |
| `ProtectedPage`，私有  | `menuId: MenuId`、`children: ReactNode` | 依据 `user.menuIds` 决定是否显示已开通页面；工作台例外   |
| `PageResult`，私有     | `title: string`、`description: string`  | 无权限或未知路径提示，提供返回工作台操作                 |
| `ChangePassword`，私有 | `open: boolean`、`onClose: () => void`  | 改密表单、请求状态与成功后清除会话                       |

这些组件依赖 [SessionProvider](session-http.md) 和 React Router 上下文。`ProtectedPage` 与 `ChangePassword` 只在各自文件内组合，其他页面通过壳访问其能力。

## 使用示例

以下是与当前入口一致的概念示例，未经独立执行。位置假定为 `apps/web/src/main.tsx`；实际代码见[入口源码](../../apps/web/src/main.tsx)。

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import { Toast } from '@heroui/react';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './session';
import { Application } from './Application';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Toast.Provider placement="top" />
    <BrowserRouter>
      <SessionProvider>
        <Application />
      </SessionProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
```

添加菜单页时，在共享契约中登记菜单与权限，在 [`menuIcons`](branding.md) 中登记图标，再于 `Application` 的 `AppShell` 子路由内使用私有 `ProtectedPage`。例如当前 `attendance` 路由将 `AttendancePage` 包在 `menuId="attendance"` 的保护层内，并以 `user?.id` 作为页面 key。菜单授权页面的能力描述也须覆盖新增菜单，业务接口继续在服务端校验权限。

`random-roll-call` 路由同样以账户 ID 作为页面 key，挂载 [RandomRollCallPage](../../apps/web/src/pages/RandomRollCallPage.tsx)。切换账户销毁旧页面、定时器和名册请求；浏览器持久记录另按账户与班级分区，规则见[随机点名](../modules/random-roll-call.md)。

## 状态与副作用

- `Application` 在 `loading` 时显示 `LoadingPage`；没有用户且存在连接错误时显示重连页。已经登录时的刷新错误由壳内的 `ErrorNotice` 提示，页面可以保留。
- `/login` 在已登录时跳转工作台；`AppShell` 在没有用户时跳转 `/login`。未知业务路径显示 `PageResult`。
- 菜单来源是共享 `MENU_DEFINITIONS`，工作台始终显示，其余菜单按 `user.menuIds` 筛选。桌面侧栏与移动抽屉复用同一份 JSX；点菜单会关闭抽屉。
- 顶栏当前页面名按菜单 `path === location.pathname` 查找。新增嵌套路径时应一并核对顶栏匹配规则，query 参数不改变 pathname。
- `ProtectedPage` 控制展示，不能替代服务端授权或账户数据隔离。壳也不提供业务表单未保存提示、导航拦截或写入锁。
- 退出登录先请求 `/auth/logout`，成功才 `clear()`；失败显示 toast 并保留会话。
- 改密弹窗每次打开重建表单并清错误；先检查两次新密码一致，再请求 `/auth/change-password`。成功后关闭弹窗、清会话并提示重新登录；失败在弹窗内显示错误。`pending` 传给 `AppModal.busy`，同时禁用表单和取消按钮。

## 真实消费者

- [`main.tsx`](../../apps/web/src/main.tsx) 安装 Provider 和 Router 后渲染 `Application`。
- [`Application.tsx`](../../apps/web/src/Application.tsx) 把 `AppShell` 作为登录后路由布局，并在本文件内组合 `ProtectedPage` / `PageResult`。
- [`AppShell.tsx`](../../apps/web/src/framework/AppShell.tsx) 组合 `ChangePassword`、`BusinessPage`、导航和账户操作；业务页经 `Outlet` 进入。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 提供登录、菜单、移动抽屉与公共布局的消费者验收；改密、退出失败等修改场景应按实际受影响行为补充检查。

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
