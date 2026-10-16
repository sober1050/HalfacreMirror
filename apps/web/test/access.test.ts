import { resourceTableRows } from '../src/pages/resources/model.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frontendResourceNodeSchema, type ResourceNode } from '@halfacre/contracts';
import {
  navigationResources,
  pageResources,
  resourceAncestors,
  toggleResourceSelection,
  completeResourceSelection,
  unavailableResourceIds,
  authorizationResources,
  selectableResourceIds,
  filterResourceTree,
} from '../src/common/access.ts';

function node(id: string, fields: Partial<ResourceNode> = {}): ResourceNode {
  return {
    id,
    code: id,
    name: id,
    type: 'menu',
    parentId: null,
    sortOrder: 0,
    iconKey: null,
    pageKey: null,
    path: null,
    actionKey: null,
    method: null,
    url: null,
    granted: true,
    grantable: true,
    manageable: true,
    children: [],
    ...fields,
  };
}

test('navigation keeps structural ancestors without granting their page; buttons never become links', () => {
  const child = node('2', {
    code: 'child',
    parentId: '1',
    pageKey: 'classes',
    path: '/custom/classes',
  });
  const tree = [
    frontendResourceNodeSchema.parse(
      node('1', {
        code: 'parent',
        granted: false,
        pageKey: 'workspace',
        path: '/hidden',
        children: [child, node('3', { code: 'button', type: 'button' })],
      }),
    ),
  ];
  assert.deepEqual(
    pageResources(tree).map((item) => item.id),
    ['2'],
  );
  assert.deepEqual(
    navigationResources(tree)[0]?.children.map((item) => item.id),
    ['2'],
  );
  assert.deepEqual(resourceAncestors(tree, '2'), ['1']);
  // Missing runtime APIs do not silently revoke an already granted page.
  assert.equal(pageResources(tree)[0]?.path, '/custom/classes');
});

test('independent selection stays exact; linked selection closes only grantable dependencies', () => {
  const api = node('api', {
    type: 'api',
    parentId: 'page',
    method: 'GET',
    url: '/api/example',
    grantable: false,
  });
  const action = node('action', { type: 'button', parentId: 'page' });
  const page = node('page', { pageKey: 'workspace', path: '/workspace', children: [action, api] });
  assert.deepEqual(toggleResourceSelection([page], [], 'action', true, false), ['action']);
  assert.deepEqual(toggleResourceSelection([page], [], 'action', true, true), ['action', 'page']);
  assert.deepEqual(completeResourceSelection([page], ['action']), ['action', 'page']);
  assert.deepEqual(toggleResourceSelection([page], ['page', 'action'], 'page', false, false), [
    'action',
  ]);
  assert.deepEqual(toggleResourceSelection([page], ['page', 'action'], 'page', false, true), []);
  assert.deepEqual(toggleResourceSelection([page], [], 'api', true, true), []);
});

test('deleted resource IDs remain in the authorization draft until explicitly removed', () => {
  const page = node('page', { pageKey: 'workspace', path: '/workspace' });
  const selected = ['deleted', 'page'];
  assert.deepEqual(unavailableResourceIds([page], selected), ['deleted']);
  assert.deepEqual(completeResourceSelection([page], selected), selected);
  assert.deepEqual(toggleResourceSelection([page], selected, 'page', false, true), ['deleted']);
  assert.deepEqual(toggleResourceSelection([page], ['deleted'], 'page', true, false), selected);
  assert.deepEqual(
    unavailableResourceIds(
      [page],
      selected.filter((id) => id !== 'deleted'),
    ),
    [],
  );
});

test('authorization hides API leaves and ignores existing API links without dropping unavailable IDs', () => {
  const api = node('api', { type: 'api', parentId: 'page', method: 'GET', url: '/api/example' });
  const action = node('action', { type: 'button', parentId: 'page' });
  const page = node('page', { pageKey: 'workspace', path: '/workspace', children: [api, action] });
  const original = ['page', 'api', 'unavailable'];
  assert.deepEqual(
    authorizationResources([page])[0]?.children.map((item) => item.id),
    ['action'],
  );
  assert.deepEqual(selectableResourceIds([page], original), ['page', 'unavailable']);
  assert.deepEqual(toggleResourceSelection([page], [], 'page', true, true), ['page', 'action']);
  assert.deepEqual(original, ['page', 'api', 'unavailable']);
});

test('resource search retains matching ancestors without changing the original catalog', () => {
  const wanted = node('create', {
    name: 'Create student',
    code: 'students.create',
    type: 'button',
  });
  const other = node('delete', { name: 'Delete student', type: 'button' });
  const original = [
    node('group', {
      name: 'Teaching',
      type: 'group',
      children: [node('page', { name: 'Classes', children: [wanted, other] })],
    }),
  ];
  const matching = filterResourceTree(original, 'STUDENTS.CREATE');
  assert.equal(matching[0]?.id, 'group');
  assert.equal(matching[0]?.children[0]?.id, 'page');
  assert.deepEqual(
    matching[0]?.children[0]?.children.map((item) => item.id),
    ['create'],
  );
  assert.equal(original[0]?.children[0]?.children.length, 2);
  assert.deepEqual(filterResourceTree(original, 'missing'), []);
  assert.equal(filterResourceTree(original, '')[0], original[0]);
});

test('resource table leaves omit the expansion field while retaining the source resource tree', () => {
  const leaf = node('api', { type: 'api' });
  const source = [node('page', { children: [leaf] })];
  const rows = resourceTableRows(source);
  assert.equal(rows[0]?.tableChildren?.length, 1);
  assert.equal(Object.hasOwn(rows[0]!.tableChildren![0]!, 'tableChildren'), false);
  assert.equal(Object.hasOwn(source[0]!, 'tableChildren'), false);
  assert.equal(rows[0]?.children, source[0]?.children);
  assert.deepEqual(leaf.children, []);
});
