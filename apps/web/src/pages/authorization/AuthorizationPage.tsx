import './authorization.css';
import { localizedMessage } from '../../components/LocalizedText';
import { rolesApi, rolesPath, menusPath } from '../../api/roles';
import { roleName, roleDescription } from '../../common/roles';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError } from '../../common/errors';
import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Checkbox, Spin, Tag } from 'antd';
import { CircleCheck, LockKeyhole, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import type { MenuDefinition, MenuId, Role } from '@halfacre/contracts';
import { useSearchParams } from 'react-router-dom';
import { normalizeError } from '../../api/client';
import { AppModal, EmptyState, ErrorNotice, menuIcons } from '../../components/index';
import { useSession } from '../../stores/session';
import { ListToolbar } from '../../components/DataTable/index';
import { useRemoteList } from '../../hooks/useRemoteList';

const normalize = (ids: MenuId[]): MenuId[] => [...new Set<MenuId>(['workspace', ...ids])].sort();

export function AuthorizationPage() {
  useTranslation();
  const capabilityDescriptions: Partial<Record<MenuId, string>> = {
    workspace: t('authorization:viewYourAccountDetailsAndAvailableFeaturesAvailableTo'),
    classes: t('authorization:createEditAndDeleteYourClassesAndManageTheir'),
    attendance: t('authorization:recordAttendanceForYourClassesViewHistoryCorrectStatuses'),
    'random-roll-call': t('authorization:randomlySelectStudentsFromYourClassesModesThemesAnd'),
    accounts: t('authorization:viewCreateEditAndDisableAccountsAssignRolesAnd'),
    roles: t('authorization:viewRolesCreateAndEditCustomRolesAndDelete'),
    authorization: t('authorization:viewRolesAndAssignTheirMenusAndRelatedPermissions'),
  };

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
  const [params, setParams] = useSearchParams();
  const initialRole = useRef(params.get('role'));
  const [selected, setSelected] = useState<Role | null>(null);
  const selectedId = selected?.id ?? null;
  const [selectedMenus, setSelectedMenus] = useState<MenuId[]>(['workspace']);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<AppError | null>(null);
  const [pendingRole, setPendingRole] = useState<Role | null>(null);
  const roleList = useRemoteList<Role>(rolesPath());
  const menuList = useRemoteList<MenuDefinition>(menusPath);
  const roles = roleList.items;
  const menus = menuList.items;
  const loading = roleList.loading || menuList.loading;
  const error = roleList.error ?? menuList.error;
  const selectionInitialized = useRef(false);
  const processedRoles = useRef<Role[] | null>(null);
  const load = () => Promise.all([roleList.reload(), menuList.reload()]);
  const isAdminRole = selected?.code === 'admin';
  const withinScope = Boolean(
    selected &&
    (user?.isAdmin ||
      selected.menuIds.every((id) => id === 'workspace' || user?.menuIds.includes(id))),
  );
  const canEdit = Boolean(selected && !isAdminRole && withinScope);
  const dirty = Boolean(
    selected &&
    JSON.stringify(normalize(selected.menuIds)) !== JSON.stringify(normalize(selectedMenus)),
  );
  useEffect(() => {
    if (!roleList.hasLoaded || processedRoles.current === roles) return;
    // Consume each successful response once, including responses skipped while editing.
    // Saving or restoring a draft must not reapply an older list snapshot.
    processedRoles.current = roles;
    if (!selectionInitialized.current) {
      const next = roles.find((role) => role.id === initialRole.current) ?? roles[0];
      selectionInitialized.current = Boolean(next);
      setSelected(next ?? null);
      setSelectedMenus(normalize(next?.menuIds ?? []));
      return;
    }
    if (dirty || !selected) return;
    const next = roles.find((role) => role.id === selected.id);
    if (next) {
      setSelected(next);
      setSelectedMenus(normalize(next.menuIds));
    }
  }, [roles, roleList.hasLoaded, selected, dirty]);
  const grantable = menus.filter(
    (menu) =>
      !menu.adminOnly &&
      (menu.id === 'workspace' || user?.isAdmin || user?.menuIds.includes(menu.id)),
  );
  const allChecked = grantable.every((menu) => selectedMenus.includes(menu.id));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function searchRoles() {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    void roleList.search(rolesPath(query));
  }
  function applyRole(role: Role) {
    setSelected(role);
    setSelectedMenus(normalize(role.menuIds));
    setSaveError(null);
    setParams({ role: role.id }, { replace: true });
    setPendingRole(null);
  }
  function chooseRole(role: Role) {
    if (role.id === selectedId) return;
    if (dirty) setPendingRole(role);
    else applyRole(role);
  }
  function toggle(menuId: MenuId, checked: boolean) {
    setSelectedMenus((current) =>
      normalize(checked ? [...current, menuId] : current.filter((id) => id !== menuId)),
    );
  }
  async function save() {
    if (!selected || !canEdit || !dirty || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await rolesApi.grantMenus(selected.id, normalize(selectedMenus));
      if (!active.current) return;
      setSelected(updated);
      setSelectedMenus(normalize(updated.menuIds));
      void message.success(
        localizedMessage('authorization:menuAccessSavedPermissionsTakeEffectImmediatelyForLinked'),
      );
      await roleList.reload();
      if (active.current) await refresh();
    } catch (cause) {
      if (active.current) setSaveError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setSaving(false);
    }
  }
  return (
    <>
      {error && (
        <div className="section-error">
          <ErrorNotice message={error} retry={() => void load()} />
        </div>
      )}
      {loading && (
        <div className="authorization-loading" role="status">
          <Spin size="small" />
          <span>{t('authorization:loadingRolesAndMenus')}</span>
        </div>
      )}
      <div className="authorization-layout" aria-busy={loading}>
        <section className="surface role-picker">
          <div className="role-picker-heading">
            <h2>{t('authorization:selectRole')}</h2>
          </div>
          <ListToolbar
            className="role-picker-toolbar"
            search={{
              label: t('authorization:searchRolesToAuthorize'),
              placeholder: t('authorization:searchRoleNameCodeOrDescription'),
              value: search,
              onChange: setSearch,
            }}
            summary={<span>{t('authorization:roles', { v0: roles.length })}</span>}
            onSearch={searchRoles}
            searchLabel={t('authorization:findRolesToAuthorize')}
            loading={roleList.loading}
          />
          <div className="role-picker-list">
            {roles.map((role) => (
              <Button
                type="text"
                key={role.id}
                className={`role-choice ${selectedId === role.id ? 'selected' : ''}`}
                onClick={() => chooseRole(role)}
                disabled={saving || loading}
                aria-pressed={selectedId === role.id}
              >
                <span className="role-choice-icon">
                  <ShieldCheck size={20} aria-hidden="true" />
                </span>
                <span>
                  <strong>
                    {roleName(role)}
                    {role.builtIn && <span>{t('authorization:builtIn')}</span>}
                  </strong>
                  <span className="role-choice-count">
                    {t('authorization:linkedAccounts', { v0: role.accountCount })}
                  </span>
                </span>
                {selectedId === role.id && (
                  <CircleCheck size={18} className="role-choice-check" aria-hidden="true" />
                )}
              </Button>
            ))}
            {!roles.length && !loading && (
              <EmptyState description={t('authorization:noRolesFound')} />
            )}
          </div>
        </section>
        <section className="surface authorization-panel">
          {selected ? (
            <>
              <div className="authorization-header">
                <div>
                  <div className="authorization-role-title">
                    <h2>{roleName(selected)}</h2>
                    {selected.builtIn && <Tag>{t('authorization:builtInRole')}</Tag>}
                  </div>
                  <p>
                    {roleDescription(selected) ||
                      t('authorization:configureTheMenusAvailableToThisRole')}
                  </p>
                </div>
                <Button
                  type="primary"
                  disabled={!canEdit || !dirty || loading}
                  loading={saving}
                  icon={<Save size={17} />}
                  onClick={() => void save()}
                >
                  {t('authorization:saveAccess')}
                </Button>
              </div>
              {isAdminRole && (
                <Alert
                  className="authorization-notice"
                  type="info"
                  showIcon
                  title={t('authorization:theAdministratorRoleAlwaysHasAllMenusItsAccess')}
                />
              )}
              {!isAdminRole && !withinScope && (
                <Alert
                  className="authorization-notice"
                  type="warning"
                  showIcon
                  title={t(
                    'authorization:thisRoleExceedsYourAuthorizationScopeContactAnAdministrator',
                  )}
                />
              )}
              {saveError && (
                <div className="authorization-notice">
                  <ErrorNotice message={saveError} />
                </div>
              )}
              <div className="authorization-selection-bar">
                <Checkbox
                  checked={allChecked}
                  indeterminate={!allChecked && selectedMenus.some((id) => id !== 'workspace')}
                  disabled={!canEdit || saving || loading}
                  onChange={(event) =>
                    setSelectedMenus(
                      event.target.checked
                        ? normalize(grantable.map((menu) => menu.id))
                        : ['workspace'],
                    )
                  }
                >
                  {t('authorization:selectAllGrantableMenus')}
                </Checkbox>
                <span>{t('authorization:selected', { v0: selectedMenus.length })}</span>
              </div>
              <div className="menu-groups">
                {(['workspace', 'administration'] as const).map((group) => (
                  <div className="menu-group" key={group}>
                    <h3>{t(`navigation:groups.${group}`)}</h3>
                    <div className="menu-option-list">
                      {menus
                        .filter((menu) => !menu.adminOnly && menu.group === group)
                        .map((menu) => {
                          const owned =
                            menu.id === 'workspace' ||
                            Boolean(user?.isAdmin || user?.menuIds.includes(menu.id));
                          const disabled =
                            !canEdit || !owned || menu.id === 'workspace' || saving || loading;
                          return (
                            <div
                              key={menu.id}
                              className={`menu-option ${selectedMenus.includes(menu.id) ? 'checked' : ''} ${!owned ? 'out-of-scope' : ''}`}
                            >
                              <Checkbox
                                checked={selectedMenus.includes(menu.id)}
                                disabled={disabled}
                                onChange={(event) => toggle(menu.id, event.target.checked)}
                              >
                                <span className="menu-option-label">
                                  <span className="menu-option-title">
                                    {menuIcons[menu.id]} {t(menu.label)}
                                  </span>
                                  {menu.id === 'workspace' && (
                                    <span className="required-menu">
                                      {t('authorization:alwaysAvailable')}
                                    </span>
                                  )}
                                  {!owned && (
                                    <span className="required-menu">
                                      {t('authorization:outsideYourScope')}
                                    </span>
                                  )}
                                </span>
                              </Checkbox>
                              <p>{capabilityDescriptions[menu.id]}</p>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
              <div className="authorization-footer">
                <span>
                  {dirty ? (
                    <>
                      <span className="unsaved-dot" />
                      {t('authorization:unsavedChanges')}
                    </>
                  ) : (
                    <>
                      <LockKeyhole size={14} aria-hidden="true" />
                      {t('authorization:theServerVerifiesAuthorizationScopeForEachRequest')}
                    </>
                  )}
                </span>
                {dirty && (
                  <Button
                    disabled={saving}
                    onClick={() => {
                      setSelectedMenus(normalize(selected.menuIds));
                      setSaveError(null);
                    }}
                  >
                    <RotateCcw size={16} />
                    {t('authorization:revertChanges')}
                  </Button>
                )}
              </div>
            </>
          ) : (
            !loading && (
              <EmptyState description={t('authorization:createARoleBeforeConfiguringItsMenus')} />
            )
          )}
        </section>
      </div>
      <AppModal
        open={pendingRole !== null}
        onClose={() => setPendingRole(null)}
        title={t('authorization:discardUnsavedChangesBeforeSwitchingRoles')}
        description={t('authorization:theCurrentMenuSettingsHaveNotBeenSaved')}
      >
        <div className="modal-actions">
          <Button onClick={() => setPendingRole(null)}>{t('authorization:continueEditing')}</Button>
          <Button
            type="primary"
            danger
            onClick={() => {
              if (pendingRole) applyRole(pendingRole);
            }}
          >
            {t('authorization:discardAndSwitch')}
          </Button>
        </div>
      </AppModal>
    </>
  );
}
