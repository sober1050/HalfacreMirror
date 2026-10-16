import type { ResourceNode } from '@halfacre/contracts';

export type ResourceTableRow = ResourceNode & { tableChildren?: ResourceTableRow[] };

/** The native table treats an empty children array as expandable. Keep that concern out of contracts. */
export function resourceTableRows(resources: ResourceNode[]): ResourceTableRow[] {
  return resources.map((resource) => ({
    ...resource,
    ...(resource.children.length ? { tableChildren: resourceTableRows(resource.children) } : {}),
  }));
}
