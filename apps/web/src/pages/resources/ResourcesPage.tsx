import { resourceTableRows } from './model';
import { useAccess } from '../../hooks/useAccess';
import './resources.css';
import { useEffect, useRef, useState } from 'react';
import {
  App,
  AutoComplete,
  Button,
  Form,
  Input,
  InputNumber,
  Select,
  Tag,
  TreeSelect,
  type TreeSelectProps,
} from 'antd';
import { ChevronsDownUp, ChevronsUpDown, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  resourceInputSchema,
  resourceTypes,
  httpMethods,
  iconKeys,
  type ResourceInput,
  type ResourceNode,
  type ResourceBindings,
} from '@halfacre/contracts';
import { resourcesApi, resourcesPath } from '../../api/resources';
import { normalizeError } from '../../api/client';
import { type AppError, validationError } from '../../common/errors';
import { flattenResources } from '../../common/access';
import { resourceName } from '../../common/resource-name';
import { AppModal, ErrorNotice } from '../../components';
import { DataTable, ListToolbar } from '../../components/DataTable';
import { contractRule } from '../../components/form-validation';
import { Access } from '../../components/Access';
import { ResourceIcon, resourceIcons } from '../../components/ResourceIcon';
import { localizedMessage } from '../../components/LocalizedText';
import { useRemoteList } from '../../hooks/useRemoteList';
import { useSession } from '../../stores/session';
import { t } from '../../locales';

const emptyResource: ResourceInput = {
  code: '',
  name: '',
  type: 'menu',
  parentId: null,
  sortOrder: 0,
  pageKey: null,
  path: null,
  actionKey: null,
  method: null,
  url: null,
  iconKey: null,
};

export function ResourcesPage() {
  useTranslation();
  const { can } = useAccess();
  const { message } = App.useApp();
  const nameSource = useRef<{ stored: string; display: string } | null>(null);
  const { user, refresh } = useSession();
  const resources = useRemoteList<ResourceNode>(resourcesPath);
  const [bindings, setBindings] = useState<ResourceBindings | null>(null);
  const [bindingError, setBindingError] = useState<AppError | null>(null);
  const [bindingRevision, setBindingRevision] = useState(0);
  const [editing, setEditing] = useState<ResourceNode | 'new' | null>(null);
  const [values, setValues] = useState<ResourceInput>(emptyResource);
  const [deleteTarget, setDeleteTarget] = useState<ResourceNode | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [expanded, setExpanded] = useState<readonly React.Key[]>([]);
  const expansionInitialized = useRef(false);
  const active = useRef(false);
  const lock = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!resources.hasLoaded || expansionInitialized.current) return;
    expansionInitialized.current = true;
    setExpanded(resources.items.map((node) => node.id));
  }, [resources.hasLoaded, resources.items]);
  useEffect(() => {
    const abort = new AbortController();
    setBindingError(null);
    void resourcesApi
      .bindings(abort.signal)
      .then((next) => {
        if (!abort.signal.aborted) setBindings(next);
      })
      .catch((cause) => {
        if (!abort.signal.aborted) setBindingError(normalizeError(cause));
      });
    return () => abort.abort();
  }, [bindingRevision]);
  function edit(target: ResourceNode | 'new', parentId: string | null = null) {
    nameSource.current =
      target === 'new' ? null : { stored: target.name, display: resourceName(target) };
    setEditing(target);
    setError(null);
    setValues(
      target === 'new'
        ? {
            ...emptyResource,
            parentId,
            type:
              flattenResources(resources.items).find((node) => node.id === parentId)?.type ===
              'button'
                ? 'api'
                : 'menu',
          }
        : resourceInputSchema.parse({
            code: target.code,
            name: resourceName(target),
            iconKey: target.iconKey,
            type: target.type,
            parentId: target.parentId,
            sortOrder: target.sortOrder,
            pageKey: target.pageKey,
            path: target.path,
            actionKey: target.actionKey,
            method: target.method,
            url: target.url,
          }),
    );
  }
  async function save(next: ResourceInput) {
    if (!editing || lock.current) return;
    const draft = { ...values, ...next };
    const parsed = resourceInputSchema.safeParse({
      ...draft,
      name: nameSource.current?.display === draft.name ? nameSource.current.stored : draft.name,
      iconKey: draft.type === 'api' ? null : (draft.iconKey ?? null),
      parentId: draft.parentId ?? null,
      pageKey: draft.type === 'menu' ? (draft.pageKey ?? null) : null,
      path: draft.type === 'menu' ? draft.path || null : null,
      actionKey: draft.type === 'button' ? draft.actionKey : null,
      method: draft.type === 'api' ? draft.method : null,
      url: draft.type === 'api' ? draft.url : null,
    });
    if (!parsed.success) {
      setError(validationError(parsed.error));
      return;
    }
    lock.current = true;
    setPending(true);
    setError(null);
    try {
      if (editing === 'new') await resourcesApi.create(parsed.data);
      else await resourcesApi.update(editing.id, parsed.data);
      if (!active.current) return;
      setEditing(null);
      void message.success(localizedMessage('resources:saved'));
      await resources.reload();
      if (active.current) await refresh();
    } catch (cause) {
      if (active.current) setError(normalizeError(cause));
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }
  async function remove() {
    if (!deleteTarget || lock.current) return;
    lock.current = true;
    setPending(true);
    setError(null);
    try {
      await resourcesApi.remove(deleteTarget.id);
      if (!active.current) return;
      setDeleteTarget(null);
      await resources.reload();
      if (active.current) await refresh();
    } catch (cause) {
      if (active.current) setError(normalizeError(cause));
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }
  const excluded =
    editing && editing !== 'new'
      ? new Set(flattenResources([editing]).map((node) => node.id))
      : new Set<string>();
  function parentTree(nodes: ResourceNode[]): TreeSelectProps['treeData'] {
    return nodes
      .filter((node) => node.type !== 'api' && !excluded.has(node.id))
      .map((node) => ({
        value: node.id,
        title: resourceName(node),
        disabled:
          !node.granted ||
          !(
            {
              group: ['group'],
              menu: ['group', 'menu'],
              button: ['menu'],
              api: ['menu', 'button'],
            } as Record<ResourceInput['type'], string[]>
          )[values.type].includes(node.type),
        children: parentTree(node.children),
      }));
  }
  return (
    <>
      <div className="surface management-surface resource-management">
        <DataTable<ResourceNode>
          cacheKey={`resources:${user?.id}`}
          label={t('resources:title')}
          dataSource={resourceTableRows(resources.items)}
          loading={resources.loading}
          error={resources.error ?? bindingError}
          onRetry={() => {
            void resources.reload();
            setBindingRevision((value) => value + 1);
          }}
          pagination={false}
          expandable={{
            childrenColumnName: 'tableChildren',
            expandedRowKeys: expanded,
            onExpandedRowsChange: setExpanded,
            indentSize: 20,
          }}
          toolbar={
            <ListToolbar
              actions={{
                create: (
                  <Access action="resources.create">
                    <Button
                      className="resource-create-action"
                      type="primary"
                      icon={<Plus size={17} />}
                      onClick={() => edit('new')}
                    >
                      {t('resources:create')}
                    </Button>
                  </Access>
                ),
                extra: (
                  <div className="resource-toolbar-view-actions">
                    <Button
                      type="text"
                      icon={<ChevronsUpDown size={16} />}
                      onClick={() =>
                        setExpanded(
                          flattenResources(resources.items)
                            .filter((node) => node.children.length)
                            .map((node) => node.id),
                        )
                      }
                    >
                      {t('resources:expandAll')}
                    </Button>
                    <Button
                      type="text"
                      icon={<ChevronsDownUp size={16} />}
                      onClick={() => setExpanded([])}
                    >
                      {t('resources:collapseAll')}
                    </Button>
                    <Button
                      type="text"
                      icon={<RefreshCw size={16} />}
                      onClick={() => {
                        void resources.reload();
                        setBindingRevision((value) => value + 1);
                      }}
                    >
                      {t('resources:refresh')}
                    </Button>
                  </div>
                ),
              }}
            />
          }
          columns={[
            {
              key: 'name',
              title: t('resources:name'),
              rowScope: 'row',
              render: (_, node) => (
                <div className="resource-name-cell">
                  <span className="resource-name-line">
                    <ResourceIcon resource={node} />
                    <strong>{resourceName(node)}</strong>
                  </span>
                  {node.type === 'api' && (
                    <span className="resource-endpoint">
                      {node.method} {node.url}
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: 'type',
              title: t('resources:type'),
              width: 100,
              render: (_, node) => <Tag>{t(`resources:types.${node.type}`)}</Tag>,
            },
            {
              key: 'path',
              title: t('resources:path'),
              render: (_, node) => node.path ?? <span className="muted">—</span>,
            },
            {
              key: 'actions',
              title: t('roles:actions'),
              render: (_, node) => (
                <div className="row-actions">
                  {node.type !== 'api' && (
                    <Access action="resources.create">
                      <Button
                        type="text"
                        size="small"
                        icon={<Plus size={14} />}
                        disabled={!node.granted}
                        aria-label={t('resources:addChild', { name: resourceName(node) })}
                        onClick={() => edit('new', node.id)}
                      >
                        {t('resources:addChildAction')}
                      </Button>
                    </Access>
                  )}
                  <Access action="resources.update">
                    <Button
                      type="text"
                      size="small"
                      icon={<Pencil size={14} />}
                      disabled={!node.manageable}
                      aria-label={t('resources:editNamed', { name: resourceName(node) })}
                      onClick={() => edit(node)}
                    >
                      {t('common:edit')}
                    </Button>
                  </Access>
                  <Access action="resources.delete">
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<Trash2 size={14} />}
                      disabled={!node.manageable}
                      aria-label={t('resources:deleteNamed', { name: resourceName(node) })}
                      onClick={() => {
                        setDeleteTarget(node);
                        setError(null);
                      }}
                    >
                      {t('common:delete')}
                    </Button>
                  </Access>
                </div>
              ),
            },
          ]}
        />
      </div>
      <AppModal
        open={editing !== null && can(editing === 'new' ? 'resources.create' : 'resources.update')}
        title={editing === 'new' ? t('resources:create') : t('resources:edit')}
        busy={pending}
        onClose={() => setEditing(null)}
      >
        {error && <ErrorNotice message={error} />}
        <Form<ResourceInput>
          key={editing === 'new' ? 'new' : (editing?.id ?? 'closed')}
          noValidate
          layout="vertical"
          className="form-grid resource-form"
          initialValues={values}
          onValuesChange={(_, next) => setValues((current) => ({ ...current, ...next }))}
          onFinish={(next) => void save(next)}
        >
          <Form.Item
            name="name"
            label={t('resources:name')}
            rules={[contractRule(resourceInputSchema.shape.name, true)]}
          >
            <Input disabled={pending} />
          </Form.Item>
          <Form.Item
            name="code"
            label={t('resources:code')}
            rules={[contractRule(resourceInputSchema.shape.code, true)]}
          >
            <Input disabled={pending} />
          </Form.Item>
          <Form.Item
            name="type"
            label={t('resources:type')}
            rules={[contractRule(resourceInputSchema.shape.type, true)]}
          >
            <Select
              disabled={pending}
              options={resourceTypes.map((value) => ({
                value,
                label: t(`resources:types.${value}`),
              }))}
            />
          </Form.Item>
          <Form.Item
            name="parentId"
            label={t('resources:parent')}
            rules={[contractRule(resourceInputSchema.shape.parentId)]}
          >
            <TreeSelect
              allowClear
              showSearch
              treeDefaultExpandAll
              disabled={pending}
              treeNodeFilterProp="title"
              treeData={parentTree(resources.items)}
            />
          </Form.Item>
          {values.type !== 'api' && (
            <Form.Item
              name="iconKey"
              label={t('resources:icon')}
              rules={[contractRule(resourceInputSchema.shape.iconKey)]}
            >
              <Select
                allowClear
                disabled={pending}
                options={iconKeys.map((key) => {
                  const Icon = resourceIcons[key];
                  return {
                    value: key,
                    label: (
                      <span className="resource-icon-option">
                        <Icon size={18} aria-hidden="true" />
                        <span>{t(`resources:icons.${key}`)}</span>
                      </span>
                    ),
                  };
                })}
              />
            </Form.Item>
          )}
          <Form.Item
            name="sortOrder"
            label={t('resources:sortOrder')}
            rules={[contractRule(resourceInputSchema.shape.sortOrder, true)]}
          >
            <InputNumber disabled={pending} />
          </Form.Item>
          {values.type === 'menu' && (
            <>
              <Form.Item
                name="pageKey"
                label={t('resources:page')}
                rules={[contractRule(resourceInputSchema.shape.pageKey)]}
              >
                <Select
                  allowClear
                  disabled={pending || !bindings}
                  options={bindings?.pages.map((page) => ({
                    value: page.key,
                    label: resourceName(page),
                  }))}
                />
              </Form.Item>
              <Form.Item
                name="path"
                label={t('resources:path')}
                rules={[contractRule(resourceInputSchema.shape.path)]}
              >
                <Input disabled={pending} />
              </Form.Item>
            </>
          )}
          {values.type === 'button' && (
            <Form.Item
              name="actionKey"
              label={t('resources:action')}
              rules={[contractRule(resourceInputSchema.shape.actionKey)]}
            >
              <Select
                disabled={pending || !bindings}
                options={bindings?.actions.map((action) => ({
                  value: action.key,
                  label: `${action.key} · ${resourceName(action)}`,
                }))}
              />
            </Form.Item>
          )}
          {values.type === 'api' && (
            <>
              <Form.Item
                name="method"
                label={t('resources:method')}
                rules={[contractRule(resourceInputSchema.shape.method)]}
              >
                <Select disabled={pending} options={httpMethods.map((value) => ({ value }))} />
              </Form.Item>
              <Form.Item noStyle shouldUpdate>
                {(currentForm) => (
                  <Form.Item
                    className="resource-form-wide"
                    name="url"
                    label={t('resources:url')}
                    rules={[contractRule(resourceInputSchema.shape.url)]}
                  >
                    <AutoComplete
                      disabled={pending}
                      options={bindings?.endpoints
                        .filter((endpoint) => !values.method || endpoint.method === values.method)
                        .map((endpoint) => ({
                          value: endpoint.url,
                          label: (
                            <span className="resource-endpoint-option">
                              <strong>{resourceName(endpoint)}</strong>
                              <span className="muted">
                                {endpoint.method} {endpoint.url}
                              </span>
                            </span>
                          ),
                        }))}
                      onSelect={(url) => {
                        const endpoint = bindings?.endpoints.find(
                          (item) =>
                            item.url === url && (!values.method || item.method === values.method),
                        );
                        if (!endpoint) return;
                        const replaceName =
                          !values.name.trim() ||
                          (nameSource.current?.stored.startsWith('resources:apiNames.') &&
                            nameSource.current.display === values.name);
                        const update = {
                          method: endpoint.method,
                          url: endpoint.url,
                          ...(replaceName ? { name: resourceName(endpoint) } : {}),
                        };
                        if (replaceName)
                          nameSource.current = {
                            stored: endpoint.name,
                            display: resourceName(endpoint),
                          };
                        currentForm.setFieldsValue(update);
                        setValues((current) => ({ ...current, ...update }));
                      }}
                    />
                  </Form.Item>
                )}
              </Form.Item>
            </>
          )}
          <div className="form-actions resource-form-wide">
            <Button disabled={pending} onClick={() => setEditing(null)}>
              {t('roles:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {t('roles:saveChanges')}
            </Button>
          </div>
        </Form>
      </AppModal>
      <AppModal
        open={deleteTarget !== null && can('resources.delete')}
        title={t('resources:deleteNamed', { name: deleteTarget ? resourceName(deleteTarget) : '' })}
        description={t('resources:deleteConsequences')}
        busy={pending}
        onClose={() => setDeleteTarget(null)}
      >
        {error && <ErrorNotice message={error} />}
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
