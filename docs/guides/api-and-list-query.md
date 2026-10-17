# 接入接口与服务器列表查询

[场景指南](README.md) · [学生 CRUD](crud-page.md) · [共享契约](../contracts/README.md)

## 先确定契约与调用方

适用于新增或调整 API、筛选、排序和分页。先阅读目标[业务模块](../modules/README.md)，确认用户操作、读写权限、可信归属、返回字段和全部消费者。完整列表与分页列表是不同用途：学生表格消费 `/students/page`，Excel 导出、随机候选和出勤快照仍需要完整名册。

以学生列表为现有例子，修改通常涉及[班级契约](../../packages/contracts/src/classes.ts)、[班级路由](../../apps/api/src/modules/classes/routes.ts)、[班级服务](../../apps/api/src/modules/classes/services/service.ts)、[班级仓储](../../apps/api/src/modules/classes/repositories/repository.ts)和[Web API](../../apps/web/src/api/classes.ts)。没有新增持久化字段时，不增加数据库迁移；没有新的跨模块协作时，不增加公共 capability。

## 1. 定义输入和响应

在对应 contracts 文件中维护输入 schema、响应 schema、推导类型并导出。复用 entityId、文本、时间和分页能力；明确缺省、空串、未知键和 PATCH 语义。前端与后端都使用解析结果，规则见[输入校验](../contracts/validation.md)。

批量写入需分别定义本次输入数量、目标累计容量和仓储批大小，按[批量插入指南](batch-insert.md)完成整批校验、锁内容量检查及同事务分批写入。新增自定义校验规则时，按[错误规则接入](../contracts/error-protocol.md#自定义规则接入)同步白名单、三语反馈和实际转换断言；排序的 `INVALID_SORT` 是现有参考。

服务器表格扩展已有严格查询 schema，加入 `paginationQueryShape` 与端点专用 `sortQuerySchema`，响应使用 `pageResultSchema(itemSchema)`。只有后端能够定义全量排序语义的列才开放排序；不得把操作列或临时 UI 标签加入白名单。完整数组接口继续维持原契约。

当前学生例子：`listStudentsPageQuerySchema` 接收 search/page/pageSize/sort，允许 studentNumber/name/notes 排序；`studentsPageSchema` 返回学生当页、匹配总数及实际页码。详细默认值和限制见[分页契约](../contracts/pagination.md)。

## 2. 登记并实现 HTTP 路由

在[routeContracts](../../apps/api/src/platform/http/contracts.ts)登记 method、完整 `/api` URL、params/query/body、response、访问策略 access 和可选成功 status。资源访问策略的端点还须在共享资源契约的 API_NAMES 登记功能名称。`contractId` 由方法小写与路径生成，例如学生创建为 `post__api_classes_id_students`。在所属模块通过 `registerRoute` 引用这个 ID，不能另写第二份 URL。

允许省略整个请求体时，显式设置 `bodyRequired: false` 并在 handler 处理缺省值；字段可选不等于请求体可省略。默认规则和出勤完成接口的实际用法见[请求体与写请求头](../backend/errors.md#请求体与写请求头)。

若用例会在当前事务入队身份投影，设置 `identitySync: true` 以声明同步响应头，并核对实际 service 调用；普通业务写入和仅 Redis 操作不设置。该字段只描述响应，不执行投影。可选会话头由访问策略生成，pending 与成功状态码规则见[会话与身份同步头](../backend/errors.md#会话与身份同步头)。

handler 仍负责三个动作：使用注册层提供的当前身份和写入事务能力；对收到的输入显式 `parse`；创建时显式设置 `reply.status(201)`。描述符的输入用于协议生成，不能代替运行时转换与校验；描述符的成功状态用于响应 schema 与 OpenAPI，不自动改变 reply 状态。

[学生创建路由](../../apps/api/src/modules/classes/routes.ts)是当前接入参考：模块注册声明端点资源访问策略，写 handler 在身份事务内解析并调用 `service.createStudent`，显式返回 201。这里链接真实消费者，不重复维护一份可能与注册接口漂移的代码片段。

`user.id` 来自锁内基于 Redis 当前投影重新验证的身份；service 使用 context 对应的连接。身份管理范围另在当前数据库事务中校验，数据库提交与 Redis 发布之间的窗口遵循[授权规则](../backend/authorization.md)。简单读取、学生修改和复杂业务均由路由调用本模块 service；跨模块删除或快照由服务使用注入的公开能力组织。具体分工见[后端架构](../architecture/backend.md)，不得从路由直接调用仓储或取得数据库连接。

## 3. 实现查询与响应映射

复用学生仓储的实际顺序：先确认班级归属 → 构造统一 where → 同条件 count → 收敛 page → 白名单到 SQL 列映射 → 全量 orderBy 加稳定 ID → limit/offset → 映射响应。

- 每次查询、读取目标、修改和删除都检查资源范围，不能只给列表加 owner 条件。学生同时受 classId、studentId 和当前 owner 限制。
- 文本搜索是字面子串，转义 SQL 通配符。多个筛选取交集；排序字段必须来自已验证的白名单。
- 返回 `page` 是实际页码，删除末页最后一项后可以收敛到新的末页；空结果返回 total=0、page=1。
- 只暴露契约声明字段；BIGINT ID 保持字符串，时间点返回 UTC ISO，数据库内部排序序号不返回。
- 新字段或表结构同时更新模型与新顺序迁移；关联和删除规则按[数据库能力](../backend/database.md)由应用显式维护。

## 4. 接到 Web 消费者

API 函数用 `URLSearchParams` 编码 query；可取消的读取接收 AbortSignal 并传给请求层。现有学生保存/删除函数不接收 signal，页面通过同步锁和 active 标记处理写入生命周期。`request` 自动加 `/api`，调用方路径从 `/classes` 等业务前缀开始。页面把端点路径和共享响应 schema 交给 `usePagedList`，Hook 负责请求、取消和 safeParse 响应；不要把 TypeScript 泛型当成运行时响应检查。

使用 OpenAPI 接入其他客户端时，同时核对生成的必填请求头与目标部署配置，尤其是登录和其他写请求；具体调用条件见[HTTP 契约能力](../backend/errors.md#请求体与写请求头)。已知终端时发送可选 `X-Expected-Session`；身份写入遇到 `X-Identity-Sync: pending` 不重复提交业务。递归 schema 的引用从整份 OpenAPI 根解析，不能将含引用的响应片段单独抽出后丢弃其 components。

页面保持输入草稿与已提交条件分离。查询/排序/分页以及保存后的刷新交给[远程列表](../frontend/remote-list.md)，`DataTable` 只展示返回的当前页，通过服务端分页配置传递 total 和实际页码。完整操作串联见[学生 CRUD](crud-page.md)。

## 5. 验证并同步说明

| 改动                  | 实际验证入口                                                                                               | 应检查的结果                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 输入、响应与排序字段  | `pnpm test:contracts`                                                                                      | 缺省/空值、非法参数、未知/重复字段、范围、响应结构                               |
| 路由描述与公开协议    | `pnpm openapi:generate` 后 `pnpm openapi:check`、`pnpm --filter @halfacre/api test:unit`、`pnpm typecheck` | 生成产物一致；整文档引用与递归字段正确；头和状态声明、类型消费者一致             |
| 权限、归属与 SQL 查询 | `pnpm test:integration`                                                                                    | 成功/401/403/404、非法输入、完整排序再分页、同条件计数、页码收敛、完整数组仍完整 |
| 页面查询和异步状态    | `pnpm test:browser:isolated`                                                                               | 手动提交、排序/翻页保持条件、保存后重查、迟到响应、切换资源、桌面手机            |

新路由遗漏描述符或描述符未注册会令应用 ready 失败；真实启动/HTTP 验证必须覆盖注册链。只跑契约测试不能证明数据库行为，只跑模拟页面不能证明服务器权限。

同步对应模块的接口表、输入规则、默认排序、权限、错误、消费者和测试说明；公共规则变化更新本契约目录与能力页。运行 `pnpm docs:check` 并审查最终 diff，执行与跳过范围按[测试规范](../standards/testing.md)说明。
