# 认证、资源授权与写入事务

[文档首页](../README.md) · [后端目录](README.md) · [事务](transactions.md)

## 职责与边界

[IdentityCapability](../../apps/api/src/modules/identity/capabilities/IdentityCapability.ts)负责会话认证与资源授权，跨模块只依赖[公开类型](../../apps/api/src/modules/identity/public.ts)。bootstrap 通过 `registerAuthorization(app, capability)` 统一注入身份实现，各模块的 `register(app)` 只注册路由，由 HTTP 注册层实施拦截。`requestActor(request)` 读取已验证身份，`requestMutation(request, action)` 在注册层已建立的当前事务内执行写用例，缺少上下文时拒绝调用。菜单、页面与按钮控制浏览器展示，不能替代 API 权限及数据归属检查。

## 公开接口

身份能力提供读请求认证和写入事务入口；参数使用会话 token 摘要与当前已注册端点，返回只读、请求级的 [AuthenticatedActor](../../apps/api/src/platform/http/actor.ts)：`id/username/displayName/roles/isAdmin/sessionId`，不包含资源 ID、权限树或按钮空占位值。它只代表本次认证的账户，不是进程全局的 currentUser，也不能保存到下次请求代替重新认证。写回调接收不透明 `OperationContext` 和当前账户，在同一事务执行仓储、跨模块协作与审计。`read(tokenHash?, requirement?)` 返回当前身份；`mutate(tokenHash, requirement, action, onSync?)` 在锁内重验；可选 onSync 在数据库提交后收到 revision 与 Redis 是否已应用的状态。`PermissionRequirement` 为 `{ method, url }` 或 null，null 仅要求有效会话。

[注册层](../../apps/api/src/platform/http/contracts.ts)与[HTTP 授权适配](../../apps/api/src/platform/http/authorization.ts)要求每条路由声明公开、登录或资源授权策略，并明确 access／refresh／logout 凭据与数据库／Redis 执行边界。refresh 和个人终端操作不进入数据库写事务，仍由统一注册入口认证。已知身份请求的 X-Expected-Session 与实际终端不一致时，在业务执行前拒绝。普通账户的资源授权按 HTTP 方法与已解析路由模板匹配由已授权菜单/按钮派生的直属 API 资源；未匹配授权默认拒绝，不能回退成登录可访问。后台输入 method/url 只定义授权目标，不创建接口，也不能改变代码中公开或登录接口的策略。

同一端点可对应多个 API 叶子，任一叶子的直属菜单/按钮已获授即可执行；它们的树位置不产生不同的服务端操作。编辑、启停等需要独立权限的动作使用独立端点，不能靠隐藏按钮区分同一请求协议的能力。

认证适配还提供 `refresh(refreshHash, rotationId, expectedSid)` 与 `logout({ access?, refresh? }, expectedSid)`，供统一凭据策略及需要注销的可信服务调用：前者返回双 token 和 SessionSnapshot 交 Cookie 适配写入，后者完成终端撤销并返回 void；输入凭据均已取摘要。调用方传本次请求的凭据摘要与预期终端，不接受任意账户 ID 来跳过认证；Cookie 的读取、写入与清除仍属于 HTTP 适配。普通业务无需轮换凭据。

| 会话公开能力                                           | 参数与结果                                       | 前提与失败                                                             |
| ------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------- |
| `snapshot(tokenHash?, expectedSid='')`                 | access 摘要；返回安全的 `SessionSnapshot`        | Redis 当前身份校验；不回源 SQL，不返回 API 或凭据                      |
| `listOwnSessions(tokenHash?, expectedSid='')`          | access 摘要；返回本人的 `SessionDevice[]`        | 从认证结果取得账户，调用方不指定账户；列表原子复核并清理失效索引       |
| `revokeOwnSessions(tokenHash, target, expectedSid='')` | 目标 sid 或 `all`；返回 void                     | 原子重验有效 access 和目标归属；其他账户返回 404                       |
| `logout({access?, refresh?}, expectedSid)`             | 当前或短期退休凭据摘要；返回 void                | 无凭据/已结束幂等；证明与 sid 不符时不撤销其他终端，Redis 不可用仍失败 |
| `refresh(refreshHash, rotationId, expectedSid)`        | refresh 摘要、UUID 操作 ID；返回 `IssuedSession` | 同次短期回执幂等，身份或代数变化不能恢复旧 token                       |

后端管理范围另用私有 [ManagementScope](../../apps/api/src/modules/identity/services/management-scope.ts)，由数据库一致快照或当前持锁事务计算原始资源 ID 与有效权限。管理服务不能以请求的 Redis `isAdmin` 直接替代数据库范围；没有终端的 seed 不伪造 sessionId。公开能力只暴露与当前任务有关的操作，不暴露 Redis、存储实例或任意字段修改器。

## 使用示例

[班级路由](../../apps/api/src/modules/classes/routes.ts)通过模块注册声明端点访问规则，读取使用当前账户 ID，写入在身份能力的事务回调中调用本模块服务。出勤和随机点名以自身端点授权，经班级 capability 读取当前账户名册，无须取得班级页面的入口资源。具体公开协作见[模块公共能力](module-capabilities.md)。这是现有调用说明，不是独立可运行代码块。

[Cookie 适配](../../apps/api/src/platform/http/session.ts)验证 64 位十六进制凭据后执行 SHA-256；资源 code、雪花 ID 与页面路径均不能当作身份凭据。

## 状态与副作用

普通鉴权由 [Redis 会话存储](../../apps/api/src/modules/identity/sessions/store.ts)在一个原子操作中校验 token、终端、账户代数、角色授权与端点直属父资源关系，不访问 PostgreSQL。每个角色的资源关联与端点映射共享，不按用户或终端复制接口权限。前端资源树由 /me 按需生成，完全不含 API，不能用于服务端鉴权。

写入使用 READ COMMITTED，顺序保持事务、取得 `(184371,1)` 安全锁、读取 Redis 当前会话与接口权限、执行业务及审计、提交。入口检查不能替代锁内重验。Redis 已应用撤权后才取得锁的旧写请求必须失败；数据库提交但事件尚未应用时，请求可以继续使用 Redis 旧关系。角色、账户和资源的管理范围在同一数据库事务中重新构建操作者和目标；管理读取由 IdentityService 在一致数据库快照内重建操作者与目标，避免旧 Redis 管理员标志与新定义混用，HTTP 路由不组织该事务。

权限变更同事务保存审计、版本和 outbox，提交后发布对应增量；失败后台重试，不设置权限更新屏障，不因积压暂停请求。保存成功与同步完成通过 X-Identity-Revision、X-Identity-Sync 区分。具体顺序、错误和初始化边界见 [Redis 权限投影](redis-projection.md)。

[身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts)合并账户角色的明确资源关联。私有 ManagementScope 的 resourceIds 保留原始 ID（含失效与历史 API ID），前端 resources/actionKeys 与接口授权仅使用仍存在的定义；历史 API 自身关联不授予调用权限，API 必须由明确获授的直属菜单/按钮派生。角色/账户管理范围使用原始 ID 与当前派生资源 ID 的并集比较，避免删除定义后把自身残留授权误判为超范围。保存角色授权只接受分组/菜单/按钮并检查父链与页面入口，不保存 API ID，同时检查选中功能的必需接口定义存在；资源定义变化不自动调整关联，也不阻止既有不完整授权继续展示定义仍存在的页面和按钮。在已授父节点下新增 API 会在 Redis 应用增量后取得派生权限，不修改关联；删除或移动 API 后按当前直属父节点重新判断，没有其他已授权匹配 API 时返回 403。

内建管理员具有全量能力：前端资源树中的分组／菜单／按钮全部获授，actionKeys 包含代码登记的全部按钮；接口鉴权与资源范围检查保留管理员例外，使其在目录误配时仍可通过固定修复入口恢复。该例外不跳过业务 owner 检查或最后启用管理员保护。

资源维护与审计查询均可委派。资源改绑检查操作者原有能力、拟绑定能力及受影响角色范围；API 新增/移动/改绑还检查原/新父节点对应授权角色，API 自身的维护范围按派生能力计算；资源删除只要求删除 API，以及普通节点的原始目标资源关系或 API 的当前直属父节点派生关系，不额外检查角色授权 API 或其他引用角色范围。删除共享定义使所有引用角色的有效聚合失去该资源，关联原样保留。角色和账户管理继续禁止向上授权。最后启用管理员保护与内建角色约束继续保留，不能通过资源维护绕过。资源权限与业务数据权限分别检查：班级、学生、点名的 owner 来自可信 user.id，管理员也不能跨账户；越界资源返回 404。

创建账户、改密和重置密码先认证，事务外派生新密码摘要后，在锁内重新认证并写入。改密、重置和停用推进数据库 credentialRevision，Redis 应用后使旧终端及其双 token 失效；个人改密后协调器另执行当前终端注销。个人单端／全部注销直接在 Redis 完成，数据库投影不得覆盖独立 logoutGeneration。密码与摘要不进入审计。

## 真实消费者

[身份路由](../../apps/api/src/modules/identity/routes.ts)、[班级路由](../../apps/api/src/modules/classes/routes.ts)、[出勤路由](../../apps/api/src/modules/attendance/routes.ts)、[随机路由](../../apps/api/src/modules/random-roll-call/routes.ts)和[审计路由](../../apps/api/src/modules/audit/routes.ts)注册接口并消费身份能力；[bootstrap](../../apps/api/src/bootstrap/application.ts)注入实例，不允许业务模块导入其他模块私有实现。

## 验证方式

[平台测试](../../apps/api/test/platform.test.ts)检查 HTTP 注册与契约；[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)检查真实请求权限、范围、事务和账户隔离。运行 `pnpm test:integration` 使用独立测试库，缺少环境不能视为验收通过。

权限修改必须覆盖数据库已提交但尚未同步的窗口、同步失败恢复、直接访问 API、保留会话但同步撤销权限、注册模板与方法不匹配、资源修改后旧角色缺依赖、委派资源与审计、锁内再次鉴权及最后管理员并发保护。浏览器菜单隐藏不能作为这些场景的服务器证据。

## 维护清单

- 模块新增端点同时登记访问策略，验证缺失资源默认拒绝及实际模板匹配。
- 写入保留安全锁和锁内鉴权，不把入口认证快照当成写权限。
- 区分角色保存依赖校验、运行时资源展示和 API 授权，不自动补齐旧角色。
- 资源维护、角色授予、账户管理分别验证可管理范围，审计按普通资源授权。
- 数据归属与历史快照规则继续独立执行，并同步业务与共享契约文档。
