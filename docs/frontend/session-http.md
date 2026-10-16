# 会话与 HTTP 封装

[文档导航](../README.md) · [前端公共能力](README.md) · [错误协议](../contracts/error-protocol.md)

## 职责与边界

[SessionProvider](../../apps/web/src/stores/session.tsx)持有当前账户展示快照；[request](../../apps/web/src/api/client.ts)统一同源 JSON 请求、机器错误及会话失效通知。业务页面继续负责资源身份、写入锁和成功后的 UI 状态，服务端逐请求验证权限与数据归属。

业务请求函数放在 api 对应领域文件；[withQuery](../../apps/web/src/api/paths.ts)只把 URLSearchParams 拼到路径，不构建业务筛选语义。文件下载与 Worker 不经过 JSON 请求层。

## 公开接口

### 会话

SessionProvider 接受 `children: ReactNode`，在入口 Router 内安装一次。`useSession()` 不接受参数，在 Provider 外调用会抛错；返回以下状态与操作，SessionState 类型保留在实现内。

| 返回项             | 类型与责任                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| user               | SessionUser 或 null，包含角色摘要、资源 ID、资源树和按钮能力；管理员例外见[资源契约](../contracts/permissions.md) |
| loading            | 初始加载为 true；之后刷新不会替换整个业务界面                                                                     |
| error              | AppError 或 null，最近有效刷新产生的非 401 错误                                                                   |
| refresh            | Promise<void>，读取当前会话，内部捕获错误并隔离迟到结果                                                           |
| authenticate(user) | 接受成功登录响应，建立本地身份并使旧会话响应失效                                                                  |
| clear              | 清空本地身份与错误，不调用服务端退出接口                                                                          |

### 请求和错误

| 接口                              | 参数、返回与默认值                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| request<T>(path, options?)        | path 不含 /api 前缀；options.method 默认 GET，可传 body 和 AbortSignal；返回 Promise<T> |
| RequestError(error, status)       | 继承 ApplicationError，保存机器错误与 HTTP status；网络失败 status 为 0                 |
| advanceSessionGeneration()        | 只由会话身份变更使用，隔离旧请求的 401 与 403 通知                                      |
| normalizeError(error)             | 返回纯 AppError 对象，未知异常用 REQUEST_FAILED；不返回已翻译文字                       |
| validationError(zodError)         | 使用共享 validationIssues 转换字段问题                                                  |
| ApplicationError(error, options?) | 以机器 code 为 Error.message，携带 params/issues/traceId/status，供程序传递而非直接显示 |
| withQuery(path, query?)           | query 无内容时保持原路径，否则附加 URLSearchParams 编码内容                             |

错误接口的权威实现是[common/errors](../../apps/web/src/common/errors.ts)。request 对成功数据只提供泛型，不做业务响应 schema 解析；服务端已执行共享响应校验。错误数据使用 apiErrorSchema 验证，不信任任意 issues 数组。

## 使用示例

页面调用领域 API，领域 API 再调用 request。[班级 API](../../apps/web/src/api/classes.ts)中的学生保存接法如下，依赖同文件已有的 studentsPath，节选未独立执行：

```ts
import type { Student, StudentInput } from '@halfacre/contracts';
import { request } from './client';

const saveStudent = (classId: string, id: string | null, body: StudentInput) =>
  request<Student>(
    id ? `${studentsPath(classId)}/${encodeURIComponent(id)}` : studentsPath(classId),
    { method: id ? 'PATCH' : 'POST', body },
  );
```

该函数只负责协议，不决定弹窗是否关闭、是否重查或显示什么消息。调用页面先解析完整输入并持有同步锁；catch 后 `normalizeError(cause)` 保存机器对象，由 ErrorNotice 显示。请求成功后仍检查页面或资源身份，再更新业务状态。完整过程见[CRUD 指南](../guides/crud-page.md)。

[LoginPage](../../apps/web/src/pages/login/LoginPage.tsx)调用[认证 API](../../apps/web/src/api/authentication.ts)，成功将响应交给 authenticate；退出与改密则成功后才清本地会话。完整数组/分页读取优先使用[列表 Hook](remote-list.md)；自行读取对象的 effect 在 cleanup 中 abort，写请求取消不能证明服务器事务未提交。

## 状态与副作用

request 使用同源 Cookie；存在 body 时 JSON 序列化并设置 Content-Type，显式非 GET 方法添加 X-Requested-With。没有自动重试、缓存、额外 headers、二进制或流式请求能力。

| 情况                             | 行为                                                    |
| -------------------------------- | ------------------------------------------------------- |
| fetch 失败且 signal 已取消       | 原样抛出取消原因，调用者按 signal 静默处理              |
| 其他网络失败                     | NETWORK_ERROR，status=0                                 |
| 非 2xx                           | 合法机器错误转 RequestError；格式不合法使用协议失败兜底 |
| 2xx 非 JSON/null                 | INVALID_RESPONSE，不将无效响应当成功数据使用            |
| 当前代数的非登录请求返回 401     | 发送 session-expired 后抛错                             |
| 旧身份请求或登录接口 401         | 不清除当前新身份，由消费者处理请求错误                  |
| 当前代数的非 /auth/ 请求返回 403 | 发送 access-changed 后抛错，原业务请求不自动重试        |
| 旧身份请求或 /auth/ 请求返回 403 | 不触发权限刷新，由消费者处理请求错误                    |

Provider 挂载时 refresh，窗口 focus 时重查，监听 session-expired 清理状态，并在 access-changed 后刷新会话；权限刷新进行中会合并后续 access-changed 通知，不重放原请求或写入；卸载移除监听并废弃旧 revision。refresh、authenticate、clear 和卸载均推进对应 revision。刷新失败保留已有身份与数据，首次无身份时显示连接错误。

退出先等待服务端成功，只有发起操作的 AppShell 仍挂载时才 clear，失败也仅更新该壳的反馈。authenticationApi.logout 接受可选 AbortSignal；身份切换或卸载时，壳取消退出请求并忽略迟到成功、失败和 loading 回包。取消不代表服务端事务未提交。会话代数只隔离旧 401/403 的全局通知，不会自动取消其他请求或抛弃旧成功响应；资源请求仍需要自己的 abort、generation、key 和写回检查。切换语言只重新解释错误，不触发身份替换。

## 真实消费者

- [main](../../apps/web/src/main.tsx)安装 Provider，[routes](../../apps/web/src/routes/index.tsx)根据状态选择页面。
- [AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)退出会话，[ChangePassword](../../apps/web/src/pages/login/ChangePassword.tsx)改密成功后清除会话。
- [远程列表](../../apps/web/src/hooks/useRemoteList.ts)与[账户 API](../../apps/web/src/api/accounts.ts)、[角色 API](../../apps/web/src/api/roles.ts)复用 request。

## 验证方式

[api-client.test.ts](../../apps/web/test/api-client.test.ts)验证未知/无效协议、旧会话 401 与当前/旧身份的 403 通知；[workspace.spec.ts](../../tests/browser/workspace.spec.ts)验证登录、退出、会话刷新与真实消费者；[modernization.spec.ts](../../tests/browser/modernization.spec.ts)验证三语错误和状态保留。运行 Web 单元测试和[隔离浏览器验收](../standards/testing.md)，服务端撤销另由[数据库测试](../../apps/api/test/integration.test.ts)验证。

## 维护清单

- 修改身份 generation/revision 时验证旧 401/403、新登录、旧 auth/me 与 clear 的所有交错。
- 保留机器错误，不把翻译文案写回状态或 Worker 协议。
- 请求协议、Cookie、安全头和消费者同时调整；资源迟到响应仍由页面保护。
- 新能力说明取消、重试、数据副作用和失败恢复，不把泛型视作运行时校验。
