# 开发一个增删改查页面

[文档导航](../README.md) · [场景指南](README.md) · [班级与学生](../modules/classes-students.md)

## 适用场景与前置阅读

本指南用已经实现的“班级中的学生管理”串起契约、数据、接口和页面。适用于新增或修改普通列表、编辑弹窗和删除流程；导入与点名状态机分别按业务模块处理。完成后，用户应能查询、创建、编辑和删除自己班级中的学生，且桌面、手机、三语和失败恢复都可用。

先读[仓库架构](../architecture/repository.md)、[前端架构](../architecture/frontend.md)、[后端架构](../architecture/backend.md)及[编码规范](../standards/coding.md)。过程中按步骤查[共享契约](../contracts/README.md)、[界面规范](../standards/ui.md)、[鉴权与事务](../backend/authorization.md)，无需先通读全部能力页。

学生归属从班级和当前登录账户确定，管理员也不能读写其他账户班级。当前学生编辑使用完整 `StudentInput`：姓名必填，省略学号或备注会得到空串默认值。它不是只提交变化字段的补丁协议。该页面使用班级菜单与学生按钮/API 资源；修改已有学生能力不需要新建菜单，但新增操作应明确登记按钮及其接口依赖。

## 接入步骤

### 1. 从输入和响应定义边界

在[学生契约](../../packages/contracts/src/classes.ts)核对 `studentSchema`、`StudentInput`、`studentResponseSchema`、`studentsPageSchema` 以及分页查询 schema。输入不接受 owner、服务器生成的 ID 或创建时间；响应单独声明可返回字段，不直接把数据库行当协议。

新增字段要同时确定输入默认值、编辑语义、响应、持久化和展示；字段校验复用同一 schema。查询排序字段使用白名单，学生当前支持学号、姓名和备注。分页与完整名册是两种能力：表格读 `/classes/:id/students/page`，导出和点名继续读取完整名册，不能让分页改造截断后者。详见[契约校验](../contracts/validation.md)与[分页排序](../contracts/pagination.md)。

### 2. 让数据操作留在所属模块

[班级模型](../../apps/api/src/modules/classes/models/schema.ts)拥有班级与学生表，[仓储](../../apps/api/src/modules/classes/repositories/repository.ts)负责本模块 SQL、归属过滤与响应投影。新增持久化字段时同步模型和新的顺序迁移，保留已应用迁移原文；数据库不使用外键或级联，细节见[数据库](../backend/database.md)。

学生分页先验证当前账户拥有班级，再统计完整匹配集并排序，最后 limit/offset；排序末尾加入稳定 ID，接口返回收敛后的页码。创建由服务在当前持锁事务中确认父班级归属及剩余容量，通过后才使用注入的发号器并写入；单个新增和导入复用同一容量规则。编辑通过归属条件限制目标；找不到可操作学生时返回机器错误，不泄露他人对象。

扩展整批导入、数量限制或多行 INSERT 时，按[批量插入指南](batch-insert.md)接入公共方法，明确单次输入、累计容量、业务批大小和整体回滚责任；不要从普通单条创建推导出循环独立提交的导入流程。

所有学生业务入口经过 [ClassesService](../../apps/api/src/modules/classes/services/service.ts)，包括普通读取、分页、创建、修改和导入。删除用例确认对象属于当前账户，调用删除影响能力清理历史来源引用，再删除学生，全部复用一个事务 context。点名快照保留。跨模块接法见[模块公共能力](../backend/module-capabilities.md)与[跨模块修改](cross-module-change.md)。路由不因操作简单而直接调用仓储。

### 3. 注册 HTTP 契约并显式解析

在[路由描述符](../../apps/api/src/platform/http/contracts.ts)登记方法、路径、输入和响应，通过 [classes/routes.ts](../../apps/api/src/modules/classes/routes.ts) 的 `registerRoute` 绑定 descriptor ID。注册响应 schema 不替 handler 解析输入：handler 仍显式解析 params/query/body。

读列表由模块注册层执行该端点资源鉴权，用返回的可信 `user.id` 查询。创建、编辑和删除由注册层调用 `identity.mutate` 建立事务，handler 通过 `requestMutation` 使用当前 `context` 与 `user.id`，不能另开嵌套事务。新建学生的 handler 显式 `reply.status(201)`，不能指望描述符自动设置状态。事务、锁和授权入口见[权限与事务](../backend/authorization.md)，查询扩展见[接口与列表查询](api-and-list-query.md)。

### 4. 集中 Web 请求并接入页面

[api/classes.ts](../../apps/web/src/api/classes.ts)集中路径编码与 `classesApi.saveStudent/removeStudent`；输入输出引用共享类型，页面事件不散落 URL。读取 Hook 使用路径 helper 和稳定的模块级分页 schema。

独立页面在[页面注册表](../../apps/web/src/routes/pages.tsx)登记组件，[动态路由](../../apps/web/src/routes/index.tsx)根据明确获授的页面资源生成 `AppShell` 子路由；壳已经提供 `BusinessPage`，页面只放业务内容。学生管理是 [ClassesPage](../../apps/web/src/pages/classes/ClassesPage.tsx) 的子组件，父页通过 `<ClassStudents key={selected.id} ... />` 隔离班级；不为此再建独立路由。新增独立入口按[页面与权限指南](page-and-permissions.md)。

### 5. 组合查询、表格与字段表单

[ClassStudents](../../apps/web/src/pages/classes/components/ClassStudents.tsx)以 `usePagedList<Student>(studentsPagePath(classroom.id), studentsPageSchema)` 读取学生。搜索输入存在页面 state，查询才调用 `students.search(filters)`，重置清草稿并提交 `{}`。`DataTable` 接 `items`、`pagination` 与 `onChange`，字段用 `sorter: true`，不在页面二次排序/切片。

下面是最小只读组件，省略筛选和写操作；假定与 ClassStudents 位于相同目录，上层已提供应用上下文。父组件仍须以 `<StudentsTable key={classroom.id} classroom={classroom} />` 按班级隔离。本片段用于说明公共能力接线，未独立执行：

```tsx
import { studentsPageSchema, type Classroom, type Student } from '@halfacre/contracts';
import { usePagedList } from '../../../hooks/usePagedList';
import { studentsPagePath } from '../../../api/classes';
import { DataTable } from '../../../components/DataTable/index';
import { t } from '../../../locales';
import { useTranslation } from 'react-i18next';

export function StudentsTable({ classroom }: { classroom: Classroom }) {
  useTranslation();
  const students = usePagedList<Student>(studentsPagePath(classroom.id), studentsPageSchema);
  return (
    <div className="surface management-surface">
      <DataTable<Student>
        label={t('classes:studentsIn', { v0: classroom.name })}
        dataSource={students.items}
        pagination={students.pagination}
        onChange={students.onChange}
        loading={students.loading}
        error={students.error}
        onRetry={() => void students.reload()}
        columns={[{ title: t('classes:name'), dataIndex: 'name', key: 'name', sorter: true }]}
      />
    </div>
  );
}
```

完整可追溯接入以源码为准。[表格参考](../frontend/data-table.md)解释 `.surface.management-surface`、toolbar、`pagination.summary`、稳定列 key、账户级缓存和 `.row-actions`；[远程列表](../frontend/remote-list.md)解释查询生命周期。

弹窗使用 `AppModal`，字段使用 Ant `Form` / `Form.Item`：显式 `noValidate`、关联的 name/label、当前语言字段名、`contractRule(schema.shape.field)`；必填字段传 `true`。`onFinish` 再用完整 `studentSchema.safeParse`，只提交 `parsed.data`。字段错误留在字段处，请求错误用 `ErrorNotice`；规则及跨字段用法见[表单校验](../frontend/form-validation.md)。

### 6. 完成写入生命周期与刷新

写操作先检查同步 `saving.current` 锁，再设置 pending 和清请求错误。`AppModal.busy`、输入禁用和按钮 loading 分别绑定 pending。成功后先检查页面仍 active，再关闭弹窗、通过 `localizedMessage` 提示，刷新已提交的学生查询并更新父班级计数；失败保留草稿和机器错误。`finally` 释放锁，仅在仍 active 时更新页面状态。

当前学生创建、编辑和删除均 `students.reload()` 保留查询；导入成功才清空查询。班级创建/改名则清搜索以显示保存对象。这些是不同业务选择，不能把“保存后一律清空搜索”做成公共 Hook 行为。账户切换由路由 key 隔离，班级切换由子组件 key 隔离，Hook 在卸载时取消读取；写请求即使页面离开也可能完成。

系统文案同时维护简中、英文和日文，成功消息使用动态翻译节点，错误保存机器对象，用户姓名与备注保留原文。界面只保留必要字段、操作与状态；完整使用解释留在文档。

## 失败与边界

| 情况                             | 预期行为                                                       |
| -------------------------------- | -------------------------------------------------------------- |
| 空白姓名、超长字段或其他非法输入 | Ant 字段反馈，完整 schema 再次防守，不发送非法写请求           |
| 新增或整批导入超过班级容量       | 服务端在写入前返回 409 与容量错误；前端保留草稿，整批不写入    |
| 查询失败或过时响应返回           | 提供重试，保留此前有效数据；旧请求不覆盖新条件                 |
| 保存失败、连续双击               | 保留草稿和机器错误；同步锁防止同一渲染间隙重复写入             |
| 保存后对象不匹配查询             | 保留既有查询，结果由服务器重新计算，不伪造可见行               |
| 删除当前页最后一行               | 服务器收敛页码，后续刷新沿用响应页码                           |
| 切班、换账户、卸载、换语         | 资源切换隔离旧读写回包；换语保留草稿并重译错误                 |
| 直接请求他人数据或撤权后继续请求 | API 按 Redis 当前已同步权限与账户归属拒绝，不依赖按钮/菜单隐藏 |

## 验收与文档同步

- 契约：参考[分页测试](../../packages/contracts/test/pagination.test.ts)，检查非法字段、默认值、排序白名单和分页边界。
- API：通过 `pnpm test:integration` 的独立数据库入口验证[集成用例](../../apps/api/test/integration.test.ts)和[分页用例](../../apps/api/test/list-pagination.test.ts)，覆盖归属、撤权、CRUD、删除快照、稳定排序、总数和越界页。不要用多个测试文件并发清理同一个库。
- Web：参考[班级浏览器用例](../../tests/browser/classes.spec.ts)、[表格用例](../../tests/browser/ui.spec.ts)和[三语/表单用例](../../tests/browser/modernization.spec.ts)，检查完整 CRUD、搜索提交、重试、迟到响应、桌面/手机、长文本、焦点与错误换语。模拟 API 不证明服务端鉴权。
- 按[测试规范](../standards/testing.md)选择实际验证；按[文档标准](../standards/documentation.md)同步业务模块、变化的能力/契约与导航。交付说明实际执行、跳过项和迁移要求，不把本页的测试链接当作执行结果。
