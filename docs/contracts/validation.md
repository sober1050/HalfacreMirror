# 输入校验与响应类型

[共享契约](README.md) · [字段校验适配](../frontend/form-validation.md) · [机器错误](error-protocol.md)

## 输入、解析结果与响应

在所属业务契约文件定义 Zod schema，并从 [index.ts](../../packages/contracts/src/index.ts)导出。输入和响应分开建模：输入表达用户可提交内容，响应只包含允许返回的字段。实体路径用 `entityIdSchema`；文本公共规则用 `textSchema`；时间点用对应的时间 schema。

`z.infer<typeof schema>` 是解析后的输出类型。带默认值或转换时，调用方的原始输入与该类型可能不同；不要因为 HTTP 可以省略字段，就让解析后的业务函数继续处理 `undefined`。完整表单提交和服务端 handler 都提交或使用解析结果，而不是验证后再沿用未转换的原对象。

| 当前例子        | 原始输入                 | 解析结果与使用方式                                                         |
| --------------- | ------------------------ | -------------------------------------------------------------------------- |
| `studentSchema` | `{ name: ' 张三 ' }`     | `{ name: '张三', studentNumber: '', notes: '' }`；仓储直接消费已规范化字段 |
| `classSchema`   | `{ name: '   ' }`        | trim 后为空，拒绝请求，不创建空班名                                        |
| `loginSchema`   | 登录名可有外围空白和大写 | 登录名 trim 并转小写；密码保持原字符串，不 trim                            |
| 分页查询        | URL 中的数字字符串       | `paginationQueryShape` 转换成有边界的整数；排序再经端点白名单验证          |

这些是现有 schema 的语义示例，依据[契约测试](../../packages/contracts/test/contracts.test.ts)；不是独立执行的代码块。

## 缺省、空值和未知字段

- `studentSchema` 的姓名必填；学号和备注缺省为空串，允许用户清空。学生 PATCH 仍使用完整学生输入，省略学号/备注意味着默认清空，不是自动保留原值。
- 学生单次导入上限 `MAX_STUDENT_IMPORT_ROWS` 与班级容量 `MAX_CLASS_STUDENTS` 均为 1000。schema 只检查本次输入数量，剩余容量由服务在持锁事务中读取实际人数后检查；整批超过容量返回 `409 CLASS_STUDENT_LIMIT_EXCEEDED`，不是字段校验错误。SQL 分批不改变这些业务限制，详见[学生名册](../modules/classes-students.md#学生前端流程与导入出口)。
- 账户资料 PATCH 只接受必填的 `displayName`；角色和状态分别由独立 PUT 接口提交完整 `roleIds` 数组和 `status`，三个更新 schema 都拒绝未知字段。出勤条目更新有自己的可选字段与状态规则。HTTP 方法名不能决定字段是否可选。
- 班级、学生、导入和列表查询使用严格对象，未知键被拒绝。现有账户、角色、认证等部分 body 使用 `z.object`，未知键从解析结果剔除。扩展时遵循实际 schema，不把二者写成同一种行为。
- `textSchema` 做 trim 和 NUL 检查，具体长度在业务 schema 上直接接 `.min()` / `.max()`，使输入 JSON Schema 和 OpenAPI 保留可表达的长度约束。不要把长度限制放进 `.pipe(z.string()...)` 后段，input 视角不会导出后段限制。密码不复用会 trim 的文本规则；数据库 ID 不接受数字型 JSON、前导零、空白或超范围字符串。
- 账户显示名、角色名称及说明、资源名称复用 `textSchema`，创建与更新均拒绝 NUL，并返回字段级 `INVALID_CHARACTERS`；角色说明仍默认空串，长度限制保留在输入契约和 OpenAPI 中。
- 资源输入的 `path/url` 先 trim，再将空字符串转换为 `null`；省略或显式传 `null` 同样表示未绑定。资源和会话响应解析也执行该归一化，对外返回非空字符串或 `null`；类型对应的绑定要求仍由服务端校验，见[资源管理](../modules/resources.md#数据与接口)。
- 时间点输入和 UTC 响应最多三位小数秒，超过精度的输入在查询前拒绝，不依赖 `Date` 静默截断；时区、缺省小数秒和显示规则见[时间与时区契约](time-and-timezones.md)。
- 归属、服务器事件时间和数据库主键由服务端产生，不作为普通业务输入开放。严格拒绝还是解析时剔除依具体 schema，但业务写入始终只使用受控来源。

## 前端和服务端各做什么

Web 表单用 Ant Design `Form` 和[contractRule](../frontend/form-validation.md)获得字段反馈，显式设置 `noValidate`，提交前用完整 schema 再次解析。字段及跨字段错误保留机器规则和参数，语言切换时重新渲染，保留用户草稿。请求失败由公共错误组件展示。

服务端 handler 明确解析 `params/query/body`；`registerRoute` 不替代这些调用。读写先经过适用的身份与权限入口，再将解析后的输入交给本模块 service，由服务调用 repository。公开响应由共享 schema 校验，输出不符合契约属于服务器错误，不转成用户输入错误。

真实路径：[ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx) → [classes API](../../apps/web/src/api/classes.ts) → [班级路由](../../apps/api/src/modules/classes/routes.ts) → [班级服务](../../apps/api/src/modules/classes/services/service.ts) → [学生仓储](../../apps/api/src/modules/classes/repositories/repository.ts)。

## 错误与扩展检查

Zod 问题通过 `validationIssues` 转为 `{ path, code, params? }`，不传原始 Zod message、输入值或秘密。新增自定义规则按[自定义规则接入](error-protocol.md#自定义规则接入)同步 `params.rule`、`customRules` 白名单、三语资源及转换断言；未登记的规则码会降级为 `INVALID_VALUE`。

修改字段时同时核对 schema 默认值、响应投影、创建/修改/导入消费者、数据库列和新迁移。先运行 `pnpm test:contracts`，再按影响运行类型、OpenAPI、真实 HTTP 和浏览器验证；不要用前端校验通过代替服务端安全边界。
