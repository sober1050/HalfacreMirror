# 半亩方塘 · HalfacreMirror

面向单个学校或团队的教师工具箱。提供账户、权限和个人班级管理，教师由管理员开户。

## 技术栈

- 前端：TypeScript、React、Vite、[HeroUI v3](https://heroui.com/en/docs/react/getting-started/quick-start)、Tailwind CSS v4，暖白与青绿色主题。
- 后端：TypeScript、Fastify、Zod。
- 数据：PostgreSQL、Drizzle ORM。
- 工程：pnpm workspace，前后端共享契约与运行时校验。

业务代码使用 TypeScript / TSX；样式、配置及数据库迁移使用各自的原生文件格式。

## 首版功能

- 账户：创建、搜索、编辑、启用 / 停用、分配多个角色、重置密码。
- 登录：服务端会话、退出、个人改密。停用或改密会撤销已有会话。
- 角色：创建、编辑、删除未使用的角色，保留内建管理员及教师角色。
- 菜单授权：角色获得菜单及其对应的功能权限；多个角色取并集。
- 工作台：个人信息、已授权入口、响应式导航。
- 班级：按账户隔离，创建、查询、改名和删除；班级列表在页面左侧，学生名册在右侧。
- 学生：在班级内添加、查询、编辑和删除，字段包括姓名、学号、备注，仅姓名必填；支持 Excel 和姓名换行导入，以及完整名册导出。

菜单目录由代码维护，首版不提供任意菜单和路由编辑器，也不包含多学校隔离、自助注册、细分按钮权限或跨账户共享班级。

## 本地启动

需要 Node.js 24+、pnpm 12.5.1，以及可用的 Docker。

```bash
pnpm install
cp .env.example .env
```

在 `.env` 中设置 `ADMIN_PASSWORD`（12–128 位），其余默认配置用于本机开发。已有 `.env` 时请保留，不要重复覆盖。

```bash
docker compose up -d --wait postgres
pnpm db:migrate
pnpm db:seed
pnpm dev
```

打开 <http://localhost:5173>，登录名默认 `admin`，初始密码为 `.env` 中的 `ADMIN_PASSWORD`。种子脚本不会重置已有管理员密码。

数据库只绑定本机 `55436` 端口，API 使用 `3001`，前端使用 `5173`。如更改地址，应同步 `.env` 的 `APP_ORIGIN` 和前端代理配置。

已有环境升级班级管理时执行 `pnpm db:migrate`。新增迁移 `0002_classes.sql` 保留已有数据，并为现有内建管理员和教师角色开通班级菜单；首次初始化也会授予这两个角色。后续重新执行种子脚本不会恢复已被管理员撤销的教师班级权限。

导入功能使用 `0003_student_import_order.sql` 为学生增加内部排序序号，确保同一批导入按原始行序展示；升级时同样执行 `pnpm db:migrate`，保留已有学生。

## 开发命令

| 命令                | 用途                                                           |
| ------------------- | -------------------------------------------------------------- |
| `pnpm dev`          | 同时启动前后端开发服务                                         |
| `pnpm typecheck`    | 检查所有工作区的 TypeScript 类型                               |
| `pnpm test`         | 后端、名册文件处理与开发进程退出测试；数据库测试需要专用数据库 |
| `pnpm test:dev`     | 验证中断退出、端口释放和启动失败处理，无需数据库               |
| `pnpm test:browser` | 对已启动的本地应用运行浏览器验收                               |
| `pnpm build`        | 构建 API 与 Web                                                |
| `pnpm check`        | 类型检查、测试和构建                                           |
| `pnpm db:migrate`   | 执行版本化数据库迁移                                           |
| `pnpm db:seed`      | 初始化内建角色与首个管理员                                     |

真实 PostgreSQL 集成测试使用独立测试库，禁止指向开发或生产数据库：

```bash
docker compose exec -T postgres createdb -U halfacre halfacre_mirror_test
TEST_DATABASE_URL=postgresql://halfacre:halfacre_local@127.0.0.1:55436/halfacre_mirror_test pnpm test
```

仅首次需要创建测试库。未提供 `TEST_DATABASE_URL` 时，数据库测试会明确跳过；普通 `pnpm test` 通过不等于已完成数据库验证。

浏览器测试读取 `.env` 中的初始管理员凭据，覆盖登录、管理入口、移动端导航与退出，并创建临时角色验证菜单授权保存、刷新与删除。班级用例覆盖班级和学生的增删改查、仅填写姓名、刷新持久化、班级切换时的迟到响应和失败重试。测试会清理其创建的角色、班级及学生。请先启动应用；若管理员已改密，应通过环境变量提供有效测试凭据。首次可执行 `pnpm exec playwright install chromium` 安装测试浏览器，已安装 Chrome 时也可直接运行 `PLAYWRIGHT_CHANNEL=chrome pnpm test:browser`。截图存放于忽略版本控制的 `test-results/`。

停止前后端使用 `Ctrl+C`。`pnpm dev` 以及两个应用各自的 `dev` 命令共用 `scripts/dev.mjs` 管理进程：中断只转发一次，等待服务退出，正常停止返回状态码 0；端口占用等启动错误仍会返回失败并停止另一服务。`pnpm test:dev` 使用临时端口验证这些行为，包括终端进程组中断和只向父进程发送信号的情况。信号回归测试当前在 macOS / Linux 上执行。

停止数据库使用 `docker compose stop`，保留数据卷。

## 目录与职责

```text
apps/
  api/                  服务端、数据库迁移、种子数据和权限测试
  web/src/
    framework/          固定导航与顶栏、业务页容器、版权和公共列表
    hooks/              远程列表查询与请求生命周期
    pages/              业务内容、表格列、表单与业务操作
    Application.tsx     路由、登录入口与页面权限检查
packages/
  contracts/            输入校验、响应类型、菜单及权限目录
compose.yaml            本地 PostgreSQL
```

前端通过 `/api` 请求后端，不直接访问数据库。共享契约不包含密码摘要、数据库连接或服务器实现。

## 前端页面接入

`AppShell` 统一维护侧栏、52px 顶栏、账户菜单和移动端导航。主框架占满视口，只有 `BusinessPage` 的 `main#main-content` 滚动；业务内容不足一屏时版权位于底部，超出一屏时版权跟随内容滚动。`SidebarFooter` 封装侧栏介绍与版权，桌面和移动端共用；`Copyright` 统一显示 Sober 版权。

新增业务页只需在 `pages/` 实现业务内容，并在 `Application.tsx` 的 `AppShell` 路由下接入。框架自动提供 `BusinessPage`、背景色、内容边距和底部版权，不需要业务页重复包装，也不添加页面中英文标题或描述区。受权限控制的页面应同时登记共享菜单、包裹 `ProtectedPage`，并在服务端检查权限。

列表页使用 `framework/DataTable.tsx`：

- `DataTable` 统一表面样式、横向滚动、加载、错误重试、分页和底部说明。业务页传入 `Table.Header` 与 `Table.Body` 定义列及行，参见 `AccountsPage.tsx` 和 `RolesPage.tsx`。
- `ListToolbar` 统一搜索框、清空、附加筛选、结果数量和手动查询。搜索按钮紧跟筛选项；点击搜索或在输入框按回车时调用 `onSearch`，输入、清空与状态变化只修改待提交条件。表格传入 `onReset` 提供重置按钮，重置全部条件后立即查询。操作通过 `actions.create`、`actions.import`、`actions.selection`、`actions.bulkDelete`、`actions.extra` 插槽接入。未传入的操作不显示；学生页使用 `import` 接入两种导入，用 `extra` 接入 Excel 导出。多选与批量删除仍为布局接口。
- 非表格列表也可直接复用 `ListToolbar`。菜单授权页把搜索按钮放在角色搜索框右侧，输入框内提供清空按钮，不提供重置；清空后仍需点击搜索或按回车提交。
- `useRemoteList<T>(initialPath)` 挂载时加载一次初始查询，负责请求取消、错误状态和旧响应保护。输入草稿由页面维护，提交时用 `URLSearchParams` 组装条件并调用 `search(path)`；相同条件再次提交也会重新请求。新增、修改、删除或错误重试调用 `reload()`，只重查最后提交的条件，不读取尚未提交的输入。查询与重置才将表格分页归回第一页。

现有搜索接口均返回原有数组结构：

| 接口                            | 查询条件                            | 搜索范围                                     |
| ------------------------------- | ----------------------------------- | -------------------------------------------- |
| `GET /api/accounts`             | `search`、`status=active\|disabled` | 姓名、登录名，并与账户状态组合筛选           |
| `GET /api/roles`                | `search`                            | 角色名称、标识、说明；角色管理与菜单授权共用 |
| `GET /api/classes`              | `search`                            | 当前账户的班级名称                           |
| `GET /api/classes/:id/students` | `search`                            | 当前账户指定班级内的学号、姓名、备注         |

省略 `status` 表示全部状态；`search` 最长 200 字符，去除首尾空白后为空则不搜索。服务端校验参数并在 PostgreSQL 中进行不区分大小写的字面子串查询，`%`、`_` 等字符不作为通配符。禁止前端通过字符串过滤实现搜索；当前表格仅对服务端返回的结果做每页 10 条的展示分页。菜单授权页的选中角色与未保存草稿独立于搜索结果，搜索或刷新角色列表不会清空草稿。

## 班级与学生

班级只需名称（1–60 字）。学生姓名为必填（1–60 字），学号为可选文本（最多 40 字，保留前导零），备注可选（最多 500 字）；不限制同名或重复学号。输入去除首尾空白，空白姓名不允许提交。桌面端左侧选择班级，右侧显示学生列表；手机端班级选择位于名册上方。学生列表每页展示 10 条，支持按学号、姓名和备注提交搜索。

| 接口                                                                                                                                    | 功能                       |
| --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `GET /api/classes`、`POST /api/classes`                                                                                                 | 查询、创建自己的班级       |
| `GET /api/classes/:id`、`PATCH /api/classes/:id`、`DELETE /api/classes/:id`                                                             | 查看、改名、删除自己的班级 |
| `GET /api/classes/:id/students`、`POST /api/classes/:id/students`                                                                       | 查询、添加班内学生         |
| `POST /api/classes/:id/students/import`                                                                                                 | 校验后整批追加学生         |
| `GET /api/classes/:id/students/:studentId`、`PATCH /api/classes/:id/students/:studentId`、`DELETE /api/classes/:id/students/:studentId` | 查看、编辑、删除班内学生   |

班级写入 `{ name }`；学生写入 `{ name, studentNumber?, notes? }`，编辑保存整个表单，可选字段省略或留空时保存为空字符串。班级和学生的归属均不能由请求体指定或修改。

服务端从登录会话取得账户 ID，每个班级和学生的查询、修改、删除都检查该账户的归属，系统管理员也没有跨账户访问例外。学生通过班级继承归属；他人班级、他人学生以及不匹配的班级和学生组合均返回 `404`。班级删除前需在界面确认，数据库在同一事务中级联删除该班全部学生。账户停用或权限撤销不会删除已有班级；恢复访问后可继续使用。

学生工具栏提供「导入学生」和「导出 Excel」：

- **Excel 导入**：支持 `.xlsx`、`.xls`，可下载空白模板。读取第一个工作表，第一行必须包含「姓名」，「学号」「备注」可选，列顺序不限；额外列会提示并忽略。忽略空白行，校验失败时显示 Excel 行号。支持最大 5 MB、表头之后最多 1000 行，公式或 Excel 错误值需先在源文件中处理。
- **姓名换行**：每行一个姓名，自动去除首尾空白并忽略空行，学号和备注保存为空。每次最多 1000 人。
- **确认导入**：先显示预览，点击确认后追加到选中的班级，保持原始行序。允许同名、同学号，不覆盖或自动去重；重复提交新的导入会追加新记录。任意行不合法时整批拒绝。成功后清空学生搜索条件、回到第一页并更新班级人数。
- **导出 Excel**：导出当前班级的全部学生，包含学号、姓名、备注，不受当前搜索和每页 10 条分页影响。学号保留前导零，所有单元格按文本写入；导出的文件可用同一导入入口读取。名册超过 1000 行时，重新导入需分批。

Excel 文件在浏览器后台线程中读取，不上传原始文件；取消弹窗、切换班级或账户会终止文件处理。解析后的学生数组通过受账户归属和 `classes.manage` 权限保护的导入接口提交，后端再次校验并在一个事务中写入。请求体为 `{ students: [{ name, studentNumber?, notes? }] }`，成功返回 `201 { importedCount }`，仅该批量接口允许最大 2 MiB 请求体。导出复用受 `classes.read` 和账户归属限制的学生查询接口。

Excel 兼容库固定为 [SheetJS 官方发行版](https://docs.sheetjs.com/docs/getting-started/installation/frameworks/) `0.20.3`，仅打包到按需启动的后台线程。`pnpm --filter @halfacre/web test` 验证 `.xlsx` / `.xls` 解析、逐行姓名、行号错误、限制、文本学号及导出再导入；浏览器测试验证实际上传、预览确认、模板和名册下载以及手机布局。

## 权限规则

`账户 → 多个角色 → 菜单 → 功能权限`。工作台对所有已登录用户开放。

| 菜单     | 对应后端权限                       |
| -------- | ---------------------------------- |
| 班级管理 | `classes.read`、`classes.manage`   |
| 账户管理 | `accounts.read`、`accounts.manage` |
| 角色管理 | `roles.read`、`roles.manage`       |
| 菜单授权 | `roles.read`、`roles.grant`        |

菜单决定导航展示，后端每次请求独立校验权限。角色菜单调整后，下一次请求按新权限处理。普通管理者不能把自己没有的权限授予他人，也不能管理系统管理员。最后一名启用的管理员受事务保护，不能通过并发停用或降权移除。

浏览器保存 HttpOnly 会话 Cookie，数据库保存随机会话令牌的摘要。写请求要求 `Origin` 与 `APP_ORIGIN` 一致，并要求 `X-Requested-With: HalfacreMirror`；脚本调用同样需要这两个请求头。密码使用 scrypt 加盐派生，登录接口有限流。

## 部署边界

当前 Compose 用于本地开发。发布时需要独立数据库凭据、HTTPS、备份，以及同源反向代理：静态目录使用 `apps/web/dist`，`/api` 转发至 API；前端路由回退至 `index.html`。API 构建后可运行 `pnpm --filter @halfacre/api start`，生产环境应设置 `NODE_ENV=production` 和真实 `APP_ORIGIN`。

后续增加教师工具时，在共享契约登记菜单与权限，在 API 中执行权限检查，再添加对应 Web 页面。首版没有成绩、排课等虚构业务数据。
