import type { Role, CreateRoleInput, UpdateRoleInput, MenuId, Success } from '@halfacre/contracts';
import { request } from './client';
import { withQuery } from './paths';
export const rolesPath = (query?: URLSearchParams) => withQuery('/roles', query);
export const rolesPagePath = (query?: URLSearchParams) => withQuery('/roles/page', query);
export const menusPath = '/menus';
export const rolesApi = {
  create: (body: CreateRoleInput) => request<Role>('/roles', { method: 'POST', body }),
  update: (id: string, body: UpdateRoleInput) =>
    request<Role>(`/roles/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  remove: (id: string) =>
    request<Success>(`/roles/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  grantMenus: (id: string, menuIds: MenuId[]) =>
    request<Role>(`/roles/${encodeURIComponent(id)}/menus`, { method: 'PUT', body: { menuIds } }),
};
