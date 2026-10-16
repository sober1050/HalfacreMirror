# 加载、错误与空状态

[文档导航](../README.md) · [前端公共能力](README.md)

## 职责与边界

反馈组件基于 Ant Design `Alert`、`Spin`、`Empty`，统一常见信息的样式和可访问语义，均由调用者传入当前状态。它们不请求接口、不重试网络、不记录错误，也不决定状态切换。

源码：[`components/index.tsx`](../../apps/web/src/components/index.tsx)。品牌相关组件另见[品牌与图标](branding.md)。

[ErrorContent](../../apps/web/src/components/ErrorContent.tsx)接收 AppError，翻译 code、首个字段问题和行号，未知码或字段使用安全兜底；文本不以 HTML 注入。

## 公开接口

| 组件           | 参数                                               | 生成的语义                                                                        | 实际消费者                                                 |
| -------------- | -------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `ErrorContent` | 必填 `error: AppError`                             | 按当前语言渲染机器错误，未知 code/field 安全兜底；无网络副作用                    | 字段规则、ErrorNotice、message 反馈                        |
| `ErrorNotice`  | 必填 `message: AppError`；可选 `retry: () => void` | `role="alert"`；当前语言的失败标题；有回调才显示“重试”                            | `DataTable`、`AppShell`、`LoginPage`、各管理/班级/点名表单 |
| `LoadingPage`  | 无                                                 | `role="status"`、名称“正在加载”，全页 `Spin` 与提示                               | `ApplicationRoutes` 的首次会话加载                         |
| `EmptyState`   | 必填 `description: string`                         | `Empty.PRESENTED_IMAGE_SIMPLE` 与简短空状态；没有按钮、请求状态或独立 live region | `DataTable.emptyDescription`、班级与随机点名选择器         |

使用 `LoadingPage` 表示整个应用尚未准备好；列表局部加载使用 `DataTable.loading`，避免替换掉可继续操作的全页内容。使用 `EmptyState` 表示真正的空结果，以“暂无班级”“无匹配结果”等短语区分未创建与查询无匹配；不附操作教程或权限解释。错误提示不能被空状态掩盖。

页内提示直接使用 Ant `Alert`，错误使用 `ErrorNotice`；两者通过[公共样式](../../apps/web/src/styles/antd-overrides.css)共享 `--glass-control` 半透明中性底与 `--glass-border` 低对比边线，不再按类型铺整块实色背景。保留状态图标颜色、错误内容、`role="alert"` 及补齐/重试操作；长标题和描述允许换行，720px 及以下的带描述提示将操作放在正文下方，避免英文按钮挤窄内容。它们嵌套在面板或弹层中，不额外叠加模糊和阴影。普通状态标签和出勤统计也沿用玻璃底，语义色用于图标、文字或数字。

顶部成功/失败消息继续通过 `App.useApp().message` 发出。Ant 6 的实际表面节点是 `.ant-message-notice`，公共样式在这一层使用 `--glass-elevated`、`--glass-blur` 和单层柔和阴影。反馈表面与其他控件一起遵守减少透明度、高对比及无模糊支持的降级变量，不能在业务页面写死状态背景。

## 使用示例

实际接入见[ClassesPage](../../apps/web/src/pages/classes/ClassesPage.tsx)：useRemoteList 提供 items/loading/error，error 非空时传给 ErrorNotice，retry 调用 reload；没有错误且读取完成的空数组才显示 EmptyState。组件参数表给出完整输入，查询与清错仍由页面负责。此处引用可构建消费者，不另提供独立执行示例。

## 状态与副作用

- `retry` 是普通事件回调，没有 await、异常捕获或按钮 pending 状态；调用者应像 `useRemoteList.reload()` 一样在自身边界内处理失败。需要防重复提交时由业务持有同步锁与禁用状态。
- `ErrorNotice.message` 为机器错误对象，由 ErrorContent 在当前语言下解释。未知异常使用 normalizeError 转换；禁止把 Error 或已翻译字符串直接作为错误状态保存。
- 组件不会自动隐藏提示、清除错误或定时重试。`EmptyState` 也不判断某次读取是否真正成功。
- 全局初次加载外的状态应保留已有业务容器、导航和有用数据；`useRemoteList` 读取失败时会保留此前成功的数组，具体展示由页面决定。

## 真实消费者

- [ApplicationRoutes](../../apps/web/src/routes/index.tsx)仅在初次会话加载时使用 `LoadingPage`；登录后的凭据续期保留当前业务树，临时恢复失败由壳的 `ErrorNotice` 显示。
- [`DataTable/index.tsx`](../../apps/web/src/components/DataTable/index.tsx)、[`AppShell.tsx`](../../apps/web/src/layouts/AppLayout/AppShell.tsx) 和 [`LoginPage.tsx`](../../apps/web/src/pages/login/LoginPage.tsx) 呈现 `ErrorNotice`。
- [`ClassesPage.tsx`](../../apps/web/src/pages/classes/ClassesPage.tsx)、[`ClassStudents.tsx`](../../apps/web/src/pages/classes/components/ClassStudents.tsx) 与 [`AttendanceSession.tsx`](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx) 组合空结果、请求失败与重试。
- [`RoleResourcesDrawer.tsx`](../../apps/web/src/pages/roles/RoleResourcesDrawer.tsx) 的失效资源、缺少上级与功能配置缺项使用 warning Alert；[`StudentImportModal.tsx`](../../apps/web/src/pages/classes/components/StudentImportModal.tsx) 的预览校验列表使用 error Alert，保留行号、前十条错误和额外错误数量。

## 验证方式

[三语单元测试](../../apps/web/test/modernization.test.ts)直接渲染同一错误对象验证换语；[协议测试](../../apps/web/test/api-client.test.ts)验证无效服务端错误不会进入展示层。

[`classes.spec.ts`](../../tests/browser/classes.spec.ts) 覆盖列表读取失败/重试，[`attendance.spec.ts`](../../tests/browser/attendance.spec.ts) 覆盖保存失败反馈；全页和导航状态的消费者在 [`workspace.spec.ts`](../../tests/browser/workspace.spec.ts)。按改动选择对应文件，以下为班级反馈路径。

按变更选择 Web 类型检查、纯测试和对应浏览器消费者；环境与运行入口见[测试规范](../standards/testing.md)及[命令目录](../operations/commands.md)。真实业务用例与模拟 API 用例的证据边界分别报告，测试链接不表示本次执行结果。

## 维护清单

1. 区分尚未创建、查询无匹配、加载中和请求失败，避免错误被空状态掩盖。
2. 检查有/无重试按钮、长错误文案和窄屏换行。
3. 保留 `alert` / `status` 等可访问语义；生命周期修改同步核对[会话与 HTTP](session-http.md)。
4. 让调用者继续负责清错、重试、取消与写入锁，不把业务请求移入反馈组件。
5. 桌面与窄屏检查授权警告、列表/表单错误、导入多行错误和成功/失败消息；检查背景与边线的实际计算值、三语换行及透明度/对比度降级。Ant 升级时重新确认消息的实际表面节点，不能仅凭 CSS 选择器存在认定已适配。
