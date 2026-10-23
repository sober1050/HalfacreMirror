# 技术栈与选择依据

[文档导航](../README.md) · [目录与架构](repository.md)

本页说明仓库已经采用的技术及其当前职责。“适配理由”是基于现有实现的维护说明，不是未记录的历史选型决议，也不代表这些库在所有场景下优于其他方案。精确安装版本以锁文件为准。

## 语言与工程

| 技术                     | 当前选择及作用                       | 适配理由与约束                                                                |
| ------------------------ | ------------------------------------ | ----------------------------------------------------------------------------- |
| Node.js / pnpm workspace | Node.js 24+，pnpm 12.5.1             | Web、API、契约统一开发环境；从根目录运行脚本，保留工作区锁文件                |
| TypeScript               | 严格类型、未使用变量与参数检查       | 前后端共享类型，减少同一字段的重复定义；类型不代替运行时输入校验              |
| Prettier                 | 单引号、100 目标行宽、尾逗号         | 统一格式；ESLint 检查 Hooks、异步与类型风险；类型检查和格式检查分别运行       |
| tsup / Vite              | API ESM 构建；Web 开发代理与静态构建 | 分别处理 Node 入口和浏览器资源；API 编译目标不改变仓库声明的 Node.js 运行要求 |

依据：[根清单](../../package.json)、[工作区声明](../../pnpm-workspace.yaml)、[基础 TypeScript 配置](../../tsconfig.base.json)、[格式配置](../../.prettierrc.json)。

## 前端

| 技术                        | 仓库中的用途                                 | 使用规则                                                                                                                                                            |
| --------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React 19 / React Router 7   | 页面、状态和路由；URL 保存班级与点名记录选择 | 业务状态归页面；账户切换或资源切换需处理旧请求和草稿                                                                                                                |
| Ant Design 6.6.6 / 原生 CSS | 表单、表格、弹窗、导航反馈及统一主题         | 入口配置当前语言 locale、黑白主调与语义状态色；清晰内容层、玻璃导航与功能强调色由公共 CSS 维护，先用[公共封装](../frontend/README.md)                               |
| Day.js 1.11.23              | Ant Design 日期选择器的值与本地时间严格解析  | Web 显式声明直接依赖，复用 Ant Design 已使用的锁定版本；审计通过 `customParseFormat` 校验可见草稿后转换为 UTC，时间展示仍使用[公共格式化](../frontend/date-time.md) |
| i18next / react-i18next     | 三语资源、命名空间、插值与即时换语           | 语言偏好在浏览器保存，时区独立；用户内容保持原文                                                                                                                    |
| lucide-react                | 导航和操作图标                               | 菜单图标集中登记；图标按钮提供可访问名称                                                                                                                            |
| SheetJS 0.20.3              | `.xlsx` / `.xls` 名册解析和导出              | 锁定当前发行包，放在按需 Worker 中；文件边界见[导入导出](../modules/student-transfer.md)                                                                            |

依据：[Web 清单](../../apps/web/package.json)、[Web 类型配置](../../apps/web/tsconfig.json)、[应用入口](../../apps/web/src/main.tsx)、[公共样式](../../apps/web/src/styles/base.css)。入口通过 `ConfigProvider` 配置主题，通过 Ant Design `App` 提供消息上下文；页面使用 `App.useApp()` 取得 `message`。样式由普通 CSS 与 Ant Design 主题系统组成，没有 Tailwind 构建插件。当前状态管理由 React 与仓库自身的 Hook 完成，未引入全局查询缓存框架。新页面应先复用现有请求和会话边界，新增依赖前说明需要解决的具体问题。

入口按加载时的 `prefers-reduced-motion` 偏好设置 Ant Design 的 `token.motion`；公共 CSS 只调整自有动效。不要通过通配选择器强制缩短 Ant Design 动画时长，这会干扰下拉弹层的定位测量。`virtual={false}` 让下拉选项保留实际可访问节点，`button.autoInsertSpace=false` 保持中文按钮名称稳定。

## 后端与数据

| 技术                 | 仓库中的用途                          | 使用规则                                                                                |
| -------------------- | ------------------------------------- | --------------------------------------------------------------------------------------- |
| Fastify 5            | HTTP 路由、插件、错误处理和可注入测试 | 统一在 `buildApp` 装配；写操作遵循现有鉴权和事务入口                                    |
| Zod 4                | 共享输入校验，服务端再次验证          | `z.object` 与 `z.strictObject` 对未知字段的行为不同，按现有契约处理                     |
| PostgreSQL 17 / pg   | 持久化、唯一约束、事务、advisory lock | 禁止所有外键与数据库级联；关联完整性由应用事务维护；测试使用独立库                      |
| Drizzle ORM 0.45.2   | 类型化数据库查询及 schema             | 使用修复 SQL 标识符与别名转义的版本；SQL 迁移仍显式维护，修改 schema 不会自动迁移数据库 |
| Redis 8 / node-redis | 终端、双 token 摘要及共享权限投影     | 官方客户端；正常认证、续期和 `/me` 不查 PostgreSQL；专用单主不恢复历史会话              |
| Cookie / scrypt      | 持久 HttpOnly 双 token、加盐密码派生  | 不在 Web 保存 token；回执用配置密钥短期加密，普通凭据只保存摘要                         |

依据：[API 清单](../../apps/api/package.json)、[Compose](../../compose.yaml)、[共享契约清单](../../packages/contracts/package.json)。具体事务与数据规则见[数据库](../backend/database.md)和[权限](../backend/authorization.md)。

## 验证工具与调整选择

Node 内置测试覆盖服务端、文件处理与脚本；Playwright 覆盖真实浏览器交互。文档检查器借助现有 Markdown 解析能力检查结构与链接，能力边界见[文档维护](../standards/documentation.md)。

调整技术选择时先记录问题、影响范围、现有封装为何不足及迁移方案；同步依赖声明、锁文件、消费者、测试和本页。不要把准备采用的方案写成已上线能力。
