# 表格、工具栏与分页

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

列表页使用 `DataTable` + `ListToolbar` + `TablePagination` 组合。它们提供表面、间距、反馈位置、筛选区、操作区和分页控件；接口查询、草稿、行数据、页码、业务操作与权限都由调用页面持有。

源码：[`framework/DataTable.tsx`](../../apps/web/src/framework/DataTable.tsx)。布局：[`framework.css`](../../apps/web/src/framework/framework.css)；表格、状态和行操作样式：[`styles.css`](../../apps/web/src/styles.css)。以下参数说明包含当前可选搜索与公共分页实现。

## 公开接口

### `DataTable` API

| 参数         | 类型 / 默认值           | 使用方式                                                           |
| ------------ | ----------------------- | ------------------------------------------------------------------ |
| `label`      | 必填 `string`           | 同时作为外层 section 和表格内容的可访问名称，应反映业务对象        |
| `toolbar`    | 必填 `ReactNode`        | 一般传 `ListToolbar`，确实无需工具栏时可传 `null`                  |
| `children`   | 必填 `ReactNode`        | 传 HeroUI `Table.Header` 与 `Table.Body`，不再嵌套另一套完整 Table |
| `loading`    | `boolean`，默认 `false` | 显示局部加载提示并设置表格 `aria-busy`；不移除已存在的行           |
| `error`      | `string \| null`，可选  | 有值时在表格上方显示 `ErrorNotice`                                 |
| `onRetry`    | `() => void`，可选      | 传入 `ErrorNotice.retry`，由调用者负责请求与错误捕获               |
| `pagination` | `ReactNode`，可选       | 值为真时包入统一 `Table.Footer`                                    |
| `footnote`   | `ReactNode`，可选       | 表格后的辅助说明区，可含小图标和文本                               |

组件内部固定使用 HeroUI `Table variant="secondary"` 和公共滚动容器。它不持有选中行、排序、查询结果或批量操作状态，也不提供服务端分页协议。

### `ListToolbar` API

| 参数          | 类型 / 默认值                                                                                    | 使用方式                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `search`      | 可选 `{ value: string; onChange: (value: string) => void; label: string; placeholder?: string }` | 受控草稿；省略后不渲染输入框。输入最多 200 字，placeholder 默认使用 label |
| `filters`     | 可选 `ReactNode`                                                                                 | 额外筛选控件；选择立即查询还是等待提交，由页面回调决定                    |
| `actions`     | 可选 `{ selection?, bulkDelete?, extra?, import?, create? }`，每项为 `ReactNode`                 | 固定按此顺序渲染，再展示 summary                                          |
| `summary`     | 可选 `ReactNode`                                                                                 | 操作区后的统计，外层具有 `aria-live="polite"`                             |
| `onSearch`    | 可选 `() => void`                                                                                | 点击查询或普通 Enter 提交时调用；省略后不显示查询按钮                     |
| `searchLabel` | `string`，默认“查询列表”                                                                         | 查询按钮可访问名称；没有搜索输入时也用于查询表单命名                      |
| `onReset`     | 可选 `() => void`                                                                                | 显示“重置搜索条件”按钮；页面同时重置草稿、筛选、页码并发起所需请求        |
| `loading`     | `boolean`，默认 `false`                                                                          | 查询按钮显示 Spinner 和 `aria-busy`；不自动禁用按钮                       |
| `className`   | `string`，默认空串                                                                               | 额外布局类，公共表格视觉规则继续由框架维护                                |

搜索框右侧“清空”只调用 `search.onChange('')`，不会查询。普通 Enter 使用表单提交；中文输入法组合状态或 keyCode 229 的 Enter 会被阻止。工具栏不 debounce，也不因草稿变化自动请求。

无搜索框的列表仍使用同一组合：点名历史传 `filters`、`actions.extra` 与 `summary`；点名明细只传 `summary`。不要为了使用工具栏增加无业务意义的搜索框。当前实现只有 `search`、`filters` 或 `onSearch` 存在时才创建左侧 form，因此 `onReset` 应与其中至少一项一起使用。

### `TablePagination` API

| 参数           | 类型                          | 责任                                   |
| -------------- | ----------------------------- | -------------------------------------- |
| `total`        | 必填 `number`                 | 当前查询完整结果数，调用方提供非负整数 |
| `page`         | 必填 `number`                 | 当前页，按 1 开始                      |
| `pageSize`     | 必填 `number`                 | 每页条数，调用方提供正整数             |
| `onPageChange` | 必填 `(page: number) => void` | 将新页码交回页面，不自动切片或请求     |

组件按 `ceil(total / pageSize)` 算总页数，将显示页码夹在有效范围，首尾禁用相应按钮；总页数不超过 1 时返回 `null`。输入没有运行时校验，页面应提供有效数值，并用同样的有效页码切片。

`DataTable` 只判断 `pagination` prop 是否为真，并不知道其中的子组件最终是否返回 `null`。因此调用时仍用 `totalPages > 1 && <TablePagination ... />`，避免单页出现空白 footer。

## 使用示例

以下为概念示例，未经独立执行。假定保存于 `apps/web/src/pages/`；实际查询和表格组合见 [`ClassStudents.tsx`](../../apps/web/src/pages/ClassStudents.tsx)，公共分页调用见 [`AttendancePage.tsx`](../../apps/web/src/pages/AttendancePage.tsx)。父组件切换班级时应使用 `<StudentListExample key={classId} classId={classId} onSelect={...} />`。

```tsx
import { useState } from 'react';
import { Button, Table } from '@heroui/react';
import type { Student } from '@halfacre/contracts';
import { EmptyState } from '../components';
import { DataTable, ListToolbar, TablePagination } from '../framework/DataTable';
import { useRemoteList } from '../hooks/useRemoteList';

export function StudentListExample({
  classId,
  onSelect,
}: {
  classId: string;
  onSelect: (student: Student) => void;
}) {
  const path = `/classes/${encodeURIComponent(classId)}/students`;
  const students = useRemoteList<Student>(path);
  const [draft, setDraft] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(students.items.length / pageSize));
  const currentPage = Math.min(page, totalPages);

  function search() {
    const query = new URLSearchParams();
    if (draft.trim()) query.set('search', draft.trim());
    setPage(1);
    void students.search(query.size ? `${path}?${query}` : path);
  }

  function reset() {
    setDraft('');
    setPage(1);
    void students.search(path);
  }

  return (
    <DataTable
      label="学生示例列表"
      loading={students.loading}
      error={students.error}
      onRetry={() => void students.reload()}
      toolbar={
        <ListToolbar
          search={{ value: draft, onChange: setDraft, label: '搜索学生' }}
          onSearch={search}
          searchLabel="查询学生"
          onReset={reset}
          loading={students.loading}
          summary={<span>共 {students.items.length} 名学生</span>}
        />
      }
      pagination={
        totalPages > 1 && (
          <TablePagination
            total={students.items.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        )
      }
    >
      <Table.Header>
        <Table.Column>学号</Table.Column>
        <Table.Column isRowHeader>姓名</Table.Column>
        <Table.Column>操作</Table.Column>
      </Table.Header>
      <Table.Body
        items={students.items.slice((currentPage - 1) * pageSize, currentPage * pageSize)}
        renderEmptyState={() => <EmptyState description="当前没有可显示的学生" />}
      >
        {(student) => (
          <Table.Row id={student.id}>
            <Table.Cell>{student.studentNumber || '—'}</Table.Cell>
            <Table.Cell>{student.name}</Table.Cell>
            <Table.Cell>
              <div className="row-actions">
                <Button size="sm" variant="ghost" onPress={() => onSelect(student)}>
                  查看
                </Button>
              </div>
            </Table.Cell>
          </Table.Row>
        )}
      </Table.Body>
    </DataTable>
  );
}
```

## 状态与副作用

用 `DataTable` 包裹并不自动统一所有视觉：调用者提供的 toolbar、分页和 cell 内容也必须沿用公共组合。行操作包在 `.row-actions` 中，状态沿用 `.status-label` 与圆点，非正常/待处理状态可使用 `.is-disabled`；通用标签使用 HeroUI `Chip`。筛选控件使用 HeroUI `Select` / `ListBox`，参考 Accounts 或 Attendance 的实际组合。

当前公共表格最小宽度为 910px，由内部滚动容器处理窄屏。页面 CSS 应只管理业务布局，不独立覆盖 `.table-scroll` 的宽度、表头、单元格、分页或重做一套工具栏。需要调整共享密度时，在公共样式中统一修改并检查所有消费者。

请求失败、取消与迟到响应交给 [useRemoteList](remote-list.md)；写入锁、表单草稿和行操作失败由业务组件管理。表格不会因 `loading` 或 `error` 自动禁用所有按钮。

## 真实消费者

- `DataTable`：[`AccountsPage`](../../apps/web/src/pages/AccountsPage.tsx)、[`RolesPage`](../../apps/web/src/pages/RolesPage.tsx)、[`ClassStudents`](../../apps/web/src/pages/ClassStudents.tsx)、[`AttendancePage`](../../apps/web/src/pages/AttendancePage.tsx) 的历史表、[`AttendanceSession`](../../apps/web/src/pages/AttendanceSession.tsx) 的明细表。
- `ListToolbar`：以上列表，以及 [`ClassesPage`](../../apps/web/src/pages/ClassesPage.tsx) 的班级选择器、[`AuthorizationPage`](../../apps/web/src/pages/AuthorizationPage.tsx) 的角色选择器。
- `TablePagination`：当前两个点名表。其他既有列表仍在调用处组合相同的总数、页码与方向按钮；新增列表使用公共分页组件。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 覆盖查询提交、清空、重置和输入法；[`classes.spec.ts`](../../tests/browser/classes.spec.ts) 与 [`attendance.spec.ts`](../../tests/browser/attendance.spec.ts) 覆盖另外三个表格消费者。以下为点名表检查命令；公共交互修改还应选择其他受影响文件。

按受影响的消费者执行以下命令；浏览器用例验证实际消费流程，不是各组件的独立单元测试。

```bash
pnpm --filter @halfacre/web typecheck
pnpm --filter @halfacre/web build
PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/attendance.spec.ts
```

浏览器验收需要已启动的应用、对应数据库和有效管理员凭据；连续登录可能受限流影响。具体准备、分批执行及跳过项报告见[测试指南](../development/testing.md)。文中概念示例未经独立执行。

## 维护清单

1. 新增表格同时使用 `DataTable`、`ListToolbar` 与适用的 `TablePagination`；行操作包在 `.row-actions`。
2. `pagination` 仍以 `totalPages > 1` 条件传入，确保单页没有空 footer；多页切片与显示页码一致。
3. 工具栏筛选使用 HeroUI，统一状态和单元格样式，公共 CSS 变更检查全部消费者。
4. 比较账户、角色、学生、点名历史/明细在桌面与移动端的空表、长文字、错误和分页布局。
5. 参数或状态行为变化同步本页、[组件目录](README.md)和实际调用处，不以仅使用 DataTable 外壳作为样式一致的证据。
