import { localizedMessage } from '../../components/LocalizedText';
import { rolesApi, rolesPath } from '../../api/roles';
import { roleName, roleDescription } from '../../common/roles';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError, validationError } from '../../common/errors';
import { useRef, useEffect, useState, type FormEvent } from 'react';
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
import { normalizeError } from '../../api/client';
import { AppModal, ErrorNotice } from '../../components/index';
import { useSession } from '../../stores/session';
import { DataTable, ListToolbar, TablePagination } from '../../components/DataTable/index';
import { useRemoteList } from '../../hooks/useRemoteList';

const emptyRole: CreateRoleInput = { code: '', name: '', description: '' };
const pageSize = 10;

export function RolesPage() {
  useTranslation();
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
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  const [values, setValues] = useState<CreateRoleInput>(emptyRole);
  const [deleteTarget, setDeleteTarget] = useState<Role | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<AppError | null>(null);
  const roleList = useRemoteList<Role>(rolesPath());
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
    void roleList.search(rolesPath(query));
  }
  function resetSearch() {
    setSearch('');
    setPage(1);
    void roleList.search(rolesPath());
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
    if (!editing || submitting.current) return;
    const parsed =
      editing === 'new' ? createRoleSchema.safeParse(values) : updateRoleSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(validationError(parsed.error));
      return;
    }
    submitting.current = true;
    setPending(true);
    setFormError(null);
    try {
      if (editing === 'new') await rolesApi.create(parsed.data as CreateRoleInput);
      else await rolesApi.update(editing.id, parsed.data);
      if (!active.current) return;
      void message.success(
        editing === 'new'
          ? localizedMessage('roles:roleCreatedConfigureItsFeaturesInMenuAccess')
          : localizedMessage('roles:roleDetailsUpdated'),
      );
      setEditing(null);
      await load();
      if (active.current) await refresh();
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }
  async function remove() {
    if (!deleteTarget || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setFormError(null);
    try {
      await rolesApi.remove(deleteTarget.id);
      if (!active.current) return;
      setDeleteTarget(null);
      void message.success(localizedMessage('roles:roleDeleted'));
      await load();
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }
  return (
    <>
      <DataTable<Role>
        label={t('roles:roleList')}
        loading={loading}
        error={error}
        onRetry={() => void load()}
        toolbar={
          <ListToolbar
            search={{
              label: t('roles:searchRoles'),
              placeholder: t('roles:searchRoleNameCodeOrDescription'),
              value: search,
              onChange: setSearch,
            }}
            actions={{
              create: (
                <Button type="primary" icon={<Plus size={17} />} onClick={() => edit('new')}>
                  {t('roles:createRole')}
                </Button>
              ),
            }}
            summary={<span>{t('roles:roles', { v0: roles.length })}</span>}
            onSearch={searchRoles}
            searchLabel={t('roles:findRoles')}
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
            {t('roles:builtInNamesAndCodesAreFixedTeacherMenu')}
          </>
        }
        dataSource={visibleRoles}
        emptyDescription={
          loading
            ? t('roles:loadingRoles')
            : roleList.submittedPath !== rolesPath()
              ? t('roles:noMatchingRoles')
              : t('roles:noRolesYetSelectCreateRoleToBegin')
        }
        columns={[
          {
            title: t('roles:roles2'),
            key: 'role',
            rowScope: 'row',
            render: (_, role) => (
              <div className="role-name-cell">
                <strong>
                  {roleName(role)}
                  {role.builtIn && <Tag className="builtin-tag">{t('roles:builtIn')}</Tag>}
                </strong>
                <span>{role.code}</span>
              </div>
            ),
          },
          {
            title: t('roles:roleDescription'),
            key: 'description',
            render: (_, role) =>
              roleDescription(role) || <span className="muted">{t('roles:noDescription')}</span>,
          },
          {
            title: t('roles:availableMenus'),
            key: 'menus',
            render: (_, role) => (
              <div className="chip-list">
                {MENU_DEFINITIONS.filter(
                  (menu) => menu.id === 'workspace' || role.menuIds.includes(menu.id),
                ).map((menu) => (
                  <Tag key={menu.id}>{t(menu.label)}</Tag>
                ))}
              </div>
            ),
          },
          {
            title: t('roles:linkedAccounts'),
            key: 'accounts',
            render: (_, role) => (
              <span className="numeric-text">{t('roles:students', { v0: role.accountCount })}</span>
            ),
          },
          {
            title: t('roles:actions'),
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
                    {t('roles:edit')}
                  </Button>
                  <Button
                    danger
                    size="small"
                    icon={<Trash2 size={15} />}
                    aria-label={t('roles:delete', { v0: role.name })}
                    disabled={role.builtIn || role.accountCount > 0 || !withinScope(role)}
                    onClick={() => {
                      setDeleteTarget(role);
                      setFormError(null);
                    }}
                  />
                </div>
                {user?.menuIds.includes('authorization') && (
                  <Link className="authorization-link" to={`/authorization?role=${role.id}`}>
                    {t('roles:menuAccess')}
                  </Link>
                )}
              </div>
            ),
          },
        ]}
      />
      <AppModal
        title={editing === 'new' ? t('roles:createRole') : t('roles:editRole')}
        open={editing !== null}
        onClose={() => setEditing(null)}
        busy={pending}
        description={t('roles:createAClearRoleForTeachersWithSimilarResponsibilities')}
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          <div className="form-field">
            <label htmlFor="role-name">{t('roles:roleName')}</label>
            <Input
              id="role-name"
              name="name"
              required
              disabled={pending}
              value={values.name}
              onChange={(event) =>
                setValues((current) => ({ ...current, name: event.target.value }))
              }
              placeholder={t('roles:forExampleSubjectLead')}
              maxLength={40}
            />
          </div>
          <div className="form-field">
            <label htmlFor="role-code">{t('roles:roleCode')}</label>
            <Input
              id="role-code"
              name="code"
              required
              disabled={editing !== 'new' || pending}
              value={values.code}
              onChange={(event) =>
                setValues((current) => ({ ...current, code: event.target.value }))
              }
              placeholder={t('roles:forExampleTeachingLead')}
              minLength={2}
              maxLength={40}
              aria-describedby="role-code-description"
            />
            <p className="field-description" id="role-code-description">
              {t('roles:240CharactersStartingWithALowercaseLetterUse')}
            </p>
          </div>
          <div className="form-field">
            <label htmlFor="role-description">{t('roles:roleDescription')}</label>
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
              placeholder={t('roles:brieflyDescribeTheResponsibilitiesOfThisRole')}
              aria-describedby="role-description-count"
            />
            <p className="field-description" id="role-description-count">
              {values.description.length} / 200
            </p>
          </div>
          <div className="form-actions">
            <Button disabled={pending} onClick={() => setEditing(null)}>
              {t('roles:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? t('roles:createRole') : t('roles:saveChanges')}
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={t('roles:deleteRole', { v0: deleteTarget?.name ?? '' })}
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        busy={pending}
        description={t('roles:theRoleAndItsMenuAccessWillBeRemoved')}
      >
        {formError && <ErrorNotice message={formError} />}
        <div className="form-actions">
          <Button disabled={pending} onClick={() => setDeleteTarget(null)}>
            {t('roles:cancel')}
          </Button>
          <Button type="primary" danger loading={pending} onClick={() => void remove()}>
            {t('roles:confirmDeletion')}
          </Button>
        </div>
      </AppModal>
    </>
  );
}
