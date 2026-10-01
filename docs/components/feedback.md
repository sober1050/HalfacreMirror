# 加载、错误与空状态

[返回文档导航](../README.md) · [组件目录](README.md)

三个反馈组件统一常见信息的样式和可访问语义，均由调用者传入当前状态。它们不请求接口、不重试网络、不记录错误，也不决定状态切换。

源码：[`components.tsx`](../../apps/web/src/components.tsx)。品牌相关组件另见[品牌与图标](branding.md)。

## API 与消费者

| 组件          | 参数                                             | 生成的语义                                                 | 实际消费者                                                 |
| ------------- | ------------------------------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------- |
| `ErrorNotice` | 必填 `message: string`；可选 `retry: () => void` | `role="alert"`；固定标题“暂时未能完成”；有回调才显示“重试” | `DataTable`、`AppShell`、`LoginPage`、各管理/班级/点名表单 |
| `LoadingPage` | 无                                               | `role="status"`、名称“正在加载”，全页 Spinner 与提示       | `Application` 的首次会话加载                               |
| `EmptyState`  | 必填 `description: string`                       | 图标与说明文字；没有按钮、请求状态或独立 live region       | 列表 `Table.Body.renderEmptyState`、班级/授权选择器等      |

使用 `LoadingPage` 表示整个应用尚未准备好；列表局部加载使用 `DataTable.loading`，避免替换掉可继续操作的全页内容。使用 `EmptyState` 描述真正的空结果，并在文案中区分“尚未创建”和“当前查询没有匹配”。错误提示不能被空结果说明掩盖。

## 调用示例

以下为概念示例，未经独立执行，假定文件位于 `apps/web/src/pages/`。与当前调用组合相同的实际代码见 [`ClassesPage.tsx`](../../apps/web/src/pages/ClassesPage.tsx) 和 [`DataTable.tsx`](../../apps/web/src/framework/DataTable.tsx)。

```tsx
import { ErrorNotice, EmptyState } from '../components';
import { useRemoteList } from '../hooks/useRemoteList';
import type { Classroom } from '@halfacre/contracts';

export function ClassStatusExample() {
  const classes = useRemoteList<Classroom>('/classes');
  if (classes.error) {
    return <ErrorNotice message={classes.error} retry={() => void classes.reload()} />;
  }
  if (classes.loading) return <p role="status">正在读取班级…</p>;
  if (!classes.items.length) return <EmptyState description="暂无班级，请先创建班级。" />;
  return <p>已读取 {classes.items.length} 个班级</p>;
}
```

## 错误与边界行为

- `retry` 是普通事件回调，没有 await、异常捕获或按钮 pending 状态；调用者应像 `useRemoteList.reload()` 一样在自身边界内处理失败。需要防重复提交时由业务持有同步锁与禁用状态。
- `ErrorNotice.message` 作为 React 文本呈现。将未知异常转换为可显示字符串可用 [`errorMessage`](session-http.md)，不要把 `Error` 对象直接放进 JSX。
- 组件不会自动隐藏提示、清除错误或定时重试。`EmptyState` 也不判断某次读取是否真正成功。
- 全局初次加载外的状态应保留已有业务容器、导航和有用数据；`useRemoteList` 读取失败时会保留此前成功的数组，具体展示由页面决定。

## 修改检查

运行 Web 类型检查。错误组件变更检查无重试/有重试两种布局以及窄屏长错误文案；语义变更检查 `alert` 和 `status` 定位器。对应失败与重试测试见 [`classes.spec.ts`](../../tests/browser/classes.spec.ts)、[`attendance.spec.ts`](../../tests/browser/attendance.spec.ts)；全页连接和会话行为还需按 [会话与 HTTP](session-http.md) 的边界核对。
