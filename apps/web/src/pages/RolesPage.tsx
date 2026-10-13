import { useState, type FormEvent } from 'react';
import { App, Button, Input, Tag } from 'antd';
import { Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import {
  MENU_DEFINITIONS,
  createRoleSchema,
  updateRoleSchema,
  type CreateRoleInput,
  type Role,
} from '@halfacre/contracts';
import { Link } from 'react-router-dom';
import { errorMessage, request } from '../api';
import { AppModal, ErrorNotice } from '../components';
import { useSession } from '../session';
import { DataTable, ListToolbar, TablePagination } from '../framework/DataTable';
import { useRemoteList } from '../hooks/useRemoteList';

const emptyRole: CreateRoleInput = { code: '', name: '', description: '' };
const pageSize = 10;

export function RolesPage() {
  const { message } = App.useApp();
  const { user, refresh } = useSession();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  const [values, setValues] = useState<CreateRoleInput>(emptyRole);
  const [deleteTarget, setDeleteTarget] = useState<Role | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const roleList = useRemoteList<Role>('/roles');
  const { items: roles, loading, error, reload: load } = roleList;
  const withinScope = (role: Role) =>
    Boolean(
      user?.isAdmin ||
      (role.code !== 'admin' &&
        role.menuIds.every((id) => id === 'workspace' || user?.menuIds.includes(id))),
    );
  const totalPages = Math.max(1, Math.ceil(roles.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleRoles = roles.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  function searchRoles() {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    setPage(1);
    void roleList.search(query.size ? `/roles?${query}` : '/roles');
  }
  function resetSearch() {
    setSearch('');
    setPage(1);
    void roleList.search('/roles');
  }
  function edit(role: Role | 'new') {
    setEditing(role);
    setFormError(null);
    setValues(
      role === 'new'
        ? { ...emptyRole }
        : { code: role.code, name: role.name, description: role.description },
    );
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || pending) return;
    const parsed =
      editing === 'new' ? createRoleSchema.safeParse(values) : updateRoleSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查角色信息。');
      return;
    }
    setPending(true);
    setFormError(null);
    try {
      if (editing === 'new') await request('/roles', { method: 'POST', body: parsed.data });
      else await request(`/roles/${editing.id}`, { method: 'PATCH', body: parsed.data });
      void message.success(
        editing === 'new' ? '角色已创建，可前往「菜单授权」配置功能。' : '角色信息已更新',
      );
      setEditing(null);
      await load();
      await refresh();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }
  async function remove() {
    if (!deleteTarget || pending) return;
    setPending(true);
    setFormError(null);
    try {
      await request(`/roles/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      void message.success('角色已删除');
      await load();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <DataTable<Role>
        label="角色列表"
        loading={loading}
        error={error}
        onRetry={() => void load()}
        toolbar={
          <ListToolbar
            search={{
              label: '搜索角色',
              placeholder: '搜索角色名称、标识或说明',
              value: search,
              onChange: setSearch,
            }}
            actions={{
              create: (
                <Button type="primary" icon={<Plus size={17} />} onClick={() => edit('new')}>
                  创建角色
                </Button>
              ),
            }}
            summary={<span>共 {roles.length} 个角色</span>}
            onSearch={searchRoles}
            searchLabel="查询角色"
            onReset={resetSearch}
            loading={loading}
          />
        }
        pagination={
          totalPages > 1 && (
            <TablePagination
              total={roles.length}
              page={currentPage}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          )
        }
        footnote={
          <>
            <ShieldCheck size={16} />
            内建角色保留名称与标识；教师角色的菜单可继续配置。
          </>
        }
        dataSource={visibleRoles}
        emptyDescription={
          loading
            ? '正在读取角色'
            : roleList.submittedPath !== '/roles'
              ? '没有找到匹配的角色'
              : '暂无角色，点击「创建角色」开始'
        }
        columns={[
          {
            title: '角色',
            key: 'role',
            rowScope: 'row',
            render: (_, role) => (
              <div className="role-name-cell">
                <strong>
                  {role.name}
                  {role.builtIn && <Tag className="builtin-tag">内建</Tag>}
                </strong>
                <span>{role.code}</span>
              </div>
            ),
          },
          {
            title: '角色说明',
            key: 'description',
            render: (_, role) => role.description || <span className="muted">未填写说明</span>,
          },
          {
            title: '可访问菜单',
            key: 'menus',
            render: (_, role) => (
              <div className="chip-list">
                {MENU_DEFINITIONS.filter(
                  (menu) => menu.id === 'workspace' || role.menuIds.includes(menu.id),
                ).map((menu) => (
                  <Tag key={menu.id}>{menu.label}</Tag>
                ))}
              </div>
            ),
          },
          {
            title: '关联账户',
            key: 'accounts',
            render: (_, role) => <span className="numeric-text">{role.accountCount} 人</span>,
          },
          {
            title: '操作',
            key: 'actions',
            render: (_, role) => (
              <div className="role-actions">
                <div className="row-actions">
                  <Button
                    type="text"
                    size="small"
                    icon={<Pencil size={14} />}
                    disabled={role.builtIn || !withinScope(role)}
                    onClick={() => edit(role)}
                  >
                    编辑
                  </Button>
                  <Button
                    danger
                    size="small"
                    icon={<Trash2 size={15} />}
                    aria-label={`删除${role.name}`}
                    disabled={role.builtIn || role.accountCount > 0 || !withinScope(role)}
                    onClick={() => {
                      setDeleteTarget(role);
                      setFormError(null);
                    }}
                  />
                </div>
                {user?.menuIds.includes('authorization') && (
                  <Link className="authorization-link" to={`/authorization?role=${role.id}`}>
                    菜单授权 →
                  </Link>
                )}
              </div>
            ),
          },
        ]}
      />
      <AppModal
        title={editing === 'new' ? '创建角色' : '编辑角色'}
        open={editing !== null}
        onClose={() => setEditing(null)}
        busy={pending}
        description="为有相同职责的教师设置一个清晰易懂的角色。"
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          <div className="form-field">
            <label htmlFor="role-name">角色名称</label>
            <Input
              id="role-name"
              name="name"
              required
              disabled={pending}
              value={values.name}
              onChange={(event) =>
                setValues((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="如 教研组长"
              maxLength={40}
            />
          </div>
          <div className="form-field">
            <label htmlFor="role-code">角色标识</label>
            <Input
              id="role-code"
              name="code"
              required
              disabled={editing !== 'new' || pending}
              value={values.code}
              onChange={(event) =>
                setValues((current) => ({ ...current, code: event.target.value }))
              }
              placeholder="如 teaching_lead"
              minLength={2}
              maxLength={40}
              aria-describedby="role-code-description"
            />
            <p className="field-description" id="role-code-description">
              2–40 位，以小写字母开头，仅支持小写字母、数字、下划线和短横线；创建后不可修改。
            </p>
          </div>
          <div className="form-field">
            <label htmlFor="role-description">角色说明</label>
            <Input.TextArea
              id="role-description"
              name="description"
              disabled={pending}
              value={values.description}
              onChange={(event) =>
                setValues((current) => ({ ...current, description: event.target.value }))
              }
              rows={3}
              maxLength={200}
              placeholder="简单描述这个角色的职责"
              aria-describedby="role-description-count"
            />
            <p className="field-description" id="role-description-count">
              {values.description.length} / 200
            </p>
          </div>
          <div className="form-actions">
            <Button disabled={pending} onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? '创建角色' : '保存修改'}
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={`删除角色「${deleteTarget?.name ?? ''}」？`}
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        busy={pending}
        description="删除后，该角色及其菜单授权将被移除。此操作无法撤销。"
      >
        {formError && <ErrorNotice message={formError} />}
        <div className="form-actions">
          <Button disabled={pending} onClick={() => setDeleteTarget(null)}>
            取消
          </Button>
          <Button type="primary" danger loading={pending} onClick={() => void remove()}>
            确认删除
          </Button>
        </div>
      </AppModal>
    </>
  );
}
