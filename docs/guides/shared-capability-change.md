# 修改公共组件或服务

[文档导航](../README.md) · [场景指南](README.md) · [前端公共能力](../frontend/README.md) · [后端公共能力](../backend/README.md)

## 适用场景与前置阅读

用于调整多个页面消费的组件、Hook、HTTP/会话服务，或后端公共能力。先从能力索引找到现有职责，再读其公开接口、消费者和测试。业务专属导出仍归对应模块；仅为一个页面使用的变化，先留在该页面，不顺手泛化成新公共框架。

公共修改的完成标准是所有现有消费者继续满足契约，新增行为有明确默认值和失败边界，文档与验证同步。按[编码规范](../standards/coding.md)、[界面规范](../standards/ui.md)和[文档标准](../standards/documentation.md)执行。

## 接入步骤

### 1. 沿消费者确认实际责任

从公开入口搜索 import 和调用，而不是仅搜函数声明；核对参数默认值、状态所有者、清理逻辑、CSS 和测试。记录此次要保持或改变的行为，选最小受影响接口。无需为未来可能需求增加开关、泛型层或依赖。

例如 [DataTable 入口](../../apps/web/src/components/DataTable/index.tsx)负责呈现、列偏好和交互，[model.ts](../../apps/web/src/components/DataTable/model.ts)负责纯投影与偏好处理，[usePagedList](../../apps/web/src/hooks/usePagedList.ts)拥有服务器查询生命周期，业务页拥有编辑与写请求。调整表格不应把业务 API 或写入锁搬进组件。

后端模块间调用先读[模块公共能力](../backend/module-capabilities.md)；保持 `public.ts`、装配注入、表所有权和当前事务边界。涉及跨模块行为按[跨模块修改](cross-module-change.md)处理。

数据库分批插入的接入步骤见[批量插入指南](batch-insert.md)。修改 `insertInBatches` 时同时检查学生导入和点名快照两个真实消费者，保持业务显式批大小、整批校验和调用方事务责任；参数与适用边界以[数据库能力](../backend/database.md#分批插入)为准。

### 2. 一次覆盖接口和调用方

对新增参数写明必填/默认、状态由谁控制、何时生效以及失败行为；保持已有默认行为，必要变化同步全部调用方。公共样式集中修改，不在各业务页补同一套覆盖。

表格变化同时核对工具栏、外部筛选、行操作、排序/列设置、分页与固定列遮挡；服务器模式仍原样呈现当前页，本地模式仍对完整记录投影。弹窗变化同时检查关闭入口、busy 与 children 禁用、草稿重置和原生全屏容器，见[表格](../frontend/data-table.md)与[弹窗](../frontend/modal.md)。

HTTP/会话变化同时检查[请求层](../../apps/web/src/api/client.ts)、[SessionProvider](../../apps/web/src/stores/session.tsx)、领域 API 和页面。请求泛型不等于运行时校验，session generation 不等于资源取消；旧 401、旧成功响应和当前读取失败分别验证；双 token 轮换另核对同源认证锁、恢复后的有限重发、Cookie 迟到回包与跨标签页身份切换。接口说明见[会话与 HTTP](../frontend/session-http.md)。

### 3. 按实际消费者选择验证

| 修改点                    | 主要证据入口                                                                                                                                         | 不能由它单独证明的事情           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| 表格投影、列顺序、缓存    | [data-table.test.ts](../../apps/web/test/data-table.test.ts)                                                                                         | 桌面/手机视觉和真实服务器分页    |
| 表格交互与布局            | [ui.spec.ts](../../tests/browser/ui.spec.ts)                                                                                                         | 模拟 API 未验证数据库排序或授权  |
| 真实列表与资源切换        | [classes.spec.ts](../../tests/browser/classes.spec.ts)、[workspace.spec.ts](../../tests/browser/workspace.spec.ts)                                   | 不覆盖所有公共能力的独立单元边界 |
| HTTP 机器错误、旧身份 401 | [api-client.test.ts](../../apps/web/test/api-client.test.ts)、[session-coordinator.test.ts](../../apps/web/test/session-coordinator.test.ts)         | 每个页面的迟到写回保护           |
| 字段、动态翻译与时间      | [modernization.test.ts](../../apps/web/test/modernization.test.ts)、[modernization.spec.ts](../../tests/browser/modernization.spec.ts)               | 真实服务器授权与数据库事务       |
| 全屏弹窗或快捷键          | [random-roll-call-errors.spec.ts](../../tests/browser/random-roll-call-errors.spec.ts)、[attendance.spec.ts](../../tests/browser/attendance.spec.ts) | 其他页面的无障碍和失败恢复       |
| 服务器排序或共享事务      | [list-pagination.test.ts](../../apps/api/test/list-pagination.test.ts)、[integration.test.ts](../../apps/api/test/integration.test.ts)               | Web 的交互和视觉                 |

运行与变化匹配的类型检查、纯测试和浏览器/数据库验收，安全入口见[测试规范](../standards/testing.md)与[命令目录](../operations/commands.md)。已通过后仅在新修改、失败或未解决疑点出现时扩大验证，不为文档排版变化启动数据库。

### 4. 更新使用说明与索引

按[能力模板](../templates/capability.md)同步职责、公开接口、使用示例、状态副作用、真实消费者、验证方式和维护清单。示例交代 import、上下文及结果；节选标明未独立执行。只有真实执行过的完整示例才标为已验证。

公共接口变化要同步消费者模块文档、相关规范和能力索引；只实现内部调整且契约未变时，按文档标准说明例外理由，不虚构行为变化。前端体验和后端安全责任不能因文档合并而丢失。

## 失败与边界

- 读取取消、卸载、换账户、换班级、旧成功/旧失败回包分别检查；写请求取消不表示服务器回滚。
- 首次加载、刷新保留旧数据、失败重试和真正空结果分别显示；错误不能被空态遮盖。
- 新参数不能让调用方误以为组件会自动禁用 children、清草稿、重试或授权；这些行为必须在接口中明确归属。
- 三语切换保留当前排序、草稿和错误；拒绝存储时列设置与语言仍可在当前页面使用。
- 公共视觉检查桌面/移动、长英文、日文、键盘、输入法、减少动效、减少透明度/高对比；不能仅凭 CSS 规则存在认定实际观感正确。

## 验收与交付

确认所有消费者使用兼容的接口，受影响成功与失败路径通过相应验证，公开文档无旧参数或失效路径。运行 `pnpm docs:check` 并检查最终 diff；有 UI 变化附桌面与移动验证。交付分别列出行为变化、文档更新、本次实际检查、跳过项和迁移要求，不将测试文件列表当作通过结果。
