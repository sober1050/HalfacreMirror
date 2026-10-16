import { z } from 'zod';
import {
  entityIdSchema,
  listSearchSchema,
  pageResultSchema,
  paginationQueryShape,
  sortQuerySchema,
  utcInstantSchema,
} from './common.js';
import { actionKeys, resourceNodeSchema } from './access.js';

export const passwordSchema = z.string().min(12).max(128);
export const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[a-zA-Z0-9_.-]+$/)
  .transform((value) => value.toLowerCase());
export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(128),
});
export const listRolesQuerySchema = z.strictObject({ search: listSearchSchema });
export const listAccountsQuerySchema = listRolesQuerySchema.extend({
  status: z.enum(['active', 'disabled']).optional(),
});
export const listAccountsPageQuerySchema = listAccountsQuerySchema.extend({
  ...paginationQueryShape,
  sort: sortQuerySchema(['teacher', 'roles', 'status', 'createdAt']),
});
export const listRolesPageQuerySchema = listRolesQuerySchema.extend({
  ...paginationQueryShape,
  sort: sortQuerySchema(['role', 'description', 'accounts']),
});
export const createAccountSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(60),
  password: passwordSchema,
  roleIds: z.array(entityIdSchema).max(30),
});
export const updateAccountSchema = z.strictObject({
  displayName: z.string().trim().min(1).max(60),
});
export const updateAccountRolesSchema = z.strictObject({
  roleIds: z.array(entityIdSchema).max(30),
});
export const updateAccountStatusSchema = z.strictObject({
  status: z.enum(['active', 'disabled']),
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
export const resetPasswordSchema = z.object({ password: passwordSchema });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});
export const roleSummarySchema = z.object({
  id: entityIdSchema,
  code: z.string(),
  name: z.string(),
  builtIn: z.boolean(),
});
export const roleSchema = roleSummarySchema.extend({
  description: z.string(),
  resourceIds: z.array(entityIdSchema),
  accountCount: z.number().int().nonnegative(),
  manageable: z.boolean(),
  assignable: z.boolean(),
});
export const accountSchema = z.object({
  id: entityIdSchema,
  username: z.string(),
  displayName: z.string(),
  status: z.enum(['active', 'disabled']),
  roleIds: z.array(entityIdSchema),
  roles: z.array(roleSummarySchema),
  createdAt: utcInstantSchema,
  manageable: z.boolean(),
});
export const accountsPageSchema = pageResultSchema(accountSchema);
export const rolesPageSchema = pageResultSchema(roleSchema);
export const sessionUserSchema = z.object({
  id: entityIdSchema,
  username: z.string(),
  displayName: z.string(),
  roles: z.array(roleSummarySchema),
  resourceIds: z.array(entityIdSchema),
  resources: z.array(resourceNodeSchema),
  actionKeys: z.array(z.enum(actionKeys)),
  isAdmin: z.boolean(),
});
export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type UpdateAccountRolesInput = z.infer<typeof updateAccountRolesSchema>;
export type UpdateAccountStatusInput = z.infer<typeof updateAccountStatusSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
export type ListAccountsQuery = z.infer<typeof listAccountsQuerySchema>;
export type ListRolesQuery = z.infer<typeof listRolesQuerySchema>;
export type ListAccountsPageQuery = z.infer<typeof listAccountsPageQuerySchema>;
export type ListRolesPageQuery = z.infer<typeof listRolesPageQuerySchema>;
export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
export type RoleSummary = z.infer<typeof roleSummarySchema>;
export type Role = z.infer<typeof roleSchema>;
export type Account = z.infer<typeof accountSchema>;
export type SessionUser = z.infer<typeof sessionUserSchema>;
