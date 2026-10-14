# 账户管理

[文档首页](../README.md) · [模块目录](README.md) · [角色与菜单授权](roles-authorization.md)

## 职责与边界

### 职责和归属

账户是全局管理资源，由管理员或具备 `accounts.manage` 的受委派账户创建；没有公开注册和删除账户接口。停用是当前撤销账户访问的操作。`accounts` 保存身份、密码摘要和状态，`account_roles` 保存角色关联；教师的班级和点名另按账户归属隔离。

真实入口为 [AccountsPage](../../apps/web/src/pages/accounts/AccountsPage.tsx)、[路由入口](../../apps/api/src/modules/identity/routes.ts) 的 `/api/accounts` 路由、[身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts) 的账户查询和可管理范围检查，以及 [共享契约](../../packages/contracts/src/index.ts)。

## 代码入口

账户列表通过公共 `DataTable` 的列配置与数据源呈现，筛选、表单和标签使用 Ant Design；清晰内容面板、弹窗与语义状态反馈沿用[公共组件](../components/README.md)，账户管理规则和权限边界不变。

| 入口                                                                       | 当前消费者与责任                                           |
| -------------------------------------------------------------------------- | ---------------------------------------------------------- |
| [AccountsPage](../../apps/web/src/pages/accounts/AccountsPage.tsx)         | Application 的 accounts 路由；账户列表、角色选择与操作表单 |
| [路由入口](../../apps/api/src/modules/identity/routes.ts)                  | Web 提交的账户 HTTP 路由、写入事务和密码派生顺序           |
| [身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts) | 路由消费的 listAccounts、角色可分配范围与最后管理员检查    |
| [共享契约](../../packages/contracts/src/index.ts)                          | 前端表单和服务器共同消费输入 schema、Account/Role 类型     |

[身份用例](../../apps/api/src/modules/identity/services/service.ts) 组合账户修改与审计，Web 使用[账户 API](../../apps/web/src/api/accounts.ts)；[角色显示适配](../../apps/web/src/common/roles.ts)区分内建 code 和用户自定义名称。

## 业务规则与流程

### 前端工作流与扩展点

`AccountsPage` 分别用 `useRemoteList` 加载账户和角色；搜索/状态只更新草稿，提交查询或重置才请求。创建、修改和重置密码表单使用 Ant Design `Form` / `Form.Item`，通过公共 `contractRule` 复用共享 schema，在字段下展示随当前界面语言变化的校验错误；`noValidate` 禁用浏览器默认提示。保存前仍解析完整输入，服务端错误通过 `ErrorNotice` 保留。保存后重查最近提交条件，修改当前账户后刷新 SessionProvider。

表单字段由 `Form` 管理，页面持有初始化草稿、编辑目标、错误和同步提交锁；关闭或切换目标时重新建立表单，避免沿用旧字段错误。角色选择提交完整数组，修改账户同时提交当前状态。

编辑表单将登录名作为只读业务字段展示；不在导语、表尾或字段旁显示开户、授权或密码规则教程。角色选择保留用户自填描述，内建角色功能说明不展示。

停用/启用确认框使用当前目标的显示名和完整角色数组提交 PATCH；密码重置使用独立确认表单。`assignable` / `canManage` 仅用于前端可操作提示，服务端仍执行相同边界。

## 数据与接口

### API

| 方法与路径                              | 权限                                     | 输入                                           | 成功响应                           |
| --------------------------------------- | ---------------------------------------- | ---------------------------------------------- | ---------------------------------- |
| `GET /api/accounts`                     | `accounts.read`                          | 可选 `search`、`status=active\|disabled`       | `200 Account[]`                    |
| `POST /api/accounts`                    | `accounts.manage`                        | `{ username, displayName, password, roleIds }` | `201 Account`                      |
| `PATCH /api/accounts/:id`               | `accounts.manage`，另检查目标/所分配角色 | `{ displayName, status, roleIds }`，三项均必填 | `200 Account`                      |
| `POST /api/accounts/:id/reset-password` | `accounts.manage`，另检查目标            | `{ password }`                                 | `200 { ok: true }`                 |
| `GET /api/roles`                        | `roles.read` **或** `accounts.manage`    | 可选 `search`                                  | `200 Role[]`，供账户角色选择器消费 |

`Account` 包含 `id, username, displayName, status, roleIds, roles, createdAt`；`roles` 包含稳定的 `id/code/name/builtIn`；`createdAt` 为 UTC ISO 字符串，由[公共 formatter](../components/date-time.md)按客户端时区展示完整创建时间，所有语言使用同一格式且不显示时区标签。返回不包含 `passwordHash`。`Role` 结构见 [角色管理](roles-authorization.md#角色管理)。

### 输入与查询语义

- `username` trim 后为 3–40 位，只允许英文字母、数字、点、下划线、短横线，保存前转小写；创建后无修改登录名接口。
- `displayName` trim 后 1–60 位；新建/重置密码 12–128 位且不 trim；`roleIds` 是最多 30 个雪花 ID 字符串，可为空，持久化时去重。
- 账户 body 使用 `z.object`，未知键在解析结果中被移除；PATCH 不是任意字段补丁，必须提交显示名、状态和完整角色数组。
- 列表 query 使用严格 schema：拒绝未知键、重复成数组的键、非法 status。`search` trim、最多 200 位、拒绝 NUL；空字符串等同不筛选。
- 搜索在 PostgreSQL 对登录名和显示名的拼接文本执行不区分大小写的字面子串匹配，转义 `%`、`_`、`!`；`status` 与搜索取交集。
- 账户按创建时间升序，关联角色按 code 升序；服务器返回整个结果数组，Web 每页显示 10 条。

## 权限与异常

### 事务和权限范围

创建/重置在计算密码摘要前先认证权限，摘要计算完成后仍通过 `mutate` 重新认证。`mutate` 在事务内取得 [安全锁](../backend/authorization.md)，然后执行角色和目标账户校验。

非管理员只能操作当前菜单集合不超过自己的角色，且不能操作 `admin` 角色。更改账户或重置密码前，`assertManageableAccount` 会检查目标现有全部角色；创建/重新分配时，`assertAssignableRoles` 也检查新角色。账户列表的读取本身没有按“能否编辑”缩小范围，不能把页面按钮的可用状态理解为列表行过滤。

更新事务替换完整角色集合，然后确认至少还有一个 `active` 的管理员；若没有则 `409 LAST_ADMIN` 回滚，包含此前的账户更新及角色替换。停用和密码重置同时删除该账户全部会话；重新启用不复活旧会话。

| 错误                    | 触发条件                                                      |
| ----------------------- | ------------------------------------------------------------- |
| `400 VALIDATION_FAILED` | 输入或路径格式不符合 schema                                   |
| `400 INVALID_ROLES`     | 数组含不存在的角色                                            |
| `403 FORBIDDEN`         | 缺少接口权限、目标/分配角色超过操作者权限，或公共来源检查失败 |
| `404 NOT_FOUND`         | 目标账户不存在                                                |
| `409 ALREADY_EXISTS`    | 登录名唯一约束冲突                                            |
| `409 LAST_ADMIN`        | 更新后将没有启用的管理员                                      |

另有 [认证与通用错误](../backend/runtime.md#错误与响应)。权限修改在后续请求按数据库现状生效。

## 使用与扩展

增加账户字段时检查 schema、共享输入与响应、`listAccounts` 的 select、创建和更新路由，以及页面创建/修改/切换状态三条提交路径。若改变密码或会话行为，连同 [身份认证](authentication.md) 和数据库种子处理一起检查。

内部调用账户操作时复用路由持有的 tx 和防越权检查。账户 PATCH 提交完整 `displayName/status/roleIds`，不要把只改状态的界面动作实现成丢失角色的部分 payload；真实组装方式见 `AccountsPage.changeStatus`。

### 成功接入与边界场景

以下为说明性调用流程，不是独立可执行示例；HTTP 写入沿用本页的会话、权限和来源检查要求。

| 场景               | 真实调用与结果                                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 创建教师账户       | 具有 `accounts.manage` 且可分配目标角色的操作者，向 `POST /api/accounts` 提交合法的 `username/displayName/password/roleIds`。收到 `201 Account` 后，`AccountsPage` 关闭创建表单并重查账户和角色列表；响应不包含密码摘要。 |
| 不能停用最后管理员 | 向 `PATCH /api/accounts/:id` 提交完整 `displayName/status/roleIds`，若 `status='disabled'` 会使系统没有启用管理员，则返回 `409 LAST_ADMIN`。账户修改与角色替换在同一事务回滚，页面应显示错误而非提前移除该管理员。        |

## 验证方式

### 已有测试

[integration.test.ts](../../apps/api/test/integration.test.ts) 包含字面搜索与状态组合、输入验证、委派管理者防越权、并发降权保留管理员、最后管理员回滚、停用与重置密码的会话撤销。[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 检查账户页面手动提交查询、清空/重置和迟到响应。运行要求见 [测试指南](../development/testing.md)。

命令：`pnpm --filter @halfacre/api test`；`PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/browser/workspace.spec.ts`。运行数据库用例前，按[测试指南](../development/testing.md)设置名称以 `_test` 结尾的专用 `TEST_DATABASE_URL`；该组测试会清表，未配置会跳过。浏览器用例需要已启动服务和有效测试凭据。

当前没有独立的 AccountsPage 组件单元测试；浏览器用例也不等于穷举全部表单失败与权限组合。

## 维护清单

- 字段变更同步账户 schema/迁移、共享创建与更新 schema、`listAccounts` 呈现和创建/编辑/状态切换三条提交路径。
- 授权或停用行为变化同步角色可分配检查、最后管理员保护、会话撤销和[角色授权](roles-authorization.md)/[身份认证](authentication.md)文档。
- 搜索、排序或返回结构变化同步列表消费者和对应服务端/浏览器测试，补齐本页接口表与错误说明。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [后端授权](../backend/authorization.md)
