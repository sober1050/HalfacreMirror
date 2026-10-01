# 认证、授权与写入事务

[文档首页](../README.md) · [后端目录](README.md) · [角色与菜单授权](../modules/roles-authorization.md)

## 职责与边界

[app.ts](../../apps/api/src/app.ts) 的闭包函数 `requestToken`、`requirePermission`、`readUser`、`mutate` 负责 HTTP 请求到数据库操作的入口；这些不是可从其他文件 import 的公开导出。[store.ts](../../apps/api/src/store.ts) 导出数据库认证、权限组合、可管理范围和安全锁函数。共享 [MENU_DEFINITIONS](../../packages/contracts/src/index.ts) 定义菜单到接口权限的映射。

Web 的菜单过滤和 [ProtectedPage](../../apps/web/src/Application.tsx) 决定界面入口，不能作为 API 的授权依据。服务端从 Cookie 认证结果取 actor 和 owner，不接受请求体提供的账户 ID 作为当前身份。

## 公开接口

| 导出函数                                              | 参数与结果                                                      | 责任                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------- |
| `userForAccount(connection, id)`                      | `Connection`、账户 UUID；`Promise<SessionUser \| null>`         | 查启用账户并组合角色、菜单与权限                     |
| `authenticate(connection, tokenHash?)`                | `Connection`、可选摘要；`Promise<SessionUser>`                  | 缺失、过期或停用时抛 401                             |
| `lockSecurity(connection)`                            | `Connection`；`Promise<void>`                                   | 取得事务级安全锁，调用者必须维持同一事务             |
| `assertAssignableRoles(connection, actor, ids)`       | `Connection`、`SessionUser`、`string[]`；返回 `Promise<Role[]>` | 校验角色存在及每个角色的可管理范围，返回去重后的角色 |
| `assertManageableRole(actor, role)`                   | 返回 void，不满足时抛 403                                       | 限制非管理员操作更高权限角色                         |
| `assertManageableAccount(connection, actor, id)`      | 返回 `Promise<Account>`                                         | 按目标现有角色检查范围                               |
| `assertActiveAdministrator(connection)`               | 返回 `Promise<void>`                                            | 无启用管理员时抛 409 LAST_ADMIN                      |
| `replaceAccountRoles(connection, accountId, roleIds)` | 返回 `Promise<void>`                                            | 先删后写角色关联，本身不代替授权和最后管理员检查     |

这些导出来自 [`store.ts`](../../apps/api/src/store.ts)。列表和实体读取函数见[账户](../modules/accounts.md)与[角色模块](../modules/roles-authorization.md)。

应用闭包内的 readUser、requirePermission、mutate 不是 import API：readUser 接收 request 与可选权限，mutate 接收 request、权限数组和 `(tx, user) => Promise<T>`，将 action 结果作为 Promise<T> 返回。requirePermission 的多个权限是任一满足（OR），具体执行次序见“状态与副作用”。

## 使用示例

以下按真实学生创建路由说明调用方式，未作为独立代码示例执行。源码为 [`app.ts`](../../apps/api/src/app.ts) 的 `POST /api/classes/:id/students`：

1. 输入是有效会话 Cookie、写安全头、班级路径 ID，以及符合 studentSchema 的 body。
2. 路由调用 mutate(request, ['classes.manage'], action)，在持锁事务内得到 user 与 tx。
3. action 解析路径/body，将同一个 tx、user.id、班级 ID 和已解析输入交给 classStore.createStudent。
4. 业务函数校验该班级属于 user 后写入，返回 Student；路由提交后发送 201 和该对象。任一步抛错都会使事务回滚并进入公共错误响应。

这个例子说明权限和归属需要同时成立；不能仅凭拥有 classes.manage 就将客户端传入的其他账户作为 owner。现有请求构造与响应断言见 [`integration.test.ts`](../../apps/api/test/integration.test.ts)。

## 状态与副作用

### 会话到权限集合

`requestToken` 只接受格式正确的 `hm_session` Cookie，再用 SHA-256 得到数据库 token_hash。`authenticate(connection, tokenHash)` 查未到期会话，调用 `userForAccount`：

1. 读取启用账户；不存在或已停用返回无用户。
2. 查询角色并按 code 排序；任一 code 为 admin 则 `isAdmin=true`。
3. 合并各角色的 role_menus，并始终加入 workspace；管理员直接得到代码目录全部菜单。
4. 按代码 `menuIds` 的顺序输出可见菜单，把这些菜单的 permissions 去重形成接口权限集合。

因此多个角色的权限取并集，菜单授予同时授予该功能当前列出的权限；没有角色也可使用 workspace。角色撤销、菜单变更在下次认证时读取最新数据库值，不依赖注销/重登或 token 里的旧权限。

| 菜单             | 由菜单得到的权限                   |
| ---------------- | ---------------------------------- |
| workspace        | 无额外权限码                       |
| classes          | classes.read、classes.manage       |
| attendance       | attendance.read、attendance.manage |
| random-roll-call | random-roll-call.use               |
| accounts         | accounts.read、accounts.manage     |
| roles            | roles.read、roles.manage           |
| authorization    | roles.read、roles.grant            |

### `readUser` 和 `mutate`

`readUser(request, ...permissions)` 在应用 db 上认证；传入权限时调用 `requirePermission`。`requirePermission` 使用 `some`，多参数语义是 **任一满足（OR）**，不是全部满足。例如 `GET /api/roles` 接受 `roles.read` 或 `accounts.manage`，让只有账户菜单的管理者也能加载角色选择器。

`mutate(request, permissions, action)` 的固定次序：

1. `db.transaction` 建立 tx。
2. `lockSecurity(tx)` 取得 PostgreSQL 事务级 advisory lock `(184371, 1)`。
3. 在锁内重新 `authenticate(tx, requestToken(request))` 并检查所需权限。
4. 将同一个 tx 和认证用户交给 action；正常结束提交，异常回滚并释放事务锁。

这把锁跨应用连接生效，当前所有经 `mutate` 的班级、点名及账户/角色写操作也共用它，不只是权限变更。其作用是序列化授权敏感写入，避免两个并发操作都依据旧状态移除最后一个管理员，或在等待期间撤权后仍继续写入。

密码派生较重：创建账户、重置密码和改密先调用 readUser，再在事务外计算新摘要，最后仍由 mutate 在锁内重新检查身份。不要将前面的预检查替代锁内检查。

登录和 seed 有自己的事务，也使用同一安全锁。退出直接删当前会话，不经过 mutate；普通读取也不持此锁。事务锁不是会话级锁，单独在无事务的 db 上调用 `lockSecurity` 不能保护随后的多条语句。新增一致性操作应在同一事务传递 tx。

### 资源归属与委派边界

#### 教师业务资源

[classes.ts](../../apps/api/src/classes.ts) 用 `ownedClass(ownerId, id?)` 约束班级；学生用 `studentScope` 同时检查 classId、studentId 和 owner 班级子查询。[attendance.ts](../../apps/api/src/attendance.ts) 按点名自己的 ownerId 查询，即使原班级已删除也成立；修改条目还同时匹配记录 ID 和条目 ID。

随机点名的班级和名册读取分别调用 `classes.ts` 的 `listClasses` 和 `listStudents`，入口要求 `random-roll-call.use`，无须持有 `classes.read` 或 `attendance.read`；名册响应只保留 ID、姓名、学号。随机结果不写入数据库。

管理员与其他账户一样仅能访问自己这些资源。伪造他人或不属于该父级的 ID 返回 `404 NOT_FOUND`，不返回他人的资源内容。数据库这里没有自动行级安全策略，开发者必须保留每条查询/更新的范围条件。

#### 全局账户、角色管理

账户和角色不归属某位教师，读列表由对应接口权限控制；写操作另检查操作者可管理的范围：

- `assertManageableRole`：非管理员不能管理 admin，或具有自己未持有菜单的角色。
- `assertAssignableRoles`：角色 IDs 去重后全部必须存在，再逐个调用上面的范围检查；不存在返回 `400 INVALID_ROLES`。
- `assertManageableAccount`：先读目标账户，再检查其现有全部角色，不能通过把目标“降权”来绕过当前管理边界。
- `assertActiveAdministrator`：更新账户和角色关联后，必须还能查询到至少一个启用且关联 admin 的账户，否则 `409 LAST_ADMIN` 使整个事务回滚。
- `PUT /roles/:id/menus` 同时检查目标当前范围和每个拟授菜单；admin 菜单不可改变，非管理员不能授出自己没有的菜单。

`builtIn` 的名称/删除保护在角色路由实现；admin 全菜单规则来自 code 判断。改变角色模型时两处均需检查，不能只依据一个前端布尔值。

## 真实消费者

- [`app.ts`](../../apps/api/src/app.ts) 的读/写路由、登录流程使用认证与安全锁；退出直接删除当前会话。
- [`db/seed.ts`](../../apps/api/src/db/seed.ts) 使用相同安全锁串行化初始化。
- [`classes.ts`](../../apps/api/src/classes.ts) 与 [`attendance.ts`](../../apps/api/src/attendance.ts) 接收服务端身份实施资源归属过滤。
- [`Application.tsx`](../../apps/web/src/Application.tsx) 的 ProtectedPage 和 Web 菜单使用 SessionUser 展示快照，不能替代 API 授权。

## 验证方式

[`integration.test.ts`](../../apps/api/test/integration.test.ts) 覆盖多角色并集、即时授撤权、角色/账户防越权、并发降权保留管理员、最后管理员回滚及教师资源隔离（含管理员），以及随机点名单菜单授权、精简名册、撤权后 seed/迁移重跑不恢复权限。这些是当前源码中的行为用例，实际执行结果在交付说明中记录。

```bash
pnpm --filter @halfacre/api typecheck
pnpm --filter @halfacre/api test
```

运行 API 数据库测试前，须设置指向名称以 `_test` 结尾的独立测试库的 `TEST_DATABASE_URL`。测试会清空业务表；未设置连接时数据库套件跳过，退出成功不能证明这些数据库路径已执行。命令与环境边界见[测试指南](../development/testing.md)。测试文件说明覆盖范围，实际执行结果应在交付说明中记录。

## 维护清单

从最接近的真实路由复制组织方式，再更新 [模块目录](../modules/README.md) 中的对应契约。先明确需要有效会话、任一权限、还是额外资源归属；若需要“所有权限”不能直接把多权限传入当前 requirePermission 并误认为 AND。

新菜单同时修改共享目录、权限类型、前端路由与图标/授权说明、数据库 CHECK 和新迁移、seed 默认策略。新写入应使用 mutate 并在同一 tx 上完成校验和写入；不要依赖先查后写但中间无事务的前置校验。请求来源检查和通用错误见 [运行时](runtime.md)。

修改锁、范围或角色组合时，核对已有测试中的撤权等待、跨账户 ID 和并发管理员边界，并同步接口消费者、共享契约及模块文档。
