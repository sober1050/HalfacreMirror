import type { Role, CreateRoleInput, UpdateRoleInput, Success } from '@halfacre/contracts';
import { request } from './client';
import { withQuery } from './paths';
export const rolesPath = (query?: URLSearchParams) => withQuery('/roles', query);
export const rolesPagePath = (query?: URLSearchParams) => withQuery('/roles/page', query);
export const rolesApi = {
  create: (body: CreateRoleInput) => request<Role>('/roles', { method: 'POST', body }),
  update: (id: string, body: UpdateRoleInput) =>
    request<Role>(`/roles/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  remove: (id: string) =>
    request<Success>(`/roles/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  grantResources: (id: string, resourceIds: string[]) =>
    request<Role>(`/roles/${encodeURIComponent(id)}/resources`, {
      method: 'PUT',
      body: { resourceIds },
    }),
};
