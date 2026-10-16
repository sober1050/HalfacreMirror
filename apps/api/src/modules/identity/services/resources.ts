import type { AuthenticatedActor } from '../public.js';
import {
  ACTION_BINDINGS,
  API_NAMES,
  PAGE_BINDINGS,
  endpointKey,
  resourceSelectionDependencies,
  type Resource,
  type ResourceInput,
} from '@halfacre/contracts';
import type { Connection } from '../../../platform/database/client.js';
import { routeContracts } from '../../../platform/http/contracts.js';
import { ApiFailure, forbidden } from '../../../platform/http/errors.js';
import * as repository from '../repositories/repository.js';

export function endpointBindings() {
  return routeContracts
    .filter((route) => route.access === 'resource')
    .map(({ method, url }) => {
      const name = API_NAMES[endpointKey(method, url)];
      if (!name) throw new Error(`ROUTE_FUNCTION_NAME_REQUIRED:${method} ${url}`);
      return { name, method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url };
    });
}
export function validateResourceName(candidate: Resource) {
  if (
    candidate.type === 'api' &&
    candidate.url &&
    (candidate.name.toLowerCase() === candidate.url.toLowerCase() ||
      candidate.name.toLowerCase() ===
        endpointKey(candidate.method ?? '', candidate.url).toLowerCase())
  )
    throw new ApiFailure(400, 'INVALID_RESOURCE', { reason: 'apiName' });
}
export function validateResource(all: Resource[], candidate: Resource) {
  const invalid = (reason: string): never => {
    throw new ApiFailure(400, 'INVALID_RESOURCE', { reason });
  };
  const parent = candidate.parentId
    ? all.find((resource) => resource.id === candidate.parentId)
    : null;
  if (candidate.parentId && !parent) invalid('parent');
  const visited = new Set([candidate.id]);
  let ancestor = parent;
  while (ancestor) {
    if (visited.has(ancestor.id)) invalid('cycle');
    visited.add(ancestor.id);
    ancestor = ancestor.parentId
      ? all.find((resource) => resource.id === ancestor!.parentId)
      : null;
  }
  const parentTypes = {
    group: ['group'],
    menu: ['group', 'menu'],
    button: ['menu'],
    api: ['menu', 'button'],
  };
  if (
    parent
      ? !parentTypes[candidate.type].includes(parent.type)
      : !['group', 'menu'].includes(candidate.type)
  )
    invalid('parentType');
  const normalizedPath = candidate.path?.toLowerCase();
  if (candidate.type === 'menu') {
    if (
      Boolean(candidate.pageKey) !== Boolean(candidate.path) ||
      candidate.actionKey ||
      candidate.method ||
      candidate.url
    )
      invalid('menuFields');
    if (
      candidate.path &&
      (!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(candidate.path) ||
        ['/', '/login'].includes(normalizedPath!) ||
        normalizedPath === '/api' ||
        normalizedPath!.startsWith('/api/') ||
        normalizedPath === '/_system' ||
        normalizedPath!.startsWith('/_system/'))
    )
      invalid('path');
    if (candidate.pageKey && !PAGE_BINDINGS.some((page) => page.key === candidate.pageKey))
      invalid('page');
  } else if (candidate.type === 'button') {
    if (
      !candidate.actionKey ||
      candidate.pageKey ||
      candidate.path ||
      candidate.method ||
      candidate.url
    )
      invalid('buttonFields');
    const binding = ACTION_BINDINGS.find((action) => action.key === candidate.actionKey);
    if (!binding || parent?.pageKey !== binding.pageKey) invalid('actionPage');
  } else if (candidate.type === 'api') {
    if (candidate.iconKey) invalid('apiIcon');
    if (
      !candidate.method ||
      !candidate.url ||
      candidate.pageKey ||
      candidate.path ||
      candidate.actionKey
    )
      invalid('apiFields');
    if (
      !endpointBindings().some(
        (endpoint) => endpoint.method === candidate.method && endpoint.url === candidate.url,
      )
    )
      invalid('endpoint');
  } else if (
    candidate.pageKey ||
    candidate.path ||
    candidate.actionKey ||
    candidate.method ||
    candidate.url
  )
    invalid('groupFields');
  for (const other of all)
    if (other.id !== candidate.id) {
      if (
        other.code === candidate.code ||
        (normalizedPath && other.path?.toLowerCase() === normalizedPath) ||
        (candidate.pageKey && other.pageKey === candidate.pageKey) ||
        (candidate.actionKey && other.actionKey === candidate.actionKey) ||
        (candidate.type === 'api' &&
          other.type === 'api' &&
          candidate.parentId === other.parentId &&
          candidate.method === other.method &&
          candidate.url === other.url)
      )
        throw new ApiFailure(409, 'RESOURCE_CONFLICT');
    }
}
export function validateResourceGraph(all: Resource[]) {
  for (const resource of all) validateResource(all, resource);
}
export function descendants(all: Resource[], id: string): Resource[] {
  const ids = new Set([id]);
  for (const resourceId of ids)
    for (const resource of all) if (resource.parentId === resourceId) ids.add(resource.id);
  return all.filter((resource) => ids.has(resource.id));
}
function semanticKey(resource: Resource | ResourceInput) {
  if (resource.type === 'api') return endpointKey(resource.method ?? '', resource.url ?? '');
  if (resource.type === 'button') return `action:${resource.actionKey}`;
  if (resource.type === 'menu' && resource.pageKey) return `page:${resource.pageKey}`;
  return null;
}
export async function assertResourceScope(
  connection: Connection,
  actor: AuthenticatedActor,
  all: Resource[],
  before: Resource | null,
  candidate: Resource | null,
) {
  if (actor.isAdmin) return;
  const owned = repository.effectiveOwnedResourceIds(actor);
  const affected = before ? descendants(all, before.id) : [];
  if (affected.some((resource) => !owned.has(resource.id))) forbidden();
  if (candidate?.parentId && !owned.has(candidate.parentId)) forbidden();
  const changesAuthority =
    candidate &&
    (before
      ? (['type', 'parentId', 'pageKey', 'path', 'actionKey', 'method', 'url'] as const).some(
          (key) => before[key] !== candidate[key],
        )
      : candidate.type === 'api');
  if (changesAuthority) {
    const impactIds = new Set(
      affected.map((resource) => (resource.type === 'api' ? resource.parentId! : resource.id)),
    );
    impactIds.add(candidate!.type === 'api' ? candidate!.parentId! : candidate!.id);
    const roleIds = await repository.resourceRoleIds(connection, [...impactIds]);
    if (
      roleIds.length &&
      !repository
        .flattenResources(actor.resources)
        .some(
          (resource) =>
            resource.granted &&
            resource.type === 'api' &&
            resource.method === 'PUT' &&
            resource.url === '/api/roles/:id/resources',
        )
    )
      forbidden();
    for (const role of await repository.listRoles(connection, {}, roleIds))
      repository.assertManageableRole(actor, role);
  }
  if (candidate) {
    const key = semanticKey(candidate);
    if (key && !all.some((resource) => owned.has(resource.id) && semanticKey(resource) === key))
      forbidden();
  }
}
export function assertGrantSelection(all: Resource[], selectedIds: string[]) {
  const known = new Set(
    all.filter((resource) => resource.type !== 'api').map((resource) => resource.id),
  );
  if (selectedIds.some((id) => !known.has(id))) throw new ApiFailure(400, 'INVALID_RESOURCES');
  const dependency = resourceSelectionDependencies(all, selectedIds);
  if (dependency.missingIds.length || dependency.missingBindings.length)
    throw new ApiFailure(400, 'RESOURCE_DEPENDENCIES_REQUIRED', {
      missingIds: dependency.missingIds.join(','),
      missingBindings: dependency.missingBindings.join('; '),
    });
}
