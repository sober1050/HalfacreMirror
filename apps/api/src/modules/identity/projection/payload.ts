import type { Resource } from '@halfacre/contracts';

export interface ProjectionAccount {
  id: string;
  username: string;
  displayName: string;
  status: 'active' | 'disabled';
  roleIds: string[];
  credentialRevision: number;
}
export interface ProjectionRole {
  id: string;
  code: string;
  name: string;
  builtIn: boolean;
  resourceIds: string[];
}
export interface SessionRevocation {
  accountId: string;
  sessionId?: string;
}
export interface ProjectionDelta {
  accounts: Record<string, ProjectionAccount | null>;
  roles: Record<string, ProjectionRole | null>;
  resources: Record<string, Resource | null>;
  endpoints: Record<string, string[] | null>;
  revocations: SessionRevocation[];
}
export interface ProjectionChange {
  accountIds?: string[];
  roleIds?: string[];
  resourceIds?: string[];
  previousResources?: Resource[];
  revocations?: SessionRevocation[];
}

export const endpointKey = (resource: Pick<Resource, 'method' | 'url'>): string | undefined =>
  resource.method && resource.url ? `${resource.method} ${resource.url}` : undefined;

/** The endpoint only inherits a live direct menu/button; historical literal API grants never count. */
export function endpointParents(catalog: Resource[], target: string): string[] {
  const parents = new Map(catalog.map((resource) => [resource.id, resource]));
  return [
    ...new Set(
      catalog
        .filter((resource) => resource.type === 'api' && endpointKey(resource) === target)
        .flatMap((resource) => {
          const parent = resource.parentId ? parents.get(resource.parentId) : undefined;
          return parent && (parent.type === 'menu' || parent.type === 'button') ? [parent.id] : [];
        }),
    ),
  ].sort();
}
