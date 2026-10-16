import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Drawer,
  Input,
  Space,
  Spin,
  Tag,
  Tree,
  type TreeDataNode,
} from 'antd';
import { resourceSelectionDependencies, type ResourceNode, type Role } from '@halfacre/contracts';
import { useTranslation } from 'react-i18next';
import { rolesApi } from '../../api/roles';
import { resourcesPath } from '../../api/resources';
import { normalizeError } from '../../api/client';
import { type AppError } from '../../common/errors';
import {
  flattenResources,
  authorizationResources,
  selectableResourceIds,
  completeResourceSelection,
  toggleResourceSelection,
  unavailableResourceIds,
  filterResourceTree,
} from '../../common/access';
import { resourceName } from '../../common/resource-name';
import { roleName } from '../../common/roles';
import { useRemoteList } from '../../hooks/useRemoteList';
import { AppModal, ErrorNotice } from '../../components';
import { ResourceIcon } from '../../components/ResourceIcon';
import { t } from '../../locales';
import { useSession } from '../../stores/session';

export function RoleResourcesDrawer({
  role,
  onClose,
  onSaved,
}: {
  role: Role;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  useTranslation();
  const resources = useRemoteList<ResourceNode>(resourcesPath);
  const { refresh } = useSession();
  const [selected, setSelected] = useState<string[]>(role.resourceIds);
  const [linked, setLinked] = useState(true);
  const [search, setSearch] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [discard, setDiscard] = useState(false);
  const lock = useRef(false);
  const active = useRef(false);
  const initialized = useRef(false);
  const baseline = useRef([...role.resourceIds].sort().join(','));
  const dirty = [...selected].sort().join(',') !== baseline.current;
  const catalog = flattenResources(resources.items);
  const visible = authorizationResources(resources.items);
  const matching = filterResourceTree(visible, submittedSearch, resourceName);
  const dependencies = resourceSelectionDependencies(catalog, selected);
  const unavailableIds = resources.hasLoaded
    ? unavailableResourceIds(resources.items, selected)
    : [];
  const unavailableSet = new Set(unavailableIds);
  const editable = role.manageable && role.code !== 'admin';
  const busy = pending || resources.loading || !resources.hasLoaded;
  const invalid =
    unavailableIds.length > 0 ||
    dependencies.missingIds.length > 0 ||
    dependencies.incompleteResourceIds.length > 0;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!resources.hasLoaded || initialized.current) return;
    initialized.current = true;
    const initial = selectableResourceIds(resources.items, role.resourceIds);
    baseline.current = [...initial].sort().join(',');
    setSelected(initial);
  }, [resources.hasLoaded, resources.items, role.resourceIds]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function tree(nodes: ResourceNode[]): TreeDataNode[] {
    return nodes.map((node) => ({
      key: node.id,
      title: (
        <span className={`resource-grant-title resource-grant-${node.type}`}>
          <ResourceIcon resource={node} size={16} />
          <span>{resourceName(node)}</span>
          {!node.grantable && <Tag>{t('authorization:readOnly')}</Tag>}
        </span>
      ),
      disabled: !editable || !node.grantable || pending,
      children: tree(node.children),
    }));
  }
  async function save() {
    if (lock.current || !editable || !dirty || busy || invalid) return;
    lock.current = true;
    setPending(true);
    setError(null);
    try {
      const updated = await rolesApi.grantResources(role.id, selected);
      if (!active.current) return;
      const next = selectableResourceIds(resources.items, updated.resourceIds);
      baseline.current = [...next].sort().join(',');
      setSelected(next);
      await onSaved();
      if (active.current) await refresh();
    } catch (cause) {
      if (active.current) setError(normalizeError(cause));
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }
  const names = (ids: string[]) =>
    ids
      .map((id) => catalog.find((node) => node.id === id))
      .filter((node): node is ResourceNode => Boolean(node))
      .map((node) => resourceName(node))
      .join('、');
  return (
    <>
      <Drawer
        className="app-drawer resource-authorization"
        rootClassName="app-drawer-root"
        open
        title={`${roleName(role)} · ${t('resources:grant')}`}
        size={620}
        onClose={() => {
          if (!pending) {
            if (dirty) setDiscard(true);
            else onClose();
          }
        }}
        extra={
          <Button
            type="primary"
            onClick={() => void save()}
            loading={pending}
            disabled={!editable || !dirty || busy || invalid}
          >
            {t('authorization:saveAccess')}
          </Button>
        }
      >
        {error && <ErrorNotice message={error} />}
        {resources.error && (
          <ErrorNotice message={resources.error} retry={() => void resources.reload()} />
        )}
        <Input.Search
          className="resource-grant-search"
          aria-label={t('resources:searchResources')}
          placeholder={t('resources:searchResources')}
          allowClear
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onSearch={(value) => setSubmittedSearch(value)}
        />
        <div className="resource-grant-toolbar">
          <Checkbox
            checked={linked}
            onChange={(event) => setLinked(event.target.checked)}
            disabled={pending}
          >
            {t('resources:linkedSelection')}
          </Checkbox>
          <Space size={0}>
            <Button
              size="small"
              type="text"
              disabled={!editable || busy}
              onClick={() =>
                setSelected((current) => [
                  ...new Set([
                    ...current,
                    ...flattenResources(visible)
                      .filter((node) => node.grantable)
                      .map((node) => node.id),
                  ]),
                ])
              }
            >
              {t('resources:selectAll')}
            </Button>
            <Button
              size="small"
              type="text"
              disabled={!editable || busy}
              onClick={() => setSelected(unavailableIds)}
            >
              {t('resources:clear')}
            </Button>
          </Space>
          {dirty && (
            <span className="muted resource-unsaved">{t('authorization:unsavedChanges')}</span>
          )}
        </div>
        {unavailableIds.length > 0 && (
          <Alert
            type="warning"
            showIcon
            title={t('resources:unavailableResources')}
            className="resource-grant-notice"
            action={
              <Button
                size="small"
                disabled={!editable || busy}
                onClick={() =>
                  setSelected((current) => current.filter((id) => !unavailableSet.has(id)))
                }
              >
                {t('resources:removeUnavailable')}
              </Button>
            }
            description={
              <ul className="resource-invalid-list">
                {unavailableIds.map((id) => (
                  <li key={id}>
                    <span>{id}</span>
                    <Button
                      size="small"
                      type="text"
                      disabled={!editable || busy}
                      aria-label={t('resources:removeUnavailableId', { id })}
                      onClick={() =>
                        setSelected((current) => current.filter((selectedId) => selectedId !== id))
                      }
                    >
                      {t('resources:remove')}
                    </Button>
                  </li>
                ))}
              </ul>
            }
          />
        )}
        {dependencies.missingIds.length > 0 && (
          <Alert
            type="warning"
            showIcon
            className="resource-grant-notice"
            title={t('resources:missingParents')}
            description={names(dependencies.missingIds)}
            action={
              <Button
                size="small"
                disabled={!editable || busy}
                onClick={() => setSelected(completeResourceSelection(resources.items, selected))}
              >
                {t('resources:completeParents')}
              </Button>
            }
          />
        )}
        {dependencies.incompleteResourceIds.length > 0 && (
          <Alert
            type="warning"
            showIcon
            className="resource-grant-notice"
            title={t('resources:incompleteFeatures')}
            description={names(dependencies.incompleteResourceIds)}
          />
        )}
        <Spin spinning={resources.loading}>
          <Tree
            className="resource-grant-tree"
            key={`${resources.hasLoaded}:${submittedSearch}`}
            defaultExpandAll
            checkable
            checkStrictly
            blockNode
            checkedKeys={selected.filter((id) =>
              catalog.some((node) => node.id === id && node.type !== 'api'),
            )}
            treeData={tree(matching)}
            onCheck={(_, info) =>
              setSelected((current) =>
                toggleResourceSelection(
                  resources.items,
                  current,
                  String(info.node.key),
                  info.checked,
                  linked,
                ),
              )
            }
          />
        </Spin>
      </Drawer>
      <AppModal
        open={discard}
        onClose={() => setDiscard(false)}
        title={t('resources:discardChanges')}
      >
        <div className="form-actions">
          <Button onClick={() => setDiscard(false)}>{t('authorization:continueEditing')}</Button>
          <Button danger type="primary" onClick={onClose}>
            {t('resources:discard')}
          </Button>
        </div>
      </AppModal>
    </>
  );
}
