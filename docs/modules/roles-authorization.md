# 角色管理与菜单授权

[文档首页](../README.md) · [模块目录](README.md) · [后端授权机制](../backend/authorization.md)

## 职责与边界

### 共同模型

账户经由 `account_roles` 获得多个角色，角色经由 `role_menus` 获得菜单，菜单再映射到稳定接口权限码。菜单目录由 [共享契约](../../packages/contracts/src/index.ts) 中的 `menuIds` / `MENU_DEFINITIONS` 维护；当前不支持运行时自建菜单或单独配置按钮权限。

真实写入入口集中在 [路由入口](../../apps/api/src/modules/identity/routes.ts)，角色列表、菜单并集和防越权函数在 [身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts)，持久化结构在 [schema.ts](../../apps/api/src/modules/identity/models/schema.ts)。角色、授权属于全局管理资源。

## 代码入口

角色列表、菜单勾选、管理表单与确认框使用 Ant Design 和[公共组件](../frontend/README.md)，沿用统一的黑白主调、清晰内容面板与语义状态色；角色和授权草稿仍由各页面持有。

| 入口                                                                                                                                    | 当前消费者与责任                                                |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [RolesPage](../../apps/web/src/pages/roles/RolesPage.tsx)                                                                               | 角色维护页，创建/修改/删除和跳转授权                            |
| [AuthorizationPage](../../apps/web/src/pages/authorization/AuthorizationPage.tsx)                                                       | 授权页，选角色、编辑菜单草稿和全量提交                          |
| [路由入口](../../apps/api/src/modules/identity/routes.ts) 与 [身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts) | 两个页面与账户角色选择器共用的角色/菜单接口及授权检查           |
| [共享契约](../../packages/contracts/src/index.ts)                                                                                       | 所有菜单消费者共用目录、权限、Role/MenuDefinition 和输入 schema |

[模块装配](../../apps/api/src/modules/identity/module.ts) 注入审计能力；[身份 seed](../../apps/api/src/modules/identity/repositories/seed.ts) 只初始化缺失角色和默认授权。页面使用[角色 API](../../apps/web/src/api/roles.ts)。

[授权局部样式](../../apps/web/src/pages/authorization/authorization.css)只处理菜单授权布局。

## 业务规则与流程

### 角色页面状态

角色表格通过 [usePagedList](../../apps/web/src/hooks/usePagedList.ts) 从分页接口读取并校验响应，查询草稿提交后才请求，默认每页 10 条；排序与翻页继续使用已提交条件，服务器完成过滤、多条件排序和分页，不对当前页再次本地处理。保存后刷新列表和当前会话；从角色跳转菜单授权可携带 `?role=<id>`。按钮的 `withinScope` 状态不能替代服务端检查。自定义角色描述属于业务数据，保留编辑和展示；不展示内建角色的功能说明、表尾教程或字段规则段落。

创建和编辑使用 Ant Design `Form` / `Form.Item`，通过公共 `contractRule` 复用共享 schema，在字段下显示当前语言的错误；`noValidate` 禁用浏览器默认提示。页面保留初始化草稿、同步提交锁与服务端错误，提交前仍解析完整输入；关闭或切换编辑目标时重新建立表单，清除旧字段错误。角色名称与描述保留用户输入的原文。

### 授权草稿由页面拥有

`AuthorizationPage` 分别保存服务器选中角色与 `selectedMenus` 草稿，通过去重、强制 `workspace` 和排序判断 dirty。切换角色遇到未保存草稿时先显示确认；dirty 时注册 `beforeunload`。这些保护不等于拦截所有应用内路由切换。

角色查询仍为显式提交；查询结果不会覆盖正在编辑的授权草稿。`processedRoles` 只消费每份成功列表一次，避免保存/还原草稿后再套用旧列表。保存成功更新当前角色和草稿，再刷新角色列表和 SessionProvider。全选仅针对操作者可授予的目录。菜单项仅展示名称、勾选状态和必要的“只读”或“超范围”状态，不展示功能介绍和服务端鉴权解释；未保存状态及丢弃确认保留。

## 数据与接口

### 角色管理

Web 页面为 [RolesPage](../../apps/web/src/pages/roles/RolesPage.tsx)，路径 `/roles`，菜单授予 `roles.read` / `roles.manage`。

| 方法与路径              | 权限                                             | 输入                                 | 成功响应                                       |
| ----------------------- | ------------------------------------------------ | ------------------------------------ | ---------------------------------------------- |
| `GET /api/roles`        | `roles.read` 或 `accounts.manage`                | 可选 `search`                        | `200 Role[]`                                   |
| `GET /api/roles/page`   | `roles.read` 或 `accounts.manage`                | `search`、`page`、`pageSize`、`sort` | `200 { items: Role[], total, page, pageSize }` |
| `POST /api/roles`       | `roles.manage`                                   | `{ code, name, description? }`       | `201 Role`                                     |
| `PATCH /api/roles/:id`  | `roles.manage`，目标必须可管理且非内建           | `{ name, description? }`             | `200 Role`                                     |
| `DELETE /api/roles/:id` | `roles.manage`，目标必须可管理、非内建且无人关联 | 无业务请求体                         | `200 { ok: true }`                             |

`Role` 返回 `id, code, name, description, builtIn, menuIds, accountCount`。`accountCount` 是角色关联账户数，不是启用账户数。`menuIds` 始终包含 `workspace`；`admin` 的响应始终包含代码中全部菜单。

输入 `code` trim 后长度 2–40，匹配 `^[a-z][a-z0-9_-]*$`，创建后不可通过 PATCH 修改；`name` trim 后 1–40；`description` trim 后最多 200，省略时默认空字符串，因此更新时省略说明会清空它。body 为 `z.object`，未知键被移除。保留 code `admin` / `teacher` 不可由创建接口使用。

完整数组接口的 query 严格限制为 `search`：trim、最多 200、拒绝 NUL。服务器对名称、code、说明拼接文本做字面 `ILIKE` 搜索，转义 `%`、`_` 和 `!`；结果默认按 code、ID 升序。新角色默认只有 `workspace`；菜单配置通过下一节的独立接口完成。

`/api/roles/page` 使用[身份契约](../../packages/contracts/src/identity.ts)的 `listRolesPageQuerySchema`，同样接收 `search`，另接收正整数 `page`（默认 1、最大 1000000）、`pageSize`（默认 10、最大 100），以及按优先级排列的 `sort`。例如 `accounts:desc,role:asc`，每项方向仅允许 `asc/desc`，最多 5 项且字段不得重复；未知字段、重复 query 参数和非法条件返回 `400 VALIDATION_FAILED`。

排序白名单为 `role`（数据库原始角色名称）、`description`（内建角色按空字符串、自定义角色按描述）、`accounts`（关联账户数量，包含停用账户）。排序不依赖浏览器当前语言；内建角色名称的界面翻译不会改变数据库顺序。未指定条件时按 code 升序，所有顺序追加 ID 升序兜底。SQL 对同一过滤范围先计数，再排序和 `LIMIT/OFFSET`；角色关联账户数同样在 SQL 计算，只为当页角色读取菜单。页码超出末页时收敛，空结果返回 `items=[]/total=0/page=1`。原数组端点继续用于账户角色选择、授权角色选择与内部角色完整读取，不受分页限制。

### 菜单授权

Web 页面为 [AuthorizationPage](../../apps/web/src/pages/authorization/AuthorizationPage.tsx)，路径 `/authorization`，该菜单授予 `roles.read` / `roles.grant`。

| 方法与路径                 | 权限                                    | 输入                                                | 成功响应                             |
| -------------------------- | --------------------------------------- | --------------------------------------------------- | ------------------------------------ |
| `GET /api/menus`           | 有效会话，无额外权限码                  | 无业务请求体                                        | `200 MenuDefinition[]`，完整代码目录 |
| `GET /api/roles`           | `roles.read` 或 `accounts.manage`       | 可选 `search`                                       | `200 Role[]`，用于选择目标角色       |
| `PUT /api/roles/:id/menus` | `roles.grant`，另检查目标和要授予的菜单 | `grantMenusSchema` 的 `{ menuIds }`，仅含可授予菜单 | `200 Role`                           |

`MenuDefinition` 包含 `id,label,path,description,group,permissions,adminOnly?`；`label` 与 `description` 是翻译 key，`group` 是 `workspace` 或 `administration`。管理界面使用名称，描述字段不用于展示功能介绍。菜单列表接口返回完整目录，当前用户可使用哪些菜单由 `SessionUser.menuIds` 决定。

随机点名菜单 `random-roll-call` 授予 `random-roll-call.use`，可独立使用其班级选择和精简名册读取；不授予班级编辑或出勤记录访问权限。

`grantMenusSchema` 的 `menuIds` 元素必须属于 `grantableMenuIds`，数组长度最多为该可授予集合的长度，当前为 7，允许空数组；schema 为 `z.object`。完整菜单目录另含不可授予的 `audit`，提交它会校验失败。集合定义与扩展规则见[菜单与权限契约](../contracts/permissions.md)。服务端强制补入 `workspace` 并去重，然后在同一事务删除旧 `role_menus`、插入新集合。此 PUT 是全量替换，不是追加。

## 权限与异常

### 角色写入范围

所有写入使用 `mutate` 事务。非管理员不能操作 `admin` 或具有自己未持有菜单的角色；内建角色名称、说明不可修改，内建角色不可删除。有人关联的角色返回 `409 ROLE_IN_USE`，创建保留 code 返回 `409 RESERVED_ROLE`，code 重复返回 `409 ALREADY_EXISTS`。

### 菜单授予范围

`admin` 角色菜单不可修改，始终拥有全部菜单。`teacher` 是内建角色，但其菜单可以授权/撤销。非管理员既不能管理当前权限高于自己的角色，也不能授出自己没有的菜单；任一失败均 `403 FORBIDDEN`。不存在角色为 `404 NOT_FOUND`，非法输入为 `400 VALIDATION_FAILED`。

登录、请求来源和通用输入错误仍遵循[后端运行时](../backend/runtime.md)。角色/菜单变更没有客户端授权旁路。

## 使用与扩展

表格的外部边框由页面容器提供；列顺序、左右固定、宽度和显隐通过[公共列设置](../frontend/data-table.md)管理，按账户与表格用途保存到浏览器。表格查询、排序条件和分页交给 `/api/roles/page` 执行，服务端返回的角色总数显示在公共分页区；零条或单页仍保留统计与禁用的翻页按钮。授权页的独立角色选择器继续消费完整数组并保留自身计数，不添加表格分页；写入规则保持在业务页面与身份用例。

### 扩展入口

共享目录、稳定机器标识与前后端接入顺序见[菜单与权限契约](../contracts/permissions.md)。

新增菜单须同步：共享 `menuIds` / `MENU_DEFINITIONS` 和权限联合类型、[ApplicationRoutes](../../apps/web/src/routes/index.tsx) 路由与 `ProtectedRoute`、[menuIcons](../../apps/web/src/components/index.tsx)、三语菜单名称、后端接口权限校验、schema 的 `role_menus` CHECK、新版本迁移和 seed 的首次默认授权策略。

新数据库基线通过首次 seed 为 teacher 授予随机点名等工具菜单；重复 seed 不恢复已撤销的教师权限。审计菜单仅内建系统管理员可见，不进入普通角色可授予集合，直接提交 audit 授权会被拒绝。授权算法与事务规则见 [后端授权](../backend/authorization.md)，表约束见 [数据库](../backend/database.md)。

### 成功接入与边界场景

以下为说明性调用流程，不是独立可执行示例；HTTP 写入沿用本页的会话、权限和来源检查要求。

| 场景               | 真实调用与结果                                                                                                                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 创建角色并开通工具 | 管理员先向 `POST /api/roles` 提交合法的 `code/name/description`，取得 `201 Role`，新角色只有 `workspace`。再向 `PUT /api/roles/:id/menus` 提交 `{ menuIds: ['classes'] }`，返回的菜单集合包含 `workspace` 和 `classes`；授权页更新草稿并刷新列表。 |
| 不能改管理员菜单   | 即使操作者是管理员，向 code 为 `admin` 的角色调用 `PUT /api/roles/:id/menus` 也返回 `403 FORBIDDEN`。调用者应保留该角色全部菜单的展示，不把“取消全部勾选”当成可提交的管理员配置。                                                                  |

## 验证方式

### 已有测试

[integration.test.ts](../../apps/api/test/integration.test.ts) 检查角色搜索、菜单并集和即时撤销、委派防越权、保留/内建/被使用角色、并发最后管理员保护、seed 幂等，以及独立随机点名菜单的授权、撤权和重复 seed/迁移保留撤权。[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 覆盖角色搜索、授权草稿、保存刷新、删除闭环及迟到响应保护。这里说明现有断言，不代表文档任务运行过测试；见 [测试指南](../standards/testing.md)。

[list-pagination.test.ts](../../apps/api/test/list-pagination.test.ts) 在独立数据库检查角色名称、有效说明与账户数在完整 SQL 结果上的排序和分页、响应中的账户计数、权限以及选择器完整数组兼容；[pagination.test.ts](../../packages/contracts/test/pagination.test.ts) 检查页码、页大小和排序字段白名单。

运行 `pnpm test:integration` 验证真实 HTTP 与数据库，运行 `pnpm test:browser:isolated` 验证本页链接的浏览器场景。隔离运行器创建自有临时库、服务和凭据，结束后只清理本作业资源；不复用开发数据库。执行范围和环境要求见[测试规范](../standards/testing.md)。

现有测试未穷举所有角色集合与未保存草稿离开页面的交互组合；变更这些分支需补充相应断言。

## 维护清单

- 新菜单同步共享目录、接口权限、图标、路由、三语名称、数据库 CHECK、新迁移与首次 seed 策略。
- 改角色/授权数据时保留内建角色规则、菜单全量替换与 workspace 强制存在，并同步账户角色选择器。
- 改列表协议时同步完整数组与分页两类消费者、排序白名单及 SQL 表达式，不把账户/授权选择器或可分配角色校验截断成一页。
- 草稿或请求生命周期变化同步真实消费者、授权浏览器测试和本页；权限模型变化同步[后端授权](../backend/authorization.md)。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [账户管理](accounts.md)
