import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Button,
  Chip,
  Description,
  Input,
  Label,
  Spinner,
  Table,
  TextArea,
  TextField,
  toast,
} from '@heroui/react';
import {
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  MENU_DEFINITIONS,
  createRoleSchema,
  updateRoleSchema,
  type CreateRoleInput,
  type Role,
} from '@halfacre/contracts';
import { Link } from 'react-router-dom';
import { errorMessage, request } from '../api';
import { AppModal, EmptyState, ErrorNotice, PageHeading } from '../components';
import { useSession } from '../session';

const emptyRole: CreateRoleInput = { code: '', name: '', description: '' };
const pageSize = 10;

export function RolesPage() {
  const { user, refresh } = useSession();
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  const [values, setValues] = useState<CreateRoleInput>(emptyRole);
  const [deleteTarget, setDeleteTarget] = useState<Role | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const next = await request<Role[]>('/roles');
      if (generation.current === current) setRoles(next);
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
  const withinScope = (role: Role) =>
    Boolean(
      user?.isAdmin ||
      (role.code !== 'admin' &&
        role.menuIds.every((id) => id === 'workspace' || user?.menuIds.includes(id))),
    );
  const filtered = roles.filter((role) =>
    `${role.name} ${role.code} ${role.description}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleRoles = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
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
      toast.success(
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
      toast.success('角色已删除');
      await load();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="page">
      <PageHeading
        eyebrow="ROLE MANAGEMENT"
        title="角色管理"
        description="按团队分工设置角色，让每个人拥有恰到好处的工作空间。"
        action={
          <Button onPress={() => edit('new')}>
            <Plus size={17} />
            创建角色
          </Button>
        }
      />
      <div className="inline-info">
        <ShieldCheck size={20} />
        <div>
          <strong>先定义角色，再配置功能</strong>
          <span>角色创建后默认拥有工作台入口。前往「菜单授权」，为角色开放相应功能。</span>
        </div>
      </div>
      <section className="surface management-surface">
        <div className="table-toolbar">
          <TextField
            className="search-input"
            aria-label="搜索角色"
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
          >
            <Input type="search" placeholder="搜索角色名称、标识或说明" />
          </TextField>
          <div className="toolbar-summary">
            <span>共 {roles.length} 个角色</span>
            <Button
              variant="tertiary"
              isIconOnly
              aria-label="刷新角色列表"
              onPress={() => void load()}
              isPending={loading}
            >
              <RefreshCw size={17} />
            </Button>
          </div>
        </div>
        {error && (
          <div className="table-alert">
            <ErrorNotice message={error} retry={() => void load()} />
          </div>
        )}
        {loading && (
          <div className="table-loading" role="status">
            <Spinner size="sm" />
            正在加载角色…
          </div>
        )}
        <Table variant="secondary">
          <Table.ScrollContainer className="table-scroll">
            <Table.Content aria-label="角色列表" aria-busy={loading}>
              <Table.Header>
                <Table.Column isRowHeader>角色</Table.Column>
                <Table.Column>角色说明</Table.Column>
                <Table.Column>可访问菜单</Table.Column>
                <Table.Column>关联账户</Table.Column>
                <Table.Column>操作</Table.Column>
              </Table.Header>
              <Table.Body
                items={visibleRoles}
                renderEmptyState={() => (
                  <EmptyState
                    description={
                      loading
                        ? '正在读取角色'
                        : search
                          ? '没有找到匹配的角色'
                          : '暂无角色，点击「创建角色」开始'
                    }
                  />
                )}
              >
                {(role) => (
                  <Table.Row id={role.id}>
                    <Table.Cell>
                      <div className="role-name-cell">
                        <strong>
                          {role.name}
                          {role.builtIn && (
                            <Chip size="sm" variant="soft" className="builtin-tag">
                              内建
                            </Chip>
                          )}
                        </strong>
                        <span>{role.code}</span>
                      </div>
                    </Table.Cell>
                    <Table.Cell>
                      {role.description || <span className="muted">未填写说明</span>}
                    </Table.Cell>
                    <Table.Cell>
                      <div className="chip-list">
                        {MENU_DEFINITIONS.filter(
                          (menu) => menu.id === 'workspace' || role.menuIds.includes(menu.id),
                        ).map((menu) => (
                          <Chip key={menu.id} size="sm" variant="soft">
                            {menu.label}
                          </Chip>
                        ))}
                      </div>
                    </Table.Cell>
                    <Table.Cell>
                      <span className="numeric-text">{role.accountCount} 人</span>
                    </Table.Cell>
                    <Table.Cell>
                      <div className="role-actions">
                        <div className="row-actions">
                          <Button
                            variant="ghost"
                            size="sm"
                            isDisabled={role.builtIn || !withinScope(role)}
                            onPress={() => edit(role)}
                          >
                            <Pencil size={14} />
                            编辑
                          </Button>
                          <Button
                            variant="danger-soft"
                            size="sm"
                            isIconOnly
                            aria-label={`删除${role.name}`}
                            isDisabled={role.builtIn || role.accountCount > 0 || !withinScope(role)}
                            onPress={() => {
                              setDeleteTarget(role);
                              setFormError(null);
                            }}
                          >
                            <Trash2 size={15} />
                          </Button>
                        </div>
                        {user?.menuIds.includes('authorization') && (
                          <Link
                            className="authorization-link"
                            to={`/authorization?role=${role.id}`}
                          >
                            菜单授权 →
                          </Link>
                        )}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                )}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
          {totalPages > 1 && (
            <Table.Footer className="table-pagination">
              <span>
                共 {filtered.length} 条 · 第 {currentPage} / {totalPages} 页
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
            </Table.Footer>
          )}
        </Table>
        <div className="table-footnote">
          <ShieldCheck size={16} />
          内建角色保留名称与标识；教师角色的菜单可继续配置。
        </div>
      </section>
      <AppModal
        title={editing === 'new' ? '创建角色' : '编辑角色'}
        open={editing !== null}
        onClose={() => setEditing(null)}
        busy={pending}
        description="为有相同职责的教师设置一个清晰易懂的角色。"
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          <TextField
            name="name"
            isRequired
            isDisabled={pending}
            value={values.name}
            onChange={(name) => setValues((current) => ({ ...current, name }))}
          >
            <Label>角色名称</Label>
            <Input placeholder="如 教研组长" maxLength={40} />
          </TextField>
          <TextField
            name="code"
            isRequired
            isDisabled={editing !== 'new' || pending}
            value={values.code}
            onChange={(code) => setValues((current) => ({ ...current, code }))}
          >
            <Label>角色标识</Label>
            <Input placeholder="如 teaching_lead" minLength={2} maxLength={40} />
            <Description>
              2–40 位，以小写字母开头，仅支持小写字母、数字、下划线和短横线；创建后不可修改。
            </Description>
          </TextField>
          <TextField
            name="description"
            isDisabled={pending}
            value={values.description}
            onChange={(description) => setValues((current) => ({ ...current, description }))}
          >
            <Label>角色说明</Label>
            <TextArea rows={3} maxLength={200} placeholder="简单描述这个角色的职责" />
            <Description>{values.description.length} / 200</Description>
          </TextField>
          <div className="form-actions">
            <Button variant="secondary" isDisabled={pending} onPress={() => setEditing(null)}>
              取消
            </Button>
            <Button type="submit" isPending={pending}>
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
          <Button variant="secondary" isDisabled={pending} onPress={() => setDeleteTarget(null)}>
            取消
          </Button>
          <Button variant="danger" isPending={pending} onPress={() => void remove()}>
            确认删除
          </Button>
        </div>
      </AppModal>
    </div>
  );
}
