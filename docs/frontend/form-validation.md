# 表单与契约校验

[文档导航](../README.md) · [前端公共能力](README.md) · [开发规范](../standards/ui.md#表单与输入校验)

## 职责与边界

[contractRule](../../apps/web/src/components/form-validation.tsx) 把共享 schema 接入 Ant Design `Form.Item.rules`，保留契约作为输入规则的唯一来源。Ant 负责字段校验、错误布局和可访问关联；[ErrorContent](../../apps/web/src/components/ErrorContent.tsx) 在渲染时翻译机器错误。适配不发请求、不管理草稿，也不替代完整对象或服务端校验。

## 公开接口

| 参数/返回值 | 类型                                        | 必填/默认    | 行为                                                                |
| ----------- | ------------------------------------------- | ------------ | ------------------------------------------------------------------- |
| `schema`    | 具有同步 `safeParse(unknown)` 的字段 schema | 必填         | 使用 contracts 中对应 `schema.shape.field`；失败须提供 Zod 错误     |
| `required`  | `boolean`                                   | 默认 `false` | 提供 Ant 必填标记和 `aria-required`，实际规则仍由 schema 判断       |
| 返回值      | Ant `FormRule`                              | —            | validator 通过返回已解决 Promise；失败拒绝包含机器错误的 React 节点 |

先按字段原始值校验；nullable/default schema 接受 `null` 或 `undefined` 时直接通过。只有原始 nullish 值校验失败时才按空字符串校验，以保留必填文本的现有错误语义。数组、布尔等非文本字段应在 `initialValues` 提供对应初值；例如角色列表为 `[]`。适配只验证，不把字段转换结果写回草稿。

## 使用示例

[学生表单](../../apps/web/src/pages/classes/components/ClassStudents.tsx)使用字段 schema 提供即时反馈，再由完整 schema 解析提交输入。以下是在该页面上下文中的节选，save 为页面已有提交函数，未独立执行：

```tsx
import { Form, Input } from 'antd';
import { studentSchema, type StudentInput } from '@halfacre/contracts';
import { contractRule } from '../../../components/form-validation';
import { t } from '../../../locales';

<Form<StudentInput>
  noValidate
  layout="vertical"
  initialValues={{ name: '', studentNumber: '', notes: '' }}
  onFinish={(input) => void save(input)}
>
  <Form.Item
    name="name"
    label={t('classes:name')}
    rules={[contractRule(studentSchema.shape.name, true)]}
  >
    <Input />
  </Form.Item>
</Form>;
```

页面 save 中继续 `studentSchema.safeParse(input)`，失败保存 `validationError(parsed.error)`，成功只提交 `parsed.data`，保证 trim/default 等转换真正进入请求。字段适配不会把转换结果写回输入。其余学生字段、同步写锁、AppModal 和 ErrorNotice 的完整组合见[CRUD 指南](../guides/crud-page.md)。

[班级表单](../../apps/web/src/pages/classes/ClassesPage.tsx)采用相同接法；[改密表单](../../apps/web/src/pages/login/ChangePassword.tsx)额外通过 dependencies/validator 校验确认密码，并用动态翻译节点返回错误。入口须提供 Ant 与 i18n 上下文。

## 状态与副作用

适配没有持久状态或网络副作用。Ant 持有输入与字段错误，错误 React 节点只携带机器对象；语言变化时节点重新翻译，不重建整个表单。页面继续持有弹窗目标、请求错误、同步写锁和活动状态。关闭重开通过表单 key 或销毁重置；切换账户、班级和记录沿既有组件生命周期隔离。

无效字段阻止 `onFinish`，有效输入才进入完整契约校验与请求。请求失败保留草稿，由 `ErrorNotice` 展示服务器机器错误；不得将服务器自然语言写入表单。

## 真实消费者

- [登录](../../apps/web/src/pages/login/LoginPage.tsx)、[改密](../../apps/web/src/pages/login/ChangePassword.tsx)：认证字段、密码长度和确认一致性。
- [账户](../../apps/web/src/pages/accounts/AccountsPage.tsx)、[角色](../../apps/web/src/pages/roles/RolesPage.tsx)：创建、资料编辑、重置密码与独立角色分配；启停由确认操作提交，不混入资料表单。
- [班级](../../apps/web/src/pages/classes/ClassesPage.tsx)、[学生](../../apps/web/src/pages/classes/components/ClassStudents.tsx)：名称、学号、备注与原文草稿。
- [资源管理](../../apps/web/src/pages/resources/ResourcesPage.tsx)：父节点、页面绑定等 nullable 字段保留 null/default，根资源允许不选择父节点。
- [出勤更正](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx)：可选缺勤原因；改为出勤时仍清空原因。

## 验证方式

[Web 单元测试](../../apps/web/test/modernization.test.ts)验证契约适配和错误节点的动态换语；[浏览器回归](../../tests/browser/modernization.spec.ts)使用模拟 API 检查字段提示、无效输入不写请求、草稿保留与桌面/移动布局，不证明服务端鉴权或数据库行为。

运行 `pnpm --filter @halfacre/web test`；启动 Web 后运行 `pnpm exec playwright test tests/browser/modernization.spec.ts`。环境、截图与真实数据库边界见[测试指南](../standards/testing.md)。`pnpm lint` 防止缺少 `noValidate` 或重新引入原生必填/最小长度/格式约束。

## 维护清单

- 输入规则变化先改共享契约，再核对所有字段和完整提交解析。
- 保留标签关联、错误播报、必填语义与首个错误聚焦；不要靠浏览器气泡补回校验。
- 覆盖错误换语、原文草稿、关闭重开与同步写锁；公共间距由 Ant 适配样式维护。
- 同步消费者模块、开发规范、组件目录与实际测试结果。
