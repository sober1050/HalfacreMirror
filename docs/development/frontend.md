# 前端开发指南

[文档导航](../README.md) · [功能接入](adding-feature.md) · [组件目录](../components/README.md)

## 从班级页面接入

以[ClassesPage](../../apps/web/src/pages/classes/ClassesPage.tsx)与[ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx)为真实消费者：页面组合公共表格、弹窗和请求能力；专属名册与文件能力保存在当前页面目录。新增业务先定义共享输入与响应，再集中添加 API 函数和受保护路由，不能把请求路径散落到按钮事件中。

页面框架提供 BusinessPage，页面只组合业务内容。所有页面与弹窗遵守[界面文案强规范](conventions.md#界面文案强规范)：业务界面展示操作、业务数据和必要状态，功能介绍、教程和机制说明留在文档；登录页左侧品牌展示按规范中的明确例外维护。表格、工具栏、分页和行操作按[表格约定](../components/data-table.md)共同使用；复杂页面行为归专属 Hook，跨页面行为才进入公共 hooks。

## 状态与异步

输入草稿和已提交查询分离，保存后刷新已提交条件；导入成功后保留已记录的筛选重置行为。切换身份、班级或记录时取消旧读请求，无法取消的写回包仍验证身份和资源；同步防重入锁不能仅靠按钮 loading 替代。

会话在 stores，草稿和弹窗在页面，随机点名进度在浏览器新版本命名空间。翻译变化不能改变页面 key，不能清空选择、草稿或抽取历史。

## 翻译、错误与时间

系统文案使用完整翻译句和插值，同时维护中英日资源及无障碍名称。菜单和内建角色用稳定机器标识翻译，姓名、班级、备注和自定义角色保持原文。

错误保存机器对象，使用[错误适配](../../apps/web/src/common/errors.ts)在渲染时解释；不得存放 Zod message 或服务端自然语言。日期通过[公共 formatter](../../apps/web/src/hooks/useFormatters.ts)，不写固定 zh-CN 或手工时差。

表单遵守[输入校验规范](conventions.md#表单与输入校验)，通过 Ant `Form` / `Form.Item` 和[契约规则适配](../components/form-validation.md)展示字段错误，显式关闭浏览器原生校验。保留回车提交、首个错误聚焦和错误随当前语言更新。

Excel 导出捕获启动时的语言；导入识别所有支持的表头别名，不能依赖当前 UI 语言，具体见[文件处理](../modules/student-transfer.md)。

## 样式与验证

统一设计 token、Ant Design 主题与 CSS 变量；页面样式有明确作用域，公共 `.ant-*` 适配集中维护。保留黑白内容层、玻璃导航、功能与语义色，以及随机舞台主题。

运行[测试命令](commands.md)，检查真实桌面、手机、长英文、日文、全屏弹层、焦点、输入法和减少动效。新能力按[公共模板](../templates/capability.md)交付参数、状态、消费者和失败边界；只有真实执行的示例可称已验证。
