# 会话与 HTTP 封装

[文档导航](../README.md) · [前端公共能力](README.md) · [错误协议](../contracts/error-protocol.md)

## 职责与边界

[HTTP 客户端](../../apps/web/src/api/client.ts)处理同源 JSON、预期终端隔离和一次认证恢复后的有限重发。[原始传输](../../apps/web/src/api/transport.ts)不触发续期；[认证协调器](../../apps/web/src/api/session-coordinator.ts)统一登录、续期、退出、改密和浏览器同源锁。[SessionProvider](../../apps/web/src/stores/session.tsx)向 React 发布当前会话及连接错误。

浏览器不读取双 token，Cookie 由服务端设置 HttpOnly、持久期限和生产 Secure。关闭页面不执行退出；重新打开先请求 `/me`，access 无效而 refresh 有效时续期。前端不会在 localStorage 或广播消息中保存 token、完整权限或密码。

## 公开接口

### 会话与认证

| 接口                                        | 参数与返回                                                | 边界                                                               |
| ------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------ |
| useSession                                  | 返回 user、snapshot、loading、error、syncPending、refresh | 必须位于 SessionProvider 内；snapshot 为 SessionSnapshot 或 null   |
| refresh                                     | 无参数，Promise<void>                                     | 合并并发恢复；确认认证失效时清身份，暂时失败保留身份并展示机器错误 |
| authenticationApi.me                        | Promise<SessionSnapshot>                                  | 锁内复核，必要时续期                                               |
| authenticationApi.login                     | username/password → SessionSnapshot                       | 同源锁内登录，不自动重发密码请求                                   |
| authenticationApi.logout                    | Promise<Success>                                          | 锁内复核预期 sid，确认服务端退出后清本地                           |
| authenticationApi.changePassword            | currentPassword/newPassword → Promise<void>               | 同锁内改密后注销；保存成功但注销失败抛 PasswordLogoutError         |
| authenticationApi.revokeSession / logoutAll | 指定 sid 或无参数 → Promise<Success>                      | 仅自己终端；注销当前终端后清 Cookie 与本地身份                     |

### 请求和错误

| 接口                                      | 参数与返回                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| request<T>(path, options?)                | path 不含 /api；method 默认 GET；body、signal 可选；返回 Promise<T>    |
| rawRequest<T>                             | 同请求选项，额外接受 expectedSession；仅协调器和传输层使用，不自动续期 |
| RequestError                              | ApplicationError 子类，保留机器 code、status、issues、traceId          |
| normalizeError / validationError          | 生成未翻译的 AppError，由 ErrorContent 渲染                            |
| withQuery                                 | path、URLSearchParams → 编码后的路径                                   |
| getSessionSnapshot / getSessionGeneration | 读取当前快照与身份代数，供请求隔离                                     |
| acceptSession / subscribeSession          | 发布快照、订阅并返回取消订阅函数；身份变化才推进 generation            |
| recoverSession / verifySession            | 恢复可续期／仅复核；均通过 Web Locks，不允许锁重入                     |
| startSessionNotifications                 | 监听同源元数据通知并返回清理函数；通知后重新访问服务端                 |
| withAuthenticationLock                    | 串行认证操作；缺少 Web Locks 时返回 SERVICE_UNAVAILABLE                |
| advanceSessionGeneration                  | 推进身份代数，供请求隔离验证；业务页面不得使用它代替注销               |

`request` 的泛型不作成功响应运行时校验；错误使用共享 `apiErrorSchema` 验证。取消的普通读取原样抛出取消原因；网络失败转换为 NETWORK_ERROR，非 JSON 成功响应为 INVALID_RESPONSE。

## 使用示例

[班级 API](../../apps/web/src/api/classes.ts)只提交路径、方法和共享输入；页面持有草稿、防重锁、错误和保存后的列表刷新。所有业务请求自动附当前 `X-Expected-Session`，调用方不能从表单选择账户身份。

[LoginPage](../../apps/web/src/pages/login/LoginPage.tsx)等待协调器在锁内发布登录返回的 SessionSnapshot。[ChangePassword](../../apps/web/src/pages/login/ChangePassword.tsx)区分“保存失败”与“密码已修改，退出未完成”；后者只重试退出，不重新提交密码。以上真实消费者为完整接入参考，不提供另一套独立启动示例。

## 状态与副作用

单页并发请求共用一个 Promise；跨标签页通过 `navigator.locks.request('halfacre:auth', ...)` 排他协调。锁内先使用原始 `/me`：当前 Cookie 已有效则复用；sid 变化则更新身份并取消旧操作；仍需续期才 POST refresh。续期只增加 tokenRevision，不更换身份 generation；授权快照另有 authorizationRevision。

未完成续期的随机 rotationId 存于 localStorage，重试复用同次 ID。服务端短期回执只回放同代凭据。存储受限时仍使用锁，并在内存保留同一页面未完成的 rotationId；跨页面关闭后的回执恢复无法依靠该内存记录。重发请求发现 SESSION_CHANGED 时只同步新身份，不发第三次业务请求。BroadcastChannel 只发布 sid 与 tokenRevision；消息不承担互斥或认证。无 Web Locks 的非安全环境不使用 localStorage 伪造锁，显示暂不可用。

| 结果                                           | 行为                                       |
| ---------------------------------------------- | ------------------------------------------ |
| ACCESS_TOKEN_*、SESSION_REVOKED 等认证前置失败 | 锁内复核和最多一次续期；原请求最多重发一次 |
| 重发仍认证失败                                 | 再锁内复核，不第三次发送业务请求           |
| REFRESH_STALE 或 SESSION_CHANGED               | 复核当前 Cookie；不同 sid 不重放旧操作     |
| refresh 确认失效，且复核无有效新会话           | 清本地身份，不让旧错误清掉有效新会话       |
| 当前身份非 /auth/ 请求 403                     | 通知 Provider 合并复核会话；不重放原请求   |
| 网络失败、503、429、结果不明的写入             | 保留身份与当前页面草稿，不自动重发         |
| 旧身份的成功或失败                             | 不写入新身份、不触发新身份权限刷新         |

非 `/auth/` 业务请求首次发送或认证恢复后的唯一重发返回 403 时，只要请求未取消且身份 generation 未变化，都会通知 Provider 复核权限。403 本身不触发凭据轮换；Provider 复核时若发现 access 已过期，仍按正常认证恢复流程续期，但不会重发产生 403 的业务请求，也不会发送第三次业务请求。

已知身份的 GET 与写请求均带预期 sid；服务端在 handler 前拒绝不匹配。旧身份切换后的请求结果仍由页面的取消、资源 key 和卸载保护隔离。前端不能阻止浏览器处理迟到 Set-Cookie，安全性依赖同源锁、服务端凭据代数、失败不清 Cookie 与终端撤销共同保证。

Cookie 写操作不接受业务组件的取消信号来提前释放认证锁。logout 等待完整响应；切账号、注销、改密同锁。Provider 卸载移除订阅、焦点事件和广播监听。首次恢复显示 LoadingPage；登录后 access 过期或导航时仍由协调器恢复，业务树保持挂载，同一终端、同一页面的弹窗输入、焦点和草稿不会因续期而丢失。临时错误保留身份，由壳提供错误反馈与重试。确认身份失效、切换终端或主动切换业务页面时仍正常卸载，会话层不跨页面持久保存草稿。

成功身份管理响应的 `X-Identity-Sync=pending` 和版本通过内部事件通知 Provider。只有对应当前 sid 的 pending 被保留，壳显示一次“变更同步中”；之后 `/me` 的 authorizationRevision 追上或身份切换时消除。成功 applied 响应不重复弹消息，不把 pending 当作失败重发。

## 真实消费者

- [认证 API](../../apps/web/src/api/authentication.ts)只委托协调器；不经过普通请求拦截递归续期。
- [应用壳](../../apps/web/src/layouts/AppLayout/AppShell.tsx)提供退出、改密、[登录设备](session-devices.md)。
- [路由](../../apps/web/src/routes/index.tsx)以 session.id 挂载壳，同账户重新登录也销毁旧草稿。
- [远程列表](remote-list.md)继续管理读取取消、资源代数与迟到响应。

## 验证方式

[api-client.test.ts](../../apps/web/test/api-client.test.ts)验证错误协议与身份代数；[session-coordinator.test.ts](../../apps/web/test/session-coordinator.test.ts)验证并发续期、有限重发、重发 403 的权限复核通知及取消/旧身份隔离、rotationId 恢复、切 sid、防并发 Cookie 写和网络错误保留身份。[sessions.spec.ts](../../tests/browser/sessions.spec.ts)使用真实 Chrome 标签页与模拟响应验证同源锁和终端抽屉，并将会话快照时钟推进到 access 到期后，覆盖慢续期、503、同终端恢复时保留草稿，以及切换终端或确认失效时清理旧草稿。[sessions-live.spec.ts](../../tests/browser/sessions-live.spec.ts)连接隔离 API、PostgreSQL 和 Redis，关闭并重开独立持久浏览器目录，验证 Cookie 恢复、access Cookie 缺失时双页只轮换一次、独立终端与单端/全部注销。测试只清理本次创建的浏览器目录；模拟响应不替代服务端集成测试。运行 `pnpm --filter @halfacre/web test` 与隔离浏览器入口，实际结果另行记录。

## 维护清单

- 不把身份 generation、凭据 tokenRevision 和授权 revision 合并。
- 新认证错误核对 handler 是否尚未执行，不能给普通写入失败增加自动重发。
- Cookie 操作统一同源锁；取消、页面关闭和断网不能被视为服务器未提交。
- 同步认证、会话契约、三语、终端管理及多标签页测试。
