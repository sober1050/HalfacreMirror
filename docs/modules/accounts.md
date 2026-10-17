# 账户管理

[文档首页](../README.md) · [模块目录](README.md) · [角色与资源授权](roles-authorization.md)

## 职责与边界

### 职责和归属

账户是全局管理资源，由管理员或具备账户创建 API 资源的受委派账户创建；没有公开注册和删除账户接口。停用是当前撤销账户访问的操作。`accounts` 保存身份、密码摘要和状态，`account_roles` 保存角色关联；教师的班级和点名另按账户归属隔离。

真实入口为 [AccountsPage](../../apps/web/src/pages/accounts/AccountsPage.tsx)、[路由入口](../../apps/api/src/modules/identity/routes.ts) 的 `/api/accounts` 路由、[身份服务](../../apps/api/src/modules/identity/services/service.ts) 的管理快照与账户用例、[身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts) 的账户查询和可管理范围检查，以及 [共享契约](../../packages/contracts/src/index.ts)。

## 代码入口

账户列表通过公共 `DataTable` 的列配置与数据源呈现，筛选、表单和标签使用 Ant Design；清晰内容面板、弹窗与语义状态反馈沿用[公共组件](../frontend/README.md)，账户管理规则和权限边界不变。

| 入口                                                                       | 当前消费者与责任                                                        |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [AccountsPage](../../apps/web/src/pages/accounts/AccountsPage.tsx)         | Application 的 accounts 路由；账户列表、角色选择与操作表单              |
| [路由入口](../../apps/api/src/modules/identity/routes.ts)                  | Web 提交的账户 HTTP 路由、写入事务和密码派生顺序                        |
| [身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts) | listAccountsPage 分页查询、完整账户读取、角色可分配范围与最后管理员检查 |
| [共享契约](../../packages/contracts/src/index.ts)                          | 前端表单和服务器共同消费输入 schema、Account/Role 类型                  |

[身份用例](../../apps/api/src/modules/identity/services/service.ts) 组合账户修改与审计，Web 使用[账户 API](../../apps/web/src/api/accounts.ts)；[角色显示适配](../../apps/web/src/common/roles.ts)区分内建 code 和用户自定义名称。

## 业务规则与流程

### 前端工作流与扩展点

`AccountsPage` 通过 [usePagedList](../../apps/web/src/hooks/usePagedList.ts) 读取并校验账户分页结果，角色选择器仍读取完整角色列表；搜索/状态只更新草稿，提交查询或重置才请求。排序与翻页沿用最近提交的查询条件，由服务器返回当前页和匹配总数，不对当前页再次本地排序或切片。创建、修改和重置密码表单使用 Ant Design `Form` / `Form.Item`，通过公共 `contractRule` 复用共享 schema，在字段下展示随当前界面语言变化的校验错误；`noValidate` 禁用浏览器默认提示。保存前仍解析完整输入，服务端错误通过 `ErrorNotice` 保留。保存后重查最近提交条件，修改当前账户后刷新 SessionProvider。

表单字段由 `Form` 管理，页面持有初始化草稿、编辑目标、错误和同步提交锁；关闭或切换目标时重新建立表单，避免沿用旧字段错误。角色选择使用独立接口提交完整数组，资料编辑只提交显示名。

编辑表单将登录名作为只读业务字段展示；不在导语、表尾或字段旁显示开户、授权或密码规则教程。角色选择保留用户自填描述，内建角色功能说明不展示。

停用/启用确认框使用独立状态接口提交目标状态；密码重置使用独立确认表单。Role.assignable 与 Account.manageable 仅用于前端可操作提示，服务端仍执行相同边界。

## 数据与接口

### API

| 方法与路径                                     | 权限                                        | 输入                                           | 成功响应                                                   |
| ---------------------------------------------- | ------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------- |
| `GET /api/accounts`                            | 对应查询 API 资源                           | 可选 `search`、`status=active\|disabled`       | `200 Account[]`                                            |
| `GET /api/accounts/page`                       | 对应查询 API 资源                           | `search`、`status`、`page`、`pageSize`、`sort` | `200 { items: Account[], total, page, pageSize }`          |
| `POST /api/accounts`                           | 对应操作 API 资源                           | `{ username, displayName, password, roleIds }` | `201 Account`                                              |
| `PATCH /api/accounts/:id`                      | 资料编辑 API 资源与目标范围                 | `{ displayName }`                              | `200 Account`                                              |
| `PUT /api/accounts/:id/roles`                  | 角色绑定 API 资源与目标/新角色范围          | `{ roleIds }`                                  | `200 Account`                                              |
| `PUT /api/accounts/:id/status`                 | 状态 API 资源与目标范围                     | `{ status }`                                   | `200 Account`                                              |
| `POST /api/accounts/:id/reset-password`        | 对应操作 API 资源，另检查目标               | `{ password }`                                 | `200 { ok: true }`                                         |
| `GET /api/roles`                               | 对应角色查询 API 资源                       | 可选 `search`                                  | `200 Role[]`，供账户角色选择器消费                         |
| `GET /api/accounts/:id/sessions`               | accounts.sessions 对应接口及目标范围        | 无业务 body                                    | `200 SessionDevice[]`                                      |
| `DELETE /api/accounts/:id/sessions/:sessionId` | accounts.revoke-sessions 对应接口及目标范围 | 指定终端 ID                                    | `{ ok: true }` 或 `202 { operationId, status: 'pending' }` |
| `POST /api/accounts/:id/logout-all`            | accounts.revoke-sessions 对应接口及目标范围 | 无业务 body                                    | 已完成或同上 pending                                       |

账户行的“登录设备”仅在点击后加载，撤销操作另需独立按钮能力；普通角色不会因新增按钮自动获授。[终端抽屉](../frontend/session-devices.md)显示终端摘要、当前设备、活动时间和有效期。管理员请求下线通过同事务审计与 outbox 发布，pending 表示处理中，不宣称已下线；完成结果以 Redis 应用及再次查询终端列表为准。个人终端入口使用[认证接口](authentication.md)，不要求账户管理菜单。

身份变更成功响应包含 `X-Identity-Revision` 和 `X-Identity-Sync: applied|pending`。pending 的业务保存已提交，浏览器保留成功结果并显示精简同步状态，不自动重复提交。当前会话资源树可能在下次 `/me` 才反映新投影；服务端始终按 Redis 当前关系鉴权。

`Account` 包含 `id, username, displayName, status, roleIds, roles, createdAt, manageable`；`roles` 包含稳定的 `id/code/name/builtIn`；`createdAt` 为 UTC ISO 字符串，由[公共 formatter](../frontend/date-time.md)按客户端时区展示完整创建时间，所有语言使用同一格式且不显示时区标签。返回不包含 `passwordHash`。`Role` 结构见 [角色管理](roles-authorization.md)。

### 输入与查询语义

- `username` trim 后为 3–40 位，只允许英文字母、数字、点、下划线、短横线，保存前转小写；创建后无修改登录名接口。
- `displayName` trim 后 1–60 位并拒绝 NUL，非法字符以 `400 VALIDATION_FAILED` 的字段问题返回；新建/重置密码 12–128 位且不 trim；`roleIds` 是最多 30 个雪花 ID 字符串，可为空，持久化时去重。
- 创建 body 使用 `z.object`；资料、角色、状态更新使用独立严格 schema，未知字段被拒绝，不能把角色或状态塞进资料 PATCH 绕过独立授权。
- 列表 query 使用严格 schema：拒绝未知键、重复成数组的键、非法 status。`search` trim、最多 200 位、拒绝 NUL；空字符串等同不筛选。完整数组端点只接收 `search/status`，分页字段仅属于 `/api/accounts/page`。
- 搜索在 PostgreSQL 对登录名和显示名的拼接文本执行不区分大小写的字面子串匹配，转义 `%`、`_`、`!`；`status` 与搜索取交集。
- 分页 query 使用[身份契约](../../packages/contracts/src/identity.ts)的 `listAccountsPageQuerySchema`；`page` 默认 1、上限 1000000，`pageSize` 默认 10、上限 100，均为正整数。`sort` 为按优先级排列的逗号分隔条件，例如 `status:asc,teacher:desc`，方向只能为 `asc/desc`，最多 5 个不重复字段；未知字段、非法方向及重复字段返回 `400 VALIDATION_FAILED`。
- 可排序字段为 `teacher`（数据库显示名）、`roles`（关联的有效角色数量）、`status`（账户状态）和 `createdAt`（创建时间）。未传排序条件时按创建时间升序；所有排序末尾追加账户 ID 升序，避免相同字段值跨页时产生不稳定顺序。关联角色仍按 code 升序返回。
- PostgreSQL 先按同一过滤条件计算总数，再执行排序、`LIMIT/OFFSET` 取得当页；只为当页账户装配角色数据。超出末页的请求收敛至最后一页，空结果为 `items=[]/total=0/page=1`；返回页码是实际页码。完整数组端点和内部 `findAccount` 不受分页截断。

## 权限与异常

### 事务和权限范围

创建/重置在计算密码摘要前先认证权限，摘要计算完成后仍通过 `mutate` 重新认证。`mutate` 在事务内取得 [安全锁](../backend/authorization.md)，然后执行角色和目标账户校验。

非管理员只能操作当前资源能力不超过自己的角色，且不能操作 `admin` 角色。更改账户或重置密码前，`assertManageableAccount` 会检查目标现有全部角色；创建/重新分配时，`assertAssignableRoles` 也检查新角色。账户列表的读取本身没有按“能否编辑”缩小范围，不能把页面按钮的可用状态理解为列表行过滤。

角色绑定或状态更新事务确认至少还有一个 `active` 的管理员；若没有则 `409 LAST_ADMIN` 回滚，包含此前的账户更新及角色替换。停用和密码重置在同一事务推进账户 credentialRevision 并记录 outbox；Redis 应用该版本后，旧终端及期间轮换的凭据失效。重新启用不回退版本，也不复活旧会话。

| 错误                    | 触发条件                                                      |
| ----------------------- | ------------------------------------------------------------- |
| `400 VALIDATION_FAILED` | 输入或路径格式不符合 schema                                   |
| `400 INVALID_ROLES`     | 数组含不存在的角色                                            |
| `403 FORBIDDEN`         | 缺少接口权限、目标/分配角色超过操作者权限，或公共来源检查失败 |
| `404 NOT_FOUND`         | 目标账户不存在                                                |
| `409 ALREADY_EXISTS`    | 登录名唯一约束冲突                                            |
| `409 LAST_ADMIN`        | 更新后将没有启用的管理员                                      |

另有 [认证与通用错误](../backend/runtime.md#错误与响应)。权限修改按 Redis 已应用的关系生效；数据库提交到发布之间允许延迟，不阻断同期请求。管理范围读取在一致数据库快照中比较操作者与目标，写入在同一持锁事务重新校验，不能把 Redis 旧管理员标志与新数据库资源混用。

指定终端撤销在写入审计和 outbox 前还核对 Redis 中该终端的账户归属；应用事件时重新核对并原子清理会话、当前凭据和设备索引。全部撤销清空设备索引并推进注销代数；已不存在的终端允许幂等完成，属于其他账户的终端返回 404，不记录成功的撤销请求。

## 使用与扩展

表格的外部边框由页面容器提供；列顺序、左右固定、宽度和显隐通过[公共列设置](../frontend/data-table.md)管理，按账户与表格用途保存到浏览器。表格查询、排序条件和分页交给 `/api/accounts/page` 执行；账户状态仍在查询区提交，表头不额外过滤当前结果。服务端返回的账户总数显示在公共分页区，零条或单页仍保留统计与禁用的翻页按钮。写入规则保持在业务页面与身份用例。

增加账户字段时检查 schema、共享输入与响应、`listAccounts/listAccountsPage` 共享的 select、排序白名单、创建和更新路由，以及页面创建、资料编辑、角色分配与状态切换提交路径。若改变密码或会话行为，连同 [身份认证](authentication.md) 和数据库种子处理一起检查。

内部调用账户操作时复用 mutate 回调的 OperationContext 和防越权检查；当前连接只在模块内部解析，不能经公开接口传递 tx。账户资料 PATCH 只提交 `displayName`；角色分配和状态切换分别使用 `/roles` 与 `/status` 的 PUT，不能通过资料 PATCH 携带角色或状态绕过独立权限。真实组装方式见 `AccountsPage`。

### 成功接入与边界场景

以下为说明性调用流程，不是独立可执行示例；HTTP 写入沿用本页的会话、权限和来源检查要求。

| 场景               | 真实调用与结果                                                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 创建教师账户       | 具有账户创建 API 资源且可分配目标角色的操作者，向 `POST /api/accounts` 提交合法的 `username/displayName/password/roleIds`。收到 `201 Account` 后，`AccountsPage` 关闭创建表单并重查账户列表；响应不包含密码摘要。 |
| 不能停用最后管理员 | 向 `PUT /api/accounts/:id/status` 提交 `{ status: 'disabled' }`，若会使系统没有启用管理员，则返回 `409 LAST_ADMIN`。状态、凭据版本、审计及待同步记录在同一事务回滚，页面应显示错误而非提前移除该管理员。          |

## 验证方式

### 已有测试

[integration.test.ts](../../apps/api/test/integration.test.ts) 包含字面搜索与状态组合、输入验证、委派管理者防越权、并发降权保留管理员、最后管理员回滚、停用与重置密码的会话撤销。[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 检查账户页面手动提交查询、清空/重置和迟到响应。运行要求见 [测试指南](../standards/testing.md)。

[list-pagination.test.ts](../../apps/api/test/list-pagination.test.ts) 在独立数据库验证账户全量 SQL 多条件排序后分页、同条件计数、页码收敛、权限与旧数组接口完整性；[pagination.test.ts](../../packages/contracts/test/pagination.test.ts) 检查分页和排序参数契约。[ui.spec.ts](../../tests/browser/ui.spec.ts) 使用分页响应检查查询参数延续、排序后回第一页、服务端返回顺序直接呈现及迟到排序响应保护。

运行 `pnpm test:integration` 验证真实 HTTP 与数据库，运行 `pnpm test:browser:isolated` 验证本页链接的浏览器场景。隔离运行器创建自有临时库、服务和凭据，结束后只清理本作业资源；不复用开发数据库。执行范围和环境要求见[测试规范](../standards/testing.md)。

当前没有独立的 AccountsPage 组件单元测试；浏览器用例也不等于穷举全部表单失败与权限组合。

## 维护清单

- 字段变更同步账户 schema/迁移、共享创建与更新 schema、完整/分页账户查询呈现和创建、资料编辑、角色分配与状态切换提交路径。
- 授权或停用行为变化同步角色可分配检查、最后管理员保护、会话撤销和[角色授权](roles-authorization.md)/[身份认证](authentication.md)文档。
- 搜索、排序或返回结构变化同步列表消费者和对应服务端/浏览器测试，补齐本页接口表与错误说明。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [后端授权](../backend/authorization.md)
