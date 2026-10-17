# 学生名单导入与导出

[文档入口](../README.md) · [模块目录](README.md)

## 职责与边界

本模块把姓名文本或 Excel 转成已校验的学生输入，并把学生名册转成可下载的 Excel。业务入口负责选择班级、预览确认、权限校验和整批追加；文件转换函数本身不发送请求，也不决定学生归属。

原始文件只在浏览器转换，服务端仍需重新校验结构化学生数据。模块不提供通用文件上传、通用工作簿编辑或导入幂等能力；不能把预览通过或客户端取消当作服务器写入保证。

## 代码入口

导入弹窗的按钮、输入、预览与反馈沿用 Ant Design 和[公共弹窗](../frontend/modal.md)；外观采用统一清晰表面与语义状态色，文件处理仍由浏览器 Worker 与现有校验函数承担。

### 从哪里接入

| 需求                         | 入口与真实消费者                                                                                             | 责任边界                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| 姓名换行、行校验与文件名     | [import-preview.ts](../../apps/web/src/pages/classes/transfer/import-preview.ts)；由导入弹窗与班级学生页使用 | 纯函数，无 DOM、Worker、请求或数据库依赖                     |
| Excel 读取与写入             | [workbook.ts](../../apps/web/src/pages/classes/transfer/workbook.ts)；由 Worker 和转换测试使用               | 学生名册格式的同步转换，直接依赖 SheetJS；不是任意表格转换器 |
| 可取消的浏览器文件处理与下载 | [workbook-job.ts](../../apps/web/src/pages/classes/transfer/workbook-job.ts)；由导入弹窗与班级学生页使用     | 创建 Worker、超时、取消及浏览器下载                          |
| Worker 执行端                | [workbook.worker.ts](../../apps/web/src/pages/classes/transfer/workbook.worker.ts)                           | 单次任务消息处理；无独立导出符号，不提供业务操作             |
| 预览、模板和确认导入         | [StudentImportModal.tsx](../../apps/web/src/pages/classes/components/StudentImportModal.tsx)                 | 班级专属业务组件，拥有预览、模式、提交和取消状态             |
| 完整名册导出与导入后刷新     | [ClassStudents.tsx](../../apps/web/src/pages/classes/components/ClassStudents.tsx)                           | 取得当前班级全量学生，重置搜索、分页并刷新人数               |

`AppModal`、`ListToolbar` 等通用界面能力见[公共组件目录](../frontend/README.md)。`StudentImportModal` 已包含学生契约、班级接口和成功提示，不适合作为其他业务的通用文件上传组件。

## 业务规则与流程

### 业务组件与服务端写入

导入界面保留方式选择、模板下载、文件/姓名输入、预览与确认操作，以及总数、被忽略列和预览范围等当前任务状态；不显示教学步骤、表头介绍、规则段落或弹窗导语。完整格式与限额在本文维护，校验失败仍在界面明确反馈。

`StudentImportModal({ classroom, onClose, onImported })` 的 `classroom` 为完整 `Classroom`，`onClose(): void` 由父组件关闭弹窗，`onImported(): Promise<void>` 用于刷新名册与班级人数。组件自身管理 `excel` / `names` 模式、预览、错误、读取、模板下载及提交状态。切换模式、更换文件或卸载会取消已有处理；提交期间禁用操作及关闭，避免重复点击。

插入顺序由[学生排序迁移](../../apps/api/migrations/0002_business.sql)及服务端 `sortOrder` 排序维持；内部序号不出现在 `Student` 响应。成功后弹窗关闭，`ClassStudents` 清空搜索、回到第一页并刷新班级人数。

导入与导出按钮分别检查 `students.import` 和 `students.export`；服务端仍独立检查实际端点对应的 API 资源及当前班级归属。

导出没有独立服务端接口。`ClassStudents` 重新请求不带搜索条件的 `GET /api/classes/:id/students`，取得当前班级全部学生后调用 `downloadRoster`，因此不受当前搜索或每页 10 条展示分页影响。离开当前班级会取消列表请求和文件处理。

## 数据与接口

### 公开接口与数据

字段和限额以[共享契约](../../packages/contracts/src/index.ts)为准。`StudentInput` 包含 `name`、`studentNumber`、`notes`；`studentSchema` 去除首尾空白，拒绝 NUL 字符，姓名为 1–60 字符，学号最多 40 字符，备注最多 500 字符。学号与备注省略时补为空字符串。`MAX_STUDENT_IMPORT_ROWS` 与 `MAX_CLASS_STUDENTS` 均为 1000；`importStudentsSchema` 要求 `students` 数组为 1–1000 项，拒绝额外字段。单次输入合法后仍需服务端检查[班级剩余容量](classes-students.md#学生前端流程与导入出口)。`ImportStudentsResult` 为 `{ importedCount: number }`。

#### 预览与命名

以下接口均从 [import-preview.ts](../../apps/web/src/pages/classes/transfer/import-preview.ts) 导入。

| 导出                                                                               | 输入与输出                                                                                       | 调用约定                                                                                     |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `MAX_WORKBOOK_BYTES`                                                               | 常量 `5 * 1024 * 1024`                                                                           | 文件字节上限为 5 MiB；界面显示为「5 MB」                                                     |
| `ImportRow`                                                                        | `StudentInput & { rowNumber: number }`                                                           | 行号由来源提供：姓名文本用原始行号，Excel 用包含表头的工作表行号                             |
| `ImportPreview`                                                                    | `{ students: StudentInput[]; errors: AppError[]; ignoredColumns: string[]; sheetName?: string }` | `students` 可能只是合法行子集；只要 `errors` 非空就不能提交                                  |
| `previewRows(rows: ImportRow[]): ImportPreview`                                    | 用 `studentSchema` 逐行校验，保留合法行的原顺序                                                  | 空数组返回错误；超过 1000 行立即返回错误；每个错误行携带稳定校验问题，不去重                 |
| `previewNames(text: string): ImportPreview`                                        | 按 CRLF、LF、CR 分行，去首尾空白、忽略空行，再调用 `previewRows`                                 | 学号和备注置空；保留同名项与原始行号；函数不负责界面的字符输入上限                           |
| `rosterFilename(className, suffix = 'student roster', fallback = 'Class'): string` | 根据已捕获语言的后缀和空班名回退生成文件名                                                       | 把文件名禁用字符与控制字符换成 `_`，移除结尾点和空格；清理后为空时用调用方提供的本地化回退值 |

#### 同步工作簿转换

以下接口均从 [workbook.ts](../../apps/web/src/pages/classes/transfer/workbook.ts) 导入。

| 导出                                                                                   | 输入与输出                                                                               | 错误与副作用                                                                                                                                   |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `readStudentWorkbook(data: ArrayBuffer): ImportPreview`                                | 读取第一个工作表；根据表头提取学号、姓名、备注；返回预览及 `sheetName`                   | 无网络或磁盘写入。文件结构、表头、公式、错误单元格或规模不合格时抛包含机器错误对象的 `ApplicationError`；学生字段不合格则进入 `preview.errors` |
| `writeStudentWorkbook(students: StudentInput[], locale?: WorkbookLocale): ArrayBuffer` | 按任务捕获的语言写入工作表名和表头，默认 zh-CN；列顺序为学号、姓名、备注；空数组生成模板 | 不再次校验学生字段，不限制导出人数；调用者传入可信的已校验学生数据。返回字节，不触发下载                                                       |

导出单元格按文本写入，学号前导零、超长数字文本和换行备注保持原值。以 `=`、`+` 等开头的输入仍为文本，不生成公式。文件设置列宽和自动筛选。导出保留完整名册，包括历史超过 1000 人的班级；此类文件不能整份重新导入。拆成多次请求也必须分别满足目标班级的剩余容量，不能用拆分请求突破每班 1000 人上限。

#### Worker 与下载

以下接口均从 [workbook-job.ts](../../apps/web/src/pages/classes/transfer/workbook-job.ts) 导入。

| 导出                                                                                                                      | 契约                                                                                                                         | 调用约定                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `WorkbookJob`                                                                                                             | `{ kind: 'read'; data: ArrayBuffer }` 或 `{ kind: 'write'; students: StudentInput[]; locale: WorkbookLocale }`               | 每次调用创建一个独立 Worker，因此协议不含请求 ID                                                                |
| `WorkbookReply`                                                                                                           | `{ kind: 'preview'; preview: ImportPreview }`、`{ kind: 'file'; data: ArrayBuffer }` 或 `{ kind: 'error'; error: AppError }` | 机器错误对象用于执行端传输，由主线程按当前语言展示；调用包装层会把 `error` 回复转成 Promise 拒绝                |
| `runWorkbookJob(job: WorkbookJob, signal: AbortSignal): Promise<WorkbookReply>`                                           | 运行一次读取或写入任务                                                                                                       | 仅用于支持 Worker 的浏览器和 Vite 构建环境；调用方检查成功回复的 `kind`                                         |
| `downloadRoster(students: StudentInput[], filename: string, signal: AbortSignal, locale?: WorkbookLocale): Promise<void>` | 后台生成文件，再创建 Blob URL 和下载链接                                                                                     | 参数 `filename` 不会再次清理，名册应先调用 `rosterFilename`；Promise 完成表示已触发下载，不表示用户已经保存文件 |

协议执行顺序为：调用方创建 Worker → 发送 `WorkbookJob` → Worker 调用同步转换函数 → 回复 `preview`、`file` 或 `error` → 包装层清理 Worker。读取任务把 `data` 放入 transfer list，发送后原 `ArrayBuffer` 被转移，调用方不能依赖它仍可读取；写入任务的学生数组使用结构化克隆，生成文件通过 transfer list 返回。

正常回复、Worker 错误、取消和 15 秒超时都会终止 Worker、清除超时并移除取消监听。已取消的信号在创建 Worker 前通过 `throwIfAborted()` 抛出；处理中取消以 `signal.reason` 拒绝；超时与 Worker 加载或运行错误有独立错误码，由当前语言资源解释。

`downloadRoster` 在生成结果后再次检查取消信号；生成的 Blob URL 在触发点击后约 1 秒撤销。文件读取前的 `File.arrayBuffer()` 本身不能中断，弹窗在它返回后检查取消信号，避免旧文件继续进入 Worker。

### HTTP 导入契约

确认导入调用 `POST /api/classes/:id/students/import`，请求体为 `{ students: StudentInput[] }`，成功返回 HTTP 201 与 `{ importedCount }`。路由实现见 [路由入口](../../apps/api/src/modules/classes/routes.ts)，数据访问实现见 [班级仓储](../../apps/api/src/modules/classes/repositories/repository.ts)。请求最多 2 MiB，超过时返回 413；无合法会话返回 401，无对应 API 资源权限或写请求安全标识不符返回 403；不属于当前账户的班级返回 404，管理员也无跨账户例外。

## 权限与异常

### Excel 格式与安全边界

| 检查位置       | 当前行为                                                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 文件选择       | 弹窗只接受 `.xlsx` / `.xls` 扩展名，并检查 5 MiB 上限；同步转换也独立检查字节数                                                                                                          |
| 文件识别       | 转换函数检查 ZIP 或 Compound File 文件签名，再交给 SheetJS；伪造扩展名或 CSV 文本不能直接进入 Excel 导入                                                                                 |
| 工作表         | 只读第一个工作表，第一行为表头；识别中英日的姓名、学号、备注别名，姓名必需、其他可选，顺序不限；同一字段的重复或跨语言别名同时出现均拒绝，其他有名列记录在 `ignoredColumns` 中并提示忽略 |
| 行列边界       | 最多表头之后 1000 个工作表行，最多 50 列；检查完整使用范围，超限报错，不把超出部分静默截掉。末尾只有格式的行也可能扩大范围而触发上限                                                     |
| 空行与错误行   | 三个识别字段均为空时忽略；部分字段有值但姓名为空时仍校验并报告真实 Excel 行号                                                                                                            |
| 单元格内容     | 表头及实际读取的识别列拒绝 `f` / `F` 公式和 Excel 错误单元格；读取格式化后的显示文本并去首尾空白，因此格式为 `0000` 的数值学号可保留前导零                                               |
| 执行与资源     | 不计算公式，不输出 HTML 单元格内容；额外列被忽略，不代表逐格审计了工作簿。Worker 隔离主线程，15 秒超时终止任务；文件大小上限不等于严格的解压后内存上限                                   |
| 服务端信任边界 | 服务端不接收原始工作簿，只接收结构化学生数组，并重新校验所有字段、批次数量、会话、权限和班级归属；浏览器预览不能替代服务端校验                                                           |

姓名换行输入框另有 120000 字符上限，预览仅显示前 8 人、错误列表仅显示前 10 项；这只限制展示，确认后提交全部合法预览。任何预览错误都会禁用确认按钮。

### 服务端事务与重试边界

路由在 `mutate` 持锁事务内校验整批输入，再调用班级用例 `importStudents(context, ownerId, classId, students)`。用例确认归属、读取数据库中的全班人数，在分配 ID 和写入之前检查“当前人数 + 整批人数”不超过 1000；超限返回 `409 CLASS_STUDENT_LIMIT_EXCEEDED` 与 `{ max: 1000 }`，不截取部分学生。随后仓储调用[公共分批插入](../backend/database.md#分批插入)，由本业务指定每批 500 条；一次 1000 人的导入是同一 HTTP 请求、同一事务中的两批 SQL，任一批失败全部回滚。公共方法不自行创建事务或重试；内部调用者须保留完整输入校验、归属、容量和事务边界。

字段或单次人数错误返回 400，整批不写入；同名、同学号继续追加，全部计入容量。前端显示服务端的机器错误并保留草稿，不能凭缓存的 `classroom.studentCount` 代替锁内检查。并发新增/导入等待安全锁，再按最新人数决定整批是否允许。

导入接口没有幂等键：再次发起一批相同数据会追加新学生。前端禁用按钮只防止该弹窗的重复点击；客户端取消 HTTP 请求也不能保证撤销已经提交的数据库事务。响应丢失时应先刷新名册确认结果，再决定是否重新导入。

## 使用与扩展

### 可执行的纯函数示例

以下两个代码块是本文件中的真实测试输入；[文档检查测试](../../tests/docs-check.test.mjs)通过 Markdown AST 提取指定代码块并在仓库根目录执行。运行 `pnpm test:docs` 会验证它们。导入路径按仓库根目录书写，应用内调用可改成对应相对路径。

#### 姓名预览与行错误

```js verify=student-preview
import assert from 'node:assert/strict';
import {
  MAX_WORKBOOK_BYTES,
  previewNames,
  previewRows,
  rosterFilename,
} from './apps/web/src/pages/classes/transfer/import-preview.ts';

const preview = previewNames(' 张三 \r\n\r\n李四\n张三');
assert.deepEqual(preview.errors, []);
assert.deepEqual(
  preview.students,
  ['张三', '李四', '张三'].map((name) => ({ name, studentNumber: '', notes: '' })),
);
const invalid = previewRows([{ rowNumber: 7, name: '', studentNumber: '007', notes: '' }]);
assert.equal(invalid.errors[0].code, 'VALIDATION_FAILED');
assert.equal(invalid.errors[0].params.row, 7);
assert.deepEqual(invalid.errors[0].issues[0].path, ['name']);
assert.equal(rosterFilename('三/一班', '学生名册', '班级'), '三_一班学生名册.xlsx');
assert.equal(MAX_WORKBOOK_BYTES, 5 * 1024 * 1024);
```

#### Excel 往返与文本保留

```js verify=student-workbook
import assert from 'node:assert/strict';
import {
  readStudentWorkbook,
  writeStudentWorkbook,
} from './apps/web/src/pages/classes/transfer/workbook.ts';

const students = [
  { name: '张三', studentNumber: '0001', notes: '=文字备注' },
  { name: '李四', studentNumber: '', notes: '第一行\n第二行' },
];
const preview = readStudentWorkbook(writeStudentWorkbook(students));
assert.deepEqual(preview.errors, []);
assert.deepEqual(preview.students, students);
assert.equal(preview.sheetName, '学生名册');
assert.ok(writeStudentWorkbook([]).byteLength > 0);
```

### 浏览器接入示例

下面是浏览器调用说明，**未作为独立代码块执行**。实际消费者为 [StudentImportModal](../../apps/web/src/pages/classes/components/StudentImportModal.tsx) 与 [ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx)。调用者提供用户选择的 `file: File`，保留控制器以便在切换文件、关闭弹窗或卸载时取消；只有确认无预览错误后才允许进入业务提交。

```ts
import { runWorkbookJob } from './transfer/workbook-job';

const controller = new AbortController();
const data = await file.arrayBuffer();
controller.signal.throwIfAborted();
const result = await runWorkbookJob({ kind: 'read', data }, controller.signal);
if (result.kind === 'preview') {
  // 同时展示 result.preview.students 和 result.preview.errors。
  // errors 非空时禁止提交，不能只导入 students 中的合法子集。
}
// 对应的生命周期清理函数调用 controller.abort()。
```

扩展输入字段先调整共享学生契约，再同步纯函数、工作簿表头/列顺序、导入预览和服务端落库。新增来源应先得到完整 `ImportPreview`，保留错误行号与“整批有错不提交”的规则；不要绕过现有预览直接提交合法子集。

## 验证方式

### 验证入口与当前覆盖

| 验证入口                                                                                                     | 已编写的行为断言                                                                                                           | 边界                                                          |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [student-transfer.test.ts](../../apps/web/test/student-transfer.test.ts)，`pnpm --filter @halfacre/web test` | 姓名换行与重复项、真实行号、两种 Excel 格式、前导零、表头顺序、忽略列、公式和错误值、坏文件及大小/行列限制、导出往返和模板 | 运行同步转换，不验证浏览器 Worker 生命周期                    |
| [integration.test.ts](../../apps/api/test/integration.test.ts)，`pnpm test:integration`                      | 原子追加、顺序、归属/权限/会话、伪造字段拒绝、1000 人边界、空批次、请求体上限、整批容量检查、并发与后续批次失败回滚        | 隔离入口创建临时库；直接运行可选测试的跳过不算验收通过        |
| [classes.spec.ts](../../tests/browser/classes.spec.ts)，`pnpm test:browser:isolated`                         | 姓名预览确认、重复项与完整名册导出、Excel 模板、文件错误、预览导入及手机布局                                               | 隔离入口创建服务和凭据；不等于覆盖 Worker 的每条取消/超时分支 |
| [docs-check.test.mjs](../../tests/docs-check.test.mjs)，`pnpm test:docs`                                     | 从本文提取并执行两个纯函数示例，同时验证文档检查器行为                                                                     | 浏览器示例仍只是接入说明                                      |

以上描述测试文件包含的覆盖范围，不把历史运行结果当作当前版本通过证明；实际执行结果以本次命令输出为准。

数据库和浏览器验证使用[测试规范](../standards/testing.md)中的隔离入口，运行器创建名称以 `_test` 结尾的自有库并配置服务和管理员凭据，结束后只清理自己的资源。纯函数和文档示例未覆盖 Worker 的每条加载失败、取消和超时路径；浏览器接入片段也未独立执行。

## 维护清单

- 学生字段、长度或行数限制变化同步共享契约、纯函数预览、工作簿读写、模板、Web 表单与后端导入路由。
- 文件规则变化同步签名/表头/公式/行列检查、Worker 协议和取消/超时处理，并更新纯函数与浏览器测试。
- 修改本文两个 `verify=student-preview` / `verify=student-workbook` 示例时，同时运行提取真实代码块的 `pnpm test:docs`；浏览器示例继续明确未独立执行的边界。
- 导入/导出流程变化同步[班级与学生](classes-students.md)、接口权限/事务说明和当前页的字段、错误、恢复策略。

[返回模块目录](README.md) · [返回文档首页](../README.md)
