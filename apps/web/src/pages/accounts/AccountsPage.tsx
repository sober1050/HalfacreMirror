import { localizedMessage } from '../../components/LocalizedText';
import { useFormatters } from '../../hooks/useFormatters';
import { rolesPath } from '../../api/roles';
import { accountsApi, accountsPath } from '../../api/accounts';
import { roleName } from '../../common/roles';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError, validationError } from '../../common/errors';
import { useRef, useEffect, useState, type FormEvent } from 'react';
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
import { normalizeError } from '../../api/client';
import { AppModal, ErrorNotice } from '../../components/index';
import { useSession } from '../../stores/session';
import { DataTable, ListToolbar, TablePagination } from '../../components/DataTable/index';
import { useRemoteList } from '../../hooks/useRemoteList';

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
  useTranslation();
  const { date } = useFormatters();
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
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [values, setValues] = useState<AccountValues>(emptyAccount);
  const [resetTarget, setResetTarget] = useState<Account | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [statusTarget, setStatusTarget] = useState<Account | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<AppError | null>(null);
  const accountList = useRemoteList<Account>(accountsPath());
  const roleList = useRemoteList<Role>(rolesPath());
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
    void accountList.search(accountsPath(query));
  }
  function resetSearch() {
    setSearch('');
    setStatus('all');
    setPage(1);
    void accountList.search(accountsPath());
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
    if (!editing || submitting.current) return;
    const parsed =
      editing === 'new'
        ? createAccountSchema.safeParse(values)
        : updateAccountSchema.safeParse(values);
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
      await accountsApi.update(statusTarget.id, {
        displayName: statusTarget.displayName,
        roleIds: statusTarget.roleIds,
        status: disabling ? 'disabled' : 'active',
      } satisfies UpdateAccountInput);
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
  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetTarget || submitting.current) return;
    const parsed = resetPasswordSchema.safeParse({ password: resetPasswordValue });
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
      <DataTable<Account>
        label={t('accounts:teacherAccounts')}
        loading={loading}
        error={error}
        onRetry={() => void load()}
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
                <Button type="primary" icon={<Plus size={17} />} onClick={() => edit('new')}>
                  {t('accounts:createAccount')}
                </Button>
              ),
            }}
            summary={<span>{t('accounts:accounts', { v0: accounts.length })}</span>}
            onSearch={searchAccounts}
            searchLabel={t('accounts:searchAccounts')}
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
            {t('accounts:administratorsCreateAccountsDisablingAnAccountImmediatelyEndsIts')}
          </>
        }
        dataSource={visibleAccounts}
        emptyDescription={
          loading
            ? t('accounts:loadingAccounts')
            : accountList.submittedPath !== accountsPath()
              ? t('accounts:noMatchingAccounts')
              : t('accounts:noTeacherAccountsYetSelectCreateAccountToBegin')
        }
        columns={[
          {
            title: t('accounts:teacher'),
            key: 'teacher',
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
            render: (_, account) => (
              <Tag className={`status-tag ${account.status === 'disabled' ? 'is-disabled' : ''}`}>
                {account.status === 'active' ? t('accounts:active') : t('accounts:disabled')}
              </Tag>
            ),
          },
          {
            title: t('accounts:createdOn'),
            key: 'createdAt',
            render: (_, account) => date(account.createdAt),
          },
          {
            title: t('accounts:actions'),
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
                  {t('accounts:edit')}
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
                  {t('accounts:resetPassword')}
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
                  {account.status === 'active'
                    ? t('accounts:disableAccount')
                    : t('accounts:enableAccount')}
                </Button>
              </div>
            ),
          },
        ]}
      />

      <AppModal
        title={editing === 'new' ? t('accounts:createTeacherAccount') : t('accounts:editAccount')}
        open={editing !== null}
        onClose={() => {
          setEditing(null);
          setValues(emptyAccount);
        }}
        busy={pending}
        description={
          editing === 'new'
            ? t('accounts:enterAccountDetailsAndAssignRolesToProvideAccess')
            : t('accounts:usernameUsernamesCannotBeChangedAfterCreation', {
                v0: editing?.username ?? '',
              })
        }
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          {editing === 'new' && (
            <div className="form-field">
              <label htmlFor="account-username">{t('accounts:username')}</label>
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
                placeholder={t('accounts:forExampleZhangLaoshi')}
                minLength={3}
                maxLength={40}
                aria-describedby="account-username-description"
              />
              <p className="field-description" id="account-username-description">
                {t('accounts:340CharactersLettersNumbersDotsUnderscoresAndHyphens')}
              </p>
            </div>
          )}
          <div className="form-field">
            <label htmlFor="account-display-name">{t('accounts:name')}</label>
            <Input
              id="account-display-name"
              name="displayName"
              required
              disabled={pending}
              value={values.displayName}
              onChange={(event) =>
                setValues((current) => ({ ...current, displayName: event.target.value }))
              }
              placeholder={t('accounts:enterTheTeacherName')}
              maxLength={60}
            />
          </div>
          {editing === 'new' && (
            <div className="form-field">
              <label htmlFor="account-password">{t('accounts:initialPassword')}</label>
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
                placeholder={t('accounts:atLeast12CharactersALongPassphraseIsRecommended')}
                minLength={12}
                maxLength={128}
                aria-describedby="account-password-description"
              />
              <p className="field-description" id="account-password-description">
                {t('accounts:shareItSecurelyWithTheAccountHolderAndAsk')}
              </p>
            </div>
          )}
          <fieldset className="role-checkboxes">
            <legend>{t('accounts:assignRoles')}</legend>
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
                  {roleName(role)}
                </Checkbox>
              ))}
            </div>
            {!assignable.length && <p className="muted">{t('accounts:noAssignableRoles')}</p>}
            <p className="subtle-note">
              {user?.isAdmin
                ? t('accounts:multipleRolesCombineTheirMenuAccessRolesCanAlso')
                : t('accounts:youCanOnlyAssignRolesWithinYourOwnMenu')}
            </p>
          </fieldset>
          {editing !== 'new' && (
            <div className="form-field">
              <label htmlFor="account-status">{t('accounts:accountStatus')}</label>
              <Select
                id="account-status"
                value={values.status}
                disabled={pending}
                onChange={(value: AccountValues['status']) =>
                  setValues((current) => ({ ...current, status: value }))
                }
                options={[
                  { value: 'active', label: t('accounts:active') },
                  {
                    value: 'disabled',
                    label: t('accounts:disabled'),
                    disabled: editing?.id === user?.id,
                  },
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
              {t('accounts:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? t('accounts:createAccount') : t('accounts:saveChanges')}
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={t('accounts:resetPasswordFor', { v0: resetTarget?.displayName ?? '' })}
        open={resetTarget !== null}
        onClose={() => {
          setResetTarget(null);
          setResetPasswordValue('');
        }}
        busy={pending}
        description={t('accounts:resettingEndsAllSessionsForThisAccountImmediately')}
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void resetPassword(event)}>
          <div className="form-field">
            <label htmlFor="account-reset-password">{t('accounts:newPassword')}</label>
            <Input.Password
              id="account-reset-password"
              name="password"
              required
              disabled={pending}
              value={resetPasswordValue}
              onChange={(event) => setResetPasswordValue(event.target.value)}
              autoComplete="new-password"
              placeholder={t('accounts:atLeast12Characters')}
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
              {t('accounts:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {t('accounts:confirmPasswordReset')}
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={t('accounts:theAccountFor', {
          v0: statusTarget?.status === 'active' ? t('accounts:disable') : t('accounts:enable'),
          v1: statusTarget?.displayName ?? '',
        })}
        open={statusTarget !== null}
        onClose={() => setStatusTarget(null)}
        busy={pending}
        description={
          statusTarget?.status === 'active'
            ? t('accounts:theAccountWillBeSignedOutAndCannotSign')
            : t('accounts:theAccountCanSignInUsingItsExistingPassword')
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
