import {
  ACTION_BINDINGS,
  effectiveResourceIds,
  DEFAULT_RESOURCE_TEMPLATES,
  PAGE_BINDINGS,
  pageKeys,
  toResourceTree,
  type PageKey,
  type Resource,
  type ResourceBindings,
  type SessionUser,
  type SessionSnapshot,
  type ResourceNode,
  type FrontendResourceNode,
  frontendResourceNodeSchema,
} from '../../packages/contracts/src/index';

const ids = new Map(
  DEFAULT_RESOURCE_TEMPLATES.map((resource, index) => [
    resource.code,
    String(930000000000000000n + BigInt(index)),
  ]),
);

export const fixtureResources: Resource[] = DEFAULT_RESOURCE_TEMPLATES.map(
  ({ parentCode, ...resource }) => ({
    ...resource,
    id: ids.get(resource.code)!,
    parentId: parentCode ? ids.get(parentCode)! : null,
  }),
);

export const fixtureResourceBindings: ResourceBindings = {
  pages: PAGE_BINDINGS,
  actions: ACTION_BINDINGS,
  endpoints: [
    ...new Map(
      fixtureResources.flatMap((resource) =>
        resource.method && resource.url
          ? [
              [
                `${resource.method} ${resource.url}`,
                { method: resource.method, url: resource.url, name: resource.name },
              ] as const,
            ]
          : [],
      ),
    ).values(),
  ],
};

export function resourceIdsForPages(pages: readonly PageKey[] = pageKeys): string[] {
  const byId = new Map(fixtureResources.map((resource) => [resource.id, resource]));
  return fixtureResources
    .filter((resource) => {
      if (resource.type === 'api') return false;
      if (resource.type === 'group') return true;
      let current: Resource | undefined = resource;
      while (current) {
        if (current.pageKey) return pages.includes(current.pageKey);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      return false;
    })
    .map((resource) => resource.id);
}

export function fixtureResourceTree(resources: readonly Resource[], rawIds: readonly string[]) {
  const effective = effectiveResourceIds(resources, rawIds);
  return toResourceTree(resources, (resource) => ({
    granted: effective.has(resource.id),
    grantable: resource.type !== 'api' && effective.has(resource.id),
    manageable: effective.has(resource.id),
  }));
}

/** Session fixtures keep raw role IDs separate from runtime API inheritance. */
export function fixtureAccess(
  pages: readonly PageKey[] = pageKeys,
): Pick<SessionUser, 'resources' | 'actionKeys'> {
  const rawIds = resourceIdsForPages(pages);
  const effective = effectiveResourceIds(fixtureResources, rawIds);
  const resources = fixtureResources.filter((resource) => effective.has(resource.id));
  return {
    resources: frontendTree(fixtureResourceTree(resources, rawIds)),
    actionKeys: resources.flatMap((resource) => (resource.actionKey ? [resource.actionKey] : [])),
  };
}

/** Browser contracts intentionally omit every API node and backend-only field. */
export function frontendTree(
  nodes: readonly (ResourceNode | FrontendResourceNode)[],
): FrontendResourceNode[] {
  return nodes.flatMap((node) =>
    node.type === 'api'
      ? []
      : [frontendResourceNodeSchema.parse({ ...node, children: frontendTree(node.children) })],
  );
}

export function sessionSnapshot(user: SessionUser): SessionSnapshot {
  return {
    user: { ...user, resources: frontendTree(user.resources) },
    authorizationRevision: '1',
    session: {
      id: user.id,
      tokenRevision: 1,
      accessExpiresAt: new Date(Date.now() + 900_000).toISOString(),
      refreshExpiresAt: new Date(Date.now() + 604_800_000).toISOString(),
      absoluteExpiresAt: new Date(Date.now() + 2_592_000_000).toISOString(),
    },
  };
}
