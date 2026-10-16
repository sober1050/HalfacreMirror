import type { FrontendResourceNode, ResourceNode } from '@halfacre/contracts';

import { flattenResources, resourceSelectionDependencies } from '@halfacre/contracts';
export { flattenResources } from '@halfacre/contracts';

export function pageResources(resources: readonly FrontendResourceNode[]): FrontendResourceNode[] {
  return flattenResources(resources).filter(
    (resource) => resource.type === 'menu' && resource.granted && resource.pageKey && resource.path,
  );
}

export function navigationResources(
  resources: readonly FrontendResourceNode[],
): FrontendResourceNode[] {
  return resources.flatMap((resource) => {
    if (resource.type !== 'group' && resource.type !== 'menu') return [];
    const children = navigationResources(resource.children);
    return resource.granted || children.length ? [{ ...resource, children }] : [];
  });
}

export function authorizationResources(resources: readonly ResourceNode[]): ResourceNode[] {
  return resources
    .filter((resource) => resource.type !== 'api')
    .map((resource) => ({ ...resource, children: authorizationResources(resource.children) }));
}

export function selectableResourceIds(resources: readonly ResourceNode[], ids: string[]): string[] {
  const apiIds = new Set(
    flattenResources(resources)
      .filter((resource) => resource.type === 'api')
      .map((resource) => resource.id),
  );
  return ids.filter((id) => !apiIds.has(id));
}

export function filterResourceTree(
  resources: readonly ResourceNode[],
  query: string,
  label: (resource: ResourceNode) => string = (resource) => resource.name,
): ResourceNode[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [...resources];
  const filter = (nodes: readonly ResourceNode[]): ResourceNode[] =>
    nodes.flatMap((node) => {
      if (`${label(node)} ${node.code}`.toLocaleLowerCase().includes(needle)) return [node];
      const children = filter(node.children);
      return children.length ? [{ ...node, children }] : [];
    });
  return filter(resources);
}

export function resourceAncestors(
  resources: readonly FrontendResourceNode[],
  id: string,
): string[] {
  for (const resource of resources) {
    if (resource.id === id) return [];
    if (flattenResources(resource.children).some((child) => child.id === id)) {
      return [resource.id, ...resourceAncestors(resource.children, id)];
    }
  }
  return [];
}

export function completeResourceSelection(resources: ResourceNode[], selected: string[]) {
  const catalog = flattenResources(resources);
  const grantable = new Set(catalog.filter((node) => node.grantable).map((node) => node.id));
  return resourceSelectionDependencies(catalog, selected).requiredIds.filter(
    (id) => selected.includes(id) || grantable.has(id),
  );
}

export function unavailableResourceIds(resources: ResourceNode[], selected: string[]) {
  const available = new Set(flattenResources(resources).map((node) => node.id));
  return selected.filter((id) => !available.has(id));
}

export function toggleResourceSelection(
  resources: ResourceNode[],
  selected: string[],
  id: string,
  checked: boolean,
  linked: boolean,
) {
  const node = flattenResources(resources).find((item) => item.id === id);
  if (!node?.grantable || node.type === 'api') return selected;
  const affected = (linked ? flattenResources([node]) : [node])
    .filter((item) => item.grantable && item.type !== 'api')
    .map((item) => item.id);
  const next = checked
    ? [...new Set([...selected, ...affected])]
    : selected.filter((key) => !affected.includes(key));
  return checked && linked ? completeResourceSelection(resources, next) : next;
}
