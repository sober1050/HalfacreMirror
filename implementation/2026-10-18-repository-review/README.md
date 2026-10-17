# 全仓库代码与文档一致性审查

[实施资料目录](../README.md)

状态：已完成（审查完成，问题修复待实施）。建立日期：2026-10-18。更新日期：2026-10-18。

本轮审查覆盖代码、正式文档，以及源码、消费者、测试、迁移和文档之间的一致性。审查基线为 `main` 的 `76aba453265bbb4eb596ef04ccb8fda62f54c5bc`，开始时工作区干净。本文是该版本的审查记录；其中的修复建议尚未实施。

## 审查结论

确认 **3 项问题：2 项 P2、1 项 P3**。问题集中在公开协议产物与架构门禁：OpenAPI 的递归引用无法解析、表所有权清单漏掉身份投影相关表、OpenAPI 未表达终端校验与权限同步头。前两项均通过独立反例复现；第三项通过运行时、Web 消费者、正式文档和生成产物交叉核对确认。

本轮没有确认 P0/P1 问题。已核对的账户隔离、资源派生授权、事务回滚、出勤快照、双 token 轮换和恢复边界，与主要业务文档一致。既有自动门禁能够通过，但没有覆盖下面两类反例，因此不能把门禁通过解读为公开协议和架构约束已经完整验证。

另保留 1 项未定性视觉观察 V1：首轮英文审计弹窗截图异常，定向复跑时正常。两次测试断言均通过，原因尚未定位；它不计入上述 3 项确认问题，也不据此宣称审计弹窗存在稳定的功能故障。

| 编号 | 优先级 | 问题                                                              | 涉及审查维度                         | 处理状态 |
| ---- | ------ | ----------------------------------------------------------------- | ------------------------------------ | -------- |
| R1   | P2     | OpenAPI 中 8 个递归引用指向不存在的文档根定义                     | 代码、生成文档、协议一致性、验证覆盖 | 待修复   |
| R2   | P2     | 表所有权清单遗漏 `identity_projection_state` 和 `identity_outbox` | 代码、架构约束、文档承诺、验证覆盖   | 待修复   |
| R3   | P3     | OpenAPI 缺少终端校验请求头和身份同步响应头                        | 文档完整性、消费者接入一致性         | 待修复   |

P2 表示应安排修复的功能或防回归缺口；P3 表示不影响当前内置 Web 正常调用、但影响接口接入完整性的协议文档缺项。这里的优先级不表示已发现线上事故或已被利用的安全漏洞。

## 范围与方法

基线包含 329 个 Git 跟踪文件。核心源码为 API 66 个、Web 81 个、共享契约 8 个 TS/TSX/CSS 文件，合计 155 个；另有三语 JSON、静态资源、6 个 SQL 迁移、`scripts/` 下 8 个文件、12 个浏览器测试文件和 73 篇正式文档。依赖安装目录、构建产物和既有验收产物不作为人工源码审查对象，真实秘密配置不进入报告。

“全仓库”指覆盖各代码层、业务模块、文档分类和交付入口，结合全量自动检查与按调用链展开的人工审查；不表示穷举每一行代码的全部运行组合。人工核对以当前源码和实际消费者为准，不以历史实施记录证明当前行为。

本次新增本文与两张取证截图，更新实施目录索引；不修改业务源码、正式能力文档、数据库迁移或依赖，不提交或推送。

| 审查区域           | 核对内容与主要证据                                                                                                                                                                                                                                                                | 本轮结论                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 仓库入口与文档体系 | [AGENTS](../../AGENTS.md)、[正式导航](../../docs/README.md)、[文档标准](../../docs/standards/documentation.md)、检查器和实施目录                                                                                                                                                  | 正式事实与实施记录分离；结构、导航及源码链接门禁通过                                                       |
| HTTP 装配与分层    | [bootstrap](../../apps/api/src/bootstrap/application.ts)、[路由契约](../../apps/api/src/platform/http/contracts.ts)、五个模块的 routes/service/repository/capability                                                                                                              | 已核对的业务 HTTP 经 service；统一认证事务和内部会话能力保留明确职责；协议产物存在 R1、R3                  |
| 身份认证与终端     | [SessionStore](../../apps/api/src/modules/identity/sessions/store.ts)、[Lua](../../apps/api/src/modules/identity/sessions/scripts.ts)、[生命周期](../../apps/api/src/modules/identity/sessions/lifecycle.ts)、[认证文档](../../docs/modules/authentication.md)                    | 轮换、短期回执、注销代数、终端归属及旧凭据拒绝有真实 Redis 验证                                            |
| 权限投影与 outbox  | [投影](../../apps/api/src/modules/identity/projection/index.ts)、[outbox](../../apps/api/src/modules/identity/projection/outbox.ts)、[原子应用](../../apps/api/src/modules/identity/projection/scripts.ts)、[投影文档](../../docs/backend/redis-projection.md)                    | 提交与应用分开、持久重试、版本防倒退及恢复代际与文档一致；相关表缺少门禁登记，见 R2                        |
| 账户与角色管理     | [身份服务](../../apps/api/src/modules/identity/services/service.ts)、[仓储范围](../../apps/api/src/modules/identity/repositories/repository.ts)、账户/角色页面及[角色文档](../../docs/modules/roles-authorization.md)                                                             | 独立资料/角色/状态权限、数据库管理范围、最后管理员和内建角色保护有集成证据                                 |
| 资源树与委派       | [资源规则](../../apps/api/src/modules/identity/services/resources.ts)、[共享绑定](../../packages/contracts/src/access.ts)、[资源页面](../../apps/web/src/pages/resources/ResourcesPage.tsx)、[资源文档](../../docs/modules/resources.md)                                          | API 从直属菜单/按钮派生；删除定义保留原关联；改绑检查能力和角色影响范围，与当前文档一致                    |
| 班级与学生         | [班级服务](../../apps/api/src/modules/classes/services/service.ts)、[仓储](../../apps/api/src/modules/classes/repositories/repository.ts)、[班级文档](../../docs/modules/classes-students.md)                                                                                     | owner 隔离含管理员、1000 人容量、SQL 分批与整批回滚、分页和完整名册分工均有对应验证                        |
| 学生文件处理       | [导入弹窗](../../apps/web/src/pages/classes/components/StudentImportModal.tsx)、[工作簿转换](../../apps/web/src/pages/classes/transfer/workbook.ts)、[Worker 包装](../../apps/web/src/pages/classes/transfer/workbook-job.ts)、[文件文档](../../docs/modules/student-transfer.md) | 文件限制、公式拒绝、文本保留、完整导出和取消边界与代码相符；全部 Worker 异常分支未穷举                     |
| 出勤点名           | [点名服务](../../apps/api/src/modules/attendance/services/service.ts)、[仓储](../../apps/api/src/modules/attendance/repositories/repository.ts)、[页面状态](../../apps/web/src/pages/attendance/components/AttendanceSession.tsx)、[点名文档](../../docs/modules/attendance.md)   | 开始幂等、全量快照、完成条件、删除来源后保留历史、同步防重和迟到读取隔离有验证                             |
| 随机点名           | [本地状态](../../apps/web/src/pages/random-roll-call/state.ts)、[页面](../../apps/web/src/pages/random-roll-call/RandomRollCallPage.tsx)、[随机文档](../../docs/modules/random-roll-call.md)                                                                                      | 拒绝采样、先保存后揭晓、按账户/班级存储及全屏降级与文档一致；本地历史不被表述为服务端授权或跨设备同步      |
| 审计               | [审计服务](../../apps/api/src/modules/audit/services/service.ts)、[SQL 查询](../../apps/api/src/modules/audit/repositories/repository.ts)、[审计页](../../apps/web/src/pages/audit/AuditPage.tsx)、[审计文档](../../docs/modules/audit.md)                                        | 同事务记录、撤销请求与实际生效区分、稳定排序、时间半开区间和用户内容原文保留有对应证据                     |
| Web 会话与异步状态 | [协调器](../../apps/web/src/api/session-coordinator.ts)、[请求层](../../apps/web/src/api/client.ts)、[Provider](../../apps/web/src/stores/session.tsx)、两个列表 Hook                                                                                                             | 身份 generation、tokenRevision、authorizationRevision 分开；已知 sid、有限重发、网络失败保留身份与文档一致 |
| 公共 UI 与三语     | [DataTable](../../apps/web/src/components/DataTable/index.tsx)、[列模型](../../apps/web/src/components/DataTable/model.ts)、[弹窗和反馈](../../apps/web/src/components/index.tsx)、表单适配、动态路由及[界面规范](../../docs/standards/ui.md)                                     | 检查分页职责、列偏好、表单规则、动态错误翻译和资源切换；视觉结果仅覆盖下述已观察截图与自动场景             |
| 数据、迁移与发号   | [数据库能力](../../docs/backend/database.md)、[事务](../../apps/api/src/platform/database/transactions.ts)、[发号器](../../apps/api/src/platform/identifiers/index.ts)、6 个迁移和模块 schema                                                                                     | 当前基线安装、重跑、无外键、回滚、节点竞争和恢复后发号有真实数据库证据                                     |
| 开发脚本与架构门禁 | [开发进程](../../scripts/dev.mjs)、[隔离环境](../../scripts/test-environment.mjs)、[边界检查](../../scripts/check-boundaries.mjs)、[文档检查](../../scripts/check-docs.mjs)                                                                                                       | 进程和测试资源所有权用例通过；边界清单存在 R2；文档门禁的结构能力与语义能力分别评估                        |
| CI 与生产装配      | [质量工作流](../../.github/workflows/quality.yml)、[Dockerfile](../../Dockerfile)、[Compose](../../compose.production.yaml)、[Caddy](../../deploy/Caddyfile)、[发布演练](../../scripts/test-release.mjs)                                                                          | 本地隔离生产演练通过；未读取远程 CI 执行状态或分支保护设置                                                 |

## R1 OpenAPI 递归引用无法解析

**优先级：P2。性质：代码生成缺陷，同时导致公开协议产物不可完整消费。**

[生成器](../../apps/api/src/platform/http/contracts.ts#L536)把每个 Zod schema 转换结果直接嵌入 OpenAPI 的请求或响应位置。递归资源树转换后使用 `$ref: "#/definitions/__schema0"`，但 `definitions` 实际位于某个响应的 `content.application/json.schema` 内；整份 OpenAPI 的根节点没有 `definitions`，这些 schema 也没有建立独立引用基址的 `$id`。

受影响的操作为 `POST /api/auth/login`、`GET /api/auth/me`、`POST /api/auth/refresh` 和 `GET /api/resources`。例如[登录响应的引用](../../apps/api/openapi.json#L275)与其[局部定义](../../apps/api/openapi.json#L385)不在同一文档根位置。

按照 [OpenAPI 3.1 引用解析规则](https://spec.openapis.org/oas/v3.1.0.html#relative-references-in-uris)，没有父级 `$id` 的片段引用不会自动以所在响应的 schema 对象为文档根。依赖完整 OpenAPI 文档的解引用、客户端生成或响应模型校验会遇到缺失引用。当前 API 运行时把各 schema 单独交给 Fastify，不能用真实 HTTP 测试通过来证明整份 OpenAPI 可解析。

**本轮复现：** 遍历生成产物的内部 `$ref`，发现总计 8 个，8 个均无法从 OpenAPI 根解析；其中 4 个是资源数组入口，另 4 个是资源节点 children 的递归引用。使用仓库已有 Ajv，登记整份文档后编译 `/api/auth/me` 的响应 schema，得到：

```text
MissingRefError
can't resolve reference #/definitions/__schema0 from id https://audit.invalid/openapi.json
```

这里的 `https://audit.invalid/openapi.json` 仅作为内存中的 schema 标识，探测没有发出网络请求。

[openapi CLI](../../apps/api/scripts/openapi.ts#L6)只比较生成文本与保存文件，因此生成器和保存产物同时有此问题时，`pnpm openapi:check` 仍会成功。[接口接入指南](../../docs/guides/api-and-list-query.md)提供了其他客户端使用 OpenAPI 的路径，需要配套验证产物的可解析性。

**建议修复及验收：** 在 OpenAPI 生成层为前端资源节点和管理资源节点建立不同的、可解析的 schema 引用，例如放入 `components.schemas` 并改写引用；保留 Fastify 独立 schema 的运行需求。不能把所有 `__schema0` 机械合并为同一个定义，两类资源响应的字段不同。增加对整份 OpenAPI 的内部引用解析验证，覆盖上述四个操作，再运行协议生成/一致性检查、平台测试和真实响应验证。验收结果应为 0 个未解析引用。

## R2 身份投影相关表未进入所有权门禁

**优先级：P2。性质：架构防回归缺口，当前文档对静态 SQL 检查范围的描述不完整。**

[0005 迁移](../../apps/api/migrations/0005_redis_sessions.sql)和[身份模型](../../apps/api/src/modules/identity/models/schema.ts)已经创建并使用 `identity_projection_state`、`identity_outbox`，它们由 identity 模块拥有。但是[表所有权清单](../../scripts/table-ownership.json)没有登记这两张表。

[边界检查器](../../scripts/check-boundaries.mjs#L385)只在 `ownership[table]` 存在且不等于当前模块时报告 `table-owner`。因此，其他模块直接写静态 SQL 访问这两张表时，会因为所有者查不到而被放过。这不是文档已经说明的“动态拼接 SQL 需要人工审查”边界；普通静态表名也会漏检。

**本轮复现：** 在临时目录建立最小 fixture，复制当前真实所有权清单，将下列三个声明放入 `apps/api/src/modules/classes/repositories/probe.ts`，调用仓库原有 `checkBoundaries`：

```ts
export const existing = 'SELECT * FROM accounts';
export const outbox = 'SELECT * FROM identity_outbox';
export const projection = 'UPDATE identity_projection_state SET revision = 0';
```

实际只报告第 1 行 `accounts` 的 `table-owner`；第 2、3 行没有诊断。该探测只检查静态门禁，没有执行这些 SQL，临时目录已清理。本轮源码追踪没有确认现有业务模块正在通过这条路径越界访问；风险在于新增代码能绕开已经宣称存在的保护。

[命令文档](../../docs/operations/commands.md#质量门禁)称检查器能够识别静态 SQL 中的直接表引用，[仓库架构](../../docs/architecture/repository.md)也把表所有权列入门禁职责。目前这项承诺依赖一份缺项且没有完整性校验的人工清单。

**建议修复及验收：** 将两表登记为 identity，并增加当前模块 schema 与表所有权清单的覆盖核对，避免后续新表重复遗漏。保留模块自身访问的合法路径；对其他模块的 SELECT、UPDATE 等静态 SQL 添加负向验证，预期出现 `table-owner`。同步检查器能力说明，运行 `pnpm boundaries:check`、`pnpm test:tooling` 和文档检查。无需修改已经应用的 SQL 迁移。

## R3 OpenAPI 遗漏会话与同步头

**优先级：P3。性质：协议文档缺项；当前内置 Web 已实现对应行为。**

运行时通过[会话头读取](../../apps/api/src/platform/http/session.ts#L18)和[认证适配](../../apps/api/src/platform/http/authorization.ts#L58)消费 `X-Expected-Session`；已提供的 sid 与当前终端不符时，业务执行前返回 `409 SESSION_CHANGED`。身份写入又通过[注册层](../../apps/api/src/platform/http/contracts.ts#L490)返回 `X-Identity-Revision`、`X-Identity-Sync: applied|pending`。Web 的[传输层](../../apps/web/src/api/transport.ts)确实发送或消费这些头，相关行为也写入[会话文档](../../docs/frontend/session-http.md)和[授权文档](../../docs/backend/authorization.md)。

但 [OpenAPI 生成器](../../apps/api/src/platform/http/contracts.ts#L558)仅声明写请求的 Origin、X-Requested-With，没有登记 X-Expected-Session，也没有生成上述身份同步响应头。本轮遍历 55 个操作，X-Expected-Session 参数声明为 0，X-Identity-Sync 响应头声明为 0。

只依赖 OpenAPI 的接入方无法从协议产物获知已知终端的防串号条件，以及“数据库保存成功但权限尚未同步”的响应表达。当前内置 Web 不受此缺项直接影响；这也不意味着 Cookie 鉴权可以被绕过。问题是正式文字、运行时和机器协议没有表达同一套接入条件。

**建议修复及验收：** 为适用的受保护操作补充可选 X-Expected-Session 及 409 行为说明，保留首次恢复时可不携带的语义；为会产生身份变更的响应登记 revision 与 applied/pending 头，并说明 pending 不能自动重做业务写入。同步[HTTP 契约能力](../../docs/backend/errors.md)与接入指南，增加“声明头与真实 HTTP 响应”对应断言。不要把当前可选头误改为所有请求必填。

## 自动检查与独立验证

以下记录均来自本轮基线执行。首次受环境限制的失败和后续成功分开记录；没有把跳过用例计入通过。

| 检查                                                   | 结果                                                                            | 实际证明范围                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `pnpm check`                                           | 完整重跑退出码 0                                                                | 格式、ESLint、模块边界、类型、250 项无需数据库的测试、生成文本一致性、文档结构和 API/Web 构建      |
| API 单元测试                                           | 24 通过，0 跳过                                                                 | 配置、密码、发号和平台纯逻辑等既有断言                                                             |
| Web 单元测试                                           | 72 通过，0 跳过                                                                 | 请求/会话协调、列表模型、随机状态、文件转换、错误与国际化等                                        |
| contracts 测试                                         | 35 通过，0 跳过                                                                 | 输入输出、资源、会话、分页和排序契约                                                               |
| 开发进程测试                                           | 5 通过，0 跳过                                                                  | 真实 watcher/Vite 启停、信号、启动失败及端口释放                                                   |
| 文档测试                                               | 63 通过，0 跳过                                                                 | 检查器与白名单文档中的两个真实纯函数片段                                                           |
| 工具测试                                               | 51 通过，0 跳过                                                                 | 既有边界反例及隔离资源管理；不包含本轮发现的 R2 缺表反例                                           |
| 基线 `pnpm docs:check`                                 | 83 篇检查文档、155 个源码文件有链接                                             | 包含正式、根入口、实施材料和 PR 模板；不等于 83 篇正式文档，也不证明正文语义                       |
| `pnpm test:integration`                                | 104 通过，0 失败、0 跳过，退出码 0                                              | 本次独立 PostgreSQL/Redis 的真实 HTTP、鉴权、归属、事务、快照、投影、会话及清理                    |
| `pnpm test:release`                                    | 通过，退出码 0；15 张表恢复比对；本次资源清理完成                               | 生产镜像、HTTPS 代理、持久双 Secure Cookie、会话维护命令、API/Redis 重启、全表备份恢复和恢复后发号 |
| `PLAYWRIGHT_CHANNEL=chrome pnpm test:browser:isolated` | 119 通过，0 失败、0 跳过，退出码 0                                              | 本机 Chrome、隔离 API/数据库/Redis，串行执行全部 12 个浏览器测试文件                               |
| modernization 定向复跑                                 | 18 通过，0 失败、0 跳过，退出码 0                                               | 为复核 V1 重跑既有测试文件；属于重复验证，不额外计为 18 项独立覆盖                                 |
| 报告交付检查                                           | `pnpm docs:check` 通过：84 篇文档、155 个源码文件；任务文件格式与 diff 检查通过 | 新增审查文档、实施索引和截图附件的结构、链接与格式                                                 |
| R1 独立协议探测                                        | 8/8 内部引用未解析；Ajv 返回 MissingRefError                                    | 证明整个 OpenAPI 的引用问题，未把它当成 API 运行时失败                                             |
| R2 独立门禁反例                                        | 只检出 accounts，漏检两个身份表                                                 | 证明静态所有权门禁缺项，不执行跨模块 SQL                                                           |
| R3 头声明核对                                          | 55 个操作均未声明相关会话/同步头                                                | 证明生成文档缺项，运行时与内置 Web 已有对应实现                                                    |

首轮 `pnpm check` 在开发进程测试处因沙箱拒绝监听 `127.0.0.1` 而失败；允许回环端口后完整重跑通过。首轮默认浏览器验收因本机缺少 Playwright 对应的 `chromium_headless_shell-1243` 而在启动阶段失败；随后使用配置已经支持的本机 Chrome 重跑，没有为此次审查新增浏览器或依赖。

真实数据库、Redis、浏览器和发布演练使用仓库既有的隔离入口。测试创建独立随机数据库、专有容器/Compose 项目及测试数据，未使用开发库作为清理目标；各隔离脚本正常退出并完成自有资源清理。

## 桌面和移动端观察

本轮直接查看了出勤点名、Excel 导入预览、资源固定列表格的桌面和 390px 手机截图，以及手机登录设备抽屉、英文桌面和日文手机审计详情。出勤与导入截图中长班名可换行、状态和主要操作可读，导入弹窗的表头、备注换行和确认按钮完整可见；资源长表截图的固定列文字没有出现大块消失，手机暂停固定后的内容可读；登录设备抽屉的日期、下线操作和分页可见。

这些截图来自本轮隔离验收的测试数据，位于相应 `test-results/<测试文件>/` 目录。这里的人工观察不扩展为全部页面、全部三语和全部交互状态都已逐图验收；其他场景以浏览器自动断言及其实际执行结果为界。

### V1 审计详情截图的未定性异常

`modernization.spec.ts` 的桌面三语审计图标用例首次通过了可见性和视口断言，但[首轮英文截图](evidence/audit-modal-first.png)只有背景遮罩，没有弹窗内容。保持源码不变，通过 `PLAYWRIGHT_CHANNEL=chrome node scripts/test-isolated.mjs browser tests/browser/modernization.spec.ts` 定向重跑，18 项全部通过，[复跑英文截图](evidence/audit-modal-recheck.png)显示了完整的标题、图标前后值和用户内容。

目前只确认两次取证结果不同，尚不能把原因归为截图时机、渲染合成或产品逻辑，也未证明一个稳定复现的 UI 缺陷。后续改动公共弹窗或其视觉验收时，应回看[截图断言位置](../../tests/browser/modernization.spec.ts#L345)，结合弹窗实际绘制稳定状态复核；首轮截图不作为视觉通过证据。

## 验证限制与后续顺序

本轮没有验证生产规模负载、长期 outbox/随机历史增长、Redis 主从切换、真实域名和受信任证书链，也没有执行 Firefox、WebKit 或移动真机验收。发布演练使用固定回环 HTTPS 与临时内部证书，不能替代正式环境的证书、备份存储、保留期和恢复时长验收。远程 CI 和分支保护未查询；本文只报告本地执行证据。

文档白名单中的两个纯函数示例已执行，其余标注“示意/节选”的代码和生产运维命令没有被当作可任意执行的脚本。未进行在线依赖漏洞数据库扫描，因此本报告不包含“依赖无已知漏洞”的结论。

建议先修 R1，使公开协议可解析；随后修 R2，恢复新表的边界保护并补清单完整性检查；R3 可随协议生成改动一起补齐。修复时同步对应测试和正式文档，并重新核对本报告中的反例。此次审查不需要数据库迁移、生产配置变更或部署操作。

## 交付核对

- [x] 核对当前仓库状态、模块边界、主要源码、消费者与正式文档。
- [x] 将自动检查结果与人工语义审查、独立反例分开。
- [x] 问题包含优先级、定位、触发条件、影响和修复验收条件。
- [x] 业务源码、依赖、迁移及正式能力契约保持原样，问题仍为待修复。
- [x] 完成全量浏览器结果汇总，重复验证与未定性观察单独记录。
- [x] 报告及实施索引通过格式、文档链接和最终 diff 检查。
