# 账户管理

[文档首页](../README.md) · [模块目录](README.md) · [角色与菜单授权](roles-authorization.md)

## 职责和归属

账户是全局管理资源，由管理员或具备 `accounts.manage` 的受委派账户创建；没有公开注册和删除账户接口。停用是当前撤销账户访问的操作。`accounts` 保存身份、密码摘要和状态，`account_roles` 保存角色关联；教师的班级和点名另按账户归属隔离。

真实入口为 [AccountsPage](../../apps/web/src/pages/AccountsPage.tsx)、[app.ts](../../apps/api/src/app.ts) 的 `/api/accounts` 路由、[store.ts](../../apps/api/src/store.ts) 的账户查询和可管理范围检查，以及 [共享契约](../../packages/contracts/src/index.ts)。

## API

| 方法与路径                              | 权限                                     | 输入                                           | 成功响应                           |
| --------------------------------------- | ---------------------------------------- | ---------------------------------------------- | ---------------------------------- |
| `GET /api/accounts`                     | `accounts.read`                          | 可选 `search`、`status=active\|disabled`       | `200 Account[]`                    |
| `POST /api/accounts`                    | `accounts.manage`                        | `{ username, displayName, password, roleIds }` | `201 Account`                      |
| `PATCH /api/accounts/:id`               | `accounts.manage`，另检查目标/所分配角色 | `{ displayName, status, roleIds }`，三项均必填 | `200 Account`                      |
| `POST /api/accounts/:id/reset-password` | `accounts.manage`，另检查目标            | `{ password }`                                 | `200 { ok: true }`                 |
| `GET /api/roles`                        | `roles.read` **或** `accounts.manage`    | 可选 `search`                                  | `200 Role[]`，供账户角色选择器消费 |

`Account` 包含 `id, username, displayName, status, roleIds, roleNames, createdAt`；`createdAt` 为 ISO 字符串。返回不包含 `passwordHash`。`Role` 结构见 [角色管理](roles-authorization.md#角色管理)。

## 输入与查询语义

- `username` trim 后为 3–40 位，只允许英文字母、数字、点、下划线、短横线，保存前转小写；创建后无修改登录名接口。
- `displayName` trim 后 1–60 位；新建/重置密码 12–128 位且不 trim；`roleIds` 是最多 30 个 UUID，可为空，持久化时去重。
- 账户 body 使用 `z.object`，未知键在解析结果中被移除；PATCH 不是任意字段补丁，必须提交显示名、状态和完整角色数组。
- 列表 query 使用严格 schema：拒绝未知键、重复成数组的键、非法 status。`search` trim、最多 200 位、拒绝 NUL；空字符串等同不筛选。
- 搜索在 PostgreSQL 对登录名和显示名的拼接文本执行不区分大小写的字面子串匹配，转义 `%`、`_`、`!`；`status` 与搜索取交集。
- 账户按创建时间升序，关联角色按 code 升序；服务器返回整个结果数组，Web 每页显示 10 条。

## 事务和权限范围

创建/重置在计算密码摘要前先认证权限，摘要计算完成后仍通过 `mutate` 重新认证。`mutate` 在事务内取得 [安全锁](../backend/authorization.md)，然后执行角色和目标账户校验。

非管理员只能操作当前菜单集合不超过自己的角色，且不能操作 `admin` 角色。更改账户或重置密码前，`assertManageableAccount` 会检查目标现有全部角色；创建/重新分配时，`assertAssignableRoles` 也检查新角色。账户列表的读取本身没有按“能否编辑”缩小范围，不能把页面按钮的可用状态理解为列表行过滤。

更新事务替换完整角色集合，然后确认至少还有一个 `active` 的管理员；若没有则 `409 LAST_ADMIN` 回滚，包含此前的账户更新及角色替换。停用和密码重置同时删除该账户全部会话；重新启用不复活旧会话。

| 错误                 | 触发条件                                                      |
| -------------------- | ------------------------------------------------------------- |
| `400 INVALID_INPUT`  | 输入或路径格式不符合 schema                                   |
| `400 INVALID_ROLES`  | 数组含不存在的角色                                            |
| `403 FORBIDDEN`      | 缺少接口权限、目标/分配角色超过操作者权限，或公共来源检查失败 |
| `404 NOT_FOUND`      | 目标账户不存在                                                |
| `409 ALREADY_EXISTS` | 登录名唯一约束冲突                                            |
| `409 LAST_ADMIN`     | 更新后将没有启用的管理员                                      |

另有 [认证与通用错误](../backend/runtime.md#错误与响应)。权限修改在后续请求按数据库现状生效。

## 前端工作流与扩展点

`AccountsPage` 分别用 `useRemoteList` 加载账户和角色；搜索/状态只更新草稿，提交查询或重置才请求。创建和修改使用共享 schema 校验，保存后重查最近提交条件。修改当前账户后刷新 SessionProvider。

停用/启用确认框使用当前目标的显示名和完整角色数组提交 PATCH；密码重置使用独立确认表单。`assignable` / `canManage` 仅用于前端可操作提示，服务端仍执行相同边界。

增加账户字段时检查 schema、共享输入与响应、`listAccounts` 的 select、创建和更新路由，以及页面创建/修改/切换状态三条提交路径。若改变密码或会话行为，连同 [身份认证](authentication.md) 和数据库种子处理一起检查。

## 已有测试

[integration.test.ts](../../apps/api/test/integration.test.ts) 包含字面搜索与状态组合、输入验证、委派管理者防越权、并发降权保留管理员、最后管理员回滚、停用与重置密码的会话撤销。[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 检查账户页面手动提交查询、清空/重置和迟到响应。这里记录覆盖内容，不宣称本次执行结果；见 [测试指南](../development/testing.md)。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [后端授权](../backend/authorization.md)
