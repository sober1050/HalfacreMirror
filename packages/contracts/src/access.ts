import { z } from 'zod';

export const grantableMenuIds = [
  'workspace',
  'classes',
  'attendance',
  'random-roll-call',
  'accounts',
  'roles',
  'authorization',
] as const;
export const menuIds = [...grantableMenuIds, 'audit'] as const;
export type MenuId = (typeof menuIds)[number];
export const permissionIds = [
  'classes.read',
  'classes.manage',
  'attendance.read',
  'attendance.manage',
  'random-roll-call.use',
  'accounts.read',
  'accounts.manage',
  'roles.read',
  'roles.manage',
  'roles.grant',
] as const;
export type Permission = (typeof permissionIds)[number];
export const menuDefinitionSchema = z.object({
  id: z.enum(menuIds),
  label: z.string(),
  description: z.string(),
  path: z.string(),
  group: z.enum(['workspace', 'administration']),
  permissions: z.array(z.enum(permissionIds)),
  adminOnly: z.boolean().optional(),
});
export type MenuDefinition = z.infer<typeof menuDefinitionSchema>;
// Labels and descriptions are translation keys. Audit is never a grantable menu.
export const MENU_DEFINITIONS: MenuDefinition[] = [
  {
    id: 'workspace',
    label: 'navigation:workspace',
    description: 'navigation:workspaceDescription',
    path: '/',
    group: 'workspace',
    permissions: [],
  },
  {
    id: 'classes',
    label: 'navigation:classes',
    description: 'navigation:classesDescription',
    path: '/classes',
    group: 'workspace',
    permissions: ['classes.read', 'classes.manage'],
  },
  {
    id: 'attendance',
    label: 'navigation:attendance',
    description: 'navigation:attendanceDescription',
    path: '/attendance',
    group: 'workspace',
    permissions: ['attendance.read', 'attendance.manage'],
  },
  {
    id: 'random-roll-call',
    label: 'navigation:random-roll-call',
    description: 'navigation:random-roll-callDescription',
    path: '/random-roll-call',
    group: 'workspace',
    permissions: ['random-roll-call.use'],
  },
  {
    id: 'accounts',
    label: 'navigation:accounts',
    description: 'navigation:accountsDescription',
    path: '/accounts',
    group: 'administration',
    permissions: ['accounts.read', 'accounts.manage'],
  },
  {
    id: 'roles',
    label: 'navigation:roles',
    description: 'navigation:rolesDescription',
    path: '/roles',
    group: 'administration',
    permissions: ['roles.read', 'roles.manage'],
  },
  {
    id: 'authorization',
    label: 'navigation:authorization',
    description: 'navigation:authorizationDescription',
    path: '/authorization',
    group: 'administration',
    permissions: ['roles.read', 'roles.grant'],
  },
  {
    id: 'audit',
    label: 'navigation:audit',
    description: 'navigation:auditDescription',
    path: '/audit',
    group: 'administration',
    permissions: [],
    adminOnly: true,
  },
];
export const grantMenusSchema = z.object({
  menuIds: z.array(z.enum(grantableMenuIds)).max(grantableMenuIds.length),
});
