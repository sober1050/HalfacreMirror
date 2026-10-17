# 身份认证与终端会话

[文档首页](../README.md) · [模块目录](README.md) · [后端授权](../backend/authorization.md)

## 职责与边界

身份模块校验密码、维护 Redis 终端会话和双 token、聚合前端展示权限，并提供终端查询及撤销。普通鉴权、`/me` 和续期只访问 Redis；密码登录、账户管理与权限变更继续使用 PostgreSQL。资源定义、角色授权和账户角色是持久业务数据，Redis 保存共享关系投影，不给每个终端复制完整权限。

没有公开注册、找回密码或 OAuth 协议；忘记密码由获授权的账户维护者重置。班级与点名归属仍由业务 API 使用可信账户校验。

## 代码入口

| 入口                                                                                                                                                                    | 职责                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [身份路由](../../apps/api/src/modules/identity/routes.ts)                                                                                                               | 认证及终端端点、输入校验与 Cookie 适配                         |
| [身份用例](../../apps/api/src/modules/identity/services/service.ts)                                                                                                     | 密码登录、个人终端、管理读取快照、账户写入、审计与 outbox      |
| [SessionStore](../../apps/api/src/modules/identity/sessions/store.ts)                                                                                                   | 唯一内部会话服务：创建、读取、轮换、撤销、索引期限、展示和回执 |
| [会话 Lua](../../apps/api/src/modules/identity/sessions/scripts.ts)                                                                                                     | Redis 原子鉴权、凭据轮换与注销代数                             |
| [权限投影](../backend/redis-projection.md)                                                                                                                              | 持久变更的增量发布、去重与恢复                                 |
| [Cookie](../../apps/api/src/platform/http/session.ts)、[密码](../../apps/api/src/platform/security/password.ts)                                                         | Cookie 路径/期限，scrypt 和 token 摘要                         |
| [身份能力](../../apps/api/src/modules/identity/capabilities/IdentityCapability.ts)                                                                                      | 统一鉴权与写锁后复核                                           |
| [登录页](../../apps/web/src/pages/login/LoginPage.tsx)、[改密](../../apps/web/src/pages/login/ChangePassword.tsx)、[登录样式](../../apps/web/src/pages/login/login.css) | 共享表单校验、三语、草稿和提交锁                               |
| [会话协调](../frontend/session-http.md)、[登录设备](../frontend/session-devices.md)                                                                                     | 浏览器同源锁、续期、错误恢复和终端界面                         |

## 业务规则与流程

### 会话和权限

每次独立登录产生新的终端 ID 与两份随机 token；同浏览器重新登录可撤销其真实凭据所证明的旧终端，其他浏览器不受影响。token 为 32 随机字节的十六进制值，常规 Redis 索引保存 SHA-256 摘要。终端记录当前凭据代数、账户凭据版本、账户注销代数与期限；任何一项不匹配都不能凭旧索引通过鉴权。

密码使用 scrypt、独立随机 salt 和恒定时间比较。登录沿现有安全锁校验数据库账户和密码，失败统一 INVALID_CREDENTIALS；普通接口不重复查询数据库密码或重新聚合 SQL 权限。

访问接口时从 Redis 当前角色关系与接口映射检查精确端点。菜单/按钮只授予直属 API，不递归授予所有子菜单/按钮。权限变更提交后增量发布到 Redis，不遍历用户或会话，不设置更新屏障；发布前的请求可按旧关系执行，发布后使用新关系。审计与 outbox 同事务持久化，失败重试不等于已完成撤权。

### 会话状态归属与回收

当前账户属于请求上下文；业务通过[身份公开能力](../backend/authorization.md#公开接口)取得可信身份、本人快照/设备及退出能力。SessionStore 拥有会话状态与联合清理，Cookie 由 HTTP 适配负责。管理员撤销经管理服务检查资源、数据库范围与审计，使用 outbox 的同一次原子应用组合[会话规则](../../apps/api/src/modules/identity/sessions/lifecycle.ts)，不先发布版本再单独撤销。

| 状态                                          | 期限及回收责任                                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `session:<sid>`、当前 access/refresh 摘要索引 | 分别按 refresh/access/refresh 截止时间到期；单端退出、替换或单端撤销删除可定位的当前记录            |
| `account-sessions:<accountId>`                | ZSET 分数为 refresh 截止时间；创建、续期、单端退出同步维护，整个 key 按最晚剩余分数到期；空集合消失 |
| 全部注销或凭据/状态失效                       | 同一次原子操作清空设备索引；旧会话和 token 可留到原定期限，但代数/状态校验立即拒绝它们              |
| 退休 refresh 与加密轮换回执                   | 最多保留配置的回执期限，并受新 refresh 截止时间限制；单端失效后不能用于恢复登录                     |
| `refresh-limit:<sid>`                         | 首次计数后 60 秒到期；可定位的单端退出同时删除                                                      |
| 前端展示 `view:<accountId>:<revision>`        | 写入后 60 秒到期；读取前总是重新鉴权，不是认证依据                                                  |
| 账户、角色、资源、端点投影及独立注销代数      | 身份共享状态，不随单端退出删除；按投影与恢复规则管理                                                |

设备列表和[存量维护](../../apps/api/src/modules/identity/sessions/maintenance.ts)在 Lua 内重新读取账户、代数和会话后再清理索引，避免旧快照误删并发续期的有效成员。无后续操作的账户依靠索引 TTL 最终回收；从旧版本遗留的无 TTL 索引按[发布流程](../operations/release.md#会话索引维护)执行一次性检查/修复。

### 期限与 Cookie

[配置入口](../../apps/api/src/platform/config/index.ts)提供 `AUTH_ACCESS_TOKEN_TTL_SECONDS`（默认 900）、`AUTH_REFRESH_TOKEN_TTL_SECONDS`（604800）、`AUTH_SESSION_ABSOLUTE_TTL_SECONDS`（2592000）及 `AUTH_ROTATION_RECEIPT_TTL_SECONDS`（30）。期限在启动时校验；新签发的 token 到期时间不能超过终端绝对期限，续期不后移该绝对期限。

`hm_access` Cookie 使用 Path=/api，`hm_refresh` 使用 Path=/api/auth；均为 HttpOnly、SameSite=Strict、明确 Max-Age，生产加 Secure。关闭页面或浏览器不执行退出，持久 Cookie 仍有效时可恢复；用户清 Cookie、无痕模式或退出时清站点数据不在保持登录保证内。Cookie 留存本身不替代 Redis 会话状态与期限检查。旧 `hm_session` 按原 Path=/ 清理，不转换为新凭据。

### 双 token 与恢复

refresh 使用真实 refresh Cookie 和 UUID rotationId，原子检查终端及账户状态，保持 sid、推进 tokenRevision，并同时更换两份 token。旧 token 不能再次独立授权；同一次轮换在短期内可通过加密回执重发同一代结果，支持响应丢失恢复。回执仍检查当前代数与撤销状态，不能下发跨代历史 Cookie。密文回执仅封装两份 token，并通过 AES-GCM 附加认证数据绑定 epoch、sid、rotationId 及轮换前后代数；回放按原子操作返回的当前代数解密，不信任预读版本。它是只保存摘要的短期例外，不进入日志或审计。

已消费旧 refresh 在退休索引有效期内使用不同 rotationId 返回 REFRESH_STALE，索引到期后返回 REFRESH_TOKEN_INVALID；两者都不自动撤销新终端。这不是 OAuth 中“发现重放就注销整个 token 家族”的策略。Redis 关键结构缺失或不可连接返回 503，不回退到 PostgreSQL 或旧权限。

浏览器使用同源 Web Lock 串行登录、续期、退出和改密，单页共享恢复 Promise。拿锁后先原始 `/me`，当前 Cookie 已有效则复用；sid 变化取消旧业务意图。只有认证层已拒绝、handler 尚未执行的请求可以恢复后重发一次。403、超时、网络错误和普通 5xx 不自动重发。刷新失败需复核当前 Cookie 后才可清本地身份，旧响应不能直接注销新登录；完整状态规则见[HTTP 与会话](../frontend/session-http.md)。

### 注销与改密

指定终端撤销只影响该 sid；全部注销推进账户 logoutGeneration 并清空账户设备索引，不依赖逐条删除会话完成。当前终端退出与续期交错时，可用短期退休 refresh 索引及对应回执证明原 sid；即使续期先完成，退出仍撤销该终端的最新凭据。过期或错误的退休证明不能撤销终端，预期 sid 不同也不会操作新登录。终端列表过滤过期、撤销及代数不匹配会话。lastSeenAt 仅展示且节流更新，不滑动延长期限。

改密、管理员重置密码和停用在 PostgreSQL 事务中推进 credentialRevision 并记录 outbox；Redis 应用事件后，旧终端及其期间续期出的 token 都失效。重新启用不回退版本。本人改密成功后，浏览器在同一锁内继续注销当前终端；退出未确认时显示“密码已修改，退出未完成”，只重试退出。密码错误返回 WRONG_PASSWORD，事务回滚。

Redis 重启或状态丢失后，认证请求和 readiness 保持 503；需按恢复流程准备空的专用 Redis，再重启 API，以新安全代际重建权限，旧终端重新登录。仅 API 进程重启可以复用健康 Redis。恢复与部署限制见[权限投影](../backend/redis-projection.md)，不从旧认证快照恢复 token。

## 数据与接口

写接口统一检查同源 Origin 和 X-Requested-With；已知身份带 X-Expected-Session 防止切账号后旧操作进入新身份，不以该头认证。

| 方法与路径                     | 凭据与输入                                        | 成功响应                                         |
| ------------------------------ | ------------------------------------------------- | ------------------------------------------------ |
| POST /api/auth/login           | username/password；无已有会话要求                 | SessionSnapshot，设置双 Cookie                   |
| GET /api/auth/me               | access                                            | SessionSnapshot                                  |
| POST /api/auth/refresh         | refresh；严格 body `{ rotationId: UUID }`         | SessionSnapshot，轮换双 Cookie                   |
| POST /api/auth/logout          | access/refresh，可处理过期 access；无凭据幂等清理 | `{ ok: true }`，清双 Cookie                      |
| GET /api/auth/sessions         | access；自己的终端                                | SessionDevice[]                                  |
| DELETE /api/auth/sessions/:id  | access；校验终端归属                              | `{ ok: true }`                                   |
| POST /api/auth/logout-all      | access；当前账户                                  | `{ ok: true }`，清双 Cookie                      |
| POST /api/auth/change-password | access；currentPassword/newPassword               | `{ ok: true }` 及投影同步头；响应本身不清 Cookie |

登录与改密按来源 IP 每分钟最多 10 次；refresh 按来源 IP 每分钟最多 60 次，并在 Redis 中按 sid 每 60 秒最多执行 30 次新轮换。有效的同次回执恢复不消耗终端轮换额度，但仍受来源 IP 限流；超限返回 429 RATE_LIMITED，不撤销当前登录。终端管理不需要业务菜单；管理别人使用[账户接口](accounts.md)的独立资源授权与当前数据库范围。

[身份契约](../../packages/contracts/src/identity.ts)定义 SessionSnapshot：`user` 只含账户展示信息、角色摘要、分组/菜单/按钮树、actionKeys 和 isAdmin；另含 authorizationRevision 和 session 元数据。会话绝不返回 API 节点、method/url、原始 resourceIds 或凭据。SessionDevice 含 id/current/createdAt/lastSeenAt/expiresAt/absoluteExpiresAt/userAgent，不包含 token 摘要。

登录名 trim 后 3–40 位，限英文、数字、点、下划线和短横线并转小写；登录/当前密码 1–128 位，新密码 12–128 位。密码不 trim。登录与改密 body 的未知字段由 z.object 移除，refresh 为严格 schema，不能将二者混写为一条规则。

## 权限与异常

机器错误按[跨端错误协议](../contracts/error-protocol.md)区分凭据失效、角色权限、身份切换、暂不可用与限流。普通失败响应不清 Cookie；显式注销才清理准确路径。网络断开和前端取消不能证明服务端没有轮换或写入。

单端结束后已删除的 access/refresh 摘要索引返回 ACCESS_TOKEN_INVALID/REFRESH_TOKEN_INVALID；仍在短期保留范围内的退休索引可定位到已撤销终端并返回 SESSION_REVOKED。全部注销或凭据代数不符仍返回 SESSION_REVOKED，账户停用返回 ACCOUNT_DISABLED；客户端都按既有认证失效协议处理，不能用错误码猜测终端仍可使用。

管理操作的 X-Identity-Revision/X-Identity-Sync 表示数据库提交版本是否已应用到 Redis；pending 表示已保存、同步中，不代表保存失败。资源更新期间服务继续按当前 Redis 关系鉴权。

## 使用与扩展

页面使用 useSession 的 user/snapshot/loading/error/refresh，不直接修改身份。密码和 Cookie 操作调用 authenticationApi，不能绕过协调器使用普通 request 触发递归续期。业务草稿、取消与目标 key 仍由业务页面拥有；认证协调不替代资源级防重与迟到响应隔离。

登录表单、改密及终端抽屉只保留标题、字段、状态、操作和必要后果。登录左侧品牌区是三语品牌展示例外；公共毛玻璃样式和 Ant Form 规则不变。

## 验证方式

[终端会话测试](../../apps/api/test/sessions.test.ts)覆盖真实 Redis 并发轮换、回执恢复、注销交错、终端限流、期限及零 SQL 热路径；另直接检查索引成员、真实 Redis 到期、跨账户替换、错误 key 类型无部分写入、维护干跑/重跑和 epoch 变化。[密码测试](../../apps/api/test/password.test.ts)、[API 集成测试](../../apps/api/test/integration.test.ts)及[会话契约测试](../../packages/contracts/test/session.test.ts)分别检查密码、真实 HTTP/Redis 生命周期与响应白名单。[协调器单测](../../apps/web/test/session-coordinator.test.ts)验证重发和竞态；[会话浏览器测试](../../tests/browser/sessions.spec.ts)验证真实浏览器同源锁及模拟终端 UI，[工作流](../../tests/browser/workspace.spec.ts)连接真实服务。

运行 `pnpm check`、`pnpm test:integration`、`pnpm test:browser:isolated` 和 `pnpm test:release`。隔离入口必须同时准备自有 PostgreSQL 与 Redis。源码和测试覆盖说明不表示这些入口本轮已经执行通过；最终结果在实施记录与交付中分别报告。

## 维护清单

- 同步 Cookie 路径、期限、Redis TTL 和清理，避免不同规则导致凭据表面仍有效。
- 新认证错误确认 handler 执行边界，写入超时不添加自动重试。
- 维护同步顺序、注销代数、回执和恢复代际，不能由普通账户投影覆盖 logoutGeneration。
- 同步契约、同源锁、三语、终端权限及真实数据库/Redis/多标签页验证。
