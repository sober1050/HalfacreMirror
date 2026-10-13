import { useState, type FormEvent } from 'react';
import { App, Avatar, Button, Checkbox, Input, Select, Tag } from 'antd';
import { KeyRound, Pencil, Plus, Users } from 'lucide-react';
import {
  createAccountSchema,
  resetPasswordSchema,
  updateAccountSchema,
  type Account,
  type CreateAccountInput,
  type Role,
  type UpdateAccountInput,
} from '@halfacre/contracts';
import { errorMessage, request } from '../api';
import { AppModal, ErrorNotice } from '../components';
import { useSession } from '../session';
import { DataTable, ListToolbar, TablePagination } from '../framework/DataTable';
import { useRemoteList } from '../hooks/useRemoteList';

type AccountValues = CreateAccountInput & Pick<UpdateAccountInput, 'status'>;
const emptyAccount: AccountValues = {
  username: '',
  displayName: '',
  password: '',
  roleIds: [],
  status: 'active',
};
const pageSize = 10;

export function AccountsPage() {
  const { message } = App.useApp();
  const { user, refresh } = useSession();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [values, setValues] = useState<AccountValues>(emptyAccount);
  const [resetTarget, setResetTarget] = useState<Account | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [statusTarget, setStatusTarget] = useState<Account | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const accountList = useRemoteList<Account>('/accounts');
  const roleList = useRemoteList<Role>('/roles');
  const accounts = accountList.items;
  const roles = roleList.items;
  const loading = accountList.loading || roleList.loading;
  const error = accountList.error ?? roleList.error;
  const load = () => Promise.all([accountList.reload(), roleList.reload()]);
  const assignable = roles.filter(
    (role) =>
      user?.isAdmin ||
      (role.code !== 'admin' &&
        role.menuIds.every((id) => id === 'workspace' || user?.menuIds.includes(id))),
  );
  const canManage = (account: Account) =>
    Boolean(
      user?.isAdmin || account.roleIds.every((id) => assignable.some((role) => role.id === id)),
    );
  const totalPages = Math.max(1, Math.ceil(accounts.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleAccounts = accounts.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function searchAccounts() {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    if (status !== 'all') query.set('status', status);
    setPage(1);
    void accountList.search(query.size ? `/accounts?${query}` : '/accounts');
  }
  function resetSearch() {
    setSearch('');
    setStatus('all');
    setPage(1);
    void accountList.search('/accounts');
  }

  function edit(account: Account | 'new') {
    setEditing(account);
    setFormError(null);
    setValues(
      account === 'new'
        ? { ...emptyAccount, roleIds: [] }
        : {
            username: account.username,
            displayName: account.displayName,
            password: '',
            roleIds: [...account.roleIds],
            status: account.status,
          },
    );
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || pending) return;
    const parsed =
      editing === 'new'
        ? createAccountSchema.safeParse(values)
        : updateAccountSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查账户信息。');
      return;
    }
    setPending(true);
    setFormError(null);
    try {
      if (editing === 'new')
        await request<Account>('/accounts', { method: 'POST', body: parsed.data });
      else
        await request<Account>(`/accounts/${editing.id}`, { method: 'PATCH', body: parsed.data });
      const isSelf = editing !== 'new' && editing.id === user?.id;
      setEditing(null);
      setValues(emptyAccount);
      void message.success(editing === 'new' ? '教师账户已创建' : '账户信息已保存');
      await load();
      if (isSelf) await refresh();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }
  async function changeStatus() {
    if (!statusTarget || pending) return;
    const disabling = statusTarget.status === 'active';
    setPending(true);
    setFormError(null);
    try {
      await request(`/accounts/${statusTarget.id}`, {
        method: 'PATCH',
        body: {
          displayName: statusTarget.displayName,
          roleIds: statusTarget.roleIds,
          status: disabling ? 'disabled' : 'active',
        } satisfies UpdateAccountInput,
      });
      setStatusTarget(null);
      void message.success(disabling ? '账户已停用' : '账户已启用');
      await load();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }
  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetTarget || pending) return;
    const parsed = resetPasswordSchema.safeParse({ password: resetPasswordValue });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查密码。');
      return;
    }
    setPending(true);
    setFormError(null);
    try {
      await request(`/accounts/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: parsed.data,
      });
      const isSelf = resetTarget.id === user?.id;
      setResetTarget(null);
      setResetPasswordValue('');
      void message.success('密码已重置，请将新密码安全地告知账户本人。');
      if (isSelf) await refresh();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <DataTable<Account>
        label="教师账户列表"
        loading={loading}
        error={error}
        onRetry={() => void load()}
        toolbar={
          <ListToolbar
            search={{
              label: '搜索姓名或登录名',
              placeholder: '搜索姓名或登录名',
              value: search,
              onChange: setSearch,
            }}
            filters={
              <Select
                aria-label="账户状态"
                value={status}
                onChange={setStatus}
                className="status-filter"
                options={[
                  { value: 'all', label: '全部状态' },
                  { value: 'active', label: '正常' },
                  { value: 'disabled', label: '已停用' },
                ]}
              />
            }
            actions={{
              create: (
                <Button type="primary" icon={<Plus size={17} />} onClick={() => edit('new')}>
                  创建账户
                </Button>
              ),
            }}
            summary={<span>共 {accounts.length} 个账户</span>}
            onSearch={searchAccounts}
            searchLabel="查询账户"
            onReset={resetSearch}
            loading={loading}
          />
        }
        pagination={
          totalPages > 1 && (
            <TablePagination
              total={accounts.length}
              page={currentPage}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          )
        }
        footnote={
          <>
            <Users size={16} />
            账户由管理员统一创建；停用账户会立即撤销其登录会话。
          </>
        }
        dataSource={visibleAccounts}
        emptyDescription={
          loading
            ? '正在读取账户'
            : accountList.submittedPath !== '/accounts'
              ? '没有找到符合条件的账户'
              : '还没有教师账户，点击「创建账户」开始'
        }
        columns={[
          {
            title: '教师',
            key: 'teacher',
            rowScope: 'row',
            render: (_, account) => (
              <div className="table-person">
                <Avatar size="small">{account.displayName.slice(0, 1)}</Avatar>
                <div>
                  <strong>
                    {account.displayName}
                    {account.id === user?.id && <span className="self-label">我</span>}
                  </strong>
                  <span>@{account.username}</span>
                </div>
              </div>
            ),
          },
          {
            title: '角色',
            key: 'roles',
            render: (_, account) =>
              account.roleNames.length ? (
                <div className="chip-list">
                  {account.roleNames.map((name, index) => (
                    <Tag key={account.roleIds[index]}>{name}</Tag>
                  ))}
                </div>
              ) : (
                <span className="muted">暂未分配</span>
              ),
          },
          {
            title: '状态',
            key: 'status',
            render: (_, account) => (
              <Tag className={`status-tag ${account.status === 'disabled' ? 'is-disabled' : ''}`}>
                {account.status === 'active' ? '正常' : '已停用'}
              </Tag>
            ),
          },
          {
            title: '创建日期',
            key: 'createdAt',
            render: (_, account) =>
              new Intl.DateTimeFormat('zh-CN').format(new Date(account.createdAt)),
          },
          {
            title: '操作',
            key: 'actions',
            render: (_, account) => (
              <div className="row-actions">
                <Button
                  size="small"
                  type="text"
                  icon={<Pencil size={14} />}
                  disabled={!canManage(account)}
                  onClick={() => edit(account)}
                >
                  编辑
                </Button>
                <Button
                  size="small"
                  type="text"
                  icon={<KeyRound size={14} />}
                  disabled={!canManage(account)}
                  onClick={() => {
                    setResetTarget(account);
                    setResetPasswordValue('');
                    setFormError(null);
                  }}
                >
                  重置密码
                </Button>
                <Button
                  size="small"
                  danger={account.status === 'active'}
                  disabled={!canManage(account) || account.id === user?.id}
                  onClick={() => {
                    setStatusTarget(account);
                    setFormError(null);
                  }}
                >
                  {account.status === 'active' ? '停用账户' : '启用账户'}
                </Button>
              </div>
            ),
          },
        ]}
      />

      <AppModal
        title={editing === 'new' ? '创建教师账户' : '编辑账户'}
        open={editing !== null}
        onClose={() => {
          setEditing(null);
          setValues(emptyAccount);
        }}
        busy={pending}
        description={
          editing === 'new'
            ? '填写账户信息，并通过角色分配可使用的功能。'
            : `登录名：${editing?.username ?? ''}。登录名创建后不可修改。`
        }
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          {editing === 'new' && (
            <div className="form-field">
              <label htmlFor="account-username">登录名</label>
              <Input
                id="account-username"
                name="username"
                required
                disabled={pending}
                value={values.username}
                onChange={(event) =>
                  setValues((current) => ({ ...current, username: event.target.value }))
                }
                autoComplete="off"
                placeholder="如 zhang.laoshi"
                minLength={3}
                maxLength={40}
                aria-describedby="account-username-description"
              />
              <p className="field-description" id="account-username-description">
                3–40 位，仅支持字母、数字、点、下划线和短横线；英文字母将统一为小写。
              </p>
            </div>
          )}
          <div className="form-field">
            <label htmlFor="account-display-name">姓名</label>
            <Input
              id="account-display-name"
              name="displayName"
              required
              disabled={pending}
              value={values.displayName}
              onChange={(event) =>
                setValues((current) => ({ ...current, displayName: event.target.value }))
              }
              placeholder="请输入教师姓名"
              maxLength={60}
            />
          </div>
          {editing === 'new' && (
            <div className="form-field">
              <label htmlFor="account-password">初始密码</label>
              <Input.Password
                id="account-password"
                name="password"
                required
                disabled={pending}
                value={values.password}
                onChange={(event) =>
                  setValues((current) => ({ ...current, password: event.target.value }))
                }
                autoComplete="new-password"
                placeholder="至少 12 位，建议使用长口令"
                minLength={12}
                maxLength={128}
                aria-describedby="account-password-description"
              />
              <p className="field-description" id="account-password-description">
                请通过安全方式告知账户本人，建议首次登录后自行修改。
              </p>
            </div>
          )}
          <fieldset className="role-checkboxes">
            <legend>分配角色</legend>
            <div className="chip-list">
              {assignable.map((role) => (
                <Checkbox
                  key={role.id}
                  disabled={pending}
                  checked={values.roleIds.includes(role.id)}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      roleIds: event.target.checked
                        ? [...current.roleIds, role.id]
                        : current.roleIds.filter((id) => id !== role.id),
                    }))
                  }
                >
                  {role.name}
                </Checkbox>
              ))}
            </div>
            {!assignable.length && <p className="muted">暂无可分配角色</p>}
            <p className="subtle-note">
              {user?.isAdmin
                ? '可分配多个角色，菜单权限合并生效；也可稍后分配。'
                : '仅可分配未超出你自身菜单权限的角色。'}
            </p>
          </fieldset>
          {editing !== 'new' && (
            <div className="form-field">
              <label htmlFor="account-status">账户状态</label>
              <Select
                id="account-status"
                value={values.status}
                disabled={pending}
                onChange={(value: AccountValues['status']) =>
                  setValues((current) => ({ ...current, status: value }))
                }
                options={[
                  { value: 'active', label: '正常' },
                  { value: 'disabled', label: '已停用', disabled: editing?.id === user?.id },
                ]}
              />
            </div>
          )}
          <div className="form-actions">
            <Button
              disabled={pending}
              onClick={() => {
                setEditing(null);
                setValues(emptyAccount);
              }}
            >
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? '创建账户' : '保存修改'}
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={`重置「${resetTarget?.displayName ?? ''}」的密码`}
        open={resetTarget !== null}
        onClose={() => {
          setResetTarget(null);
          setResetPasswordValue('');
        }}
        busy={pending}
        description="重置后，该账户的所有登录会话将立即失效。"
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void resetPassword(event)}>
          <div className="form-field">
            <label htmlFor="account-reset-password">新密码</label>
            <Input.Password
              id="account-reset-password"
              name="password"
              required
              disabled={pending}
              value={resetPasswordValue}
              onChange={(event) => setResetPasswordValue(event.target.value)}
              autoComplete="new-password"
              placeholder="至少 12 位"
              minLength={12}
              maxLength={128}
            />
          </div>
          <div className="form-actions">
            <Button
              disabled={pending}
              onClick={() => {
                setResetTarget(null);
                setResetPasswordValue('');
              }}
            >
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              确认重置密码
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={`${statusTarget?.status === 'active' ? '停用' : '启用'}「${statusTarget?.displayName ?? ''}」的账户？`}
        open={statusTarget !== null}
        onClose={() => setStatusTarget(null)}
        busy={pending}
        description={
          statusTarget?.status === 'active'
            ? '停用后，该账户将立即退出，并且无法再次登录；账户数据会保留。'
            : '启用后，该账户可以使用原有密码登录。'
        }
      >
        {formError && <ErrorNotice message={formError} />}
        <div className="form-actions">
          <Button disabled={pending} onClick={() => setStatusTarget(null)}>
            取消
          </Button>
          <Button
            type="primary"
            danger={statusTarget?.status === 'active'}
            loading={pending}
            onClick={() => void changeStatus()}
          >
            确认{statusTarget?.status === 'active' ? '停用' : '启用'}
          </Button>
        </div>
      </AppModal>
    </>
  );
}
