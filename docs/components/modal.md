# 应用弹窗

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

`AppModal` 通过 Ant Design `Modal` 统一弹窗标题、说明、内容、关闭入口与忙碌时的关闭限制。父组件持有开关、业务草稿、保存锁、请求及错误；复杂的导入流程和点名更正继续留在业务组件。

源码：[`components.tsx`](../../apps/web/src/components.tsx)。实际消费者：[`AppShell`](../../apps/web/src/framework/AppShell.tsx) 的改密，Accounts/Roles/Authorization 的管理表单与确认框，[`ClassesPage`](../../apps/web/src/pages/ClassesPage.tsx)、[`ClassStudents`](../../apps/web/src/pages/ClassStudents.tsx)、[`StudentImportModal`](../../apps/web/src/pages/StudentImportModal.tsx)、[`AttendanceSession`](../../apps/web/src/pages/AttendanceSession.tsx)。

## 公开接口

| 参数              | 类型 / 默认值                              | 用途                                               |
| ----------------- | ------------------------------------------ | -------------------------------------------------- |
| `open`            | 必填 `boolean`                             | 受控显示状态                                       |
| `onClose`         | 必填 `() => void`                          | 用户请求关闭时通知父级；父级应改变 open            |
| `title`           | 必填 `string`                              | 可见标题，同时作为 dialog 的可访问名称             |
| `description`     | 可选 `string`                              | 内容区顶部说明                                     |
| `busy`            | `boolean`，默认 `false`                    | 禁止组件提供的关闭操作，通常对应业务提交中         |
| `portalContainer` | 可选 `Element`，默认挂载到 `document.body` | 指定弹层挂载容器；原生全屏内的确认框应传入全屏元素 |
| `children`        | 必填 `ReactNode`                           | 表单、错误、取消与提交按钮等业务内容               |

组件使用居中、宽度 560px 的 Ant Design `Modal`，设置 `footer={null}` 与 `destroyOnHidden`，关闭后销毁弹窗内容；表单操作按钮由 children 提供，统一使用 `.app-modal`、公共浅色表面、低对比边线与柔和浮层阴影，保持表单和错误内容清晰。需要不同大小、复杂分栏或其他定位时，先判断是否应扩展公共能力，避免在业务 CSS 中随意改公共弹窗尺寸。

## 使用示例

以下为概念示例，未经独立执行，假定文件位于 `apps/web/src/pages/`。`save` 由上层注入持久化操作；实际请求型调用见 [`ClassStudents.tsx`](../../apps/web/src/pages/ClassStudents.tsx) 和 [`AttendanceSession.tsx`](../../apps/web/src/pages/AttendanceSession.tsx)。

```tsx
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Input } from 'antd';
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
        <label htmlFor="note-example">备注</label>
        <Input.TextArea
          id="note-example"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          disabled={pending}
          maxLength={500}
          rows={4}
        />
        <div className="form-actions">
          <Button disabled={pending} onClick={onClose}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" loading={pending}>
            保存
          </Button>
        </div>
      </form>
    </AppModal>
  );
}
```

本例采用“打开时挂载，关闭时卸载”的调用方式，父组件例如 `{open && <NoteDialogExample ... />}`。需要保留弹窗组件实例时，由父组件或业务组件在开始编辑时初始化草稿和清除旧错误。

全屏内的实际接入见 [`RandomRollCallPage.tsx`](../../apps/web/src/pages/RandomRollCallPage.tsx)：页面持有舞台元素 ref，原生全屏或窗口全屏开启时将该元素传给 `portalContainer`，普通页面传 `undefined`。这样重开确认框留在全屏容器内，继续使用公共弹窗的关闭与忙碌规则。

## 状态与副作用

- `busy=false` 时提供关闭图标，允许点击遮罩或按 Esc 关闭；`onCancel` 通知父组件 `onClose`。
- `busy=true` 时禁止关闭图标、遮罩和 Esc 关闭，并在关闭回调中再次检查 busy。
- `busy` 不会自动禁用 children 中的输入、取消按钮和提交按钮，也不是同步防重锁。调用者应分别传 `disabled` / `loading`，高频输入或快捷键使用 ref 锁防止同一渲染间隙的重复写入。
- `AppModal` 不捕获 submit 的异常，也不主动重置父组件的草稿或错误。失败时由业务组件显示 `ErrorNotice` 并保留可修正内容；关闭动画完成后销毁 children 子树，其内部状态随卸载释放。
- 关闭或卸载不自动取消请求。可取消的读取使用 AbortController；已发出的写入即使页面离开也可能提交，调用者应隔离迟到响应，并按业务提供恢复或幂等策略。
- 组件依赖 Ant Design `Modal` 的生命周期管理焦点。业务页面有全局快捷键时，仍需显式避开 dialog、输入框和组合输入状态，参考点名模块。
- `portalContainer` 通过 Ant Design `Modal.getContainer` 指定挂载位置；组件不创建或持有该元素，也不负责进入、退出全屏。父组件应保证弹窗打开期间容器仍已挂载，并在自身的全屏快捷键处理里让弹窗优先处理焦点与 Esc；不传时使用默认容器。

## 真实消费者

- [`AppShell.tsx`](../../apps/web/src/framework/AppShell.tsx) 的 `ChangePassword` 用 busy 保护改密提交。
- [`ClassesPage.tsx`](../../apps/web/src/pages/ClassesPage.tsx) / [`ClassStudents.tsx`](../../apps/web/src/pages/ClassStudents.tsx) 管理班级和学生的编辑/删除弹窗。
- [`StudentImportModal.tsx`](../../apps/web/src/pages/StudentImportModal.tsx) 组合导入流程；[`AttendanceSession.tsx`](../../apps/web/src/pages/AttendanceSession.tsx) 组合出勤更正。
- [`AccountsPage.tsx`](../../apps/web/src/pages/AccountsPage.tsx)、[`RolesPage.tsx`](../../apps/web/src/pages/RolesPage.tsx)、[`AuthorizationPage.tsx`](../../apps/web/src/pages/AuthorizationPage.tsx) 管理各自的草稿与确认。
- [`RandomRollCallPage.tsx`](../../apps/web/src/pages/RandomRollCallPage.tsx) 管理本班点名重开确认、保存锁和本地状态；全屏时提供 `portalContainer`，使确认框在全屏容器内展示。

## 验证方式

[`classes.spec.ts`](../../tests/browser/classes.spec.ts)、[`attendance.spec.ts`](../../tests/browser/attendance.spec.ts) 与 [`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 通过真实业务弹窗验收；组件没有独立的通用网络取消测试。以下选择班级表单流程。

[`ui.spec.ts`](../../tests/browser/ui.spec.ts) 以模拟会话检查桌面与手机改密弹窗的可见性、Tab 焦点、Esc 关闭和宽度，并检查班级创建弹窗取消；只需 Web，不执行真实改密或创建请求。运行方式见[测试指南](../development/testing.md)。

按受影响的消费者执行以下命令；浏览器用例验证实际消费流程，不是各组件的独立单元测试。

```bash
pnpm --filter @halfacre/web typecheck
pnpm --filter @halfacre/web build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/classes.spec.ts
```

浏览器验收需要已启动的应用、对应数据库和有效管理员凭据；连续登录可能受限流影响。具体准备、分批执行及跳过项报告见[测试指南](../development/testing.md)。文中概念示例未经独立执行。

[`random-roll-call-errors.spec.ts`](../../tests/browser/random-roll-call-errors.spec.ts) 通过随机点名消费者检查 `portalContainer`：桌面和手机原生全屏中的重开确认可见、取消/确认后保留全屏，窗口全屏中 Esc 先取消弹窗且焦点返回重开按钮。运行 `PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/random-roll-call-errors.spec.ts`；这些用例模拟会话与名册 API，只需已启动 Web，不需要数据库或真实凭据。此处描述测试入口与覆盖，不表示本次运行结果。

## 维护清单

1. 检查打开、取消、Esc、backdrop、失败保留内容、成功关闭及再次打开的草稿。
2. busy 与输入/取消/提交按钮状态一起更新；高频提交继续使用同步锁。
3. 修改关闭或卸载行为时核对读取取消、写入结果未知及旧回包隔离。
4. 窄屏长表单保留内部滚动；全局快捷键仍避开 dialog 与输入区域。
5. 修改 portal 行为时核对随机点名普通页面、原生全屏与窗口全屏的确认框可见性、取消/保存和 Esc；Ant Design 升级时检查 `getContainer` 和焦点恢复行为。
