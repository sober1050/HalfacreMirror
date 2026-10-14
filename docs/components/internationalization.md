# 三语、偏好与动态文案

[文档导航](../README.md) · [组件目录](README.md)

## 职责与边界

[locales](../../apps/web/src/locales/index.ts) 初始化 i18next，资源覆盖 zh-CN、en-US、ja-JP；[偏好入口](../../apps/web/src/stores/preferences.tsx)负责语言选择、持久化及 document 同步。首期不保存服务端偏好、不提供手动时区。姓名、班级名和自定义角色等用户内容不翻译。

## 公开接口

| 接口                                    | 输入、默认值与结果                                                       |
| --------------------------------------- | ------------------------------------------------------------------------ |
| `locales` / `Locale`                    | 支持语言列表及联合类型                                                   |
| `LANGUAGE_KEY`                          | 当前浏览器语言偏好的 localStorage key                                    |
| `resolveLocale(saved, languages)`       | 保存的有效选择优先，其次浏览器支持语言，最终回退 zh-CN                   |
| `i18n` / `t(key, params?)`              | 已初始化实例及纯翻译函数；React 消费者须订阅 useTranslation 才能即时更新 |
| `LanguageSelector({ popupContainer? })` | 语言 Select；可指定弹层容器，全屏消费者传舞台元素                        |
| `useDocumentLanguage()`                 | 同步 html.lang 和页面标题，入口调用一次                                  |
| `LocalizedText({ id, params? })`        | 按完整 key 和参数渲染订阅语言的 React 内容                               |
| `localizedMessage(id, params?)`         | 返回 LocalizedText，供 Ant Design message 的可见内容即时换语             |
| `roleName(role)`                        | 内建角色按 builtIn/code 翻译名称，自定义名称和描述保持原文               |

动态消息实现见[LocalizedText](../../apps/web/src/components/LocalizedText.tsx)，角色显示见[roles](../../apps/web/src/common/roles.ts)。资源按命名空间组织在各语言 messages.json 中：[中文](../../apps/web/src/locales/zh-CN/messages.json)、[英文](../../apps/web/src/locales/en-US/messages.json)、[日文](../../apps/web/src/locales/ja-JP/messages.json)。

## 使用示例

[LoginPage](../../apps/web/src/pages/login/LoginPage.tsx)使用系统文案 key，提供登录前语言选择；[ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx)组合表单、机器错误及成功消息。[main](../../apps/web/src/main.tsx)将语言映射为 Ant Design locale，同时安装 document 同步 Hook。此处引用真实消费者，不提供未经执行的独立示例。

品牌通过 `common:brand` 显示当前语言的单行名称；内建角色名称参与翻译，系统功能说明不在界面展示。文案范围遵守[界面文案强规范](../development/conventions.md#界面文案强规范)，翻译资源不作为恢复历史介绍文案的依据。

计数句使用 `count` 和语言对应复数 key，不能把翻译片段拼为句子。需要保持可见期间换语的 toast 使用 localizedMessage，不能在发送时固化字符串。

## 状态与副作用

i18next 拥有当前语言；localStorage 只保存用户选择。存储不可用时选择仍在当前页面生效。切换语言不更新业务组件 key，不丢弃输入、筛选、选择、错误或随机历史。弹窗语言下拉使用和弹窗相同的容器。

## 真实消费者

- [AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)和登录页提供选择器。
- [AppModal](../../apps/web/src/components/index.tsx)在遮罩开启及全屏时提供可操作的选择器。
- [角色页](../../apps/web/src/pages/roles/RolesPage.tsx)使用稳定角色标识翻译；用户自定义名称不变。

## 验证方式

[modernization.test.ts](../../apps/web/test/modernization.test.ts)验证语义 key、插值、偏好和真实计数句；[modernization.spec.ts](../../tests/browser/modernization.spec.ts)验证三语框架、表单草稿、现有错误和审计界面。运行 Web 测试及[隔离浏览器入口](../development/testing.md)，测试文件存在不代表本轮已执行。

## 维护清单

- 新 key 同时维护中英日语义、插值及所需复数形式。
- 检查原生组件 locale、无障碍标签、长文本和当前反馈。
- 不能翻译用户内容或把语言切换当作重置业务状态。
- 公开参数变更同步入口、弹窗、消息、角色显示与测试。
