import assert from 'node:assert/strict';
import test from 'node:test';
import {
  frontendResourceNodeSchema,
  refreshSessionSchema,
  sessionDeviceSchema,
  sessionSnapshotSchema,
} from '../src/index.js';

const resource = {
  id: '11',
  code: 'workspace',
  name: 'Workspace',
  type: 'menu',
  parentId: null,
  iconKey: 'layout-grid',
  sortOrder: 0,
  pageKey: 'workspace',
  path: '/workspace',
  actionKey: null,
  granted: true,
  children: [],
  method: 'GET',
  url: '/api/private',
  manageable: true,
  grantable: true,
};
const session = {
  id: '12',
  tokenRevision: 1,
  accessExpiresAt: '2026-10-17T00:15:00.000Z',
  refreshExpiresAt: '2026-10-24T00:00:00.000Z',
  absoluteExpiresAt: '2026-11-16T00:00:00.000Z',
};

test('session snapshot serializes only frontend user and terminal metadata', () => {
  const snapshot = sessionSnapshotSchema.parse({
    user: {
      id: '1',
      username: 'teacher',
      displayName: 'Teacher',
      isAdmin: false,
      roles: [
        { id: '2', code: 'teacher', name: 'Teacher', builtIn: true, resourceIds: ['api-id'] },
      ],
      resources: [resource],
      actionKeys: [],
      resourceIds: ['raw-api-id'],
      passwordHash: 'private-password',
      allowedEndpoints: ['GET /api/private'],
    },
    session: { ...session, accessHash: 'private-hash', refreshToken: 'private-refresh' },
    authorizationRevision: '3',
    accessToken: 'private-access',
  });
  assert.deepEqual(Object.keys(snapshot).sort(), ['authorizationRevision', 'session', 'user']);
  assert.deepEqual(Object.keys(snapshot.user).sort(), [
    'actionKeys',
    'displayName',
    'id',
    'isAdmin',
    'resources',
    'roles',
    'username',
  ]);
  assert.deepEqual(Object.keys(snapshot.user.roles[0]!).sort(), ['builtIn', 'code', 'id', 'name']);
  assert.deepEqual(Object.keys(snapshot.session).sort(), [
    'absoluteExpiresAt',
    'accessExpiresAt',
    'id',
    'refreshExpiresAt',
    'tokenRevision',
  ]);
  assert.deepEqual(Object.keys(snapshot.user.resources[0]!).sort(), [
    'actionKey',
    'children',
    'code',
    'granted',
    'iconKey',
    'id',
    'name',
    'pageKey',
    'parentId',
    'path',
    'sortOrder',
    'type',
  ]);
  const serialized = JSON.stringify(snapshot);
  for (const forbidden of [
    'method',
    'url',
    'manageable',
    'grantable',
    'resourceIds',
    'Hash',
    'Token',
    '/api/private',
    'private-',
  ])
    assert.equal(serialized.includes(forbidden), false, forbidden);
});

test('frontend resources reject API nodes at every tree level and preserve structural ancestors', () => {
  assert.equal(frontendResourceNodeSchema.safeParse({ ...resource, type: 'api' }).success, false);
  assert.equal(
    frontendResourceNodeSchema.safeParse({
      ...resource,
      children: [{ ...resource, id: '13', type: 'api', parentId: '11' }],
    }).success,
    false,
  );
  const tree = frontendResourceNodeSchema.parse({
    ...resource,
    granted: false,
    children: [{ ...resource, id: '13', parentId: '11' }],
  });
  assert.equal(tree.granted, false);
  assert.equal(tree.children[0]?.granted, true);
  assert.equal('url' in tree.children[0]!, false);
});

test('refresh accepts only a UUID operation ID; terminal lists omit credentials', () => {
  assert.equal(refreshSessionSchema.safeParse({ rotationId: 'not-a-uuid' }).success, false);
  const rotationId = '550e8400-e29b-41d4-a716-446655440000';
  assert.deepEqual(refreshSessionSchema.parse({ rotationId }), { rotationId });
  assert.equal(refreshSessionSchema.safeParse({ rotationId, token: 'secret' }).success, false);
  const device = sessionDeviceSchema.parse({
    id: session.id,
    current: true,
    createdAt: '2026-10-17T00:00:00.000Z',
    lastSeenAt: '2026-10-17T00:00:00.000Z',
    expiresAt: session.refreshExpiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    userAgent: 'Chrome',
    accessHash: 'private',
    refreshHash: 'private',
    logoutGeneration: 9,
  });
  assert.deepEqual(Object.keys(device).sort(), [
    'absoluteExpiresAt',
    'createdAt',
    'current',
    'expiresAt',
    'id',
    'lastSeenAt',
    'userAgent',
  ]);
});
