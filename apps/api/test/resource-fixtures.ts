import { resourceSelectionDependencies, type Resource } from '@halfacre/contracts';
/** Test fixture convenience: expands selected sample pages into their explicit stored grants. */
export function pageResourceIds(catalog: Resource[], pages: string[]): string[] {
  if (!pages.length) return [];
  const selected = new Set<string>();
  for (const key of new Set(['workspace', ...pages])) {
    if (key === 'authorization') {
      const grant = catalog.find((resource) => resource.actionKey === 'roles.grant');
      if (grant) selected.add(grant.id);
      continue;
    }
    const page = catalog.find((resource) => resource.pageKey === key);
    if (page) {
      selected.add(page.id);
      const children = new Set([page.id]);
      for (const parentId of children)
        for (const resource of catalog)
          if (
            resource.parentId === parentId &&
            resource.type !== 'api' &&
            (key !== 'roles' || resource.actionKey !== 'roles.grant')
          ) {
            children.add(resource.id);
            selected.add(resource.id);
          }
    }
  }
  return resourceSelectionDependencies(catalog, [...selected]).requiredIds;
}
export function selectedPages(catalog: Resource[], resourceIds: string[]): string[] {
  return catalog
    .filter((resource) => resource.pageKey && resourceIds.includes(resource.id))
    .map((resource) => resource.pageKey!);
}
