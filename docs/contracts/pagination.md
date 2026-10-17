# 查询、排序与分页契约

[共享契约](README.md) · [接口与列表指南](../guides/api-and-list-query.md) · [远程列表](../frontend/remote-list.md)

## 公开能力

[common.ts](../../packages/contracts/src/common.ts)提供统一结构，端点在业务契约中声明筛选字段与排序白名单。

| 能力                                       | 输入/输出与默认值                                               | 使用条件                                                 |
| ------------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------- |
| `listSearchSchema`                         | 可选文本，trim、最多 200 字符、拒绝 NUL                         | 端点决定搜索哪些字段；空串等同无文本筛选                 |
| `paginationQueryShape`                     | `page` 默认 1、范围 1–1,000,000；`pageSize` 默认 10、范围 1–100 | 查询字符串转为整数后验证；审计覆盖默认 pageSize 为 20    |
| `sortQuerySchema(fields)`                  | 可选字符串，最多 500 字符；至多五个不重复的白名单字段           | `field:asc,field:desc` 按优先级排列；空串恢复默认排序    |
| `parseSort(sort)`                          | 返回有序 `{ field, direction }[]`；空值返回空数组               | 只能消费已通过端点排序 schema 的输入，不独立做白名单校验 |
| `PageResult<T>` / `pageResultSchema(item)` | `{ items: T[], total, page, pageSize }`                         | total 非负，page/pageSize 正整数；page 是服务端实际页码  |

未知排序字段、重复字段、非法方向、多余分隔内容、非法页码和不支持的查询键返回 `400 VALIDATION_FAILED`。排序字段和方向区分大小写。不要将客户端字符串直接拼成 SQL 列名。

排序字符串中的未知字段、重复字段、非法方向、分隔格式错误及超过五个条件，通过自定义规则输出 `{ path: ['sort'], code: 'INVALID_SORT' }`，并由 Web 三语错误组件显示。输入不是字符串、重复 query 形成数组或超过 500 字符时，仍使用对应的类型/长度规则。`INVALID_SORT` 已登记在[错误转换白名单](../../packages/contracts/src/errors.ts)，不会降级成 `INVALID_VALUE`。

## 端点与完整数组

| 业务     | 服务器表格端点                     | 排序白名单                                         |
| -------- | ---------------------------------- | -------------------------------------------------- |
| 账户     | `/api/accounts/page`               | `teacher`、`roles`、`status`、`createdAt`          |
| 角色     | `/api/roles/page`                  | `role`、`description`、`accounts`                  |
| 学生     | `/api/classes/:id/students/page`   | `studentNumber`、`name`、`notes`                   |
| 出勤历史 | `/api/attendance/page`             | `className`、`startedAt`、`status`                 |
| 出勤条目 | `/api/attendance/:id/entries/page` | `studentNumber`、`name`、`status`、`absenceReason` |
| 审计     | `/api/audit/events`                | `occurredAt`、`actor`、`action`、`target`          |

字段含义、默认顺序和 ID 兜底方向见[各业务模块](../modules/README.md)。派生字段必须有后端含义，例如账户的 `roles` 是有效角色数量，审计 `target` 是目标类型再按 bigint ID；不能按当前界面的译文或浏览器临时显示值排序。

原账户/角色数组继续服务选择器，班级选择器返回完整数组，完整学生名册继续服务导出和点名快照，随机点名返回完整精简名册，完整出勤详情包含全部条目。新增分页端点不能给这些已有数组默认截断，也不能让表格拿完整数组冒充服务器分页。

## SQL 查询顺序

1. 身份入口确认权限，仓储用可信 owner 和父资源限定范围。越界父资源按业务语义返回 404。
2. 同一归属与筛选条件用于 `total` 计数及当页读取；文本子串搜索转义 `%`、`_` 和转义符，不能让用户输入变通配符。
3. 从白名单到固定列或固定 SQL 表达式映射，按指定顺序排序；末尾追加稳定 ID 决定相同值的次序。
4. 将有效但越界的 page 收敛到末页，空结果返回第 1 页，再用 `LIMIT/OFFSET` 取页。
5. 显式映射响应字段，返回实际 page 与相同过滤条件的 total。

真实实现见[学生仓储](../../apps/api/src/modules/classes/repositories/repository.ts)、[身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts)、[出勤仓储](../../apps/api/src/modules/attendance/repositories/repository.ts)和[审计仓储](../../apps/api/src/modules/audit/repositories/repository.ts)。计数和取页是独立读取语句，不应把这套机制描述成跨请求的固定数据快照。

## Web 消费与验证

服务器表格通过 `usePagedList` 保存已提交查询、排序、页码和响应；页面另存输入草稿。查询提交、排序与翻页的行为见[远程列表](../frontend/remote-list.md)，列与分页组合见[DataTable](../frontend/data-table.md)。只展示服务端当页，不重复切片、筛选或排序；完整本地随机历史属于另一种客户端分页场景。

`pnpm test:contracts` 检查[分页契约](../../packages/contracts/test/pagination.test.ts)的参数边界和响应形状；`pnpm test:integration` 通过[真实分页测试](../../apps/api/test/list-pagination.test.ts)检查数据库全量排序、计数、页码收敛、归属与完整数组兼容。浏览器排序和迟到响应由[界面测试](../../tests/browser/ui.spec.ts)等消费者用例覆盖，模拟 API 不能证明服务器鉴权。
