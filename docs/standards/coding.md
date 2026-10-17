# 编码与协作规范

[文档导航](../README.md) · [功能接入](../guides/crud-page.md) · [测试与验收](testing.md)

## 语言、命名和依赖

- 业务代码使用 TypeScript / TSX，遵守[严格类型配置](../../tsconfig.base.json)。新函数和变量使用 camelCase，组件使用 PascalCase，Hook 使用 `use` 前缀。
- [Prettier 配置](../../.prettierrc.json)使用单引号、尾逗号、100 目标行宽，沿用两空格缩进和分号。类型检查、格式检查和 ESLint 是不同验证；运行 `pnpm lint` 检查 Hooks 与异步使用，运行 `pnpm boundaries:check` 检查依赖方向和数据库外键禁令。
- API 使用 NodeNext 和 ESM，相对 TypeScript 模块导入沿用 `.js` 后缀；Web 使用 Bundler 解析。共享契约通过 `@halfacre/contracts` 导入。
- 按职责命名模块和函数。先查现有能力，再决定扩展公共接口或新增业务实现；引入依赖时说明必要性并同步锁文件。
- 面向用户的系统文案通过翻译 key 覆盖简体中文、英文和日语，禁止在状态中保存已翻译的错误文案；业务标识、权限码和代码命名保持稳定英文，显示名称与机器标识分开。

## 界面与表单

布局、公共组件组合、表单校验和界面文案统一遵守[界面规范](ui.md)。参数和生命周期查[前端能力](../frontend/README.md)，完整开发步骤查[CRUD 主线](../guides/crud-page.md)。

## 请求、查询与异步状态

- 浏览器业务请求经过 `request`；登录、续期、退出等认证操作通过 `authenticationApi` 进入会话协调器，使用原始传输避免递归续期。服务器表格使用 `usePagedList`，完整数组选择器使用 `useRemoteList`。服务器表格的查询、全量排序与分页由接口实施，不能把已加载当页处理冒充全量查询；随机点名历史和登录设备是完整数组的本地表格消费者。
- 列表区分输入草稿和已提交条件；点击查询或回车时提交，刷新和保存后重查已提交条件。账户、角色、学生、出勤历史/明细和审计统一采用此规则，排序与翻页沿用已提交过滤条件。
- 用 `URLSearchParams` 编码查询。切换班级、记录或账户时，隔离表单状态并取消旧读请求；对无法取消的写请求回包检查当前组件或身份仍有效。
- 防重复写入应有同步锁或服务端幂等依据，不能只依赖异步渲染后的禁用状态。快捷键需避开输入、输入法、弹窗、组合键和长按重复。

细节见[HTTP 与会话](../frontend/session-http.md)、[远程列表](../frontend/remote-list.md)。

## API、数据与权限

输入 schema 和响应类型先在[共享契约](../contracts/README.md)定义；服务端再次验证。只返回声明的响应字段，避免直接暴露数据库行。

业务 routes 只适配 HTTP，简单查询和写入同样通过本模块 service；不直接调用仓储、模型、数据库连接或内部会话存储。module 只装配，公开业务 capability 复用服务。分层职责及统一身份事务入口的明确边界见[后端架构](../architecture/backend.md)，由 `pnpm boundaries:check` 配合源码评审验证。

写操作沿现有 `mutate` 事务入口完成鉴权和持久化；具体例外与锁规则以[权限与事务](../backend/authorization.md)为准。班级、学生、点名数据从登录账户取得归属，管理员同样受限；请求体不能指定或修改归属。账户、角色管理则遵循授权管理规则。

新增顺序编号 SQL 迁移，并同步 Drizzle schema、种子策略和测试。禁止模块内及跨模块数据库外键、级联、自动置空和对应触发器；关联存在性、删除清理与历史引用置空由应用用例在同一事务内显式完成。已执行迁移受 checksum 校验，保留原始文件内容。删除源学生或班级不应破坏点名快照。详见[数据库](../backend/database.md)。

## 提交与交付

开始和结束时检查 `git status --short`。保留已有工作、临时产物和无关文件；只暂存任务明确涉及的路径。使用 Conventional Commits，例如 `feat: add attendance roll call and history`，仅在用户要求时提交或推送。

PR 或交付说明先写行为变化，再写文档更新、验证结果、跳过项和迁移要求；界面变更附桌面与移动端截图。PR 使用[仓库模板](../../.github/pull_request_template.md)，有相关 Issue 时关联，不强制 Issue 编号。

文档是业务交付的必需部分，按[文档开发与交付标准](documentation.md)执行。新业务缺少对应模块文档、必需章节未完成或检查失败时，不得宣称完成；代码、消费者、验证与文档必须在同一次交付中同步。
