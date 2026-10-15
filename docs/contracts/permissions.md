# 菜单、权限与角色身份

[共享契约](README.md) · [认证与授权](../backend/authorization.md) · [角色与菜单业务](../modules/roles-authorization.md)

## 稳定目录与显示

[access.ts](../../packages/contracts/src/access.ts)定义 `menuIds`、`grantableMenuIds`、`permissionIds`、`MENU_DEFINITIONS`、`menuDefinitionSchema` 和 `grantMenusSchema`。菜单 ID、权限码、角色 code 和 URL 是稳定机器标识，不能随语言改变。

`MenuDefinition` 包含 `id/label/description/path/group/permissions/adminOnly?`；label 和 description 是翻译 key，group 为 `workspace` 或 `administration`。目录含 description 不表示后台页面可以显示功能说明；界面仍遵守[文案规范](../standards/ui.md)。

| 菜单               | 路径                | 赋予的权限                             |
| ------------------ | ------------------- | -------------------------------------- |
| `workspace`        | `/`                 | 无额外权限，已登录账户始终拥有         |
| `classes`          | `/classes`          | `classes.read`、`classes.manage`       |
| `attendance`       | `/attendance`       | `attendance.read`、`attendance.manage` |
| `random-roll-call` | `/random-roll-call` | `random-roll-call.use`                 |
| `accounts`         | `/accounts`         | `accounts.read`、`accounts.manage`     |
| `roles`            | `/roles`            | `roles.read`、`roles.manage`           |
| `authorization`    | `/authorization`    | `roles.read`、`roles.grant`            |
| `audit`            | `/audit`            | 无可授予权限码；`adminOnly: true`      |

`grantableMenuIds` 不含 audit，`grantMenusSchema` 只接受该集合中的菜单，长度不超过集合大小。多个角色的菜单与权限由服务端实时合并；浏览器菜单和按钮只能反映服务器结果。

## 身份与业务授权

`SessionUser.roles` 和账户响应中的角色摘要包含 `id/code/name/builtIn`。内建角色按 code 翻译，自定义名称与描述保持用户原文；不能用中文名称判断管理员。服务器的内建管理员条件为角色同时满足 `code === 'admin'` 和 `builtIn === true`。

IdentityCapability 的 `PermissionRequirement` 区分 `anyOf`、`allOf` 和 `administrator`，同时提供的条件同时成立。审计查询要求内建管理员，不可借 accounts.manage 或 roles.grant 取得。教师班级/学生/点名的 owner 边界独立于权限，管理员同样受限。

菜单决定工具权限，不意味着必须同时开放被复用模块的界面：出勤和随机点名可仅持有自身权限，经过[班级公共能力](../backend/module-capabilities.md)读自己的名册，不要求 classes.read。

## 新增或调整菜单的接入点

按现有消费者同步以下位置；只修改显示文字时不修改机器标识。

1. 在共享目录添加菜单与必要权限，并保持 schema 和类型一致。
2. 在 [Application 路由](../../apps/web/src/routes/index.tsx)、[ProtectedRoute](../../apps/web/src/routes/ProtectedRoute.tsx)、[menuIcons](../../apps/web/src/components/index.tsx)及三语资源接入；AppShell 和工作台由目录生成入口。
3. 在相应 HTTP handler 使用明确的服务器权限条件，仓储继续检查资源归属和管理范围。
4. 同步 [role_menus 模型 CHECK](../../apps/api/src/modules/identity/models/schema.ts)、新增顺序迁移，以及[身份 seed](../../apps/api/src/modules/identity/repositories/seed.ts)的首次默认授权。
5. 明确既有角色的授权变化；重复 seed 不恢复既有 teacher 已撤销的工具权限，不改已有账户密码、状态和角色。

角色编辑、授权范围、最后管理员约束和失败行为由[角色与菜单业务](../modules/roles-authorization.md)说明。新增权限不绕过这些边界。

## 验证

`pnpm test:contracts` 检查共享目录和不可授予的 audit；`pnpm test:integration` 检查多角色并集、立即撤权、受委派管理者不能向上授权、最后管理员、工具独立授权以及 seed 保留撤权。导航、路由和三语行为使用 `pnpm test:browser:isolated`，按[测试规范](../standards/testing.md)保留真实服务端与模拟界面的证据区别。
