import { z } from 'zod';
import { entityIdSchema } from './common.js';

export const resourceTypes = ['group', 'menu', 'button', 'api'] as const;
export const pageKeys = [
  'workspace',
  'classes',
  'attendance',
  'random-roll-call',
  'accounts',
  'roles',
  'resources',
  'audit',
] as const;
export type PageKey = (typeof pageKeys)[number];
export const actionKeys = [
  'classes.create',
  'classes.update',
  'classes.delete',
  'students.create',
  'students.update',
  'students.delete',
  'students.import',
  'students.export',
  'attendance.start',
  'attendance.update',
  'attendance.complete',
  'random-roll-call.draw',
  'random-roll-call.reset',
  'accounts.create',
  'accounts.update',
  'accounts.roles',
  'accounts.status',
  'accounts.reset-password',
  'accounts.sessions',
  'accounts.revoke-sessions',
  'roles.create',
  'roles.update',
  'roles.delete',
  'roles.grant',
  'resources.create',
  'resources.update',
  'resources.delete',
] as const;
export type ActionKey = (typeof actionKeys)[number];
export const httpMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof httpMethods)[number];
export type ResourceType = (typeof resourceTypes)[number];

export const iconKeys = [
  'folder',
  'layout-grid',
  'graduation-cap',
  'users',
  'user-round',
  'shield-check',
  'book-open',
  'clipboard-check',
  'shuffle',
  'settings',
  'plus',
  'pencil',
  'trash-2',
  'upload',
  'download',
  'play',
  'check',
  'search',
  'list',
  'key-round',
  'power',
  'file-text',
  'building-2',
  'circle-check',
  'rotate-ccw',
] as const;
export type IconKey = (typeof iconKeys)[number];
export const RESOURCE_PAGE_ICONS: Record<PageKey, IconKey> = {
  workspace: 'layout-grid',
  classes: 'graduation-cap',
  attendance: 'clipboard-check',
  'random-roll-call': 'shuffle',
  accounts: 'users',
  roles: 'shield-check',
  resources: 'folder',
  audit: 'file-text',
};
export const RESOURCE_ACTION_ICONS: Record<ActionKey, IconKey> = {
  'classes.create': 'plus',
  'classes.update': 'pencil',
  'classes.delete': 'trash-2',
  'students.create': 'plus',
  'students.update': 'pencil',
  'students.delete': 'trash-2',
  'students.import': 'upload',
  'students.export': 'download',
  'attendance.start': 'play',
  'attendance.update': 'pencil',
  'attendance.complete': 'check',
  'random-roll-call.draw': 'shuffle',
  'random-roll-call.reset': 'rotate-ccw',
  'accounts.create': 'plus',
  'accounts.update': 'pencil',
  'accounts.roles': 'shield-check',
  'accounts.status': 'power',
  'accounts.reset-password': 'key-round',
  'accounts.sessions': 'list',
  'accounts.revoke-sessions': 'power',
  'roles.create': 'plus',
  'roles.update': 'pencil',
  'roles.delete': 'trash-2',
  'roles.grant': 'shield-check',
  'resources.create': 'plus',
  'resources.update': 'pencil',
  'resources.delete': 'trash-2',
};
/** Function labels for real registered endpoints; URLs remain protocol data, never display names. */
export const API_NAMES: Record<string, string> = {
  'GET /api/accounts/:id/sessions': 'resources:apiNames.accountSessions',
  'DELETE /api/accounts/:id/sessions/:sessionId': 'resources:apiNames.accountSessionRevoke',
  'POST /api/accounts/:id/logout-all': 'resources:apiNames.accountSessionsRevoke',
  'GET /api/accounts': 'resources:apiNames.accountsList',
  'GET /api/accounts/page': 'resources:apiNames.accountsPage',
  'POST /api/accounts': 'resources:apiNames.accountCreate',
  'PATCH /api/accounts/:id': 'resources:apiNames.accountUpdate',
  'PUT /api/accounts/:id/roles': 'resources:apiNames.accountRoles',
  'PUT /api/accounts/:id/status': 'resources:apiNames.accountStatus',
  'POST /api/accounts/:id/reset-password': 'resources:apiNames.accountPassword',
  'GET /api/roles': 'resources:apiNames.rolesList',
  'GET /api/roles/page': 'resources:apiNames.rolesPage',
  'POST /api/roles': 'resources:apiNames.roleCreate',
  'PATCH /api/roles/:id': 'resources:apiNames.roleUpdate',
  'DELETE /api/roles/:id': 'resources:apiNames.roleDelete',
  'PUT /api/roles/:id/resources': 'resources:apiNames.roleResources',
  'GET /api/resources': 'resources:apiNames.resourcesTree',
  'GET /api/resource-bindings': 'resources:apiNames.resourceBindings',
  'POST /api/resources': 'resources:apiNames.resourceCreate',
  'PATCH /api/resources/:id': 'resources:apiNames.resourceUpdate',
  'DELETE /api/resources/:id': 'resources:apiNames.resourceDelete',
  'GET /api/classes': 'resources:apiNames.classesList',
  'GET /api/classes/:id': 'resources:apiNames.classDetail',
  'POST /api/classes': 'resources:apiNames.classCreate',
  'PATCH /api/classes/:id': 'resources:apiNames.classUpdate',
  'DELETE /api/classes/:id': 'resources:apiNames.classDelete',
  'GET /api/classes/:id/students': 'resources:apiNames.studentsRoster',
  'GET /api/classes/:id/students/page': 'resources:apiNames.studentsPage',
  'GET /api/classes/:id/students/:studentId': 'resources:apiNames.studentDetail',
  'POST /api/classes/:id/students': 'resources:apiNames.studentCreate',
  'POST /api/classes/:id/students/import': 'resources:apiNames.studentsImport',
  'PATCH /api/classes/:id/students/:studentId': 'resources:apiNames.studentUpdate',
  'DELETE /api/classes/:id/students/:studentId': 'resources:apiNames.studentDelete',
  'GET /api/attendance/classes': 'resources:apiNames.attendanceClasses',
  'GET /api/attendance': 'resources:apiNames.attendanceList',
  'GET /api/attendance/page': 'resources:apiNames.attendancePage',
  'GET /api/attendance/:id': 'resources:apiNames.attendanceDetail',
  'GET /api/attendance/:id/entries/page': 'resources:apiNames.attendanceEntries',
  'POST /api/attendance': 'resources:apiNames.attendanceStart',
  'PATCH /api/attendance/:id/entries/:entryId': 'resources:apiNames.attendanceUpdate',
  'POST /api/attendance/:id/complete': 'resources:apiNames.attendanceComplete',
  'GET /api/random-roll-call/classes': 'resources:apiNames.randomClasses',
  'GET /api/random-roll-call/classes/:classId/students': 'resources:apiNames.randomRoster',
  'GET /api/audit/events': 'resources:apiNames.auditEvents',
};

export const endpointBindingSchema = z.object({
  name: z.string().min(1).max(100),
  method: z.enum(httpMethods),
  url: z.string().min(1).max(240),
});
export type EndpointBinding = z.infer<typeof endpointBindingSchema>;
export const endpointKey = (method: string, url: string) => `${method.toUpperCase()} ${url}`;
const nullableText = z.string().trim().max(240).nullable().default(null);
export const resourceInputSchema = z.strictObject({
  code: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z][a-z0-9_.-]*$/),
  name: z.string().trim().min(1).max(100),
  type: z.enum(resourceTypes),
  parentId: entityIdSchema.nullable().default(null),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
  iconKey: z.enum(iconKeys).nullable().default(null),
  pageKey: z.enum(pageKeys).nullable().default(null),
  path: nullableText,
  actionKey: z.enum(actionKeys).nullable().default(null),
  method: z.enum(httpMethods).nullable().default(null),
  url: nullableText,
});
export const createResourceSchema = resourceInputSchema;
// PATCH replaces the editable definition, never its immutable ID or role associations.
export const updateResourceSchema = resourceInputSchema;
export type ResourceInput = z.infer<typeof resourceInputSchema>;
export const resourceSchema = resourceInputSchema.extend({ id: entityIdSchema }).strip();
export type Resource = z.infer<typeof resourceSchema>;
export type ResourceNode = Resource & {
  granted: boolean;
  grantable: boolean;
  manageable: boolean;
  children: ResourceNode[];
};
export const resourceNodeSchema: z.ZodType<ResourceNode> = z.lazy(() =>
  resourceSchema.extend({
    granted: z.boolean(),
    grantable: z.boolean(),
    manageable: z.boolean(),
    children: z.array(resourceNodeSchema),
  }),
);
export const resourceTreeSchema = z.array(resourceNodeSchema);
export const grantResourcesSchema = z.strictObject({
  resourceIds: z
    .array(entityIdSchema)
    .max(10_000)
    .refine((ids) => new Set(ids).size === ids.length),
});
export type GrantResourcesInput = z.infer<typeof grantResourcesSchema>;
export const pageBindingSchema = z.object({
  key: z.enum(pageKeys),
  name: z.string(),
  requiredApiKeys: z.array(z.string()),
});
export const actionBindingSchema = z.object({
  key: z.enum(actionKeys),
  pageKey: z.enum(pageKeys),
  name: z.string(),
  requiredApiKeys: z.array(z.string()),
});
export const resourceBindingsSchema = z.object({
  pages: z.array(pageBindingSchema),
  actions: z.array(actionBindingSchema),
  endpoints: z.array(endpointBindingSchema),
});
export type ResourceBindings = z.infer<typeof resourceBindingsSchema>;
export const PAGE_BINDINGS: ResourceBindings['pages'] = [
  { key: 'workspace', name: 'navigation:workspace', requiredApiKeys: [] },
  {
    key: 'classes',
    name: 'navigation:classes',
    requiredApiKeys: [
      'GET /api/classes',
      'GET /api/classes/:id',
      'GET /api/classes/:id/students/page',
      'GET /api/classes/:id/students/:studentId',
    ],
  },
  {
    key: 'attendance',
    name: 'navigation:attendance',
    requiredApiKeys: [
      'GET /api/attendance/classes',
      'GET /api/attendance',
      'GET /api/attendance/page',
      'GET /api/attendance/:id',
      'GET /api/attendance/:id/entries/page',
    ],
  },
  {
    key: 'random-roll-call',
    name: 'navigation:random-roll-call',
    requiredApiKeys: [
      'GET /api/random-roll-call/classes',
      'GET /api/random-roll-call/classes/:classId/students',
    ],
  },
  {
    key: 'accounts',
    name: 'navigation:accounts',
    requiredApiKeys: ['GET /api/accounts', 'GET /api/accounts/page'],
  },
  { key: 'roles', name: 'navigation:roles', requiredApiKeys: ['GET /api/roles/page'] },
  {
    key: 'resources',
    name: 'navigation:resources',
    requiredApiKeys: ['GET /api/resources', 'GET /api/resource-bindings'],
  },
  { key: 'audit', name: 'navigation:audit', requiredApiKeys: ['GET /api/audit/events'] },
];
export const ACTION_BINDINGS: ResourceBindings['actions'] = [
  {
    key: 'accounts.sessions',
    pageKey: 'accounts',
    name: 'accounts:sessions',
    requiredApiKeys: ['GET /api/accounts/:id/sessions'],
  },
  {
    key: 'accounts.revoke-sessions',
    pageKey: 'accounts',
    name: 'accounts:revokeSessions',
    requiredApiKeys: [
      'DELETE /api/accounts/:id/sessions/:sessionId',
      'POST /api/accounts/:id/logout-all',
    ],
  },
  {
    key: 'classes.create',
    pageKey: 'classes',
    name: 'common:create',
    requiredApiKeys: ['POST /api/classes'],
  },
  {
    key: 'classes.update',
    pageKey: 'classes',
    name: 'common:edit',
    requiredApiKeys: ['PATCH /api/classes/:id'],
  },
  {
    key: 'classes.delete',
    pageKey: 'classes',
    name: 'common:delete',
    requiredApiKeys: ['DELETE /api/classes/:id'],
  },
  {
    key: 'students.create',
    pageKey: 'classes',
    name: 'students:add',
    requiredApiKeys: ['POST /api/classes/:id/students'],
  },
  {
    key: 'students.update',
    pageKey: 'classes',
    name: 'students:edit',
    requiredApiKeys: ['PATCH /api/classes/:id/students/:studentId'],
  },
  {
    key: 'students.delete',
    pageKey: 'classes',
    name: 'students:delete',
    requiredApiKeys: ['DELETE /api/classes/:id/students/:studentId'],
  },
  {
    key: 'students.import',
    pageKey: 'classes',
    name: 'common:import',
    requiredApiKeys: ['POST /api/classes/:id/students/import'],
  },
  {
    key: 'students.export',
    pageKey: 'classes',
    name: 'common:export',
    requiredApiKeys: ['GET /api/classes/:id/students'],
  },
  {
    key: 'attendance.start',
    pageKey: 'attendance',
    name: 'attendance:start',
    requiredApiKeys: ['POST /api/attendance'],
  },
  {
    key: 'attendance.update',
    pageKey: 'attendance',
    name: 'common:edit',
    requiredApiKeys: ['PATCH /api/attendance/:id/entries/:entryId'],
  },
  {
    key: 'attendance.complete',
    pageKey: 'attendance',
    name: 'attendance:complete',
    requiredApiKeys: ['POST /api/attendance/:id/complete'],
  },
  {
    key: 'random-roll-call.draw',
    pageKey: 'random-roll-call',
    name: 'randomRollCall:draw',
    requiredApiKeys: [],
  },
  {
    key: 'random-roll-call.reset',
    pageKey: 'random-roll-call',
    name: 'randomRollCall:restart',
    requiredApiKeys: [],
  },
  {
    key: 'accounts.create',
    pageKey: 'accounts',
    name: 'common:create',
    requiredApiKeys: ['POST /api/accounts', 'GET /api/roles'],
  },
  {
    key: 'accounts.update',
    pageKey: 'accounts',
    name: 'common:edit',
    requiredApiKeys: ['PATCH /api/accounts/:id'],
  },
  {
    key: 'accounts.roles',
    pageKey: 'accounts',
    name: 'accounts:roles',
    requiredApiKeys: ['PUT /api/accounts/:id/roles', 'GET /api/roles'],
  },
  {
    key: 'accounts.status',
    pageKey: 'accounts',
    name: 'accounts:status',
    requiredApiKeys: ['PUT /api/accounts/:id/status'],
  },
  {
    key: 'accounts.reset-password',
    pageKey: 'accounts',
    name: 'accounts:resetPassword',
    requiredApiKeys: ['POST /api/accounts/:id/reset-password'],
  },
  {
    key: 'roles.create',
    pageKey: 'roles',
    name: 'common:create',
    requiredApiKeys: ['POST /api/roles'],
  },
  {
    key: 'roles.update',
    pageKey: 'roles',
    name: 'common:edit',
    requiredApiKeys: ['PATCH /api/roles/:id'],
  },
  {
    key: 'roles.delete',
    pageKey: 'roles',
    name: 'common:delete',
    requiredApiKeys: ['DELETE /api/roles/:id'],
  },
  {
    key: 'roles.grant',
    pageKey: 'roles',
    name: 'roles:authorize',
    requiredApiKeys: ['PUT /api/roles/:id/resources', 'GET /api/resources'],
  },
  {
    key: 'resources.create',
    pageKey: 'resources',
    name: 'common:create',
    requiredApiKeys: ['POST /api/resources'],
  },
  {
    key: 'resources.update',
    pageKey: 'resources',
    name: 'common:edit',
    requiredApiKeys: ['PATCH /api/resources/:id'],
  },
  {
    key: 'resources.delete',
    pageKey: 'resources',
    name: 'common:delete',
    requiredApiKeys: ['DELETE /api/resources/:id'],
  },
];

export function flattenResources<T extends { children: T[] }>(nodes: readonly T[]): T[] {
  return nodes.flatMap((node) => [node, ...flattenResources(node.children)]);
}

/** Builds presentation structure only. A structural ancestor is never implicitly granted. */
export function toResourceTree(
  resources: readonly Resource[],
  flags: (
    resource: Resource,
  ) => Pick<ResourceNode, 'granted' | 'grantable' | 'manageable'> = () => ({
    granted: false,
    grantable: false,
    manageable: false,
  }),
): ResourceNode[] {
  const nodes = new Map(
    resources.map((resource) => [
      resource.id,
      { ...resource, ...flags(resource), children: [] } as ResourceNode,
    ]),
  );
  const roots: ResourceNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (list: ResourceNode[]) => {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
    for (const node of list) sort(node.children);
  };
  sort(roots);
  return roots;
}

/** Used only when editing/saving a role, never to hide or mutate existing grants at runtime. */
export function resourceSelectionDependencies(
  resources: readonly Resource[],
  selectedIds: readonly string[],
) {
  const byId = new Map(resources.map((resource) => [resource.id, resource]));
  const required = new Set(selectedIds.filter((id) => byId.get(id)?.type !== 'api'));
  const incompleteResourceIds = new Set<string>();
  const missingBindings = new Set<string>();
  for (const id of required) {
    const resource = byId.get(id);
    if (!resource) continue;
    if (resource.parentId) required.add(resource.parentId);
    if (resource.type !== 'menu' && resource.type !== 'button') continue;
    const children = resources.filter((child) => child.parentId === id && child.type === 'api');
    const binding =
      resource.type === 'menu'
        ? PAGE_BINDINGS.find((page) => page.key === resource.pageKey)
        : ACTION_BINDINGS.find((action) => action.key === resource.actionKey);
    for (const api of binding?.requiredApiKeys ?? [])
      if (!children.some((child) => endpointKey(child.method ?? '', child.url ?? '') === api)) {
        missingBindings.add(`${resource.code}: ${api}`);
        incompleteResourceIds.add(resource.id);
      }
  }
  return {
    requiredIds: [...required],
    missingIds: [...required].filter((id) => !selectedIds.includes(id)),
    missingBindings: [...missingBindings],
    incompleteResourceIds: [...incompleteResourceIds],
  };
}

/** APIs inherit only their direct menu/button; literal API IDs never confer execution authority. */
export function effectiveResourceIds(
  resources: readonly Resource[],
  rawIds: readonly string[],
): Set<string> {
  const explicit = new Set(rawIds);
  const grantedParents = new Set(
    resources
      .filter((resource) => resource.type !== 'api' && explicit.has(resource.id))
      .map((resource) => resource.id),
  );
  const apiParents = new Set(
    resources
      .filter(
        (resource) =>
          (resource.type === 'menu' || resource.type === 'button') &&
          grantedParents.has(resource.id),
      )
      .map((resource) => resource.id),
  );
  return new Set(
    resources
      .filter((resource) =>
        resource.type === 'api'
          ? resource.parentId !== null && apiParents.has(resource.parentId)
          : grantedParents.has(resource.id),
      )
      .map((resource) => resource.id),
  );
}

export type ResourceTemplate = Omit<ResourceInput, 'parentId'> & { parentCode: string | null };
const template = (
  code: string,
  name: string,
  type: ResourceType,
  parentCode: string | null,
  sortOrder: number,
  extra: Partial<ResourceTemplate> = {},
): ResourceTemplate => ({
  code,
  name,
  type,
  parentCode,
  sortOrder,
  iconKey: null,
  pageKey: null,
  path: null,
  actionKey: null,
  method: null,
  url: null,
  ...extra,
});
/** Fresh-database seed only; never merge these definitions or grants into an existing catalog. */
export const DEFAULT_RESOURCE_TEMPLATES: ResourceTemplate[] = [
  template('group.workspace', 'navigation:groups.workspace', 'group', null, 0, {
    iconKey: 'layout-grid',
  }),
  template('group.administration', 'navigation:administration', 'group', null, 1, {
    iconKey: 'settings',
  }),
];
for (const [index, page] of PAGE_BINDINGS.entries()) {
  const pageCode = `page.${page.key}`;
  DEFAULT_RESOURCE_TEMPLATES.push(
    template(
      pageCode,
      page.name,
      'menu',
      index < 4 ? 'group.workspace' : 'group.administration',
      index,
      {
        pageKey: page.key,
        iconKey: RESOURCE_PAGE_ICONS[page.key],
        path: `/${page.key}`,
      },
    ),
  );
  for (const [apiIndex, key] of page.requiredApiKeys.entries()) {
    const [method, url] = key.split(' ') as [EndpointBinding['method'], string];
    DEFAULT_RESOURCE_TEMPLATES.push(
      template(`${pageCode}.api.${apiIndex}`, API_NAMES[key]!, 'api', pageCode, apiIndex, {
        method,
        url,
      }),
    );
  }
  for (const [actionIndex, action] of ACTION_BINDINGS.filter(
    (item) => item.pageKey === page.key,
  ).entries()) {
    const actionCode = `action.${action.key}`;
    DEFAULT_RESOURCE_TEMPLATES.push(
      template(actionCode, action.name, 'button', pageCode, 100 + actionIndex, {
        actionKey: action.key,
        iconKey: RESOURCE_ACTION_ICONS[action.key],
      }),
    );
    for (const [apiIndex, key] of action.requiredApiKeys.entries()) {
      const [method, url] = key.split(' ') as [EndpointBinding['method'], string];
      DEFAULT_RESOURCE_TEMPLATES.push(
        template(`${actionCode}.api.${apiIndex}`, API_NAMES[key]!, 'api', actionCode, apiIndex, {
          method,
          url,
        }),
      );
    }
  }
}
