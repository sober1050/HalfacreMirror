import type { Resource, ResourceInput, Success, ResourceBindings } from '@halfacre/contracts';
import { request } from './client';

export const resourcesPath = '/resources';
export const resourcesApi = {
  bindings: (signal?: AbortSignal) => request<ResourceBindings>('/resource-bindings', { signal }),
  create: (body: ResourceInput) => request<Resource>('/resources', { method: 'POST', body }),
  update: (id: string, body: ResourceInput) =>
    request<Resource>(`/resources/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  remove: (id: string) =>
    request<Success>(`/resources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
