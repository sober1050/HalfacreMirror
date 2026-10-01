# 应用弹窗

[返回文档导航](../README.md) · [组件目录](README.md)

`AppModal` 统一 HeroUI 弹窗的标题、说明、内容、关闭入口与忙碌时的关闭限制。父组件持有开关、业务草稿、保存锁、请求及错误；复杂的导入流程和点名更正继续留在业务组件。

源码：[`components.tsx`](../../apps/web/src/components.tsx)。实际消费者：[`AppShell`](../../apps/web/src/framework/AppShell.tsx) 的改密，Accounts/Roles/Authorization 的管理表单与确认框，[`ClassesPage`](../../apps/web/src/pages/ClassesPage.tsx)、[`ClassStudents`](../../apps/web/src/pages/ClassStudents.tsx)、[`StudentImportModal`](../../apps/web/src/pages/StudentImportModal.tsx)、[`AttendanceSession`](../../apps/web/src/pages/AttendanceSession.tsx)。

## Props

| 参数          | 类型 / 默认值           | 用途                                       |
| ------------- | ----------------------- | ------------------------------------------ |
| `open`        | 必填 `boolean`          | 受控显示状态                               |
| `onClose`     | 必填 `() => void`       | 用户请求关闭时通知父级；父级应改变 open    |
| `title`       | 必填 `string`           | 可见标题，同时作为 dialog 的可访问名称     |
| `description` | 可选 `string`           | 内容区顶部说明                             |
| `busy`        | `boolean`，默认 `false` | 禁止组件提供的关闭操作，通常对应业务提交中 |
| `children`    | 必填 `ReactNode`        | 表单、错误、取消与提交按钮等业务内容       |

固定布局为 HeroUI `Modal.Container size="md" placement="center" scroll="inside"`，统一使用 `.app-modal`。需要不同大小、复杂分栏或其他定位时，先判断是否应扩展公共能力，避免在业务 CSS 中随意改公共弹窗尺寸。

## 调用示例

以下为概念示例，未经独立执行，假定文件位于 `apps/web/src/pages/`。`save` 由上层注入持久化操作；实际请求型调用见 [`ClassStudents.tsx`](../../apps/web/src/pages/ClassStudents.tsx) 和 [`AttendanceSession.tsx`](../../apps/web/src/pages/AttendanceSession.tsx)。

```tsx
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Label, TextArea, TextField } from '@heroui/react';
import { AppModal, ErrorNotice } from '../components';
import { errorMessage } from '../api';

export function NoteDialogExample({
  onClose,
  save,
}: {
  onClose: () => void;
  save: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError(null);
    try {
      await save(note.trim());
      if (active.current) onClose();
    } catch (cause) {
      if (active.current) setError(errorMessage(cause));
    } finally {
      locked.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <AppModal open title="填写备注" busy={pending} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        {error && <ErrorNotice message={error} />}
        <TextField value={note} onChange={setNote} isDisabled={pending} maxLength={500}>
          <Label>备注</Label>
          <TextArea rows={4} />
        </TextField>
        <div className="form-actions">
          <Button variant="secondary" isDisabled={pending} onPress={onClose}>
            取消
          </Button>
          <Button type="submit" isPending={pending}>
            保存
          </Button>
        </div>
      </form>
    </AppModal>
  );
}
```

本例采用“打开时挂载，关闭时卸载”的调用方式，父组件例如 `{open && <NoteDialogExample ... />}`。需要保留弹窗组件实例时，由父组件或业务组件在开始编辑时初始化草稿和清除旧错误。

## 状态、错误与取消

- `busy=false` 时提供关闭图标，允许 backdrop/键盘关闭；收到 `onOpenChange(false)` 时调用 `onClose`。
- `busy=true` 时隐藏关闭图标，设置 `isDismissable=false` 与 `isKeyboardDismissDisabled=true`，同时忽略 backdrop 的关闭回调。
- `busy` 不会自动禁用 children 中的输入、取消按钮和提交按钮，也不是同步防重锁。调用者应分别传 `isDisabled` / `isPending`，高频输入或快捷键使用 ref 锁防止同一渲染间隙的重复写入。
- `AppModal` 不捕获 submit 的异常，也不清草稿或错误。失败时由业务组件显示 `ErrorNotice` 并保留可修正内容。
- 关闭或卸载不自动取消请求。可取消的读取使用 AbortController；已发出的写入即使页面离开也可能提交，调用者应隔离迟到响应，并按业务提供恢复或幂等策略。
- 组件依赖 HeroUI 的 overlay 生命周期管理焦点。业务页面有全局快捷键时，仍需显式避开 dialog、输入框和组合输入状态，参考点名模块。

## 修改检查

运行 Web 类型检查，验证打开、取消、Esc、点击 backdrop、提交中禁用、失败保留内容、成功关闭和重新打开的草稿。移动端检查长表单内部滚动。具体业务的调用覆盖见 [`classes.spec.ts`](../../tests/browser/classes.spec.ts)、[`attendance.spec.ts`](../../tests/browser/attendance.spec.ts) 与 [`workspace.spec.ts`](../../tests/browser/workspace.spec.ts)；组件本身没有提供通用网络取消测试。
