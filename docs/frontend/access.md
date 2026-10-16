# 资源展示与按钮能力

[文档导航](../README.md) · [前端公共能力](README.md) · [资源契约](../contracts/permissions.md)

## 职责与边界

[useAccess](../../apps/web/src/hooks/useAccess.ts)、[Access](../../apps/web/src/components/Access.tsx)和[资源展示函数](../../apps/web/src/common/access.ts)统一消费当前会话资源。它们负责页面入口、链接与按钮展示，不判断 API 是否当前有权执行，也不重算角色依赖完整性。服务器仍逐请求鉴权。

## 公开接口

| 符号                      | 参数与返回                                                                   | 语义                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| useAccess                 | 无参数，返回 can/path/pages                                                  | 依赖 SessionProvider；账户为空时无能力                                                              |
| can                       | ActionKey → boolean                                                          | 检查明确的 SessionUser.actionKeys                                                                   |
| path                      | PageKey → string 或 null                                                     | 返回已授权页面资源配置路径                                                                          |
| Access                    | action: ActionKey，children: ReactNode，preserveIcon?: boolean（默认 false） | 有对应按钮能力才渲染；默认把直接 Ant Button 子元素的图标替换为资源 iconKey，preserveIcon 保留原图标 |
| pageResources             | FrontendResourceNode[] → FrontendResourceNode[]                              | 只返回获授且具有 pageKey/path 的菜单                                                                |
| navigationResources       | FrontendResourceNode[] → FrontendResourceNode[]                              | 保留菜单与分组以及必要结构祖先                                                                      |
| authorizationResources    | 资源树 → 资源树                                                              | 过滤API节点，仅用于授权界面，不改变持久化                                                           |
| selectableResourceIds     | 资源树、原始ID → string[]                                                    | 过滤仍存在的API ID，保留未知失效ID等待显式清理                                                      |
| unavailableResourceIds    | 资源树、选中ID → string[]                                                    | 仅返回定义不存在的ID，已有API不会被误判失效                                                         |
| filterResourceTree        | 资源树、query、可选名称函数 → 资源树                                         | 按名称与 code 不区分大小写匹配；保留命中子树及必要祖先，不改变选中集合                              |
| resourceAncestors         | 资源树、资源 ID → string[]                                                   | 返回对应父链，用于导航展开                                                                          |
| flattenResources          | 资源树 → 节点数组                                                            | 复用共享契约函数，不修改节点                                                                        |
| completeResourceSelection | 资源树、选中 ID → string[]                                                   | 仅编辑授权草稿时补齐可授予依赖，不改变运行时权限                                                    |
| toggleResourceSelection   | 资源树、选中 ID、目标 ID、checked、linked → string[]                         | 联动调整当前子树并补依赖；非联动仅调整目标节点                                                      |
| resourceName              | 含 name 的对象 → string                                                      | [名称适配](../../apps/web/src/common/resource-name.ts)翻译已知 key，其余原文返回                    |

## 使用示例

[角色页](../../apps/web/src/pages/roles/RolesPage.tsx)用 Access 包裹创建、编辑、删除和授权操作；[账户页](../../apps/web/src/pages/accounts/AccountsPage.tsx)分别检查资料、角色、启停与重置密码能力。页面内通过 can 同时控制弹窗或快捷操作入口，避免按钮隐藏后仍通过已有弹窗触发。

这些真实消费者包含所需上下文与请求处理；本页不提供独立可运行的示例。新业务需要登记 actionKey 并在资源目录配置直属 API，不能仅加入一个 Access 包装就宣称完成服务端授权。

资源 `iconKey: null` 表示不显示图标。考勤的到场/缺席按钮使用 `preserveIcon` 保留状态图标；管理员修复入口没有对应资源定义时，Access 保留原按钮图标。

## 状态与副作用

能力由 SessionProvider 的当前账户快照驱动，无独立持久化或查询。切换账户后重新计算，换语言仅改变名称；页面资源配置路径变化后导航与页面注册使用新路径。

角色父链与页面入口只在保存授权时验证，授权 UI 仅展示分组/菜单/按钮。前端会话不返回原始 resourceIds 或 API，resources/actionKeys 不包含已删除定义；角色授权接口保留失效 ID，授权抽屉显示失效 ID，并由用户显式清理草稿后再保存，不在读取时自动清理关联。直属 API 权限由服务端在运行时从已授权菜单/按钮派生，新增接口在 Redis 增量应用后生效；没有任何匹配 API 的直属父节点获授时，请求返回 403。定义仍存在的历史 API ID 不单独产生权限，也不当作失效 ID 展示。定义仍存在的已授权页面与按钮仍显示。Access 不因为接口依赖缺失而隐藏能力，也不自动补授权。资源定义与角色关联的变更通过各自页面写入，再刷新会话。内建管理员会话返回当前全部前端资源定义（不含 API）和代码登记的全部按钮能力；缺少资源定义时仍保留固定修复入口，具体例外见[资源契约](../contracts/permissions.md)。

## 真实消费者

[应用壳](../../apps/web/src/layouts/AppLayout/AppShell.tsx)、[动态路由](../../apps/web/src/routes/index.tsx)和[工作台](../../apps/web/src/pages/workspace/WorkspacePage.tsx)共享资源投影；[资源管理](../../apps/web/src/pages/resources/ResourcesPage.tsx)与[角色授权抽屉](../../apps/web/src/pages/roles/RoleResourcesDrawer.tsx)消费完整管理目录及 granted/grantable/manageable 状态。

## 验证方式

[浏览器界面测试](../../tests/browser/ui.spec.ts)及[三语测试](../../tests/browser/modernization.spec.ts)使用模拟资源会话检查展示；[工作空间测试](../../tests/browser/workspace.spec.ts)验证真实登录后的入口与角色操作；[RBAC 浏览器测试](../../tests/browser/rbac.spec.ts)验证动态路径、只读按钮、旧授权缺 API 的错误、非联动依赖及资源维护。运行 `pnpm test:browser:isolated`，由隔离入口创建并清理自己的数据库和服务。

模拟会话仅证明前端行为，不能替代真实 API 权限、管理范围和数据归属测试。实际运行结果与桌面/移动视觉检查分别报告。

## 维护清单

- 新 pageKey/actionKey 同步静态能力绑定、资源初始化与业务消费者。
- 路径变更使用 path 获取业务链接，不在页面中重新硬编码导航路径。
- 检查按钮、快捷键、弹窗与请求生命周期，保存旧角色前不运行依赖修复。
- 共享能力变更同步资源契约、应用壳、角色授权与浏览器测试。
