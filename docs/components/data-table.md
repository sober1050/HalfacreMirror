# 表格、工具栏与分页

[返回文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

列表页使用 `DataTable` + `ListToolbar` + `TablePagination` 组合。它们提供表面、间距、反馈位置、筛选区、操作区和分页控件；接口查询、草稿、行数据、页码、业务操作与权限都由调用页面持有。

源码：[`framework/DataTable.tsx`](../../apps/web/src/framework/DataTable.tsx)。布局：[`framework.css`](../../apps/web/src/framework/framework.css)；表格、状态和行操作样式：[`styles.css`](../../apps/web/src/styles.css)。以下参数说明包含当前可选搜索与公共分页实现。

## 公开接口

### `DataTable` API

| 参数               | 类型 / 默认值                          | 使用方式                                         |
| ------------------ | -------------------------------------- | ------------------------------------------------ |
| `label`            | 必填 `string`                          | 业务对象的可访问名称                             |
| `toolbar`          | 必填 `ReactNode`                       | 一般传 `ListToolbar`；不需要时可传 `null`        |
| `columns`          | 必填 `TableProps<T>['columns']`        | Ant Design 列定义；业务提供表头、字段及 `render` |
| `dataSource`       | 必填 `T[]`                             | 当前要展示的行；需要分页时由页面先切片           |
| `rowKey`           | `TableProps<T>['rowKey']`，默认 `'id'` | 稳定行标识，字段名或取值函数                     |
| `rowSelection`     | 可选 `TableProps<T>['rowSelection']`   | 选择配置；选中值与业务行为由页面持有             |
| `emptyDescription` | `ReactNode`，默认“暂无数据”            | 字符串由 `EmptyState` 呈现，其他节点直接展示     |
| `loading`          | `boolean`，默认 `false`                | 显示局部加载状态；保留已有行                     |
| `error`            | 可选 `string \| null`                  | 在表格上方显示 `ErrorNotice`                     |
| `onRetry`          | 可选 `() => void`                      | 交给 `ErrorNotice.retry`，调用者处理重新请求     |
| `pagination`       | 可选 `ReactNode`                       | 值为真时显示公共分页区                           |
| `footnote`         | 可选 `ReactNode`                       | 表格后的辅助说明                                 |

`DataTable<T>` 直接组合 Ant Design `Table`，不再接受表头和行的 `children`。内置分页关闭，列表查询、页码与切片由页面维护。表格使用原生 table 语义；浏览器测试使用 `getByRole('table', { name: label })` 定位，不使用 grid。它不提供服务端分页协议，也不自行持有选中行或批量操作状态。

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
| `loading`     | `boolean`，默认 `false`                                                                          | 查询按钮显示加载状态；请求生命周期由页面控制                              |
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

以下是说明性示例，未独立执行。假定文件位于 `apps/web/src/pages/`，并在应用 Provider 内；父组件提供已查询的学生列表。真实远程查询、草稿与写操作见 [`ClassStudents.tsx`](../../apps/web/src/pages/ClassStudents.tsx)，筛选和历史表见 [`AttendancePage.tsx`](../../apps/web/src/pages/AttendancePage.tsx)。

```tsx
import { useState } from 'react';
import { Button } from 'antd';
import type { Student } from '@halfacre/contracts';
import { DataTable, ListToolbar, TablePagination } from '../framework/DataTable';

export function StudentTableExample({
  students,
  onSelect,
}: {
  students: Student[];
  onSelect: (student: Student) => void;
}) {
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
  const currentPage = Math.min(page, totalPages);

  return (
    <DataTable<Student>
      label="学生示例列表"
      toolbar={<ListToolbar summary={<span>共 {students.length} 名学生</span>} />}
      dataSource={students.slice((currentPage - 1) * pageSize, currentPage * pageSize)}
      emptyDescription="当前没有可显示的学生"
      columns={[
        { title: '学号', dataIndex: 'studentNumber', render: (value: string) => value || '—' },
        { title: '姓名', dataIndex: 'name' },
        {
          title: '操作',
          key: 'actions',
          render: (_, student) => (
            <div className="row-actions">
              <Button size="small" type="text" onClick={() => onSelect(student)}>
                查看
              </Button>
            </div>
          ),
        },
      ]}
      pagination={
        totalPages > 1 && (
          <TablePagination
            total={students.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        )
      }
    />
  );
}
```

## 状态与副作用

用 `DataTable` 包裹并不自动统一所有视觉：调用者提供的 toolbar、分页和 cell 内容也必须沿用公共组合。行操作包在 `.row-actions` 中，状态沿用 `.status-label` 与圆点，非正常/待处理状态可使用 `.is-disabled`；通用标签使用 Ant Design `Tag`。筛选控件使用 Ant Design `Select` 的 `options` / `onChange`，参考 Accounts 或 Attendance 的实际组合。

公共表格由内部横向滚动处理窄屏，使用清晰浅色内容表面与近黑文字；表头、边框、悬停和选中状态沿用公共主题，状态反馈保留语义颜色。页面 CSS 应只管理业务布局，不独立覆盖表头、单元格、分页或重做一套工具栏。需要调整共享密度时，在公共样式中统一修改并检查所有消费者。

请求失败、取消与迟到响应交给 [useRemoteList](remote-list.md)；写入锁、表单草稿和行操作失败由业务组件管理。表格不会因 `loading` 或 `error` 自动禁用所有按钮。

## 真实消费者

- `DataTable`：[`AccountsPage`](../../apps/web/src/pages/AccountsPage.tsx)、[`RolesPage`](../../apps/web/src/pages/RolesPage.tsx)、[`ClassStudents`](../../apps/web/src/pages/ClassStudents.tsx)、[`AttendancePage`](../../apps/web/src/pages/AttendancePage.tsx) 的历史表、[`AttendanceSession`](../../apps/web/src/pages/AttendanceSession.tsx) 的明细表、[`RandomRollCallPage`](../../apps/web/src/pages/RandomRollCallPage.tsx) 的本地抽取记录表。
- `ListToolbar`：以上列表，以及 [`ClassesPage`](../../apps/web/src/pages/ClassesPage.tsx) 的班级选择器、[`AuthorizationPage`](../../apps/web/src/pages/AuthorizationPage.tsx) 的角色选择器。
- `TablePagination`：由表格页面提供总数、有效页码和切片结果；调用位置与 `DataTable` 同文件。

## 验证方式

[`workspace.spec.ts`](../../tests/browser/workspace.spec.ts) 覆盖查询提交、清空、重置和输入法；[`classes.spec.ts`](../../tests/browser/classes.spec.ts) 与 [`attendance.spec.ts`](../../tests/browser/attendance.spec.ts) 覆盖另外三个表格消费者。以下为点名表检查命令；公共交互修改还应选择其他受影响文件。

[`ui.spec.ts`](../../tests/browser/ui.spec.ts) 使用模拟列表数据检查桌面与手机业务容器没有横向溢出，并保存账户、角色、学生和点名历史表的截图。该套件只需 Web，不验证真实接口查询或写入；运行方式见[测试指南](../development/testing.md)。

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
3. 工具栏筛选使用 Ant Design，统一状态和单元格样式，公共 CSS 变更检查全部消费者。
4. 比较账户、角色、学生、点名历史/明细在桌面与移动端的空表、长文字、错误和分页布局。
5. 参数或状态行为变化同步本页、[组件目录](README.md)和实际调用处，不以仅使用 DataTable 外壳作为样式一致的证据。
