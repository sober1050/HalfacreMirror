# 认证、授权与写入事务

[文档首页](../README.md) · [后端目录](README.md) · [事务](transactions.md)

## 职责与边界

[IdentityCapability](../../apps/api/src/modules/identity/capabilities/IdentityCapability.ts)拥有逐请求认证与授权执行，跨模块只依赖[公开类型](../../apps/api/src/modules/identity/public.ts)。浏览器导航与按钮仅提供展示，不构成鉴权。

## 公开接口

| 符号                                     | 参数                                               | 返回值与条件                                               |
| ---------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------- |
| `read(tokenHash?, requirement?)`         | 已哈希的可选会话凭据；条件默认空，不加额外权限要求 | 当前 `SessionUser`，无有效会话抛 401                       |
| `mutate(tokenHash, requirement, action)` | 条件及 `(context,user) => Promise<T>`              | 在持锁事务内重新认证授权，成功返回 T，失败回滚             |
| `PermissionRequirement`                  | `anyOf`、`allOf`、`administrator` 都可省略         | 分别表示任一权限、全部权限、内建管理员；提供的条件同时满足 |

`anyOf` 为非空时至少命中一项，`allOf` 中每项都要命中；省略或空数组不增加权限限制。`administrator: true` 要求内建管理员。把多个权限放进 anyOf 是 OR，不能用于必须同时具备两个权限的场景。read 只进行当前请求认证与授权，不创建写事务，也不保证后续写入时权限仍有效。

[Cookie 适配](../../apps/api/src/platform/http/session.ts)验证 64 位十六进制 token 后 SHA-256；[密码能力](../../apps/api/src/platform/security/password.ts)使用带随机盐的 scrypt。会话 token 保持密码学随机值，雪花 ID 不作为登录凭据。

## 使用示例

[学生创建路由](../../apps/api/src/modules/classes/routes.ts)调用 `identity.mutate`，在 `classes.manage` 授权后把不透明 context 和可信 user.id 交给本模块服务。出勤和随机点名经班级 capability 读取名册，无须额外拥有 `classes.read`。具体接口前提见[模块公共能力](module-capabilities.md)。这是实际调用说明，不是独立可运行代码块。

读取角色选择器的真实条件为 `anyOf: ['roles.read', 'accounts.manage']`；审计查询使用 `{ administrator: true }`。现有业务路由通过 `requestToken(request)` 传入 token 摘要，不能把原始 Cookie 或用户提供的 owner 当作身份。

## 状态与副作用

固定顺序为建立事务、取得 `(184371,1)` 安全锁、读取最新会话/权限、执行业务和审计、提交。锁覆盖账户/角色及教师业务写入，撤权发生后，等待锁的旧请求必须重新鉴权。登录与 seed 使用同一把锁；退出只删除当前会话。

[身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts)实时合并角色菜单。工作台始终可见，内建 admin 拥有全部功能；审计要求角色同时满足 `code=admin` 和 `builtIn=true`。`audit` 不可通过普通角色菜单授权。多个权限的 OR/AND 显式区分。

教师资源始终使用可信 user.id 作为 owner，管理员也不能越过账户边界；学生同时校验 classId 与 studentId，出勤条目同时校验 sessionId 与 entryId。越界资源返回 404。账户和角色属于组织管理对象，使用可管理范围校验：禁止向上授权、禁止修改当前超出范围的账户，更新后至少保留一个启用管理员。

[身份路由](../../apps/api/src/modules/identity/routes.ts)对创建账户、改密和重置密码先认证，再在事务外派生新密码摘要；随后进入 mutate，在锁内重新认证授权并调用[身份服务](../../apps/api/src/modules/identity/services/service.ts)。改密、重置和停用撤销相应会话；密码摘要不会进入审计。

## 真实消费者

[身份路由](../../apps/api/src/modules/identity/routes.ts)、[班级路由](../../apps/api/src/modules/classes/routes.ts)、[出勤模块](../../apps/api/src/modules/attendance/module.ts)、[随机模块](../../apps/api/src/modules/random-roll-call/module.ts)使用该能力；[bootstrap](../../apps/api/src/bootstrap/application.ts)负责注入实例，不允许模块导入另一模块实现。

## 验证方式

验证入口：[平台测试](../../apps/api/test/platform.test.ts)、[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)。

`pnpm test:integration` 覆盖真实权限组合、账户隔离、最后管理员并发保护、撤权等待、会话撤销、随机点名单权限与审计管理员边界。测试必须使用独立库，不以缺环境跳过视为通过。

## 维护清单

- 权限、资源归属、可管理范围分别检查，不把数组误认为 AND。
- 新写入经 mutate，不在 capability 内私自提交或使用全局连接替换事务。
- 新菜单同步共享契约和授权规则；审计不进入可授予菜单集合。
