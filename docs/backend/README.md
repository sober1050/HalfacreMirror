# 后端开发导航

[文档首页](../README.md) · [模块目录](../modules/README.md) · [仓库结构](../architecture/repository.md)

后端是一个 Fastify 应用：路由集中注册，共享 Zod 契约校验输入，Drizzle 查询 PostgreSQL。现有源码按运行时、通用身份授权操作、班级和点名操作分文件，没有独立 DDD 模块注册器或 OpenAPI 生成器。

| 要解决的问题                        | 阅读入口                              | 主要源码                                                      |
| ----------------------------------- | ------------------------------------- | ------------------------------------------------------------- |
| 启动配置、HTTP 保护、错误和关闭资源 | [运行时](runtime.md)                  | `config.ts`、`index.ts`、`app.ts`、`errors.ts`                |
| 连接/事务类型、表关系、迁移和种子   | [数据库](database.md)                 | `db/client.ts`、`db/schema.ts`、`db/migrate.ts`、`db/seed.ts` |
| 请求认证、权限并集、全局锁、防越权  | [授权](authorization.md)              | `app.ts`、`store.ts`                                          |
| 某个业务 API 的请求、响应、流程     | [模块目录](../modules/README.md)      | `app.ts`、`store.ts`、`classes.ts`、`attendance.ts`           |
| 测试数据库、清理边界和执行命令      | [测试指南](../development/testing.md) | `apps/api/test/`、`tests/`                                    |

开发时先定位实际消费者，再决定更改 HTTP 契约、业务操作还是数据库约束。业务函数接收的 `Connection` 不保证已在事务内；需要原子性与授权一致性的调用应沿用路由的 `mutate` 边界。默认权限和数据归属也不能只在前端控制。

所有源码路径以本仓库当前文件为准：[API 入口](../../apps/api/src/index.ts)、[HTTP 路由](../../apps/api/src/app.ts)、[共享契约](../../packages/contracts/src/index.ts)。文档描述既有测试覆盖，不把未执行的示例称为验证通过。

[返回文档首页](../README.md) · [模块目录](../modules/README.md) · [公共组件目录](../components/README.md)
