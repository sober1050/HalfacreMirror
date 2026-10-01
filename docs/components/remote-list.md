# 远程列表 Hook

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

`useRemoteList<T>` 为返回 JSON 数组的读取接口管理首次加载、已提交查询、刷新、错误、取消和迟到响应。输入草稿、筛选控件、页码、编辑弹窗及写请求属于调用页面。

源码：[`hooks/useRemoteList.ts`](../../apps/web/src/hooks/useRemoteList.ts)。依赖：[`request`、`errorMessage`](session-http.md)。实际消费者：AccountsPage、RolesPage、AuthorizationPage、ClassesPage、ClassStudents、AttendancePage，源码链接见[组件目录](README.md)。

不适用于单对象详情、服务端分页信封、需要流式响应的接口或写入队列。点名详情使用自己的对象读取生命周期，见[出勤点名模块](../modules/attendance.md)。

## 公开接口

```ts
useRemoteList<T>(initialPath: string)
```

`initialPath` 是不含 `/api` 前缀的接口路径，例如 `/classes`。泛型 `T` 表示数组元素，组件假定服务端返回 `T[]`；当前没有运行时响应解码。

| 返回项          | 类型 / 初值                       | 含义                                                                 |
| --------------- | --------------------------------- | -------------------------------------------------------------------- |
| `items`         | `T[]` / `[]`                      | 最近一次有效成功响应；开始新请求或失败时保留原值                     |
| `loading`       | `boolean` / `true`                | 当前读取是否正在进行                                                 |
| `error`         | `string \| null` / `null`         | 当前有效请求的可显示错误；每次读取开始清空                           |
| `hasLoaded`     | `boolean` / `false`               | 至少有一次有效请求成功；后续失败不会重置                             |
| `submittedPath` | `string` / `initialPath`          | 最近提交的路径；`search` 调用时更新，不代表现有 items 必然来自该路径 |
| `search`        | `(path: string) => Promise<void>` | 提交新路径并读取；更新后续 reload 使用的路径                         |
| `reload`        | `() => Promise<void>`             | 再次读取最近提交的路径                                               |

`search` 与 `reload` 在 Hook 未挂载/已卸载时直接返回。它们内部捕获读取失败并设置 `error`，一般不会用 Promise rejection 通知请求失败；调用者通过返回状态呈现结果。

## 使用示例

以下为概念示例，未经独立执行；假定文件位于 `apps/web/src/pages/`。它演示“编辑草稿不查询、提交才查询、保存后刷新”的读取部分，实际完整列表见 [`ClassesPage.tsx`](../../apps/web/src/pages/ClassesPage.tsx)。

```tsx
import { useState } from 'react';
import type { Classroom } from '@halfacre/contracts';
import { ErrorNotice, EmptyState } from '../components';
import { ListToolbar } from '../framework/DataTable';
import { useRemoteList } from '../hooks/useRemoteList';

export function ClassPickerExample() {
  const classes = useRemoteList<Classroom>('/classes');
  const [draft, setDraft] = useState('');

  function submit() {
    const query = new URLSearchParams();
    if (draft.trim()) query.set('search', draft.trim());
    void classes.search(query.size ? `/classes?${query}` : '/classes');
  }

  function reset() {
    setDraft('');
    void classes.search('/classes');
  }

  return (
    <section aria-label="班级查询示例">
      <ListToolbar
        search={{ value: draft, onChange: setDraft, label: '搜索班级' }}
        onSearch={submit}
        searchLabel="查询班级"
        onReset={reset}
        loading={classes.loading}
      />
      {classes.error && <ErrorNotice message={classes.error} retry={() => void classes.reload()} />}
      {classes.loading && <p role="status">正在读取班级…</p>}
      {!classes.loading && !classes.error && !classes.items.length && (
        <EmptyState description="没有可显示的班级" />
      )}
      <ul aria-busy={classes.loading}>
        {classes.items.map((item) => (
          <li key={item.id}>{item.name}</li>
        ))}
      </ul>
    </section>
  );
}
```

## 状态与副作用

### 查询生命周期

1. 挂载后设置 active 并调用 `reload()`。开发模式 React StrictMode 可能触发 effect 的重建，清理会取消前一次读取。
2. 新读取先取消旧 AbortController，创建新的 controller，递增 generation，捕获本次 path，然后清 error 并设置 loading。
3. 响应仅在“仍挂载、未取消、generation 一致、提交路径未变”全部成立时更新状态。
4. 有效成功替换 `items` 并置 `hasLoaded=true`；有效失败保存 `errorMessage(cause)`。过时或取消的失败不显示错误。
5. 有效请求结束后关闭 loading。卸载会置 inactive、递增 generation 并取消当前读取。

`initialPath` 只初始化首次挂载的 ref 和 state。父组件变更参数时，使用 `search(newPath)` 明确提交，或让持有 Hook 的子组件按资源身份重挂载。例如班级页实际使用 `<ClassStudents key={selected.id} ... />`，避免上一个班级的查询草稿和表单留到新班级。

### 修改、失败与数据归属

写请求成功后可以 `await list.reload()` 保留当前已提交查询。若创建/重命名后必须显示被旧查询排除的对象，应像 `ClassesPage` 一样清除输入草稿，再 `search('/classes')`。Hook 不决定该产品行为，也不自动回到第一页。

它不提供 `setItems`、乐观更新、共享缓存或页面写入锁。写请求完成后的 toast、关闭弹窗和其他列表刷新，仍需由页面确认自己仍挂载且属于原资源。会话 generation 也不会代替这种业务响应保护，见[会话与 HTTP](session-http.md)。

## 真实消费者

- [`AccountsPage.tsx`](../../apps/web/src/pages/AccountsPage.tsx)、[`RolesPage.tsx`](../../apps/web/src/pages/RolesPage.tsx) 持有搜索草稿，仅提交后调用 search。
- [`AuthorizationPage.tsx`](../../apps/web/src/pages/AuthorizationPage.tsx) 同时读取角色和菜单，并独立持有授权草稿。
- [`ClassesPage.tsx`](../../apps/web/src/pages/ClassesPage.tsx) 与 [`ClassStudents.tsx`](../../apps/web/src/pages/ClassStudents.tsx) 按班级隔离查询和表单。
- [`AttendancePage.tsx`](../../apps/web/src/pages/AttendancePage.tsx) 使用它读取可点名班级及历史数组；单对象详情不使用本 Hook。
- [`RandomRollCallPage.tsx`](../../apps/web/src/pages/RandomRollCallPage.tsx) 使用它读取随机点名班级和精简名册；按班级 key 重建请求，抽签与动画期间禁用名册刷新。抽签历史由独立本地状态持有，不属于 Hook 缓存。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 检查提交查询与迟到结果，[`classes.spec.ts`](../../tests/browser/classes.spec.ts) 检查切班读取与失败重试；点名消费者另见 [`attendance.spec.ts`](../../tests/browser/attendance.spec.ts)。以下覆盖查询提交路径。

按受影响的消费者执行以下命令；浏览器用例验证实际消费流程，不是各组件的独立单元测试。

```bash
pnpm --filter @halfacre/web typecheck
pnpm --filter @halfacre/web build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/workspace.spec.ts
```

浏览器验收需要已启动的应用、对应数据库和有效管理员凭据；连续登录可能受限流影响。具体准备、分批执行及跳过项报告见[测试指南](../development/testing.md)。文中概念示例未经独立执行。

## 维护清单

1. 验证首次成功/失败、失败后重试、重复提交相同查询以及旧响应晚于新响应。
2. 资源改变时显式 search 或 key 重挂载，保留 abort/generation/active/path 四项有效性条件。
3. 确认草稿变化、清空输入与实际提交仍分离；reset 与保存后的查询策略由业务决定。
4. 保留失败时的旧 items 与 hasLoaded 语义；需要改变返回形状时同步所有消费者。
