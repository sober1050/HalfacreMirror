# 登录设备管理

[文档导航](../README.md) · [能力目录](README.md) · [会话协调](session-http.md)

## 职责与边界

[SessionDevices](../../apps/web/src/components/SessionDevices/SessionDevices.tsx)是认证领域的共享界面，供个人账户菜单及账户管理使用。它拥有终端查询、确认、写入和待同步状态，复用公共 Drawer、DataTable、AppModal、ErrorNotice 与时间格式化；不作为通用列表组件使用。样式在[session-devices.css](../../apps/web/src/components/SessionDevices/session-devices.css)，表面沿用全局毛玻璃 token。

抽屉使用公共 `app-drawer` 表面和 `app-drawer-root` 间距上下文，表格与分页直接沿用 DataTable 样式。设备标识限制内容宽度并自动换行，手机下将时间标签与值纵向排列；完整 UA 保留，不因过长而把操作列推到远处。

终端摘要不是可信设备身份。界面不展示 token、摘要或原始权限；UA 仅显示为业务数据，不推断唯一设备。服务端独立验证归属和可管理范围。

## 公开接口

| 参数    | 类型与默认值                       | 行为                                           |
| ------- | ---------------------------------- | ---------------------------------------------- |
| account | 可选 { id, displayName }，默认省略 | 省略查询自己的终端；传入则调用账户管理终端接口 |
| onClose | 必填 () => void                    | 请求关闭；写入期间禁用关闭                     |

调用方只在打开操作后挂载组件；目标账户变化使用 account.id 为 key，避免旧终端数据进入新账户抽屉。个人入口不需要业务菜单授权；账户入口检查 accounts.sessions，撤销操作另检查 accounts.revoke-sessions。

## 使用示例

[AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)在账户菜单点击“登录设备”后挂载不含 account 的实例。[AccountsPage](../../apps/web/src/pages/accounts/AccountsPage.tsx)在已授权且 manageable 的账户行打开带 account 的实例。两处均条件挂载，关闭即卸载，不预先请求终端列表；真实消费者是接入参考。

## 状态与副作用

列表由 useRemoteList 管取消、代数和加载错误。写入使用同步 ref 锁；卸载后忽略写入回包。每个终端显示最近活动、登录时间、有效期和当前终端标志；日期统一客户端本地时间格式。

指定终端或全部下线先确认后执行。个人操作通过认证协调器同源锁；当前终端下线确认后清本地状态。账户管理的 202 pending 只显示“处理中”，不把它描述为下线成功；记录仍在列表时保留处理中状态，可手动刷新查询结果。错误保存机器对象，换语不清草稿。

## 真实消费者

| 调用方                                                             | 责任                                 |
| ------------------------------------------------------------------ | ------------------------------------ |
| [AppShell](../../apps/web/src/layouts/AppLayout/AppShell.tsx)      | 个人入口、开关及身份卸载             |
| [AccountsPage](../../apps/web/src/pages/accounts/AccountsPage.tsx) | 查看按钮授权、目标账户范围和目标切换 |

## 验证方式

[sessions.spec.ts](../../tests/browser/sessions.spec.ts)使用模拟终端列表验证桌面／手机、三语、长 UA 换行、公共分页内距、操作列可见性、键盘确认和列表更新，并保存截图。它不证明 Redis 撤销或管理员范围；这些由服务端集成测试及真实浏览器验收分别覆盖。测试只修改自己的模拟会话，实际执行结果另行报告。

## 维护清单

- 当前终端撤销继续使用统一认证协调器，不直接清 React 状态代替服务端退出。
- 管理 pending 与完成状态区分；新增字段、动作和错误同步共享契约、三语及审计。
- 检查移动抽屉、长 UA 换行、键盘焦点和账户切换的迟到回包。
