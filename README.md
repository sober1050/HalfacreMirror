# 半亩方塘 · HalfacreMirror

面向单个学校或团队的教师工具箱。当前交付账户与权限底座，教师由管理员开户；具体教学工具将在此基础上逐步加入。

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

菜单目录由代码维护，首版不提供任意菜单和路由编辑器，也不包含多学校隔离、自助注册、细分按钮权限或班级数据范围。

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

## 开发命令

| 命令                | 用途                                   |
| ------------------- | -------------------------------------- |
| `pnpm dev`          | 同时启动前后端开发服务                 |
| `pnpm typecheck`    | 检查所有工作区的 TypeScript 类型       |
| `pnpm test`         | 后端测试；真实数据库测试需要专用数据库 |
| `pnpm test:browser` | 对已启动的本地应用运行浏览器验收       |
| `pnpm build`        | 构建 API 与 Web                        |
| `pnpm check`        | 类型检查、测试和构建                   |
| `pnpm db:migrate`   | 执行版本化数据库迁移                   |
| `pnpm db:seed`      | 初始化内建角色与首个管理员             |

真实 PostgreSQL 集成测试使用独立测试库，禁止指向开发或生产数据库：

```bash
docker compose exec -T postgres createdb -U halfacre halfacre_mirror_test
TEST_DATABASE_URL=postgresql://halfacre:halfacre_local@127.0.0.1:55436/halfacre_mirror_test pnpm test
```

仅首次需要创建测试库。未提供 `TEST_DATABASE_URL` 时，数据库测试会明确跳过；普通 `pnpm test` 通过不等于已完成数据库验证。

浏览器测试读取 `.env` 中的初始管理员凭据，覆盖登录、管理入口、移动端导航与退出，并创建临时角色验证菜单授权保存、刷新与删除。测试会清理其创建的角色。请先启动应用；若管理员已改密，应通过环境变量提供有效测试凭据。首次可执行 `pnpm exec playwright install chromium` 安装测试浏览器，已安装 Chrome 时也可直接运行 `PLAYWRIGHT_CHANNEL=chrome pnpm test:browser`。截图存放于忽略版本控制的 `test-results/`。

停止前后端使用 `Ctrl+C`。停止数据库使用 `docker compose stop`，保留数据卷。

## 目录与职责

```text
apps/
  api/                  服务端、数据库迁移、种子数据和权限测试
  web/                  页面、交互、会话状态和明亮主题
packages/
  contracts/            输入校验、响应类型、菜单及权限目录
compose.yaml            本地 PostgreSQL
```

前端通过 `/api` 请求后端，不直接访问数据库。共享契约不包含密码摘要、数据库连接或服务器实现。

## 权限规则

`账户 → 多个角色 → 菜单 → 功能权限`。工作台对所有已登录用户开放。

| 菜单     | 对应后端权限                       |
| -------- | ---------------------------------- |
| 账户管理 | `accounts.read`、`accounts.manage` |
| 角色管理 | `roles.read`、`roles.manage`       |
| 菜单授权 | `roles.read`、`roles.grant`        |

菜单决定导航展示，后端每次请求独立校验权限。角色菜单调整后，下一次请求按新权限处理。普通管理者不能把自己没有的权限授予他人，也不能管理系统管理员。最后一名启用的管理员受事务保护，不能通过并发停用或降权移除。

浏览器保存 HttpOnly 会话 Cookie，数据库保存随机会话令牌的摘要。写请求要求 `Origin` 与 `APP_ORIGIN` 一致，并要求 `X-Requested-With: HalfacreMirror`；脚本调用同样需要这两个请求头。密码使用 scrypt 加盐派生，登录接口有限流。

## 部署边界

当前 Compose 用于本地开发。发布时需要独立数据库凭据、HTTPS、备份，以及同源反向代理：静态目录使用 `apps/web/dist`，`/api` 转发至 API；前端路由回退至 `index.html`。API 构建后可运行 `pnpm --filter @halfacre/api start`，生产环境应设置 `NODE_ENV=production` 和真实 `APP_ORIGIN`。

后续增加教师工具时，在共享契约登记菜单与权限，在 API 中执行权限检查，再添加对应 Web 页面。首版没有成绩、排课等虚构业务数据。
