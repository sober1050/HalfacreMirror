import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Chip, Input, Spinner, toast } from '@heroui/react';
import {
  CircleCheck,
  Info,
  LockKeyhole,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { MenuDefinition, MenuId, Role } from '@halfacre/contracts';
import { useSearchParams } from 'react-router-dom';
import { errorMessage, request } from '../api';
import { AppModal, EmptyState, ErrorNotice, menuIcons, PageHeading } from '../components';
import { useSession } from '../session';

const capabilityDescriptions: Record<MenuId, string> = {
  workspace: '查看个人账户信息与已开通的功能入口。所有账户均可访问。',
  accounts: '查看、创建、编辑和停用账户，分配角色，以及重置密码。',
  roles: '查看角色列表，创建和编辑自定义角色，删除未被使用的自定义角色。',
  authorization: '查看角色，为角色分配菜单及相应功能权限。',
};
const normalize = (ids: MenuId[]): MenuId[] => [...new Set<MenuId>(['workspace', ...ids])].sort();

export function AuthorizationPage() {
  const { user, refresh } = useSession();
  const [params, setParams] = useSearchParams();
  const initialRole = useRef(params.get('role'));
  const [roles, setRoles] = useState<Role[]>([]);
  const [menus, setMenus] = useState<MenuDefinition[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedMenus, setSelectedMenus] = useState<MenuId[]>(['workspace']);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingRole, setPendingRole] = useState<Role | null>(null);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const [nextRoles, nextMenus] = await Promise.all([
        request<Role[]>('/roles'),
        request<MenuDefinition[]>('/menus'),
      ]);
      if (generation.current !== current) return;
      setRoles(nextRoles);
      setMenus(nextMenus);
      const next = nextRoles.find((role) => role.id === initialRole.current) ?? nextRoles[0];
      setSelectedId(next?.id ?? null);
      setSelectedMenus(normalize(next?.menuIds ?? []));
    } catch (cause) {
      if (generation.current === current) setError(errorMessage(cause));
    } finally {
      if (generation.current === current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    return () => {
      generation.current += 1;
    };
  }, [load]);
  const selected = roles.find((role) => role.id === selectedId);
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
  const grantable = menus.filter(
    (menu) => menu.id === 'workspace' || user?.isAdmin || user?.menuIds.includes(menu.id),
  );
  const allChecked = grantable.every((menu) => selectedMenus.includes(menu.id));
  const filtered = roles.filter((role) =>
    `${role.name} ${role.code}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function applyRole(role: Role) {
    setSelectedId(role.id);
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
    if (!selected || !canEdit || !dirty) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await request<Role>(`/roles/${selected.id}/menus`, {
        method: 'PUT',
        body: { menuIds: normalize(selectedMenus) },
      });
      setRoles((current) => current.map((role) => (role.id === updated.id ? updated : role)));
      setSelectedMenus(normalize(updated.menuIds));
      toast.success('菜单授权已保存，关联账户的权限立即生效。');
      await refresh();
    } catch (cause) {
      setSaveError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="page">
      <PageHeading
        eyebrow="MENU AUTHORIZATION"
        title="菜单授权"
        description="选择一个角色，为它打开恰当的功能入口。"
      />
      <div className="inline-info">
        <Info size={19} aria-hidden="true" />
        <div>
          <strong>菜单与功能权限一起授予</strong>
          <span>勾选菜单后，角色将获得该模块列出的查看与管理能力。多个角色的权限合并生效。</span>
        </div>
      </div>
      {error && (
        <div className="section-error">
          <ErrorNotice message={error} retry={() => void load()} />
        </div>
      )}
      {loading && (
        <div className="authorization-loading" role="status">
          <Spinner size="sm" />
          <span>正在加载角色与菜单…</span>
        </div>
      )}
      <div className="authorization-layout" aria-busy={loading}>
        <section className="surface role-picker">
          <div className="role-picker-heading">
            <h2>选择角色</h2>
            <span>{roles.length}</span>
          </div>
          <div className="role-search">
            <Search size={17} aria-hidden="true" />
            <Input
              fullWidth
              placeholder="搜索角色"
              aria-label="搜索待授权角色"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {search && (
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                aria-label="清空角色搜索"
                onPress={() => setSearch('')}
              >
                <X size={15} />
              </Button>
            )}
          </div>
          <div className="role-picker-list">
            {filtered.map((role) => (
              <Button
                type="button"
                variant="ghost"
                key={role.id}
                className={`role-choice ${selectedId === role.id ? 'selected' : ''}`}
                onPress={() => chooseRole(role)}
                isDisabled={saving || loading}
                aria-pressed={selectedId === role.id}
              >
                <span className="role-choice-icon">
                  <ShieldCheck size={20} aria-hidden="true" />
                </span>
                <span>
                  <strong>
                    {role.name}
                    {role.builtIn && <span>内建</span>}
                  </strong>
                  <span className="role-choice-count">{role.accountCount} 个关联账户</span>
                </span>
                {selectedId === role.id && (
                  <CircleCheck size={18} className="role-choice-check" aria-hidden="true" />
                )}
              </Button>
            ))}
            {!filtered.length && !loading && <EmptyState description="没有找到角色" />}
          </div>
        </section>
        <section className="surface authorization-panel">
          {selected ? (
            <>
              <div className="authorization-header">
                <div>
                  <div className="authorization-role-title">
                    <h2>{selected.name}</h2>
                    {selected.builtIn && (
                      <Chip size="sm" variant="soft">
                        内建角色
                      </Chip>
                    )}
                  </div>
                  <p>{selected.description || '为这个角色配置可以访问的菜单。'}</p>
                </div>
                <Button
                  variant="primary"
                  isDisabled={!canEdit || !dirty || loading}
                  isPending={saving}
                  onPress={() => void save()}
                >
                  {saving ? <Spinner size="sm" color="current" /> : <Save size={17} />}保存授权
                </Button>
              </div>
              {isAdminRole && (
                <Alert className="authorization-notice" status="accent">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>管理员角色始终拥有全部菜单，其授权配置固定。</Alert.Title>
                  </Alert.Content>
                </Alert>
              )}
              {!isAdminRole && !withinScope && (
                <Alert className="authorization-notice" status="warning">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>这个角色的权限超出你的授权范围，请联系管理员调整。</Alert.Title>
                  </Alert.Content>
                </Alert>
              )}
              {saveError && (
                <div className="authorization-notice">
                  <ErrorNotice message={saveError} />
                </div>
              )}
              <div className="authorization-selection-bar">
                <Checkbox
                  isSelected={allChecked}
                  isIndeterminate={!allChecked && selectedMenus.some((id) => id !== 'workspace')}
                  isDisabled={!canEdit || saving || loading}
                  onChange={(checked) =>
                    setSelectedMenus(
                      checked ? normalize(grantable.map((menu) => menu.id)) : ['workspace'],
                    )
                  }
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    选择全部可授权菜单
                  </Checkbox.Content>
                </Checkbox>
                <span>已选 {selectedMenus.length} 项</span>
              </div>
              <div className="menu-groups">
                {(['工作空间', '系统管理'] as const).map((group) => (
                  <div className="menu-group" key={group}>
                    <h3>{group}</h3>
                    <div className="menu-option-list">
                      {menus
                        .filter((menu) => menu.group === group)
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
                                isSelected={selectedMenus.includes(menu.id)}
                                isDisabled={disabled}
                                onChange={(checked) => toggle(menu.id, checked)}
                              >
                                <Checkbox.Content>
                                  <Checkbox.Control>
                                    <Checkbox.Indicator />
                                  </Checkbox.Control>
                                  <span className="menu-option-title">
                                    {menuIcons[menu.id]} {menu.label}
                                  </span>
                                  {menu.id === 'workspace' && (
                                    <span className="required-menu">默认开放</span>
                                  )}
                                  {!owned && <span className="required-menu">超出授权范围</span>}
                                </Checkbox.Content>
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
                      有修改尚未保存
                    </>
                  ) : (
                    <>
                      <LockKeyhole size={14} aria-hidden="true" />
                      授权范围由服务端实时校验
                    </>
                  )}
                </span>
                {dirty && (
                  <Button
                    variant="secondary"
                    isDisabled={saving}
                    onPress={() => {
                      setSelectedMenus(normalize(selected.menuIds));
                      setSaveError(null);
                    }}
                  >
                    <RotateCcw size={16} />
                    还原修改
                  </Button>
                )}
              </div>
            </>
          ) : (
            !loading && <EmptyState description="请先创建一个角色，再为它配置菜单" />
          )}
        </section>
      </div>
      <AppModal
        open={pendingRole !== null}
        onClose={() => setPendingRole(null)}
        title="切换角色前放弃未保存的修改？"
        description="当前菜单配置尚未保存。"
      >
        <div className="modal-actions">
          <Button variant="secondary" onPress={() => setPendingRole(null)}>
            继续编辑
          </Button>
          <Button
            variant="danger"
            onPress={() => {
              if (pendingRole) applyRole(pendingRole);
            }}
          >
            放弃并切换
          </Button>
        </div>
      </AppModal>
    </div>
  );
}
