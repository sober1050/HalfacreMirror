# 身份认证与会话

[文档首页](../README.md) · [模块目录](README.md) · [后端授权](../backend/authorization.md)

## 职责与真实入口

服务端 [app.ts](../../apps/api/src/app.ts) 拥有登录、Cookie 和会话写入流程；[store.ts](../../apps/api/src/store.ts) 的 `authenticate` / `userForAccount` 从数据库确认会话、账户状态、角色与当前权限；[password.ts](../../apps/api/src/password.ts) 只负责密码和 token 摘要。

Web 的 [LoginPage](../../apps/web/src/LoginPage.tsx) 提交凭据；[SessionProvider](../../apps/web/src/session.tsx) 拥有浏览器中的 `user/loading/error`；[AppShell](../../apps/web/src/framework/AppShell.tsx) 内的 `ChangePassword` 和 `logout` 消费改密/退出接口。没有自助注册或找回密码接口，忘记密码由有账户管理权限者重置。

## API 与校验

下面的写接口都经过公共来源检查，即使登录或退出不要求有效会话，也不能省略可信 `Origin` 和 `X-Requested-With`。

| 方法与路径                       | 会话/权限                                        | 输入                               | 成功响应                        |
| -------------------------------- | ------------------------------------------------ | ---------------------------------- | ------------------------------- |
| `POST /api/auth/login`           | 无需已有会话；配置每分钟最多 10 次请求           | `{ username, password }`           | `200 SessionUser`，设置 Cookie  |
| `GET /api/auth/me`               | 有效会话                                         | 无业务请求体                       | `200 SessionUser`               |
| `POST /api/auth/logout`          | 不要求认证成功                                   | 无业务字段；处理请求携带的 token   | `200 { ok: true }`，清除 Cookie |
| `POST /api/auth/change-password` | 有效会话，无额外权限码；配置每分钟最多 10 次请求 | `{ currentPassword, newPassword }` | `200 { ok: true }`，清除 Cookie |

[共享 schema](../../packages/contracts/src/index.ts) 的具体规则：

- 登录名先 trim，长度 3–40，仅允许英文字母、数字、点、下划线、短横线，再转小写。
- 登录密码和当前密码长度 1–128；新密码长度 12–128。密码不 trim，没有额外大小写/数字/符号组合要求。
- 这些认证 body 使用 `z.object`，未知字段会从解析结果移除；不能描述为拒绝所有未知字段。
- `SessionUser` 的完整字段见 [工作台](workspace.md#api-与数据输入)。密码摘要与服务器 token 摘要均不返回。

## 服务端会话生命周期

1. 登录进入数据库事务，取得 `lockSecurity` 全局事务锁后读取账户。未知账户也执行固定 dummy 摘要校验，避免直接跳过密码派生。
2. 密码不匹配、账户不存在或被停用，统一返回 `401 INVALID_CREDENTIALS`。
3. 成功时生成 32 随机字节的十六进制 token；数据库 `sessions.token_hash` 仅保存其 SHA-256。删除已过期会话及当前浏览器提交的旧 token，再插入新会话。
4. Cookie 名为 `hm_session`，`HttpOnly`、`SameSite=Strict`、`Path=/`，生产环境额外设置 `Secure`；有效期为 12 小时。服务器同时检查 `expires_at`，没有滑动续期或 refresh token 流程。
5. 后续请求只接受 64 位小写十六进制 Cookie，摘要后查询未到期会话，并重新计算启用账户的角色/菜单/权限。权限不固化在 Cookie 中。
6. 退出只删除请求 token 对应的一条会话；改密和管理员重置密码删除该账户的全部会话。停用也删除全部会话，重新启用不会恢复旧登录。

密码摘要格式是 `scrypt:<salt>:<hash>`，salt 为 16 随机字节，派生长度为 64 字节；校验使用 `timingSafeEqual`。不能将其改写成“前端加密后保存”或 JWT。

## 改密、事务和错误

改密先认证，再计算新密码摘要，随后通过 `mutate` 取得锁并重新认证，在事务中验证旧密码、更新摘要、删除所有会话。旧密码错误返回 `400 WRONG_PASSWORD`，事务不提交。锁和撤权竞态详见 [后端授权](../backend/authorization.md)。

公共错误还包括 `400 INVALID_INPUT`、`403 FORBIDDEN`（来源检查）、`401 UNAUTHENTICATED`、`429 RATE_LIMITED`。退出不检查账户状态，因此即使 token 过期也可以清 Cookie；它直接删除会话，不使用 `mutate` 的全局锁。

## Web 请求与会话状态

[request](../../apps/web/src/api.ts) 使用同源凭据、JSON body 和写请求安全头，网络异常包装为 `RequestError`。非登录接口收到属于当前 `sessionGeneration` 的 `401` 时触发 `session-expired`；旧代请求的 `401` 不清除新登录。

`SessionProvider` 的 `revision` 防止旧 `/auth/me` 响应覆盖新登录、退出或后发刷新；首次挂载及窗口 focus 都触发刷新。`authenticate` 和 `clear` 同时推进客户端会话代数。这个代数只约束失效事件，`request<T>` 不会自动屏蔽所有旧的成功响应；业务页面仍需自己的取消、代数或卸载保护。

登录成功写入 SessionProvider，再由路由从 `/login` 转到 `/`。改密成功和退出成功调用 `clear()`。`Application` 在首次连接失败时展示重试页；已有会话刷新遇到非 401 错误时保留用户并显示连接提示。

## 扩展与已有测试

改变有效期、Cookie 或密码策略时，同时检查 `app.ts`、`password.ts`、共享 schema、`LoginPage`、`AppShell.ChangePassword`、账户重置密码和 seed；不要仅修改表单的输入限制。

[password.test.ts](../../apps/api/test/password.test.ts) 检查随机 salt、Unicode 密码与校验；[integration.test.ts](../../apps/api/test/integration.test.ts) 包含同源写保护、Cookie、退出/停用、改密/重置后所有会话撤销、过期会话与登录限流；[workspace.spec.ts](../../tests/browser/workspace.spec.ts) 包含真实浏览器登录/退出与框架导航。这是已读测试的覆盖说明，执行要求见 [测试指南](../development/testing.md)。

[返回模块目录](README.md) · [返回文档首页](../README.md) · [账户管理](accounts.md)
