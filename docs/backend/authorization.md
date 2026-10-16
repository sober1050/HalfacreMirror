# 认证、资源授权与写入事务

[文档首页](../README.md) · [后端目录](README.md) · [事务](transactions.md)

## 职责与边界

[IdentityCapability](../../apps/api/src/modules/identity/capabilities/IdentityCapability.ts)负责会话认证与资源授权，跨模块只依赖[公开类型](../../apps/api/src/modules/identity/public.ts)。模块注册接口访问策略，由 HTTP 注册层统一实施拦截。`registerAuthorization(app, capability)` 注入身份实现；`requestActor(request)` 读取已验证身份，`requestMutation(request, action)` 在注册层已建立的当前事务内执行写用例，缺少上下文时拒绝调用。菜单、页面与按钮控制浏览器展示，不能替代 API 权限及数据归属检查。

## 公开接口

身份能力提供读请求认证和写入事务入口；参数使用会话 token 摘要与当前已注册端点，返回可信 `SessionUser`。写回调接收不透明 `OperationContext` 和当前账户，在同一事务执行仓储、跨模块协作与审计。`read(tokenHash?, requirement?)` 返回当前身份；`mutate(tokenHash, requirement, action)` 在锁内重验。`PermissionRequirement` 为 `{ method, url }` 或 null，null 仅要求有效会话。

[注册层](../../apps/api/src/platform/http/contracts.ts)与[HTTP 授权适配](../../apps/api/src/platform/http/authorization.ts)要求每条路由声明公开、登录或资源授权策略。普通账户的资源授权按 HTTP 方法与已解析路由模板匹配由已授权菜单/按钮派生的直属 API 资源；未匹配授权默认拒绝，不能回退成登录可访问。后台输入 method/url 只定义授权目标，不创建接口，也不能改变代码中公开或登录接口的策略。

同一端点可对应多个 API 叶子，任一叶子的直属菜单/按钮已获授即可执行；它们的树位置不产生不同的服务端操作。编辑、启停等需要独立权限的动作使用独立端点，不能靠隐藏按钮区分同一请求协议的能力。

## 使用示例

[班级路由](../../apps/api/src/modules/classes/routes.ts)通过模块注册声明端点访问规则，读取使用当前账户 ID，写入在身份能力的事务回调中调用本模块服务。出勤和随机点名以自身端点授权，经班级 capability 读取当前账户名册，无须取得班级页面的入口资源。具体公开协作见[模块公共能力](module-capabilities.md)。这是现有调用说明，不是独立可运行代码块。

[Cookie 适配](../../apps/api/src/platform/http/session.ts)验证 64 位十六进制凭据后执行 SHA-256；资源 code、雪花 ID 与页面路径均不能当作身份凭据。

## 状态与副作用

读鉴权通过 REPEATABLE READ READ ONLY 事务，在一个一致快照内装配账户、角色关联和资源定义，避免并发撤权与改绑拼出旧关联加新能力。它只保证当前认证读取一致，不能替代后续写事务的重验。

写入使用 READ COMMITTED，顺序保持事务、取得 `(184371,1)` 安全锁、读取最新会话与权限、执行业务及审计、提交。入口拦截不能替代锁内重新鉴权；撤权后才取得锁的旧写请求必须失败。登录和初始化使用同一把锁；退出删除当前会话。

[身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts)合并账户角色的明确资源关联。普通账户的 SessionUser.resourceIds 保留原始 ID（含失效与历史 API ID），resources/actionKeys 与接口授权仅使用仍存在的定义；历史 API 自身关联不授予调用权限，API 必须由明确获授的直属菜单/按钮派生。角色/账户管理范围使用原始 ID 与当前派生资源 ID 的并集比较，避免删除定义后把自身残留授权误判为超范围。保存角色授权只接受分组/菜单/按钮并检查父链与页面入口，不保存 API ID，同时检查选中功能的必需接口定义存在；资源定义变化不自动调整关联，也不阻止既有不完整授权继续展示定义仍存在的页面和按钮。在已授父节点下新增 API 会即时取得派生权限，不修改关联；删除或移动 API 后按当前直属父节点重新判断，没有其他已授权匹配 API 时返回 403。

内建管理员具有全量能力：会话资源 ID 为当前全部定义，资源树全部获授，actionKeys 包含代码登记的全部按钮；接口鉴权与资源范围检查保留管理员例外，使其在目录误配时仍可通过固定修复入口恢复。该例外不跳过业务 owner 检查或最后启用管理员保护。

资源维护与审计查询均可委派。资源改绑检查操作者原有能力、拟绑定能力及受影响角色范围；API 新增/移动/改绑还检查原/新父节点对应授权角色，API 自身的维护范围按派生能力计算；资源删除只要求删除 API，以及普通节点的原始目标资源关系或 API 的当前直属父节点派生关系，不额外检查角色授权 API 或其他引用角色范围。删除共享定义使所有引用角色的有效聚合失去该资源，关联原样保留。角色和账户管理继续禁止向上授权。最后启用管理员保护与内建角色约束继续保留，不能通过资源维护绕过。资源权限与业务数据权限分别检查：班级、学生、点名的 owner 来自可信 user.id，管理员也不能跨账户；越界资源返回 404。

创建账户、改密和重置密码先认证，事务外派生新密码摘要后，在锁内重新认证并写入。改密、重置和停用撤销相应会话；密码与摘要不进入审计。

## 真实消费者

[身份路由](../../apps/api/src/modules/identity/routes.ts)、[班级路由](../../apps/api/src/modules/classes/routes.ts)、[出勤模块](../../apps/api/src/modules/attendance/module.ts)、[随机模块](../../apps/api/src/modules/random-roll-call/module.ts)和[审计模块](../../apps/api/src/modules/audit/module.ts)注册接口并消费身份能力；[bootstrap](../../apps/api/src/bootstrap/application.ts)注入实例，不允许业务模块导入其他模块私有实现。

## 验证方式

[平台测试](../../apps/api/test/platform.test.ts)检查 HTTP 注册与契约；[PostgreSQL 集成测试](../../apps/api/test/integration.test.ts)检查真实请求权限、范围、事务和账户隔离。运行 `pnpm test:integration` 使用独立测试库，缺少环境不能视为验收通过。

权限修改必须覆盖直接访问 API、保留会话但撤销权限、注册模板与方法不匹配、资源修改后旧角色缺依赖、委派资源与审计、锁内再次鉴权及最后管理员并发保护。浏览器菜单隐藏不能作为这些场景的服务器证据。

## 维护清单

- 模块新增端点同时登记访问策略，验证缺失资源默认拒绝及实际模板匹配。
- 写入保留安全锁和锁内鉴权，不把入口认证快照当成写权限。
- 区分角色保存依赖校验、运行时资源展示和 API 授权，不自动补齐旧角色。
- 资源维护、角色授予、账户管理分别验证可管理范围，审计按普通资源授权。
- 数据归属与历史快照规则继续独立执行，并同步业务与共享契约文档。
