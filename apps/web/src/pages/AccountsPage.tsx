import { useState, type FormEvent } from 'react';
import {
  Avatar,
  Button,
  Checkbox,
  Chip,
  Description,
  Input,
  Label,
  ListBox,
  Select,
  Table,
  TextField,
  toast,
} from '@heroui/react';
import { ChevronLeft, ChevronRight, KeyRound, Pencil, Plus, Users } from 'lucide-react';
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
import { AppModal, EmptyState, ErrorNotice } from '../components';
import { useSession } from '../session';
import { DataTable, ListToolbar } from '../framework/DataTable';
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
      toast.success(editing === 'new' ? '教师账户已创建' : '账户信息已保存');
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
      toast.success(disabling ? '账户已停用' : '账户已启用');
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
      toast.success('密码已重置，请将新密码安全地告知账户本人。');
      if (isSelf) await refresh();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <DataTable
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
                onChange={(value) => setStatus(String(value ?? 'all'))}
                className="status-filter"
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item id="all" textValue="全部状态">
                      全部状态
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                    <ListBox.Item id="active" textValue="正常">
                      正常
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                    <ListBox.Item id="disabled" textValue="已停用">
                      已停用
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>
            }
            actions={{
              create: (
                <Button onPress={() => edit('new')}>
                  <Plus size={17} />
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
            <>
              <span>
                共 {accounts.length} 条 · 第 {currentPage} / {totalPages} 页
              </span>
              <div className="row-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={currentPage === 1}
                  onPress={() => setPage(currentPage - 1)}
                >
                  <ChevronLeft size={16} />
                  上一页
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={currentPage === totalPages}
                  onPress={() => setPage(currentPage + 1)}
                >
                  下一页
                  <ChevronRight size={16} />
                </Button>
              </div>
            </>
          )
        }
        footnote={
          <>
            <Users size={16} />
            账户由管理员统一创建；停用账户会立即撤销其登录会话。
          </>
        }
      >
        <Table.Header>
          <Table.Column isRowHeader>教师</Table.Column>
          <Table.Column>角色</Table.Column>
          <Table.Column>状态</Table.Column>
          <Table.Column>创建日期</Table.Column>
          <Table.Column>操作</Table.Column>
        </Table.Header>
        <Table.Body
          items={visibleAccounts}
          renderEmptyState={() => (
            <EmptyState
              description={
                loading
                  ? '正在读取账户'
                  : accountList.submittedPath !== '/accounts'
                    ? '没有找到符合条件的账户'
                    : '还没有教师账户，点击「创建账户」开始'
              }
            />
          )}
        >
          {(account) => (
            <Table.Row id={account.id}>
              <Table.Cell>
                <div className="table-person">
                  <Avatar size="sm" color="success">
                    <Avatar.Fallback>{account.displayName.slice(0, 1)}</Avatar.Fallback>
                  </Avatar>
                  <div>
                    <strong>
                      {account.displayName}
                      {account.id === user?.id && <span className="self-label">我</span>}
                    </strong>
                    <span>@{account.username}</span>
                  </div>
                </div>
              </Table.Cell>
              <Table.Cell>
                {account.roleNames.length ? (
                  <div className="chip-list">
                    {account.roleNames.map((name, index) => (
                      <Chip key={account.roleIds[index]} size="sm" variant="soft">
                        {name}
                      </Chip>
                    ))}
                  </div>
                ) : (
                  <span className="muted">暂未分配</span>
                )}
              </Table.Cell>
              <Table.Cell>
                <span
                  className={`status-label ${account.status === 'disabled' ? 'is-disabled' : ''}`}
                >
                  <i />
                  {account.status === 'active' ? '正常' : '已停用'}
                </span>
              </Table.Cell>
              <Table.Cell>
                {new Intl.DateTimeFormat('zh-CN').format(new Date(account.createdAt))}
              </Table.Cell>
              <Table.Cell>
                <div className="row-actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={!canManage(account)}
                    onPress={() => edit(account)}
                  >
                    <Pencil size={14} />
                    编辑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={!canManage(account)}
                    onPress={() => {
                      setResetTarget(account);
                      setResetPasswordValue('');
                      setFormError(null);
                    }}
                  >
                    <KeyRound size={14} />
                    重置密码
                  </Button>
                  <Button
                    size="sm"
                    variant={account.status === 'active' ? 'danger-soft' : 'secondary'}
                    isDisabled={!canManage(account) || account.id === user?.id}
                    onPress={() => {
                      setStatusTarget(account);
                      setFormError(null);
                    }}
                  >
                    {account.status === 'active' ? '停用账户' : '启用账户'}
                  </Button>
                </div>
              </Table.Cell>
            </Table.Row>
          )}
        </Table.Body>
      </DataTable>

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
            <TextField
              name="username"
              isRequired
              isDisabled={pending}
              value={values.username}
              onChange={(username) => setValues((current) => ({ ...current, username }))}
            >
              <Label>登录名</Label>
              <Input
                autoComplete="off"
                placeholder="如 zhang.laoshi"
                minLength={3}
                maxLength={40}
              />
              <Description>
                3–40 位，仅支持字母、数字、点、下划线和短横线；英文字母将统一为小写。
              </Description>
            </TextField>
          )}
          <TextField
            name="displayName"
            isRequired
            isDisabled={pending}
            value={values.displayName}
            onChange={(displayName) => setValues((current) => ({ ...current, displayName }))}
          >
            <Label>姓名</Label>
            <Input placeholder="请输入教师姓名" maxLength={60} />
          </TextField>
          {editing === 'new' && (
            <TextField
              name="password"
              isRequired
              isDisabled={pending}
              value={values.password}
              onChange={(password) => setValues((current) => ({ ...current, password }))}
            >
              <Label>初始密码</Label>
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="至少 12 位，建议使用长口令"
                minLength={12}
                maxLength={128}
              />
              <Description>请通过安全方式告知账户本人，建议首次登录后自行修改。</Description>
            </TextField>
          )}
          <fieldset className="role-checkboxes">
            <legend>分配角色</legend>
            <div className="chip-list">
              {assignable.map((role) => (
                <Checkbox
                  key={role.id}
                  isDisabled={pending}
                  isSelected={values.roleIds.includes(role.id)}
                  onChange={(selected) =>
                    setValues((current) => ({
                      ...current,
                      roleIds: selected
                        ? [...current.roleIds, role.id]
                        : current.roleIds.filter((id) => id !== role.id),
                    }))
                  }
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    {role.name}
                  </Checkbox.Content>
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
            <Select
              name="status"
              value={values.status}
              isDisabled={pending}
              disabledKeys={editing?.id === user?.id ? ['disabled'] : []}
              onChange={(value) => {
                if (value === 'active' || value === 'disabled')
                  setValues((current) => ({ ...current, status: value }));
              }}
            >
              <Label>账户状态</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item id="active" textValue="正常">
                    正常
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                  <ListBox.Item id="disabled" textValue="已停用">
                    已停用
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                </ListBox>
              </Select.Popover>
            </Select>
          )}
          <div className="form-actions">
            <Button
              variant="secondary"
              isDisabled={pending}
              onPress={() => {
                setEditing(null);
                setValues(emptyAccount);
              }}
            >
              取消
            </Button>
            <Button type="submit" isPending={pending}>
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
          <TextField
            name="password"
            isRequired
            isDisabled={pending}
            value={resetPasswordValue}
            onChange={setResetPasswordValue}
          >
            <Label>新密码</Label>
            <Input
              type="password"
              autoComplete="new-password"
              placeholder="至少 12 位"
              minLength={12}
              maxLength={128}
            />
          </TextField>
          <div className="form-actions">
            <Button
              variant="secondary"
              isDisabled={pending}
              onPress={() => {
                setResetTarget(null);
                setResetPasswordValue('');
              }}
            >
              取消
            </Button>
            <Button type="submit" isPending={pending}>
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
          <Button variant="secondary" isDisabled={pending} onPress={() => setStatusTarget(null)}>
            取消
          </Button>
          <Button
            variant={statusTarget?.status === 'active' ? 'danger' : 'primary'}
            isPending={pending}
            onPress={() => void changeStatus()}
          >
            确认{statusTarget?.status === 'active' ? '停用' : '启用'}
          </Button>
        </div>
      </AppModal>
    </>
  );
}
