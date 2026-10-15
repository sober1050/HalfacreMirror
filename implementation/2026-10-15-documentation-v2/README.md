# 文档 v2 重建与切换

状态：已完成。建立日期：2026-10-15。更新日期：2026-10-15。

## 目标与范围

让开发者从架构、规则和公共能力参考出发，沿真实场景完成符合仓库规范的代码。正式文档与实施记录分离；根 README、AGENTS 和 docs 不引用实施材料。只修改文档与文档检查机制，不改业务 API、数据库或 UI，不提交或推送。

## 已确认决策

- 正式内容采用架构、规范、共享契约、前端能力、后端能力、业务、场景指南和运维分类，另保留模板目录。
- 场景指南以学生 CRUD 为完整主线，补页面权限、API 查询、跨模块变更和公共能力变更。
- 实施资料迁入独立目录，原工程化记录保留历史语义；一个变更默认一份 README。
- 使用 docs-v2 发布包暂存全部最终文件，按最终路径写相对链接；先验证临时切换后副本，全部通过后在同一轮整体替换。
- 复用既有文档检查器和 --root，保留能力七章、业务八章以及源码覆盖；不建设双版本文档系统。

## 任务清单

- [x] 核对原文档、入口、公共能力、消费者与测试；记录当前失真。
- [x] 建立暂存包与路径映射。
- [x] 完成正式文档、指南、模板、根入口和历史记录迁移。
- [x] 完成检查器与实际模板、示例测试。
- [x] 临时最终布局通过验证和内容审查。
- [x] 整体替换，复验最终布局，清理暂存包。

## 路径迁移

未列出的旧业务、后端、运维及模板文件保留在原职责目录；组件迁为前端能力，开发资料按规范、架构、指南和运维拆分。下表仅记录本次路径变化，不作为当前使用入口。

| 原路径                                    | 最终路径                                                        |
| ----------------------------------------- | --------------------------------------------------------------- |
| `docs/architecture/contracts.md`          | `docs/contracts/README.md`                                      |
| `docs/architecture/error-protocol.md`     | `docs/contracts/error-protocol.md`                              |
| `docs/architecture/identifiers.md`        | `docs/contracts/identifiers.md`                                 |
| `docs/architecture/time-and-timezones.md` | `docs/contracts/time-and-timezones.md`                          |
| `docs/components/README.md`               | `docs/frontend/README.md`                                       |
| `docs/components/app-shell.md`            | `docs/frontend/app-shell.md`                                    |
| `docs/components/branding.md`             | `docs/frontend/branding.md`                                     |
| `docs/components/business-page.md`        | `docs/frontend/business-page.md`                                |
| `docs/components/data-table.md`           | `docs/frontend/data-table.md`                                   |
| `docs/components/date-time.md`            | `docs/frontend/date-time.md`                                    |
| `docs/components/feedback.md`             | `docs/frontend/feedback.md`                                     |
| `docs/components/form-validation.md`      | `docs/frontend/form-validation.md`                              |
| `docs/components/internationalization.md` | `docs/frontend/internationalization.md`                         |
| `docs/components/modal.md`                | `docs/frontend/modal.md`                                        |
| `docs/components/remote-list.md`          | `docs/frontend/remote-list.md`                                  |
| `docs/components/session-http.md`         | `docs/frontend/session-http.md`                                 |
| `docs/development/adding-feature.md`      | `docs/guides/crud-page.md`                                      |
| `docs/development/backend.md`             | `docs/architecture/backend.md`                                  |
| `docs/development/commands.md`            | `docs/operations/commands.md`                                   |
| `docs/development/conventions.md`         | `docs/standards/coding.md`                                      |
| `docs/development/documentation.md`       | `docs/standards/documentation.md`                               |
| `docs/development/frontend.md`            | `docs/architecture/frontend.md`                                 |
| `docs/development/getting-started.md`     | `docs/guides/getting-started.md`                                |
| `docs/development/testing.md`             | `docs/standards/testing.md`                                     |
| `plan/README.md`                          | `implementation/README.md`                                      |
| `plan/engineering-modernization.md`       | `implementation/2026-10-14-engineering-modernization/README.md` |

新增架构和各分类索引、界面规范、场景指南、共享契约分项及模块公开能力说明，以最终目录为准。原工程化方案的正文与历史验收结果保留，只修正搬迁后的链接。

## 内容核对

已确认并在新版修正的陈旧说明包括：路由入口及 ProtectedRoute 名称、buildApp 已完成 ready、简单后端读写无需强制增设 service 层、普通服务器列表的分页方式，以及数据库验收统一使用隔离入口。公共能力和业务规则还须随最终 diff 复核。

## 验收记录

规划阶段只读基线：文档检查通过（56 篇文档、123 个源码文件）；旧文档测试 37 项通过。此基线不作为新版本通过证据。

暂存初检：在复制当前工作区并叠加发布包的临时最终布局运行检查器，通过 75 篇文档、123 个源码文件覆盖；运行副本中的完整文档测试，63 项通过、0 跳过，包括三个真实模板晋升与两个导入导出示例。该副本未复制旧 docs/plan，以免旧文件掩盖新版本缺失。最终内容冻结后的临时副本再次通过同样 63 项测试、75 篇文档检查、所有变更文件 Prettier 及两份脚本 ESLint（0 警告）。

临时副本运行 pnpm 包装命令曾触发自动依赖安装；多个并行命令的 esbuild postinstall 冲突导致三项命令提前失败，未作为文档通过结果。随后直接运行副本自己的 `node scripts/check-docs.mjs --root .`、`node --test tests/docs-check.test.mjs` 与已安装的 Prettier/ESLint CLI，全部通过；没有修改依赖清单或锁文件。真实仓库位置首次复验又触发依赖重建，沙箱网络访问失败，随后终止该安装。使用原锁文件与原缓存恢复了 348 个包（下载 0 个），依赖清单和锁文件未变；在一致的执行环境中串行复验全部通过。

已对架构、学生 CRUD、页面权限、公共能力变更及界面规则进行源码交叉审查。交叉审查修正了普通读取与写事务锁的区别、事务 context 由 Transactions.run 管理的表述，以及 AbortSignal 只适用于已有可取消读取的边界。未发现未解决问题；该审查不等于业务运行验收。数据库、浏览器、生产发布以及未标记为可执行的文档代码片段不在本次执行范围；仅有链接或源码审查不代表这些验收通过。

### 最终布局验证（2026-10-15）

验证对象为基于 `d607f21` 的未提交工作区；旧 docs/plan 已替换，docs-v2 暂存包已清理。

| 检查                                                                                 | 实际结果                                                    |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `pnpm docs:check`                                                                    | 通过，75 篇文档，123 个源码文件覆盖                         |
| `pnpm test:docs`                                                                     | 63 项通过、0 失败、0 跳过；包括三个实际模板与两个可执行示例 |
| 变更文档与两份脚本的 Prettier check                                                  | 全部通过                                                    |
| `pnpm exec eslint scripts/check-docs.mjs tests/docs-check.test.mjs --max-warnings 0` | 通过，0 警告                                                |
| `git diff --check`                                                                   | 通过                                                        |
| 业务源码、依赖清单及锁文件差异                                                       | 无变化                                                      |
| 旧路径、错误入口与正式区实施引用检索                                                 | 无残留的当前链接或失真入口                                  |

未运行全量 `pnpm check`、数据库、浏览器或生产发布验收；本次变更只涉及文档和文档检查器。文档中的其他教学节选与运维命令未独立执行。历史工程化记录仅修正链接，保留原正文和当时结果。

## 交付与回退

切换后的当前使用入口为[正式文档](../../docs/README.md)、[开发规范](../../docs/standards/README.md)及[场景指南](../../docs/guides/README.md)。旧文档保留于 Git 历史，不保留重复目录。无数据库迁移和业务运行变化；需要回退时应将文档、根入口、检查器、测试及 PR 模板作为同一组恢复。
