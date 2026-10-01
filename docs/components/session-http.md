# 会话与 HTTP 封装

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

`SessionProvider` 持有浏览器当前账户；`useSession` 提供读取与更新入口。`request` 统一同源 JSON 请求、错误和会话失效通知。业务页面继续拥有资源请求的有效性、写入锁和成功后的 UI 状态；服务端负责认证、权限与数据归属。

源码：[`session.tsx`](../../apps/web/src/session.tsx)、[`api.ts`](../../apps/web/src/api.ts)。业务认证流程另见[认证模块](../modules/authentication.md)，应用显示状态见[应用壳](app-shell.md)。

## 公开接口

### SessionProvider 与 useSession

`SessionProvider` 接受必填 `children: ReactNode`，由 [`main.tsx`](../../apps/web/src/main.tsx) 在 Router 内安装一次。`useSession()` 无参数；在 Provider 之外调用会抛出 `Error('SessionProvider is missing')`。

| 返回项         | 类型                          | 行为                                                          |
| -------------- | ----------------------------- | ------------------------------------------------------------- |
| `user`         | `SessionUser \| null`         | 服务端确认的当前账户、角色、菜单和权限                        |
| `loading`      | `boolean`                     | 初始为 true；首次读取或 clear/authenticate 完成后为 false     |
| `error`        | `string \| null`              | 最近有效刷新产生的非 401 错误                                 |
| `refresh`      | `() => Promise<void>`         | 请求 `/auth/me` 并接受最新 revision 的结果；内部捕获请求异常  |
| `authenticate` | `(user: SessionUser) => void` | 使用登录接口成功响应建立本地会话状态，同时使旧请求的 401 失效 |
| `clear`        | `() => void`                  | 清空本地 user/error，结束初始 loading，使旧请求的 401 失效    |

`SessionState` 是文件内接口，当前没有导出。

### request

```ts
request<T>(
  path: string,
  options?: { method?: string; body?: unknown; signal?: AbortSignal },
): Promise<T>
```

| 参数             | 约定                                                             |
| ---------------- | ---------------------------------------------------------------- |
| `path`           | 以 `/` 开头的 API 相对路径，不含 `/api` 前缀；例如 `/roles`      |
| `options.method` | 默认 `GET`；调用时使用 `POST`、`PATCH`、`PUT`、`DELETE` 等大写值 |
| `options.body`   | 有值时 `JSON.stringify` 并设置 `Content-Type: application/json`  |
| `options.signal` | 可选 AbortSignal，交给 fetch；取消读取由调用者控制               |
| 泛型 `T`         | 调用者期望的响应类型，仅为 TypeScript 类型声明，不做运行时校验   |

请求目标为 `/api${path}`，使用 `credentials: 'same-origin'` 携带同源 Cookie。显式 method 且不等于 `GET` 时添加 `X-Requested-With: HalfacreMirror`。封装没有自定义 headers、FormData、二进制下载、流式读取、超时、自动重试或缓存能力；这些场景需要独立明确的接口设计。

### 错误类型与消息提取

`RequestError` 的构造函数是 `(message: string, status: number, code: string)`，继承 Error，实例 `name` 为 `RequestError`。调用者可用 `instanceof RequestError` 分支读取 status/code。

`errorMessage(error: unknown): string` 返回 Error 实例的 message；其他值使用通用失败提示。它只做消息提取，不输出 toast、不记录日志，也不识别取消是否应该静默。

`advanceSessionGeneration(): void` 递增内部会话代数；当前只供 SessionProvider 的身份切换操作调用，具体限制见“状态与副作用”。

## 使用示例

以下为概念示例，未经独立执行。假定文件位于 `apps/web/src/pages/`，并由应用 Provider 包装；登录参数校验和可视化表单仍以 [`LoginPage.tsx`](../../apps/web/src/LoginPage.tsx) 为准。

```tsx
import { useState, type FormEvent } from 'react';
import type { SessionUser } from '@halfacre/contracts';
import { Button, Input, Label, TextField } from '@heroui/react';
import { request, errorMessage } from '../api';
import { ErrorNotice } from '../components';
import { useSession } from '../session';

export function LoginExample() {
  const { authenticate } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const user = await request<SessionUser>('/auth/login', {
        method: 'POST',
        body: {
          username: String(values.get('username') ?? ''),
          password: String(values.get('password') ?? ''),
        },
      });
      authenticate(user);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="form-grid" onSubmit={submit}>
      {error && <ErrorNotice message={error} />}
      <TextField name="username" isRequired isDisabled={pending}>
        <Label>登录名</Label>
        <Input autoComplete="username" />
      </TextField>
      <TextField name="password" type="password" isRequired isDisabled={pending}>
        <Label>密码</Label>
        <Input autoComplete="current-password" />
      </TextField>
      <Button type="submit" isPending={pending}>
        登录
      </Button>
    </form>
  );
}
```

可取消数组读取优先直接使用 [useRemoteList](remote-list.md)。自行写 effect 读取对象时，在 cleanup 中 abort；catch 先检查 signal，再展示 `errorMessage`；成功后还应核对资源身份和请求版本。取消客户端写请求不能证明服务端没有提交，点名等业务应使用其幂等与恢复规则。

## 状态与副作用

### 会话生命周期

Provider 挂载时 `refresh()`，监听窗口 `focus` 以重新同步账户，并监听 `session-expired` 事件调用 `clear()`。卸载会递增 revision 并移除监听器。没有固定间隔轮询；后续 refresh 不把 loading 再置为 true，因此不会在每次窗口聚焦时替换整个页面。

每次 refresh 捕获递增后的 revision，只有仍为最新 revision 时才能写入状态。`authenticate`、`clear` 和卸载也递增 revision，使先前 `/auth/me` 的响应失效。刷新失败时，非 401 错误保留现有 user 并设置 error；初次没有用户时交给 Application 显示连接失败。401 会触发会话清除路径。

`clear()` 只更新浏览器状态，不请求服务端退出。实际 `AppShell` 先等待 `/auth/logout` 成功，再调用 clear；修改密码成功也会 clear。调用者应只向 `authenticate()` 传入成功登录的服务端响应；函数直接保存传入对象，不校验其来源或结构，也不承担凭据验证。

### 错误、解析与取消

| 情况                                                       | 结果                                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| fetch 抛错且 signal 已取消                                 | 原样抛出 cause，调用者可检查 `signal.aborted` 后静默处理                             |
| 其他 fetch 失败                                            | `RequestError`，status 为 `0`、code 为 `NETWORK_ERROR`，提示连接失败                 |
| HTTP 非 2xx                                                | 解析服务端 `ApiError` 后抛 `RequestError`；缺少字段时使用通用消息和 `REQUEST_FAILED` |
| 响应 body 不能解析为 JSON                                  | 将 body 当作 `null`；即便 2xx 也不做进一步 schema 校验                               |
| 请求捕获代数仍等于当前代数的 401，且路径不是 `/auth/login` | 先发出 `session-expired` 浏览器事件，再抛请求错误                                    |
| 登录接口 401                                               | 抛请求错误，由登录页显示，不发会话失效事件                                           |

#### 会话代数的有限责任

`advanceSessionGeneration(): void` 递增模块级计数，当前只有 `SessionProvider.authenticate` 和 `clear` 使用。每个 request 在发起时捕获该代数；收到 401 时仅当代数仍一致才发送失效事件，避免旧会话的请求清掉刚登录的新会话。

这一机制不取消所有旧请求，也不丢弃旧请求的成功响应，不判断当前班级、记录或页面身份。业务读取仍使用 AbortController、generation、资源 key；写入回调仍检查原页面是否有效。正常页面通过 `authenticate` / `clear` 切换会话，不直接操纵代数。

## 真实消费者

- [`main.tsx`](../../apps/web/src/main.tsx) 安装 SessionProvider；[`Application.tsx`](../../apps/web/src/Application.tsx) 根据加载、用户和错误选择页面。
- [`LoginPage.tsx`](../../apps/web/src/LoginPage.tsx) 调用登录后 authenticate；[`AppShell.tsx`](../../apps/web/src/framework/AppShell.tsx) 在退出或改密成功后 clear。
- [`WorkspacePage.tsx`](../../apps/web/src/pages/WorkspacePage.tsx)、[`AccountsPage.tsx`](../../apps/web/src/pages/AccountsPage.tsx)、[`RolesPage.tsx`](../../apps/web/src/pages/RolesPage.tsx)、[`AuthorizationPage.tsx`](../../apps/web/src/pages/AuthorizationPage.tsx) 读取会话展示快照。
- [`useRemoteList.ts`](../../apps/web/src/hooks/useRemoteList.ts) 和各业务写入流程调用 request；学生 Excel 本地处理走[Worker 能力](../modules/student-transfer.md)，不使用该 JSON 请求封装。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 是登录与会话消费者的浏览器流程入口；服务端会话撤销与权限验证见 [`integration.test.ts`](../../apps/api/test/integration.test.ts)。后者另需专用 TEST_DATABASE_URL，不由下面浏览器命令运行。

按受影响的消费者执行以下命令；浏览器用例验证实际消费流程，不是各组件的独立单元测试。

```bash
pnpm --filter @halfacre/web typecheck
pnpm --filter @halfacre/web build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/workspace.spec.ts
```

浏览器验收需要已启动的应用、对应数据库和有效管理员凭据；连续登录可能受限流影响。具体准备、分批执行及跳过项报告见[测试指南](../development/testing.md)。文中概念示例未经独立执行。

## 维护清单

1. 验证登录成功/错误、过期会话、退出失败、窗口聚焦刷新失败及恢复。
2. 修改 generation/revision 时检查旧会话 401 在新登录后到达、旧 auth/me 成功在 clear 后到达。
3. 业务旧成功响应仍由调用处隔离，不把会话 generation 误当成所有资源请求取消机制。
4. 调整 JSON/错误/安全头约定时同步 API、request、消费者与共享契约；上列边界是验收要求，未运行的场景不得作为已有验证结论。
