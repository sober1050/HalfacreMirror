import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  ACTION_BINDINGS,
  API_NAMES,
  effectiveResourceIds,
  DEFAULT_RESOURCE_TEMPLATES,
  PAGE_BINDINGS,
  actionKeys,
  endpointKey,
  flattenResources,
  resourceInputSchema,
  resourceNodeSchema,
  resourceSchema,
  resourceSelectionDependencies,
  resourceTreeSchema,
  sessionUserSchema,
  toResourceTree,
  updateAccountSchema,
  updateAccountRolesSchema,
  updateAccountStatusSchema,
  updateResourceSchema,
  type Resource,
} from '../src/index.js';

const ids = new Map(
  DEFAULT_RESOURCE_TEMPLATES.map((item, index) => [item.code, String(index + 1)]),
);
const resources: Resource[] = DEFAULT_RESOURCE_TEMPLATES.map(({ parentCode, ...item }) => ({
  ...item,
  id: ids.get(item.code)!,
  parentId: parentCode ? ids.get(parentCode)! : null,
}));
const byCode = (code: string) => resources.find((item) => item.code === code)!;

test('blank resource bindings normalize to null in writes and existing session responses', () => {
  for (const schema of [resourceInputSchema, updateResourceSchema]) {
    for (const value of [undefined, null, '', ' \t\n ', '\u3000']) {
      const parsed = schema.parse({
        code: 'directory.blank',
        name: 'Directory',
        type: 'menu',
        path: value,
        url: value,
      });
      assert.equal(parsed.path, null);
      assert.equal(parsed.url, null);
    }
    assert.equal(
      schema.parse({
        code: 'page.custom',
        name: 'Page',
        type: 'menu',
        path: ' /custom ',
      }).path,
      '/custom',
    );
    assert.equal(z.toJSONSchema(schema, { io: 'input' }).type, 'object');
  }
  const resource = {
    ...byCode('group.workspace'),
    path: '',
    url: '',
  };
  assert.equal(resourceSchema.parse(resource).path, null);
  assert.equal(resourceSchema.parse(resource).url, null);
  const user = sessionUserSchema.parse({
    id: '1',
    username: 'admin',
    displayName: 'Admin',
    roles: [],
    actionKeys: [],
    isAdmin: true,
    resources: [{ ...resource, granted: true, children: [] }],
  });
  assert.equal(user.resources[0]?.path, null);
  assert.equal(z.toJSONSchema(resourceSchema).type, 'object');
});

test('the initial catalog has unique resources, complete bindings, and legal positive IDs', () => {
  assert.equal(new Set(resources.map((item) => item.code)).size, resources.length);
  assert.equal(new Set(ACTION_BINDINGS.map((item) => item.key)).size, actionKeys.length);
  assert.equal(
    new Set(resources.filter((item) => item.pageKey).map((item) => item.pageKey)).size,
    PAGE_BINDINGS.length,
  );
  assert.deepEqual(
    resourceSelectionDependencies(
      resources,
      resources.map((item) => item.id),
    ).missingBindings,
    [],
  );
  assert.deepEqual(
    resourceSelectionDependencies(
      resources,
      resources.map((item) => item.id),
    ).missingIds,
    [],
  );
  assert.equal(resourceTreeSchema.safeParse(toResourceTree(resources)).success, true);
});

test('selecting a page requires its parent, while API grants stay derived', () => {
  const page = byCode('page.classes');
  const selection = resourceSelectionDependencies(resources, [page.id]);
  assert.ok(selection.requiredIds.includes(page.parentId!));
  assert.ok(
    resources
      .filter((item) => item.parentId === page.id && item.type === 'api')
      .every((item) => !selection.requiredIds.includes(item.id)),
  );
  assert.equal(selection.requiredIds.includes(byCode('action.classes.create').id), false);
  assert.deepEqual(selection.missingBindings, []);
});

test('a button selection contains its page and ancestors, and derives its APIs', () => {
  const action = byCode('action.accounts.create');
  const selected = [action.id];
  const snapshot = [...selected];
  const result = resourceSelectionDependencies(resources, selected);
  assert.deepEqual(selected, snapshot);
  assert.ok(result.requiredIds.includes(byCode('page.accounts').id));
  assert.ok(result.requiredIds.includes(byCode('group.administration').id));
  for (const key of ['POST /api/accounts', 'GET /api/roles'])
    assert.ok(
      [...effectiveResourceIds(resources, result.requiredIds)].some((id) => {
        const item = resources.find((entry) => entry.id === id)!;
        return (
          item.parentId === action.id && endpointKey(item.method ?? '', item.url ?? '') === key
        );
      }),
    );
  assert.equal(result.requiredIds.includes(byCode('action.accounts.roles').id), false);
  assert.deepEqual(resourceSelectionDependencies(resources, result.requiredIds).missingIds, []);
});

test('new API children neither change stored selections nor hide already granted resources', () => {
  const page = byCode('page.classes');
  const oldIds = resourceSelectionDependencies(resources, [page.id]).requiredIds;
  const oldSnapshot = [...oldIds];
  const newApi: Resource = {
    ...byCode('page.classes.api.0'),
    id: '99999',
    code: 'new.api',
    name: 'new API',
    method: 'GET',
    url: '/api/new',
  };
  const catalog = [...resources, newApi];
  const effective = effectiveResourceIds(catalog, oldIds);
  const tree = toResourceTree(catalog, (item) => ({
    granted: effective.has(item.id),
    grantable: true,
    manageable: true,
  }));
  assert.equal(flattenResources(tree).find((item) => item.id === page.id)?.granted, true);
  assert.equal(flattenResources(tree).find((item) => item.id === newApi.id)?.granted, true);
  assert.deepEqual(oldIds, oldSnapshot);
  assert.equal(
    resourceSelectionDependencies(catalog, oldIds).missingIds.includes(newApi.id),
    false,
  );
  assert.equal(oldIds.includes(newApi.id), false);
});

test('resource rebindings keep the ID selection and report missing code dependencies only on validation', () => {
  const node = byCode('action.accounts.create.api.0');
  const selected = resourceSelectionDependencies(resources, [
    byCode('action.accounts.create').id,
  ]).requiredIds;
  const edited = resources.map((item) =>
    item.id === node.id ? { ...item, method: 'DELETE' as const, url: '/api/classes/:id' } : item,
  );
  const effective = effectiveResourceIds(edited, selected);
  const tree = toResourceTree(edited, (item) => ({
    granted: effective.has(item.id),
    grantable: false,
    manageable: false,
  }));
  assert.equal(flattenResources(tree).find((item) => item.id === node.id)?.granted, true);
  assert.ok(
    resourceSelectionDependencies(edited, selected).missingBindings.includes(
      'action.accounts.create: POST /api/accounts',
    ),
  );
});

test('navigation scaffolding does not implicitly grant ancestor pages', () => {
  const nodes = toResourceTree(resources, (item) => ({
    granted: item.id === byCode('action.students.export').id,
    grantable: false,
    manageable: false,
  }));
  const page = flattenResources(nodes).find((item) => item.code === 'page.classes')!;
  assert.equal(page.granted, false);
  assert.equal(page.children.find((item) => item.code === 'action.students.export')?.granted, true);
});

test('account endpoint schemas reject fields belonging to a different capability', () => {
  assert.deepEqual(updateAccountSchema.parse({ displayName: ' Teacher ' }), {
    displayName: 'Teacher',
  });
  assert.deepEqual(updateAccountRolesSchema.parse({ roleIds: ['1'] }), { roleIds: ['1'] });
  assert.deepEqual(updateAccountStatusSchema.parse({ status: 'disabled' }), { status: 'disabled' });
  assert.equal(
    updateAccountSchema.safeParse({ displayName: 'Teacher', status: 'disabled' }).success,
    false,
  );
  assert.equal(
    updateAccountRolesSchema.safeParse({ roleIds: ['1'], displayName: 'Teacher' }).success,
    false,
  );
  assert.equal(
    updateAccountStatusSchema.safeParse({ status: 'active', roleIds: ['1'] }).success,
    false,
  );
});

test('resource schemas reject unsupported bindings and emit recursive response JSON schemas', () => {
  const input = { code: 'custom', name: 'Custom', type: 'menu' };
  assert.equal(resourceInputSchema.parse(input).parentId, null);
  assert.equal(resourceInputSchema.safeParse({ ...input, id: '1' }).success, false);
  const node = toResourceTree(resources)[0]!;
  assert.equal('children' in resourceSchema.parse(node), false);
  assert.equal('granted' in resourceSchema.parse(node), false);
  assert.equal(
    resourceInputSchema.safeParse({ ...input, pageKey: '../../arbitrary' }).success,
    false,
  );
  assert.equal(resourceInputSchema.safeParse({ ...input, actionKey: 'unknown' }).success, false);
  for (const schema of [resourceNodeSchema, sessionUserSchema]) assert.ok(z.toJSONSchema(schema));
});

test('frontend sessions omit raw resource IDs and deleted definitions', () => {
  const user = sessionUserSchema.parse({
    id: '1',
    username: 'teacher',
    displayName: 'Teacher',
    roles: [],
    resourceIds: ['99999'],
    resources: [],
    actionKeys: [],
    isAdmin: false,
  });
  assert.equal('resourceIds' in user, false);
  assert.deepEqual(user.resources, []);
  assert.deepEqual(user.actionKeys, []);
});

test('API authority follows only an explicitly granted direct menu or button', () => {
  const page = byCode('page.classes');
  const button = byCode('action.classes.create');
  const api = resources.find((node) => node.parentId === button.id && node.type === 'api')!;
  const baseApi = byCode('page.classes.api.0');
  assert.equal(effectiveResourceIds(resources, [api.id]).has(api.id), false);
  assert.equal(effectiveResourceIds(resources, [page.id]).has(api.id), false);
  assert.equal(effectiveResourceIds(resources, [button.id]).has(api.id), true);
  assert.equal(effectiveResourceIds(resources, [page.id]).has(baseApi.id), true);
  assert.equal(effectiveResourceIds(resources, [page.parentId!]).has(baseApi.id), false);
  const moved = resources.map((node) =>
    node.id === api.id ? { ...node, parentId: byCode('action.classes.delete').id } : node,
  );
  assert.equal(effectiveResourceIds(moved, [button.id, api.id]).has(api.id), false);
  assert.equal(
    effectiveResourceIds(
      resources.filter((node) => node.id !== button.id),
      [button.id, api.id],
    ).has(api.id),
    false,
  );
});

test('resource icons use the registered set and API seeds have functional display names', () => {
  assert.equal(
    resourceInputSchema.parse({
      code: 'group.custom',
      name: 'Group',
      type: 'group',
      iconKey: 'folder',
    }).iconKey,
    'folder',
  );
  assert.equal(
    resourceInputSchema.safeParse({
      code: 'group.custom',
      name: 'Group',
      type: 'group',
      iconKey: '<svg/>',
    }).success,
    false,
  );
  for (const resource of resources.filter((node) => node.type === 'api')) {
    assert.equal(resource.iconKey, null);
    assert.equal(resource.name, API_NAMES[endpointKey(resource.method!, resource.url!)]);
    assert.doesNotMatch(resource.name, /\/api\//);
  }
});
