# 表单与契约校验

[文档导航](../README.md) · [组件目录](README.md) · [开发规范](../development/conventions.md#表单与输入校验)

## 职责与边界

[contractRule](../../apps/web/src/components/form-validation.tsx) 把共享 schema 接入 Ant Design `Form.Item.rules`，保留契约作为输入规则的唯一来源。Ant 负责字段校验、错误布局和可访问关联；[ErrorContent](../../apps/web/src/components/ErrorContent.tsx) 在渲染时翻译机器错误。适配不发请求、不管理草稿，也不替代完整对象或服务端校验。

## 公开接口

| 参数/返回值 | 类型                                        | 必填/默认    | 行为                                                                |
| ----------- | ------------------------------------------- | ------------ | ------------------------------------------------------------------- |
| `schema`    | 具有同步 `safeParse(unknown)` 的字段 schema | 必填         | 使用 contracts 中对应 `schema.shape.field`；失败须提供 Zod 错误     |
| `required`  | `boolean`                                   | 默认 `false` | 提供 Ant 必填标记和 `aria-required`，实际规则仍由 schema 判断       |
| 返回值      | Ant `FormRule`                              | —            | validator 通过返回已解决 Promise；失败拒绝包含机器错误的 React 节点 |

未输入的 `undefined` / `null` 按空字符串校验。数组、布尔等非文本字段应在 `initialValues` 提供对应初值；例如角色列表为 `[]`。适配只验证，不把字段转换结果写回草稿。

## 使用示例

真实接入见[班级表单](../../apps/web/src/pages/classes/ClassesPage.tsx)：`Form` 设置 `noValidate`、`layout="vertical"` 和初值；名称 `Form.Item` 设置 `name="name"`、翻译后的 `label` 及 `rules={[contractRule(classSchema.shape.name, true)]}`，内部直接放 `Input`。`onFinish` 接收完整草稿，再执行 `classSchema.safeParse` 并提交 `parsed.data`，确保 trim 等转换进入请求。

这段说明链接实际消费者，不是独立执行的代码示例。依赖应用入口提供 Ant 和 i18n 上下文。跨字段示例见[改密表单](../../apps/web/src/pages/login/ChangePassword.tsx)：确认密码依赖新密码，失败使用动态翻译节点，修改新密码会重新检查确认值。

## 状态与副作用

适配没有持久状态或网络副作用。Ant 持有输入与字段错误，错误 React 节点只携带机器对象；语言变化时节点重新翻译，不重建整个表单。页面继续持有弹窗目标、请求错误、同步写锁和活动状态。关闭重开通过表单 key 或销毁重置；切换账户、班级和记录沿既有组件生命周期隔离。

无效字段阻止 `onFinish`，有效输入才进入完整契约校验与请求。请求失败保留草稿，由 `ErrorNotice` 展示服务器机器错误；不得将服务器自然语言写入表单。

## 真实消费者

- [登录](../../apps/web/src/pages/login/LoginPage.tsx)、[改密](../../apps/web/src/pages/login/ChangePassword.tsx)：认证字段、密码长度和确认一致性。
- [账户](../../apps/web/src/pages/accounts/AccountsPage.tsx)、[角色](../../apps/web/src/pages/roles/RolesPage.tsx)：创建、编辑与重置密码，保留角色选择和状态。
- [班级](../../apps/web/src/pages/classes/ClassesPage.tsx)、[学生](../../apps/web/src/pages/classes/components/ClassStudents.tsx)：名称、学号、备注与原文草稿。
- [出勤更正](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx)：可选缺勤原因；改为出勤时仍清空原因。

## 验证方式

[Web 单元测试](../../apps/web/test/modernization.test.ts)验证契约适配和错误节点的动态换语；[浏览器回归](../../tests/browser/modernization.spec.ts)使用模拟 API 检查字段提示、无效输入不写请求、草稿保留与桌面/移动布局，不证明服务端鉴权或数据库行为。

运行 `pnpm --filter @halfacre/web test`；启动 Web 后运行 `pnpm exec playwright test tests/browser/modernization.spec.ts`。环境、截图与真实数据库边界见[测试指南](../development/testing.md)。`pnpm lint` 防止缺少 `noValidate` 或重新引入原生必填/最小长度/格式约束。

## 维护清单

- 输入规则变化先改共享契约，再核对所有字段和完整提交解析。
- 保留标签关联、错误播报、必填语义与首个错误聚焦；不要靠浏览器气泡补回校验。
- 覆盖错误换语、原文草稿、关闭重开与同步写锁；公共间距由 Ant 适配样式维护。
- 同步消费者模块、开发规范、组件目录与实际测试结果。
