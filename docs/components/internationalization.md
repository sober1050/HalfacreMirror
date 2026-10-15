# 三语、偏好与动态文案

[文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

[locales](../../apps/web/src/locales/index.ts) 初始化 i18next，资源覆盖 zh-CN、en-US、ja-JP；[偏好入口](../../apps/web/src/stores/preferences.tsx)负责语言选择、持久化及 document 同步。首期不保存服务端偏好、不提供手动时区。姓名、班级名和自定义角色等用户内容不翻译。

## 公开接口

| 接口                              | 输入、默认值与结果                                                       |
| --------------------------------- | ------------------------------------------------------------------------ |
| `locales` / `Locale`              | 支持语言列表及联合类型                                                   |
| `LANGUAGE_KEY`                    | 当前浏览器语言偏好的 localStorage key                                    |
| `resolveLocale(saved, languages)` | 保存的有效选择优先，其次浏览器支持语言，最终回退 zh-CN                   |
| `i18n` / `t(key, params?)`        | 已初始化实例及纯翻译函数；React 消费者须订阅 useTranslation 才能即时更新 |
| `LanguageSelector()`              | 登录页和顶栏使用的语言 Select                                            |
| `useDocumentLanguage()`           | 同步 html.lang 和页面标题，入口调用一次                                  |
| `LocalizedText({ id, params? })`  | 按完整 key 和参数渲染订阅语言的 React 内容                               |
| `localizedMessage(id, params?)`   | 返回 LocalizedText，供 Ant Design message 的可见内容即时换语             |
| `roleName(role)`                  | 内建角色按 builtIn/code 翻译名称，自定义名称和描述保持原文               |

动态消息实现见[LocalizedText](../../apps/web/src/components/LocalizedText.tsx)，角色显示见[roles](../../apps/web/src/common/roles.ts)。资源按命名空间组织在各语言 messages.json 中：[中文](../../apps/web/src/locales/zh-CN/messages.json)、[英文](../../apps/web/src/locales/en-US/messages.json)、[日文](../../apps/web/src/locales/ja-JP/messages.json)。

## 使用示例

[LoginPage](../../apps/web/src/pages/login/LoginPage.tsx)使用系统文案 key，提供登录前语言选择；[ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx)组合表单、机器错误及成功消息。[main](../../apps/web/src/main.tsx)将语言映射为 Ant Design locale，同时安装 document 同步 Hook。此处引用真实消费者，不提供未经执行的独立示例。

品牌通过 `common:brand` 显示当前语言的单行名称；内建角色名称参与翻译，系统功能说明不在界面展示。文案范围遵守[界面文案强规范](../development/conventions.md#界面文案强规范)，翻译资源不作为恢复历史介绍文案的依据。

语言选择器属于导航控件，登录页与顶栏共用 `.language-selector`：背景与边线采用共享玻璃 token，悬停与聚焦维持浅色表面，键盘聚焦保留清楚的焦点轮廓；打开下拉时当前语言保持正常文字透明度，不显示成禁用状态；不沿用业务表单的默认实体边框。浮层通过 Ant Design 的 `classNames.popup.root` 标记为 `.language-selector-popup`，沿用公共玻璃背景、边线与单层阴影。选中项及其悬停/键盘激活组合态统一使用 `--glass-selected`，避免黑色主色派生的深灰底降低文字对比。主题与实际 Ant 6 选择器的适配见[公共样式](../../apps/web/src/styles/antd-overrides.css)及[设计 token](../../apps/web/src/styles/tokens.ts)；减少透明度或高对比时沿用全局实体表面降级，不改变语言选择行为。

计数句使用 `count` 和语言对应复数 key，不能把翻译片段拼为句子。需要保持可见期间换语的 toast 使用 localizedMessage，不能在发送时固化字符串。

## 状态与副作用

i18next 拥有当前语言；localStorage 只保存用户选择。存储不可用时选择仍在当前页面生效。切换语言不更新业务组件 key，不丢弃输入、筛选、选择、错误或随机历史。业务弹窗沿用当前应用语言。

## 真实消费者

- [AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)和登录页提供选择器。
- [角色页](../../apps/web/src/pages/roles/RolesPage.tsx)使用稳定角色标识翻译；用户自定义名称不变。

## 验证方式

[modernization.test.ts](../../apps/web/test/modernization.test.ts)验证语义 key、插值、偏好、真实计数句及错误对象随语言渲染；[modernization.spec.ts](../../tests/browser/modernization.spec.ts)验证三语框架、弹窗沿用应用语言、失败保留草稿和审计界面。运行 Web 测试及[隔离浏览器入口](../development/testing.md)，测试文件存在不代表本轮已执行。

## 维护清单

- 新 key 同时维护中英日语义、插值及所需复数形式。
- 检查原生组件 locale、无障碍标签、长文本和当前反馈。
- 检查登录页与顶栏语言控件的普通/聚焦态、下拉选中与激活组合态，以及减少透明度降级。
- 不能翻译用户内容或把语言切换当作重置业务状态。
- 公开参数变更同步入口、弹窗、消息、角色显示与测试。
