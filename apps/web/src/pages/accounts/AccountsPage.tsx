import { SessionDevices } from '../../components/SessionDevices/SessionDevices';
import { useAccess } from '../../hooks/useAccess';
import { Access } from '../../components/Access';
import { localizedMessage } from '../../components/LocalizedText';
import { useFormatters } from '../../hooks/useFormatters';
import { rolesPath } from '../../api/roles';
import { accountsApi, accountsPagePath } from '../../api/accounts';
import { roleName } from '../../common/roles';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError, validationError } from '../../common/errors';
import { useRef, useEffect, useState } from 'react';
import { App, Avatar, Button, Checkbox, Form, Input, Select, Tag } from 'antd';
import { KeyRound, Pencil, Plus } from 'lucide-react';
import {
  createAccountSchema,
  accountsPageSchema,
  resetPasswordSchema,
  updateAccountSchema,
  updateAccountRolesSchema,
  type Account,
  type CreateAccountInput,
  type Role,
  type UpdateAccountInput,
} from '@halfacre/contracts';
import { normalizeError } from '../../api/client';
import { AppModal, ErrorNotice } from '../../components/index';
import { contractRule } from '../../components/form-validation';
import { useSession } from '../../stores/session';
import { DataTable, ListToolbar } from '../../components/DataTable/index';
import { useRemoteList } from '../../hooks/useRemoteList';
import { usePagedList } from '../../hooks/usePagedList';

type AccountValues = CreateAccountInput;
const emptyAccount: AccountValues = {
  username: '',
  displayName: '',
  password: '',
  roleIds: [],
};

export function AccountsPage() {
  useTranslation();
  const { can } = useAccess();
  const { dateTime } = useFormatters();
  const { message } = App.useApp();
  const active = useRef(false);
  const submitting = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const { user, refresh } = useSession();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [values, setValues] = useState<AccountValues>(emptyAccount);
  const [resetTarget, setResetTarget] = useState<Account | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [statusTarget, setStatusTarget] = useState<Account | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<AppError | null>(null);
  const accountList = usePagedList<Account>(accountsPagePath(), accountsPageSchema);
  const accounts = accountList.items;
  const loading = accountList.loading;
  const error = accountList.error;
  const load = accountList.reload;
  const [sessionsTarget, setSessionsTarget] = useState<Account | null>(null);
  const [rolesTarget, setRolesTarget] = useState<Account | null>(null);
  const canManage = (account: Account) => account.manageable;

  async function assignRoles(values: { roleIds: string[] }) {
    if (!rolesTarget || submitting.current) return;
    const parsed = updateAccountRolesSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(validationError(parsed.error));
      return;
    }
    submitting.current = true;
    setPending(true);
    setFormError(null);
    try {
      await accountsApi.roles(rolesTarget.id, parsed.data);
      if (!active.current) return;
      const self = rolesTarget.id === user?.id;
      setRolesTarget(null);
      await load();
      if (self && active.current) await refresh();
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }

  function searchAccounts() {
    const filters: Record<string, string> = {};
    if (search.trim()) filters.search = search.trim();
    if (status !== 'all') filters.status = status;
    void accountList.search(filters);
  }
  function resetSearch() {
    setSearch('');
    setStatus('all');
    void accountList.search({});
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
          },
    );
  }
  async function save(submittedValues: AccountValues) {
    if (!editing || submitting.current) return;
    const parsed =
      editing === 'new'
        ? createAccountSchema.safeParse(submittedValues)
        : updateAccountSchema.safeParse({ displayName: submittedValues.displayName });
    if (!parsed.success) {
      setFormError(validationError(parsed.error));
      return;
    }
    submitting.current = true;
    setPending(true);
    setFormError(null);
    try {
      if (editing === 'new') await accountsApi.create(parsed.data as CreateAccountInput);
      else await accountsApi.update(editing.id, parsed.data as UpdateAccountInput);
      if (!active.current) return;
      const isSelf = editing !== 'new' && editing.id === user?.id;
      setEditing(null);
      setValues(emptyAccount);
      void message.success(
        editing === 'new'
          ? localizedMessage('accounts:teacherAccountCreated')
          : localizedMessage('accounts:accountDetailsSaved'),
      );
      await load();
      if (isSelf && active.current) await refresh();
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }
  async function changeStatus() {
    if (!statusTarget || submitting.current) return;
    const disabling = statusTarget.status === 'active';
    submitting.current = true;
    setPending(true);
    setFormError(null);
    try {
      await accountsApi.status(statusTarget.id, {
        status: disabling ? 'disabled' : 'active',
      });
      if (!active.current) return;
      setStatusTarget(null);
      void message.success(
        disabling
          ? localizedMessage('accounts:accountDisabled')
          : localizedMessage('accounts:accountEnabled'),
      );
      await load();
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }
  async function resetPassword(submittedValues: { password: string }) {
    if (!resetTarget || submitting.current) return;
    const parsed = resetPasswordSchema.safeParse(submittedValues);
    if (!parsed.success) {
      setFormError(validationError(parsed.error));
      return;
    }
    submitting.current = true;
    setPending(true);
    setFormError(null);
    try {
      await accountsApi.resetPassword(resetTarget.id, parsed.data);
      if (!active.current) return;
      const isSelf = resetTarget.id === user?.id;
      setResetTarget(null);
      setResetPasswordValue('');
      void message.success(
        localizedMessage('accounts:passwordResetShareTheNewPasswordSecurelyWithThe'),
      );
      if (isSelf && active.current) await refresh();
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <>
      <div className="surface management-surface">
        <DataTable<Account>
          cacheKey={`accounts:${user?.id}`}
          label={t('accounts:teacherAccounts')}
          loading={loading}
          error={error}
          onRetry={() => void load()}
          onChange={accountList.onChange}
          toolbar={
            <ListToolbar
              search={{
                label: t('accounts:searchNameOrUsername'),
                placeholder: t('accounts:searchNameOrUsername'),
                value: search,
                onChange: setSearch,
              }}
              filters={
                <Select
                  aria-label={t('accounts:accountStatus')}
                  value={status}
                  onChange={setStatus}
                  className="status-filter"
                  options={[
                    { value: 'all', label: t('accounts:allStatuses') },
                    { value: 'active', label: t('accounts:active') },
                    { value: 'disabled', label: t('accounts:disabled') },
                  ]}
                />
              }
              actions={{
                create: (
                  <Access action="accounts.create">
                    <Button type="primary" icon={<Plus size={17} />} onClick={() => edit('new')}>
                      {t('accounts:createAccount')}
                    </Button>
                  </Access>
                ),
              }}
              onSearch={searchAccounts}
              searchLabel={t('accounts:searchAccounts')}
              onReset={resetSearch}
              loading={loading}
            />
          }
          pagination={{
            ...accountList.pagination,
            summary: (total) => t('accounts:accounts', { v0: total }),
          }}
          dataSource={accounts}
          emptyDescription={
            accountList.filters.search || accountList.filters.status
              ? t('accounts:noMatchingAccounts')
              : t('accounts:noTeacherAccountsYetSelectCreateAccountToBegin')
          }
          columns={[
            {
              title: t('accounts:teacher'),
              key: 'teacher',
              sorter: true,
              rowScope: 'row',
              render: (_, account) => (
                <div className="table-person">
                  <Avatar size="small">{account.displayName.slice(0, 1)}</Avatar>
                  <div>
                    <strong>
                      {account.displayName}
                      {account.id === user?.id && (
                        <span className="self-label">{t('accounts:me')}</span>
                      )}
                    </strong>
                    <span>@{account.username}</span>
                  </div>
                </div>
              ),
            },
            {
              title: t('accounts:roles'),
              key: 'roles',
              sorter: true,
              render: (_, account) =>
                account.roles.length ? (
                  <div className="chip-list">
                    {account.roles.map((role) => (
                      <Tag key={role.id}>{roleName(role)}</Tag>
                    ))}
                  </div>
                ) : (
                  <span className="muted">{t('accounts:notAssigned')}</span>
                ),
            },
            {
              title: t('accounts:status'),
              key: 'status',
              sorter: true,
              render: (_, account) => (
                <Tag className={`status-tag ${account.status === 'disabled' ? 'is-disabled' : ''}`}>
                  {account.status === 'active' ? t('accounts:active') : t('accounts:disabled')}
                </Tag>
              ),
            },
            {
              title: t('accounts:createdOn'),
              key: 'createdAt',
              sorter: true,
              render: (_, account) => (
                <time dateTime={account.createdAt}>{dateTime(account.createdAt)}</time>
              ),
            },
            {
              title: t('accounts:actions'),
              key: 'actions',
              render: (_, account) => (
                <div className="row-actions">
                  <Access action="accounts.sessions">
                    <Button
                      type="text"
                      size="small"
                      disabled={!canManage(account)}
                      onClick={() => setSessionsTarget(account)}
                    >
                      {t('sessions:title')}
                    </Button>
                  </Access>
                  <Access action="accounts.update">
                    <Button
                      size="small"
                      type="text"
                      icon={<Pencil size={14} />}
                      disabled={!canManage(account)}
                      onClick={() => edit(account)}
                    >
                      {t('accounts:edit')}
                    </Button>
                  </Access>
                  <Access action="accounts.roles">
                    <Button
                      type="text"
                      size="small"
                      disabled={!canManage(account)}
                      onClick={() => {
                        setRolesTarget(account);
                        setFormError(null);
                      }}
                    >
                      {t('accounts:assignRoles')}
                    </Button>
                  </Access>
                  <Access action="accounts.reset-password">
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
                      {t('accounts:resetPassword')}
                    </Button>
                  </Access>
                  <Access action="accounts.status">
                    <Button
                      size="small"
                      danger={account.status === 'active'}
                      disabled={!canManage(account) || account.id === user?.id}
                      onClick={() => {
                        setStatusTarget(account);
                        setFormError(null);
                      }}
                    >
                      {account.status === 'active'
                        ? t('accounts:disableAccount')
                        : t('accounts:enableAccount')}
                    </Button>
                  </Access>
                </div>
              ),
            },
          ]}
        />
      </div>

      {sessionsTarget && can('accounts.sessions') && (
        <SessionDevices
          key={sessionsTarget.id}
          account={sessionsTarget}
          onClose={() => setSessionsTarget(null)}
        />
      )}
      <AppModal
        title={editing === 'new' ? t('accounts:createTeacherAccount') : t('accounts:editAccount')}
        open={editing !== null && can(editing === 'new' ? 'accounts.create' : 'accounts.update')}
        onClose={() => {
          setEditing(null);
          setValues(emptyAccount);
        }}
        busy={pending}
      >
        {formError && <ErrorNotice message={formError} />}
        <Form<AccountValues>
          scrollToFirstError={{ focus: true }}
          key={editing === 'new' ? 'new' : (editing?.id ?? 'closed')}
          noValidate
          layout="vertical"
          className="form-grid"
          initialValues={values}
          onValuesChange={(_, nextValues: AccountValues) =>
            setValues((current) => ({ ...current, ...nextValues }))
          }
          onFinish={(nextValues) => void save(nextValues)}
        >
          <Form.Item
            name="username"
            label={t('accounts:username')}
            htmlFor="account-username"
            rules={
              editing === 'new' ? [contractRule(createAccountSchema.shape.username, true)] : []
            }
          >
            <Input
              id="account-username"
              name="username"
              readOnly={editing !== 'new'}
              disabled={pending}
              autoComplete="off"
              placeholder={t('accounts:forExampleZhangLaoshi')}
              maxLength={40}
            />
          </Form.Item>
          <Form.Item
            name="displayName"
            label={t('accounts:name')}
            htmlFor="account-display-name"
            rules={[contractRule(createAccountSchema.shape.displayName, true)]}
          >
            <Input
              id="account-display-name"
              name="displayName"
              disabled={pending}
              placeholder={t('accounts:enterTheTeacherName')}
              maxLength={60}
            />
          </Form.Item>
          {editing === 'new' && (
            <Form.Item
              name="password"
              label={t('accounts:initialPassword')}
              htmlFor="account-password"
              rules={[contractRule(createAccountSchema.shape.password, true)]}
            >
              <Input.Password
                id="account-password"
                name="password"
                disabled={pending}
                autoComplete="new-password"
                placeholder={t('accounts:atLeast12Characters')}
                maxLength={128}
              />
            </Form.Item>
          )}
          {editing === 'new' && <AccountRolesField disabled={pending} />}
          <div className="form-actions">
            <Button
              disabled={pending}
              onClick={() => {
                setEditing(null);
                setValues(emptyAccount);
              }}
            >
              {t('accounts:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? t('accounts:createAccount') : t('accounts:saveChanges')}
            </Button>
          </div>
        </Form>
      </AppModal>
      <AppModal
        open={rolesTarget !== null && can('accounts.roles')}
        title={t('accounts:assignRoles')}
        onClose={() => setRolesTarget(null)}
        busy={pending}
      >
        {formError && <ErrorNotice message={formError} />}
        {rolesTarget && (
          <Form<{ roleIds: string[] }>
            key={rolesTarget.id}
            noValidate
            layout="vertical"
            initialValues={{ roleIds: rolesTarget.roleIds }}
            onFinish={(values) => void assignRoles(values)}
          >
            <AccountRolesField disabled={pending} />
            <div className="form-actions">
              <Button disabled={pending} onClick={() => setRolesTarget(null)}>
                {t('accounts:cancel')}
              </Button>
              <Button type="primary" htmlType="submit" loading={pending}>
                {t('accounts:saveChanges')}
              </Button>
            </div>
          </Form>
        )}
      </AppModal>
      <AppModal
        title={t('accounts:resetPasswordFor', { v0: resetTarget?.displayName ?? '' })}
        open={resetTarget !== null && can('accounts.reset-password')}
        onClose={() => {
          setResetTarget(null);
          setResetPasswordValue('');
        }}
        busy={pending}
        description={t('accounts:resettingEndsAllSessionsForThisAccountImmediately')}
      >
        {formError && <ErrorNotice message={formError} />}
        <Form<{ password: string }>
          scrollToFirstError={{ focus: true }}
          key={resetTarget?.id ?? 'closed'}
          noValidate
          layout="vertical"
          className="form-grid"
          initialValues={{ password: resetPasswordValue }}
          onValuesChange={(_, nextValues: { password: string }) =>
            setResetPasswordValue(nextValues.password)
          }
          onFinish={(nextValues) => void resetPassword(nextValues)}
        >
          <Form.Item
            name="password"
            label={t('accounts:newPassword')}
            htmlFor="account-reset-password"
            rules={[contractRule(resetPasswordSchema.shape.password, true)]}
          >
            <Input.Password
              id="account-reset-password"
              name="password"
              disabled={pending}
              autoComplete="new-password"
              placeholder={t('accounts:atLeast12Characters')}
              maxLength={128}
            />
          </Form.Item>
          <div className="form-actions">
            <Button
              disabled={pending}
              onClick={() => {
                setResetTarget(null);
                setResetPasswordValue('');
              }}
            >
              {t('accounts:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {t('accounts:confirmPasswordReset')}
            </Button>
          </div>
        </Form>
      </AppModal>
      <AppModal
        title={t('accounts:theAccountFor', {
          v0: statusTarget?.status === 'active' ? t('accounts:disable') : t('accounts:enable'),
          v1: statusTarget?.displayName ?? '',
        })}
        open={statusTarget !== null && can('accounts.status')}
        onClose={() => setStatusTarget(null)}
        busy={pending}
        description={
          statusTarget?.status === 'active'
            ? t('accounts:theAccountWillBeSignedOutAndCannotSign')
            : undefined
        }
      >
        {formError && <ErrorNotice message={formError} />}
        <div className="form-actions">
          <Button disabled={pending} onClick={() => setStatusTarget(null)}>
            {t('accounts:cancel')}
          </Button>
          <Button
            type="primary"
            danger={statusTarget?.status === 'active'}
            loading={pending}
            onClick={() => void changeStatus()}
          >
            {t('accounts:confirm', {
              v0: statusTarget?.status === 'active' ? t('accounts:disable') : t('accounts:enable'),
            })}
          </Button>
        </div>
      </AppModal>
    </>
  );
}

function AccountRolesField({ disabled }: { disabled: boolean }) {
  const list = useRemoteList<Role>(rolesPath());
  const assignable = list.items.filter((role) => role.assignable);
  return (
    <>
      {list.error && <ErrorNotice message={list.error} retry={() => void list.reload()} />}
      <Form.Item
        name="roleIds"
        label={t('accounts:assignRoles')}
        rules={[contractRule(createAccountSchema.shape.roleIds)]}
      >
        <Checkbox.Group
          className="chip-list"
          aria-label={t('accounts:assignRoles')}
          disabled={disabled || list.loading}
          options={assignable.map((role) => ({ value: role.id, label: roleName(role) }))}
        />
      </Form.Item>
    </>
  );
}
