# 共享契约与菜单目录

[文档导航](../README.md) · [模块目录](../modules/README.md) · [权限实现](../backend/authorization.md)

## 职责与入口

`@halfacre/contracts` 的公开入口是 [packages/contracts/src/index.ts](../../packages/contracts/src/index.ts)，通过[包导出配置](../../packages/contracts/package.json)直接提供 TypeScript 源码。Web 与 API 都从包名导入，避免各自再定义一份业务输入、响应或权限码。

共享包只包含 Zod schema、输入类型、响应类型、菜单和权限定义。数据库行中的密码摘要、令牌摘要及连接对象不能进入对外响应类型。

## 能力索引

| 导出组     | 导出名称                                                                                                                                                                                                                                        | 使用说明                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 菜单与权限 | `menuIds`、`MenuId`、`Permission`、`MenuDefinition`、`MENU_DEFINITIONS`                                                                                                                                                                         | 驱动侧栏、工作台、授权选择及后端权限并集                                                       |
| 登录和密码 | `usernameSchema`、`passwordSchema`、`loginSchema`、`changePasswordSchema`、`resetPasswordSchema`、`SessionUser`                                                                                                                                 | [认证](../modules/authentication.md)                                                           |
| 账户       | `createAccountSchema`、`updateAccountSchema`、`listAccountsQuerySchema`、`CreateAccountInput`、`UpdateAccountInput`、`ListAccountsQuery`、`Account`                                                                                             | [账户管理](../modules/accounts.md)                                                             |
| 角色与授权 | `createRoleSchema`、`updateRoleSchema`、`listRolesQuerySchema`、`grantMenusSchema`、`CreateRoleInput`、`UpdateRoleInput`、`ListRolesQuery`、`Role`                                                                                              | [角色与菜单授权](../modules/roles-authorization.md)                                            |
| 班级       | `classSchema`、`listClassesQuerySchema`、`ClassInput`、`ListClassesQuery`、`Classroom`                                                                                                                                                          | [班级与学生](../modules/classes-students.md)                                                   |
| 学生       | `studentSchema`、`listStudentsQuerySchema`、`StudentInput`、`ListStudentsQuery`、`Student`                                                                                                                                                      | [班级与学生](../modules/classes-students.md)                                                   |
| 名册导入   | `MAX_STUDENT_IMPORT_ROWS`、`importStudentsSchema`、`ImportStudentsInput`、`ImportStudentsResult`                                                                                                                                                | [导入导出](../modules/student-transfer.md)                                                     |
| 点名       | `startAttendanceSchema`、`listAttendanceQuerySchema`、`updateAttendanceEntrySchema`、`StartAttendanceInput`、`ListAttendanceQuery`、`UpdateAttendanceEntryInput`、`AttendanceStatus`、`AttendanceEntry`、`AttendanceRecord`、`AttendanceDetail` | [出勤点名](../modules/attendance.md)                                                           |
| 随机点名   | `RandomRollCallStudent`                                                                                                                                                                                                                         | [随机点名](../modules/random-roll-call.md)的精简名册响应，只包含 `id`、`name`、`studentNumber` |
| 通用响应   | `ApiError`、`Success`                                                                                                                                                                                                                           | 错误为 `{ code, message }`，通用成功为 `{ ok: true }`；实体和数组接口直接返回对应值            |

## 输入与输出边界

- 输入类型用 `z.infer` 从 schema 推导；包含默认值的 schema，其解析结果可能比调用前的输入更完整。例如学生可选字段在解析后为字符串。
- Web 可先 `safeParse` 给出表单反馈，API 必须再次 `parse`。使用类型断言或泛型并不会执行输入校验。
- `request<T>` 只把响应按 `T` 返回，不做 Zod 响应解析；接口改字段时必须同时检查客户端真实消费者。
- 新实体 ID、开始时间和归属由服务端生成或控制；点名幂等键 `requestId` 由客户端生成，并在失败重试时复用。日期响应使用 ISO 字符串。列表当前返回数组，Web 只做展示分页。
- 随机点名的班级列表复用 `Classroom[]`，名册只返回 `RandomRollCallStudent[]`，不包含学生备注和创建时间；随机结果、轮次、模式与主题由浏览器管理，不作为 API 写入契约。
- `MenuId` 同时受数据库 `role_menus` 的 CHECK 约束限制。新增菜单需要更新契约、schema、SQL 迁移和种子策略，不能只添加导航链接。

## 如何使用与扩展

最小调用片段如下，用于说明解析前后边界；此代码块未作为独立测试执行。可执行消费者见 [ClassStudents](../../apps/web/src/pages/ClassStudents.tsx) 的保存流程及 [app.ts](../../apps/api/src/app.ts) 的学生写入接口。

```ts
import { studentSchema, type StudentInput } from '@halfacre/contracts';

const parsed = studentSchema.safeParse({ name: '小明' });
if (parsed.success) {
  const input: StudentInput = parsed.data;
  console.log(input.name, input.studentNumber, input.notes);
  // 学号和备注已使用默认空字符串。
}
```

新增契约前先查本表；保持输入约束、字段默认值和错误语义明确。新增权限遵循 `资源.动作`（如 `attendance.manage`），更新[功能接入清单](../development/adding-feature.md)，最后运行类型检查以及对应 API/浏览器测试。共享包的 [tsconfig](../../packages/contracts/tsconfig.json) 负责其类型检查。
