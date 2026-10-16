# 表格、列设置与分页

[文档导航](../README.md) · [前端公共能力](README.md)

## 职责与边界

`DataTable<T>` 统一筛选与排序的呈现、行选择、加载、错误、空结果、列设置和分页。组件本身没有外边框、卡片背景、阴影或固定宽高，也不强制表格最小宽度；外层容器、边框和页面尺寸由使用者决定。现有页面在组件外使用 `.surface.management-surface` 保持业务面板外观。表内行分隔线及按需出现的横向滚动仍保留。内容可放入容器时不出现额外的短横向滚动条；真实长内容、窄屏或手动扩宽时正常横向滚动，末列宽度手柄不额外撑大滚动区域。

页面拥有接口请求、搜索草稿、写入锁、业务操作及权限；表格拥有列偏好、独立排序浮层的非受控条件和页码。树形资源目录通过 expandable 提供展开状态，数据保持完整父子层级。页面可以控制排序、选择及页码。公共组件不发请求，不缓存业务数据，也不根据列显隐进行鉴权。服务器业务列表的过滤、全量排序与分页均由查询接口执行，前端只展示当页；随机点名历史保留本地完整数据，先筛选排序再分页。筛选控件由页面通过插槽提供。表头不提供点击排序、筛选按钮或下拉。

源码：[组件及公开类型](../../apps/web/src/components/DataTable/index.tsx)、[列偏好与本地数据投影](../../apps/web/src/components/DataTable/model.ts)、[列设置浮层](../../apps/web/src/components/DataTable/ColumnSettings.tsx)、[排序浮层](../../apps/web/src/components/DataTable/SortSettings.tsx)、[表头宽度交互](../../apps/web/src/components/DataTable/ResizableHeaderCell.tsx)、[列设置与表头样式](../../apps/web/src/components/DataTable/data-table.css)、[排序浮层样式](../../apps/web/src/components/DataTable/sort-settings.css)。工具栏布局见 [layout.css](../../apps/web/src/layouts/AppLayout/layout.css)，共享间距与行操作见 [base.css](../../apps/web/src/styles/base.css)。

## 公开接口

### DataTableProps、DataTableColumn

从 `components/DataTable` 导入 `DataTable`、`DataTableProps<T>`、`DataTableColumn<T>` 和 `DataTablePagination`。支持具有稳定行标识的平面数据及通过 children 嵌套的树形数据，列仍为平面列，不提供分组表头或虚拟滚动协议。树形资源目录关闭分页和本地排序筛选，由业务保持树结构与展开状态，不把根节点分页冒充全树分页。

树形展示可通过 `expandable.childrenColumnName` 指定子节点字段。资源目录以局部表格投影省略叶节点的子字段，避免空数组被 Ant Table 显示为可展开行；原始资源契约的 children 数组保持不变。

树行展开沿用 Ant 原生按钮、可访问名称、`aria-expanded` 和 Enter/Space 键盘操作，公共 CSS 将圆形加减号改为无描边的方向箭头，点击区域为 24px。鼠标点击后保留正常焦点，不持续显示蓝色；键盘 `:focus-visible` 显示 2px 焦点轮廓，悬停使用共享玻璃状态色。此适配不增加组件或参数，也不改变调用者的展开状态管理。

| 参数                | 类型 / 默认值                                     | 行为                                                                                                                        |
| ------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `label`             | 必填 `string`                                     | 区域和 table 的可访问名称                                                                                                   |
| `columns`           | 必填 `DataTableColumn<T>[]`                       | 每列必须有唯一、稳定、非空的字符串 `key`；不能使用翻译后的标题或数组下标作为缓存标识                                        |
| `dataSource`        | 必填 `T[]`                                        | 客户端模式传完整查询结果；服务端模式传当前页，均不要再次自行切片                                                            |
| `toolbar`           | 可选 `ReactNode`                                  | 工具栏插槽，通常传 `ListToolbar`；旁边保留独立排序与列设置入口                                                              |
| `filters`           | 可选 `ReactNode`                                  | 独立筛选区插槽；可传 `ListToolbar` 或自己的筛选表单，查询语义由页面负责                                                     |
| `rowKey`            | Ant `TableProps<T>['rowKey']`，默认 `'id'`        | 稳定字段名或取值函数                                                                                                        |
| `expandable`        | Ant `TableProps<T>['expandable']`，可选           | 透传树行展开参数；展开状态由调用者持有，资源树表使用pagination=false                                                        |
| `rowSelection`      | Ant 行选择配置（`columnWidth` 限 `number`），可选 | 支持 checkbox/radio、禁选、受控选中值和选择回调；`columnWidth` 为数字像素；跨页保留已选记录时设置 `preserveSelectedRowKeys` |
| `loading`           | `boolean`，默认 `false`                           | 使用表内延迟 200ms 加载指示，保留已有数据与布局；不替调用方取消请求                                                         |
| `error` / `onRetry` | `AppError \| null` / `() => void`，可选           | 显示机器错误与可选重试，父组件负责重新读取                                                                                  |
| `emptyDescription`  | `ReactNode`，默认“暂无数据”                       | 字符串由 `EmptyState` 呈现，节点直接展示                                                                                    |
| `pagination`        | `DataTablePagination \| false`，默认 `{}`         | 默认在客户端每页 10 条；`false` 展示全部；内部调用公共 `TablePagination`                                                    |
| `onChange`          | Ant `TableProps<T>['onChange']`，可选             | 报告排序、翻页；`extra.currentDataSource` 为分页前的当前结果，服务端模式为所传当前页                                        |
| `columnManagement`  | `boolean`，默认 `true`                            | 是否展示列设置入口；不改变缓存键的含义                                                                                      |
| `cacheKey`          | 可选 `string`                                     | 列设置缓存身份；省略或空串时不读写持久缓存                                                                                  |

`DataTableColumn<T>` 保留 Ant 单列接口，包括 `dataIndex`、`title`、`render`、`sorter`、`sortOrder` 等。排序字段通过 `sorter` 声明；表头不渲染 Ant 的排序或筛选入口。兼容保留 `filteredValue` / `defaultFilteredValue` 与 `onFilter` 的程序化本地筛选，外部控件负责更新条件；它只处理已取得的完整查询结果，不替代服务端查询。`filters` 可继续为程序化筛选提供值类型映射，但不呈现列级菜单，`filterDropdown` 不作为界面插槽使用。额外提供 `settingsLabel?: string`：复杂标题在列设置中的纯文本名称，默认使用字符串标题，否则回退 key。`width?: number` 表示像素；`fixed?: 'left' | 'right' | boolean` 表示固定方向，`true` 等同左固定。默认显隐来自 `hidden`。

**列内容插槽就是 `columns[].render(value, record, index)`**，可返回业务内容或行操作；筛选使用外部 `filters` 或 `ListToolbar.filters` 插槽，不通过表头列级下拉操作，无需额外的模板协议。React 列标题可以动态翻译，缓存不保存标题、渲染函数或业务记录。

### 独立排序浮层

声明 `sorter` 的列出现在“排序”按钮打开的非模态浮层中；无可排序列时不显示该入口。每条条件选择字段及升序/降序，可删除条件，通过“添加条件”选择尚未使用的字段；字段不可重复。条件从上到下依次比较，只有前项相等才比较后一项。鼠标/触摸拖动手柄时保留原列表顺序，在目标间隙显示独立的直线插入标记；标记绝对定位，不使用行边框，不改变行、列表或面板高度。松手后仅在位置变化时应用新顺序，拖回原位不触发查询；Escape、指针取消、窗口失焦或关闭浮层取消未完成的拖动。手柄上的上/下箭头、Home/End 仍立即改变优先级。

服务器表格使用 `sorter: true`，`onChange` 交给 [usePagedList](remote-list.md#usepagedlist)，条件转换为后端白名单字段查询；清空恢复接口默认顺序，响应 items 不再在前端排序。只有完整本地数据（当前为随机点名历史）使用 `sorter(a, b)` 或 `{ compare, multiple }` 的比较函数，作用于完整结果再分页；浮层条件顺序优先于列声明的 `multiple` 数字，相等时保留输入顺序。`defaultSortOrder` 提供初值；`sortOrder` 为受控值，调用方须在回调中更新。没有选择条件时保留输入顺序。排序条件不写入列偏好缓存，换语保留当前条件并更新字段名称，改变 `cacheKey` 或重新挂载时重置非受控条件。

浮层可点击外部、关闭按钮或 Escape 关闭并恢复焦点；字段选择菜单或添加菜单打开时，首次 Escape 先关闭子菜单。表头只保留列内容和列宽手柄，点击列标题不改变排序，也不出现筛选入口。业务查询和筛选继续由页面拥有。

### DataTablePagination、TablePagination

| 模式         | 参数                                                                                   | 行为                                                                   |
| ------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 客户端，默认 | `{ mode?: 'client', page?: number, pageSize?: number, onPageChange?: (page) => void }` | 对排序后的完整结果切片；默认页码 1、每页 10 条；提供 `page` 后页码受控 |
| 服务端       | `{ mode: 'server', total, page, pageSize, onPageChange }`，其余字段必填                | 直接显示当前页，不再次本地筛选、排序或切片；回调交给页面请求下一页     |
| 禁用         | `false`                                                                                | 不分页，本地排序仍可使用                                               |

页码从 1 开始；`total` 使用非负整数，`page` 和 `pageSize` 使用正整数。数据缩减时展示页码收敛至有效范围；排序条件发生变化时回到第一页；客户端模式通知 `onPageChange(1)`，服务端模式仅通过排序 `onChange` 报告第 1 页，避免先按旧排序重复请求。分页按钮同时触发 `onPageChange` 和 `onChange`，调用方选一个入口发起分页请求，避免重复请求。服务端排序可用 `sorter: true` 与 `onChange` 转换协议；服务端筛选仍通过页面的筛选插槽发起查询，不把当前页局部处理冒充全量结果。

`TablePagination` 仍可独立导入，其参数为必填的 `total: number`、`page: number`、`pageSize: number`、`onPageChange: (page: number) => void`。另接收可选 `summary?: ReactNode` 作为业务计数。分页区始终显示总数、页码、上一页和下一页，零条或单页时仍保留，不能翻页的按钮禁用。`DataTablePagination` 可传 `summary?: (total: number) => ReactNode`，参数为当前完整结果总数（服务端模式为接口 `total`），用于“共 N 个账户”等业务计数；未提供时使用公共总数文案。计数统一位于分页区，不在表格工具栏重复展示。`pagination={false}` 才隐藏整个分页区。

### 列管理与缓存

“列设置”通过触发按钮旁的 `Popover` 浮层呈现，不阻挡页面操作。浮层具有非模态 dialog 语义；点击外部或按 Escape 关闭；键盘关闭及点击不可聚焦的外部区域时把焦点交回触发按钮，点击其他可聚焦控件时保留正常焦点。面板宽度随窄屏收敛，列较多时列表独立滚动。表内按钮、选择框、复选框、排序浮层、加载/错误/空结果、分页及列设置共享项目的半透明毛玻璃表面、边线与状态色；玻璃样式不为 DataTable 本身添加外部边框或固定尺寸。

固定表头和正文单元格使用不透明的 `--glass-fixed` 同色底，悬停与选中在该底色上叠加现有状态色，避免横向滚动内容透字。固定格不设置 `backdrop-filter`，玻璃模糊由外层面板承担；逐格模糊与 sticky、长表纵向滚动组合会导致 Chrome 出现大片白块或文字消失。验收时既检查贴边位置，也观察长表双向滚动后的实际像素，不能只检查 DOM 可见或 position 为 sticky。

- **顺序**：列设置与表格共用左固定、不固定、右固定三个分组及顺序，面板通过连续的浅色背景与组间距区分范围，不使用行上边框分隔。拖动每列的手柄在所属组内排序，支持鼠标和触摸；拖动期间各项保持原位置，只显示独立、绝对定位的直线插入标记，不改变组件高度。拖到其他组时，插入标记和实际目标都限制在本组边界，不改变固定状态。松手后仅在位置变化时提交顺序和缓存，拖回原位不保存；Escape、指针取消、窗口失焦或关闭浮层取消未完成的拖动。手柄获得焦点后仍可用上/下箭头立即移动一位、Home/End 移到本组首尾。
- **显隐**：复选框切换显示，最后一列的隐藏入口禁用，至少保留一列可见。
- **固定**：左右图标按钮分别切换左固定、右固定；再次点击当前方向取消固定，通过 `aria-pressed` 表达状态。固定、切换固定方向或取消固定时，该列移到目标分组末尾，面板与表格立即同步。固定列显示在对应边缘，各分组内部沿用保存顺序；固定列合计宽度与 64px 中间区域无法同时放入实际 `.ant-table-content` 滚动视口时暂停吸附，不把外层内边距计入可用宽度，保留横向滚动和偏好，容器变宽后自动恢复固定。
- **列宽**：拖动表头右边缘调整，列设置面板没有宽度输入。表头宽度手柄具有可访问名称和竖向 separator 语义；左右箭头每次调整 8px，按住 Shift 调整 32px，Home 或双击手柄恢复自动宽度。手动调整范围为 64–1600 整数像素；鼠标/触摸移动实时预览，松开后保存，Escape 取消当前拖动且不写缓存。拖动仅改变目标列宽；首次调整时记录全部可见列的实际整数宽度，其余可见列保持操作前宽度，表格内容总宽度随目标列变化，超出外部容器时横向滚动，不把余量重新分配到其他列。连续调整、固定和隐藏列后仍遵守该规则，缓存恢复各列宽度。自动测量可能小于 64px 或大于 1600px，缓存允许正安全整数以保留实际布局；手动调整仍限制在上述范围。单元格溢出截断但保留 DOM 中的完整业务内容，不固定组件外部尺寸。
- **恢复默认**：恢复当前列定义的顺序、显隐、固定和宽度。

缓存仅保存列偏好，通过 `localStorage` 的 `halfacre:data-table:v1:${cacheKey}` 键记录版本与列 key、顺序、显隐、固定方向、宽度，不保存业务数据。

- 使用者应在 key 中加入账户 ID 与表格用途，例如 `accounts:${user.id}`。需要按资源区分时再加入资源 ID；现有学生、点名表格按账户和表格用途共享布局偏好。
- 没有 key 时，列设置仅在本次挂载中生效。切换 key 会重建内部表格，重新读取对应缓存，并重置非受控排序和页码；外部受控状态由页面负责。
- 缓存按稳定列 key 合并：已删除的列忽略，新列追加到其默认固定分组末尾；历史缓存中混排的左固定、不固定、右固定列自动归组，各组内顺序、显隐和宽度保留；列名换语不丢失设置。损坏 JSON、不支持版本、重复 key、非法显隐/固定/宽度回退默认值；无可见列时恢复首列。
- 复选框、固定按钮和键盘调整立即生效并尝试保存，拖拽在结束时保存；存储不可用或写入失败不阻止当前操作，浮层显示简短“列设置未保存”。读取失败使用默认设置，不自动覆盖原缓存。
- “恢复默认”恢复当前列定义并删除当前表格的缓存键，不清除其他表格或其他本地数据；清除失败同样显示未保存状态。
- 不监听其他标签页的实时变更；下次挂载读取最新缓存。隐藏列仍保留在所属分组及面板顺序中，重新显示后回到该位置；显隐不取消该列已生效的排序。

### ListToolbar

| 参数                       | 类型 / 默认值                                                | 行为                                                                                     |
| -------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `search`                   | 可选 `{ value, onChange, label, placeholder? }`              | 受控搜索草稿；省略则没有搜索框；最多 200 字                                              |
| `filters`                  | 可选 `ReactNode`                                             | 工具栏内的额外筛选控件                                                                   |
| `actions`                  | 可选 `{ selection?, bulkDelete?, extra?, import?, create? }` | 各项为 ReactNode，按此顺序呈现                                                           |
| `summary`                  | 可选 `ReactNode`                                             | 独立非表格工具栏的计数，具有 `aria-live="polite"`；DataTable 计数改用 pagination.summary |
| `onSearch` / `searchLabel` | `() => void` / `string`，可选                                | 查询按钮或 Enter 提交；默认名称“查询列表”                                                |
| `onReset`                  | 可选 `() => void`                                            | 重置按钮；应同时提供 search、filters 或 onSearch 之一                                    |
| `loading`                  | `boolean`，默认 false                                        | 查询按钮加载状态，不阻止其他业务操作                                                     |
| `className`                | `string`，默认空串                                           | 附加工具栏布局类                                                                         |

所有业务表格的查询入口均放在 `toolbar={<ListToolbar ... />}`，排序和列设置沿用公共 heading；复合筛选使用共享 `.list-filter-fields/.list-filter-field` 自适应布局，页面不再另写一套工具栏。行操作统一 `.row-actions` 与小号文字按钮，状态统一 `Tag.status-tag`，保留业务语义色。`filters` 独立插槽仍作为通用扩展接口保留。

工具栏不请求接口、不 debounce；搜索框使用 Ant Input 内置清空控件，空值、输入和清空时保持相同高度。鼠标或键盘操作清空按钮只更新草稿、不提交查询，并将焦点留在输入框。普通 Enter 提交，输入法组合中的 Enter 不提交。按钮、筛选项与行操作沿用公共样式和[文案强规范](../standards/ui.md#界面文案强规范)，不放教学说明或辅助介绍。

## 使用示例

[账户列表](../../apps/web/src/pages/accounts/AccountsPage.tsx)作为服务器表格的完整接入参考：外层 `.surface.management-surface` 决定边框，`usePagedList(accountsPagePath(), accountsPageSchema)` 请求 `/accounts/page`；DataTable 绑定 `items`、`pagination` 与 `onChange`，教师/角色数/状态/时间使用 `sorter: true`。ListToolbar 持有搜索草稿与状态筛选，提交查询/重置才请求；分页业务计数使用接口 total，单元格通过 render 渲染。

[审计页面](../../apps/web/src/pages/audit/AuditPage.tsx)同样使用 toolbar 与 usePagedList，保留日期输入验证；服务器支持事件时间、操作者、事件和目标多条件排序。[出勤页面](../../apps/web/src/pages/attendance/AttendancePage.tsx)的历史状态与搜索统一为草稿提交；点名明细另用分页接口，完整工作流详情只服务统计与下一位学生。

[随机历史](../../apps/web/src/pages/random-roll-call/RandomRollCallPage.tsx)是本地模式示例：先在完整历史上匹配姓名/学号，再由 DataTable 对全部匹配项排序、分页；不把当前页作为排序输入，也不改变抽取/持久化顺序。以上引用真实消费者，没有独立执行的文档代码块。

## 状态与副作用

列设置保存在组件状态，并在明确操作时写入指定缓存键；不在 render 或 effect 中自动保存。外部列定义变更立即按 key 合并。语言切换更新标题、选项和当前提示，不重建表格、清空业务草稿或写入翻译文案。复杂标题用 settingsLabel 提供本地化可访问名称。

筛选、排序和分页只处理展示；`usePagedList`、`useRemoteList` 与页面继续负责取消、迟到响应及资源切换。加载使用 Ant Table 内置状态，延迟 200ms 显示小型玻璃加载指示，不在文档流中插入整行提示、不淡化已有内容。刷新期间保留已有行、表头与分页的位置，快速请求不闪加载块。首次请求未完成时隐藏空态图形和文字但保留占位尺寸，避免先显示“暂无数据”；已有空结果再次刷新时保留原空态。错误始终在表格上方展示并可重试。受控行选择和批量操作归页面；选择不会因为重新排序而改绑到另一个索引。列隐藏与缓存不能作为权限措施，敏感列应由有权限的调用方决定是否提供。

## 真实消费者

| 调用方                                                                                    | 接入与责任                                                           |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| [AccountsPage](../../apps/web/src/pages/accounts/AccountsPage.tsx)                        | 账户查询与修改、外层面板、按账户缓存；usePagedList请求后端排序与分页 |
| [RolesPage](../../apps/web/src/pages/roles/RolesPage.tsx)                                 | 角色查询与修改，后端名称/描述/关联数排序及分页                       |
| [ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx)            | 按班级重挂载请求和草稿；表格使用后端查询，完整名册供导出             |
| [AttendancePage](../../apps/web/src/pages/attendance/AttendancePage.tsx)                  | 历史查询草稿提交、查看记录，后端班级/时间/状态排序                   |
| [AttendanceSession](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx) | 完整详情支撑点名工作流，明细通过独立接口过滤/排序/分页               |
| [RandomRollCallPage](../../apps/web/src/pages/random-roll-call/RandomRollCallPage.tsx)    | 本地抽取历史与抽签独立；历史表使用 drawId，不影响候选名册            |
| [AuditPage](../../apps/web/src/pages/audit/AuditPage.tsx)                                 | 服务端筛选、多条件排序与分页，默认时间和 ID 倒序                     |
| [ResourcesPage](../../apps/web/src/pages/resources/ResourcesPage.tsx)                     | 资源树展开/收起、列偏好与维护操作；关闭分页和本地排序                |

[SessionDevices](../../apps/web/src/components/SessionDevices/SessionDevices.tsx)也复用 DataTable：终端列表为完整数组，使用默认客户端分页，关闭列管理，不提供排序或持久列缓存。

[ClassesPage](../../apps/web/src/pages/classes/ClassesPage.tsx) 的班级选择器仍可单独复用 ListToolbar，不需要引入表格。

## 验证方式

- [data-table.test.ts](../../apps/web/test/data-table.test.ts)：全量筛选/排序、默认与受控值、多列优先级、缓存恢复、列增删、固定分组与组内顺序、跨组钳制、固定切换与取消、历史缓存归组、坏值、账户键隔离、清除和存储拒绝。运行 `pnpm --filter @halfacre/web test`，不访问数据库。
- [ui.spec.ts](../../tests/browser/ui.spec.ts)：模拟 API 下检查所有页面布局、真实内容宽度之外无额外横向溢出、慢刷新几何稳定与旧行保留/快请求不闪空态、父级班级查询与随机班级刷新不卸载或移动已有表格、逐表滚动核对分页计数/页码/按钮的可见性，以及桌面/手机非模态浮层、鼠标/触摸/键盘顺序调整、表头拖宽与取消、按钮固定及分组顺序同步、鼠标/键盘跨组边界、隐藏列分组位置、最后一列显隐保护、刷新恢复、清除、多条件排序优先级/方向/字段/删除与去重、表头无排序筛选、外部筛选、零条/单页计数、列宽独立与刷新保持、服务端当前页与存储失败的三语反馈。公共搜索框另覆盖桌面/手机输入与清空的尺寸、下方内容位置稳定，鼠标/键盘清空和不触发查询。截图供人工观察，不代表服务端鉴权验证。
- 列设置和排序浮层的鼠标/触摸拖动另检查原顺序、行与面板几何及列表滚动高度不变，直线插入标记不使用边框，松手才写缓存或请求；包含固定分组边界、首尾插入、返回原位和取消操作。
- [modernization.spec.ts](../../tests/browser/modernization.spec.ts) 与 [audit-filters.spec.ts](../../tests/browser/audit-filters.spec.ts)：三语草稿及表单、审计日期筛选消费者回归。运行环境见[测试指南](../standards/testing.md)。
- [resources-ui.spec.ts](../../tests/browser/resources-ui.spec.ts)：长资源树左右固定、横向与纵向滚动后的文字像素和按钮操作、偏好恢复，以及窄屏暂停和桌面恢复吸附。

运行类型检查、格式与 lint、Web 测试、构建和 `pnpm docs:check`。后端完整结果排序、跨页同值稳定性、总数与归属隔离由 [list-pagination.test.ts](../../apps/api/test/list-pagination.test.ts) 的真实 SQL/HTTP 验收；排序协议由 [pagination.test.ts](../../packages/contracts/test/pagination.test.ts) 验证。模拟 API 用例另检查请求参数、原样呈现服务端返回顺序、迟到请求隔离及随机本地完整历史排序。真实数据库运行见测试指南，不能用模拟数据推断其通过。

## 维护清单

1. 修改公共接口时同步所有表格及独立工具栏消费者；保留页面对边框和尺寸的所有权。
2. 列 key 保持稳定且唯一；复杂标题提供 settingsLabel；新增列检查缓存合并与三语标签。
3. 启用程序化本地筛选时先筛选，然后按独立排序条件排序，再分页；服务端模式不得二次切片或把当前页冒充全量结果。
4. 列设置检查鼠标/触摸/键盘排序、按钮固定与目标组末尾、组内拖动和 Home/End 边界、面板/表头顺序一致、至少一列可见、恢复默认及无存储环境；列设置与排序条件拖动均检查原顺序和几何保持、直线插入标记、松手才提交、返回原位及取消不提交。表头检查拖宽、键盘调整、取消不保存、仅目标列变化；独立排序检查多条件优先级、去重、删除及三语。
5. 桌面与手机检查所有表格、玻璃控件、只因真实内容产生的横向滚动、快慢刷新与空结果的稳定布局、浮层尺寸、点击外部/键盘关闭和焦点恢复；固定列另检查长表双向滚动的遮挡、透字及窄屏降级；旧请求仍由请求层与页面隔离。
