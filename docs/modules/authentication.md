# 身份认证与会话

[文档首页](../README.md) · [模块目录](README.md) · [后端授权](../backend/authorization.md)

## 职责与边界

本模块建立和撤销服务器会话，确认账户状态，并把当前角色、资源树和按钮能力提供给浏览器。凭据验证与 Cookie 由服务端负责，浏览器会话状态只用于展示和调用；业务资源的归属仍由各 API 校验。当前没有公开注册、OAuth 或 refresh token 接口。

## 代码入口

登录页左侧品牌区保留主文案、短句、底部诗句和装饰卡片文字，并随语言选择切换；公共品牌名仍为当前语言的单行名称。登录表单仅保留登录标题、凭据字段与操作，不显示功能宣传或开户机制解释；改密表单保留字段、校验错误与必要的会话失效后果。登录页和应用壳中的改密表单统一使用 Ant Design `Form` / `Form.Item`、输入与按钮；字段复用共享 schema，通过 `noValidate` 关闭浏览器原生校验气泡，按当前界面语言在字段下显示错误。黑白主调、清晰表单、玻璃层次与语义消息反馈由[公共入口](../frontend/app-shell.md)提供。

### 职责与真实入口

服务端 [路由入口](../../apps/api/src/modules/identity/routes.ts)适配登录与 Cookie，[身份服务](../../apps/api/src/modules/identity/services/service.ts)拥有会话写入流程；[身份仓储](../../apps/api/src/modules/identity/repositories/repository.ts) 的 `authenticate` / `userForAccount` 从数据库确认会话、账户状态、角色与当前权限；[password.ts](../../apps/api/src/platform/security/password.ts) 只负责密码和 token 摘要。

Web 的 [LoginPage](../../apps/web/src/pages/login/LoginPage.tsx) 提交凭据；[SessionProvider](../../apps/web/src/stores/session.tsx) 拥有浏览器中的 `user/loading/error`；[AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx) 内的 `ChangePassword` 和 `logout` 消费改密/退出接口。没有自助注册或找回密码接口，忘记密码由有账户管理权限者重置。

[认证 API](../../apps/web/src/api/authentication.ts) 与[改密组件](../../apps/web/src/pages/login/ChangePassword.tsx)分别负责协议调用与表单交互；[IdentityCapability](../../apps/api/src/modules/identity/capabilities/IdentityCapability.ts)提供逐请求身份查询和授权事务入口。

[登录局部样式](../../apps/web/src/pages/login/login.css)维护登录卡片与装饰，不影响公共内容布局。

## 业务规则与流程

### 服务端会话生命周期

1. 登录进入数据库事务，取得 `lockSecurity` 全局事务锁后读取账户。未知账户也执行固定 dummy 摘要校验，避免直接跳过密码派生。
2. 密码不匹配、账户不存在或被停用，统一返回 `401 INVALID_CREDENTIALS`。
3. 成功时生成 32 随机字节的十六进制 token；数据库 `sessions.token_hash` 仅保存其 SHA-256。删除已过期会话及当前浏览器提交的旧 token，再插入新会话。
4. Cookie 名为 `hm_session`，`HttpOnly`、`SameSite=Strict`、`Path=/`，生产环境额外设置 `Secure`；有效期为 12 小时。服务器同时检查 `expires_at`，没有滑动续期或 refresh token 流程。
5. 后续请求只接受 64 位小写十六进制 Cookie，摘要后查询未到期会话，并重新计算启用账户的角色、资源树和按钮能力。权限不固化在 Cookie 中。
6. 退出只删除请求 token 对应的一条会话；改密和管理员重置密码删除该账户的全部会话。停用也删除全部会话，重新启用不会恢复旧登录。

密码摘要格式是 `scrypt:<salt>:<hash>`，salt 为 16 随机字节，派生长度为 64 字节；校验使用 `timingSafeEqual`。不能将其改写成“前端加密后保存”或 JWT。

### Web 请求与会话状态

[request](../../apps/web/src/api/client.ts) 使用同源凭据、JSON body 和写请求安全头，网络异常包装为 `RequestError`。非登录接口收到属于当前 `sessionGeneration` 的 `401` 时触发 `session-expired`；旧代请求的 `401` 不清除新登录。当前代数的非 `/auth/` 请求返回 `403` 时触发权限快照刷新，不自动重试原请求；去重与旧身份通知隔离见[HTTP 与会话](../frontend/session-http.md)。

`SessionProvider` 的 `revision` 防止旧 `/auth/me` 响应覆盖新登录、退出或后发刷新；首次挂载及窗口 focus 都触发刷新。`authenticate` 和 `clear` 同时推进客户端会话代数。这个代数只约束会话失效和权限变化事件，`request<T>` 不会自动屏蔽所有旧的成功响应；业务页面仍需自己的取消、代数或卸载保护。

登录成功写入 SessionProvider，再由[ApplicationRoutes](../../apps/web/src/routes/index.tsx)从 `/login` 转到 `/`。改密成功调用 `clear()`；退出成功仅在发起操作的 AppShell 仍挂载时清会话，身份切换或卸载会取消退出请求并隔离旧回包，详见[应用壳](../frontend/app-shell.md)。`ApplicationRoutes` 在首次连接失败时展示重试页；已有会话刷新遇到非 401 错误时保留用户并显示连接提示。

登录和改密提交前再次解析完整共享 schema，只有校验通过才发起请求；同步提交锁与卸载保护继续约束写入。字段错误保存机器信息并在渲染时翻译，切换界面语言保留输入和现有错误；服务端或网络错误由 `ErrorNotice` 显示。改密确认字段依赖新密码实时校验一致性，重新打开改密弹窗会清空输入和错误，密码内容始终不 trim。

## 数据与接口

### API 与校验

下面的写接口都经过公共来源检查，即使登录或退出不要求有效会话，也不能省略可信 `Origin` 和 `X-Requested-With`。

| 方法与路径                       | 会话/权限                                          | 输入                               | 成功响应                        |
| -------------------------------- | -------------------------------------------------- | ---------------------------------- | ------------------------------- |
| `POST /api/auth/login`           | 无需已有会话；配置每分钟最多 10 次请求             | `{ username, password }`           | `200 SessionUser`，设置 Cookie  |
| `GET /api/auth/me`               | 有效会话                                           | 无业务请求体                       | `200 SessionUser`               |
| `POST /api/auth/logout`          | 不要求认证成功                                     | 无业务字段；处理请求携带的 token   | `200 { ok: true }`，清除 Cookie |
| `POST /api/auth/change-password` | 有效会话，无额外资源授权；配置每分钟最多 10 次请求 | `{ currentPassword, newPassword }` | `200 { ok: true }`，清除 Cookie |

[共享 schema](../../packages/contracts/src/index.ts) 的具体规则：

- 登录名先 trim，长度 3–40，仅允许英文字母、数字、点、下划线、短横线，再转小写。
- 登录密码和当前密码长度 1–128；新密码长度 12–128。密码不 trim，没有额外大小写/数字/符号组合要求。
- 这些认证 body 使用 `z.object`，未知字段会从解析结果移除；不能描述为拒绝所有未知字段。
- `SessionUser` 的完整字段见 [工作台](workspace.md#api-与数据输入)。密码摘要与服务器 token 摘要均不返回。

## 权限与异常

### 改密、事务和错误

改密先认证，再计算新密码摘要，随后通过 `mutate` 取得锁并重新认证，在事务中验证旧密码、更新摘要、删除所有会话。旧密码错误返回 `400 WRONG_PASSWORD`，事务不提交。锁和撤权竞态详见 [后端授权](../backend/authorization.md)。

公共错误还包括 `400 VALIDATION_FAILED`、`403 FORBIDDEN`（来源检查）、`401 UNAUTHENTICATED`、`429 RATE_LIMITED`。退出不检查账户状态，因此即使 token 过期也可以清 Cookie；它直接删除会话，不使用 `mutate` 的全局锁。

## 使用与扩展

### 扩展与已有测试

改变有效期、Cookie 或密码策略时，同时检查 identity 路由与用例、密码能力、共享 schema、`LoginPage`、`ChangePassword`、账户重置密码和 seed；不要仅修改表单的输入限制。

页面通过 `useSession` 消费会话，通过 `request` 发起 JSON 请求；登录、改密和退出的完整实际调用分别见 `LoginPage` 与 `AppShell`。新业务读取的资源 key、AbortController 和写回调保护由调用页面承担，不能用 SessionProvider 的代数替代。

### 成功接入与边界场景

以下为说明性调用流程，不是独立可执行示例；HTTP 写入沿用本页的会话、权限和来源检查要求。

| 场景     | 真实调用与结果                                                                                                                                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 成功登录 | `LoginPage` 使用 `request('/auth/login', { method: 'POST', body: { username, password } })` 提交有效凭据，底层调用 `POST /api/auth/login`。收到 `200 SessionUser` 后才调用 `authenticate(user)`，浏览器保留服务端 Cookie，路由进入工作台。 |
| 密码错误 | 相同接口收到错误密码时返回 `401 INVALID_CREDENTIALS`，`request` 抛出 `RequestError`，登录页保留错误提示。调用者不把错误体传给 `authenticate`，也不将登录失败当作新会话建立。                                                               |

## 验证方式

[password.test.ts](../../apps/api/test/password.test.ts) 检查随机 salt、Unicode 密码与校验；[integration.test.ts](../../apps/api/test/integration.test.ts) 包含同源写保护、Cookie、退出/停用、改密/重置后所有会话撤销、过期会话与登录限流；[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 包含真实浏览器登录/退出与框架导航。这是已读测试的覆盖说明，执行要求见 [测试指南](../standards/testing.md)。

运行 `pnpm --filter @halfacre/api test:unit` 验证密码能力，运行 `pnpm test:integration` 验证真实 HTTP 与数据库，运行 `pnpm test:browser:isolated` 验证本页链接的浏览器场景。隔离运行器创建自有临时库、服务和凭据，结束后只清理本作业资源；不复用开发数据库。执行范围和环境要求见[测试规范](../standards/testing.md)。

现有 API 用例不覆盖每一种浏览器焦点刷新与旧成功响应交错时序；此类客户端变更应单独补充针对性验证。

## 维护清单

- 会话规则变更同步 identity 路由与用例、身份仓储、密码能力、SessionProvider、request 与受影响页面的失效/重试行为。
- 密码字段或策略变更同步共享 schema、登录/改密/重置表单、账户创建和 seed；保留密码不 trim 的既有语义。
- Cookie、时间、错误码、撤销范围或权限刷新变化同步本页、[后端授权](../backend/authorization.md)及认证集成测试。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [账户管理](accounts.md)
