import { localizedMessage } from '../../components/LocalizedText';
import { rolesApi, rolesPath } from '../../api/roles';
import { roleName } from '../../common/roles';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError, validationError } from '../../common/errors';
import { useRef, useEffect, useState } from 'react';
import { App, Button, Form, Input, Tag } from 'antd';
import { Pencil, Plus, Trash2 } from 'lucide-react';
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
import { contractRule } from '../../components/form-validation';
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
  async function save(submittedValues: CreateRoleInput) {
    if (!editing || submitting.current) return;
    const parsed =
      editing === 'new'
        ? createRoleSchema.safeParse(submittedValues)
        : updateRoleSchema.safeParse(submittedValues);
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
              (!role.builtIn && role.description) || <span className="muted">—</span>,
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
      >
        {formError && <ErrorNotice message={formError} />}
        <Form<CreateRoleInput>
          scrollToFirstError={{ focus: true }}
          key={editing === 'new' ? 'new' : (editing?.id ?? 'closed')}
          noValidate
          layout="vertical"
          className="form-grid"
          initialValues={values}
          onValuesChange={(_, nextValues: CreateRoleInput) => setValues(nextValues)}
          onFinish={(nextValues) => void save(nextValues)}
        >
          <Form.Item
            name="name"
            label={t('roles:roleName')}
            htmlFor="role-name"
            rules={[contractRule(createRoleSchema.shape.name, true)]}
          >
            <Input
              id="role-name"
              name="name"
              disabled={pending}
              placeholder={t('roles:forExampleSubjectLead')}
              maxLength={40}
            />
          </Form.Item>
          <Form.Item
            name="code"
            label={t('roles:roleCode')}
            htmlFor="role-code"
            rules={editing === 'new' ? [contractRule(createRoleSchema.shape.code, true)] : []}
          >
            <Input
              id="role-code"
              name="code"
              disabled={editing !== 'new' || pending}
              placeholder={t('roles:forExampleTeachingLead')}
              maxLength={40}
            />
          </Form.Item>
          <Form.Item
            name="description"
            label={t('roles:roleDescription')}
            htmlFor="role-description"
            rules={[contractRule(createRoleSchema.shape.description)]}
            extra={<span id="role-description-count">{values.description.length} / 200</span>}
          >
            <Input.TextArea
              id="role-description"
              name="description"
              disabled={pending}
              rows={3}
              maxLength={200}
              aria-describedby="role-description-count"
            />
          </Form.Item>
          <div className="form-actions">
            <Button disabled={pending} onClick={() => setEditing(null)}>
              {t('roles:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? t('roles:createRole') : t('roles:saveChanges')}
            </Button>
          </div>
        </Form>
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
