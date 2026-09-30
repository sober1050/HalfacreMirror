import { z } from 'zod';

export const menuIds = ['workspace', 'accounts', 'roles', 'authorization'] as const;
export type MenuId = (typeof menuIds)[number];
export type Permission =
  'accounts.read' | 'accounts.manage' | 'roles.read' | 'roles.manage' | 'roles.grant';

export interface MenuDefinition {
  id: MenuId;
  label: string;
  path: string;
  description: string;
  group: '工作空间' | '系统管理';
  permissions: Permission[];
}

// 首版采用菜单级授权：授予菜单，同时授予该功能明确列出的接口权限。
// 浏览器只负责展示，服务端仍在每次请求中校验独立的稳定权限码。
export const MENU_DEFINITIONS: MenuDefinition[] = [
  {
    id: 'workspace',
    label: '我的工作台',
    path: '/',
    description: '教师工具入口与个人账户概览',
    group: '工作空间',
    permissions: [],
  },
  {
    id: 'accounts',
    label: '账户管理',
    path: '/accounts',
    description: '创建、编辑、停用账户，分配角色与重置密码',
    group: '系统管理',
    permissions: ['accounts.read', 'accounts.manage'],
  },
  {
    id: 'roles',
    label: '角色管理',
    path: '/roles',
    description: '维护角色名称、说明与角色列表',
    group: '系统管理',
    permissions: ['roles.read', 'roles.manage'],
  },
  {
    id: 'authorization',
    label: '菜单授权',
    path: '/authorization',
    description: '为角色配置可访问菜单及其对应功能权限',
    group: '系统管理',
    permissions: ['roles.read', 'roles.grant'],
  },
];

export const passwordSchema = z.string().min(12, '密码至少 12 位').max(128, '密码最多 128 位');
export const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[a-zA-Z0-9_.-]+$/, '登录名仅支持字母、数字、点、下划线和短横线')
  .transform((value) => value.toLowerCase());
export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(128),
});
const listSearchSchema = z
  .string()
  .trim()
  .max(200, '搜索内容最多 200 字')
  .refine((value) => !value.includes('\0'), '搜索内容包含无效字符')
  .optional();
export const listRolesQuerySchema = z.strictObject({ search: listSearchSchema });
export const listAccountsQuerySchema = listRolesQuerySchema.extend({
  status: z.enum(['active', 'disabled']).optional(),
});
export const createAccountSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(60),
  password: passwordSchema,
  roleIds: z.array(z.string().uuid()).max(30),
});
export const updateAccountSchema = z.object({
  displayName: z.string().trim().min(1).max(60),
  status: z.enum(['active', 'disabled']),
  roleIds: z.array(z.string().uuid()).max(30),
});
export const createRoleSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z][a-z0-9_-]*$/),
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(200).default(''),
});
export const updateRoleSchema = createRoleSchema.omit({ code: true });
export const grantMenusSchema = z.object({ menuIds: z.array(z.enum(menuIds)).max(menuIds.length) });
export const resetPasswordSchema = z.object({ password: passwordSchema });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type ListAccountsQuery = z.infer<typeof listAccountsQuerySchema>;
export type ListRolesQuery = z.infer<typeof listRolesQuerySchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

export interface Role {
  id: string;
  code: string;
  name: string;
  description: string;
  builtIn: boolean;
  menuIds: MenuId[];
  accountCount: number;
}
export interface Account {
  id: string;
  username: string;
  displayName: string;
  status: 'active' | 'disabled';
  roleIds: string[];
  roleNames: string[];
  createdAt: string;
}
export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  roles: { id: string; code: string; name: string }[];
  menuIds: MenuId[];
  permissions: Permission[];
  isAdmin: boolean;
}
export interface ApiError {
  message: string;
  code: string;
}
export interface Success {
  ok: true;
}
