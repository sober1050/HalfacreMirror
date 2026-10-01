# 角色管理与菜单授权

[文档首页](../README.md) · [模块目录](README.md) · [后端授权机制](../backend/authorization.md)

## 共同模型

账户经由 `account_roles` 获得多个角色，角色经由 `role_menus` 获得菜单，菜单再映射到稳定接口权限码。菜单目录由 [共享契约](../../packages/contracts/src/index.ts) 中的 `menuIds` / `MENU_DEFINITIONS` 维护；当前不支持运行时自建菜单或单独配置按钮权限。

真实写入入口集中在 [app.ts](../../apps/api/src/app.ts)，角色列表、菜单并集和防越权函数在 [store.ts](../../apps/api/src/store.ts)，持久化结构在 [schema.ts](../../apps/api/src/db/schema.ts)。角色、授权属于全局管理资源。

## 角色管理

Web 页面为 [RolesPage](../../apps/web/src/pages/RolesPage.tsx)，路径 `/roles`，菜单授予 `roles.read` / `roles.manage`。

| 方法与路径              | 权限                                             | 输入                           | 成功响应           |
| ----------------------- | ------------------------------------------------ | ------------------------------ | ------------------ |
| `GET /api/roles`        | `roles.read` 或 `accounts.manage`                | 可选 `search`                  | `200 Role[]`       |
| `POST /api/roles`       | `roles.manage`                                   | `{ code, name, description? }` | `201 Role`         |
| `PATCH /api/roles/:id`  | `roles.manage`，目标必须可管理且非内建           | `{ name, description? }`       | `200 Role`         |
| `DELETE /api/roles/:id` | `roles.manage`，目标必须可管理、非内建且无人关联 | 无业务请求体                   | `200 { ok: true }` |

`Role` 返回 `id, code, name, description, builtIn, menuIds, accountCount`。`accountCount` 是角色关联账户数，不是启用账户数。`menuIds` 始终包含 `workspace`；`admin` 的响应始终包含代码中全部菜单。

输入 `code` trim 后长度 2–40，匹配 `^[a-z][a-z0-9_-]*$`，创建后不可通过 PATCH 修改；`name` trim 后 1–40；`description` trim 后最多 200，省略时默认空字符串，因此更新时省略说明会清空它。body 为 `z.object`，未知键被移除。保留 code `admin` / `teacher` 不可由创建接口使用。

列表 query 严格限制为 `search`：trim、最多 200、拒绝 NUL。服务器对名称、code、说明拼接文本做字面 `ILIKE` 搜索，结果按 code 升序。新角色默认只有 `workspace`；菜单配置通过下一节的独立接口完成。

所有写入使用 `mutate` 事务。非管理员不能操作 `admin` 或具有自己未持有菜单的角色；内建角色名称、说明不可修改，内建角色不可删除。有人关联的角色返回 `409 ROLE_IN_USE`，创建保留 code 返回 `409 RESERVED_ROLE`，code 重复返回 `409 ALREADY_EXISTS`。

前端以 `useRemoteList` 加载，查询草稿提交后才请求，列表每页 10 条。保存后刷新列表和当前会话；从角色跳转菜单授权可携带 `?role=<id>`。按钮的 `withinScope` 提示不能替代服务端检查。

## 菜单授权

Web 页面为 [AuthorizationPage](../../apps/web/src/pages/AuthorizationPage.tsx)，路径 `/authorization`，该菜单授予 `roles.read` / `roles.grant`。

| 方法与路径                 | 权限                                    | 输入                    | 成功响应                             |
| -------------------------- | --------------------------------------- | ----------------------- | ------------------------------------ |
| `GET /api/menus`           | 有效会话，无额外权限码                  | 无业务请求体            | `200 MenuDefinition[]`，完整代码目录 |
| `GET /api/roles`           | `roles.read` 或 `accounts.manage`       | 可选 `search`           | `200 Role[]`，用于选择目标角色       |
| `PUT /api/roles/:id/menus` | `roles.grant`，另检查目标和要授予的菜单 | `{ menuIds: MenuId[] }` | `200 Role`                           |

`MenuDefinition` 包含 `id,label,path,description,group,permissions`；`group` 是“工作空间”或“系统管理”。菜单列表接口返回完整目录，当前用户可使用哪些菜单由 `SessionUser.menuIds` 决定。

`menuIds` 元素必须在代码目录枚举内，数组长度最多为菜单目录长度，允许空数组；schema 为 `z.object`。服务端强制补入 `workspace` 并去重，然后在同一事务删除旧 `role_menus`、插入新集合。此 PUT 是全量替换，不是追加。

`admin` 角色菜单不可修改，始终拥有全部菜单。`teacher` 是内建角色，但其菜单可以授权/撤销。非管理员既不能管理当前权限高于自己的角色，也不能授出自己没有的菜单；任一失败均 `403 FORBIDDEN`。不存在角色为 `404 NOT_FOUND`，非法输入为 `400 INVALID_INPUT`。

### 授权草稿由页面拥有

`AuthorizationPage` 分别保存服务器选中角色与 `selectedMenus` 草稿，通过去重、强制 `workspace` 和排序判断 dirty。切换角色遇到未保存草稿时先显示确认；dirty 时注册 `beforeunload`。这些保护不等于拦截所有应用内路由切换。

角色查询仍为显式提交；查询结果不会覆盖正在编辑的授权草稿。`processedRoles` 只消费每份成功列表一次，避免保存/还原草稿后再套用旧列表。保存成功更新当前角色和草稿，再刷新角色列表和 SessionProvider。全选仅针对操作者可授予的目录。

## 扩展入口

新增菜单须同步：共享 `menuIds` / `MENU_DEFINITIONS` 和权限联合类型、[Application](../../apps/web/src/Application.tsx) 路由与 `ProtectedPage`、[menuIcons](../../apps/web/src/components.tsx)、授权页 `capabilityDescriptions`、后端接口权限校验、schema 的 `role_menus` CHECK、新版本迁移和 seed 的首次默认授权策略。

现有数据库默认授权由迁移处理，首次种子默认授权由 seed 处理；不能为了升级而让 seed 每次恢复已撤销的教师工具权限。授权算法与事务规则见 [后端授权](../backend/authorization.md)，表约束见 [数据库](../backend/database.md)。

## 已有测试

[integration.test.ts](../../apps/api/test/integration.test.ts) 检查角色搜索、菜单并集和即时撤销、委派防越权、保留/内建/被使用角色、并发最后管理员保护、seed 幂等。[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 覆盖角色搜索、授权草稿、保存刷新、删除闭环及迟到响应保护。这里说明现有断言，不代表文档任务运行过测试；见 [测试指南](../development/testing.md)。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [账户管理](accounts.md)
