import type {
  Account,
  UpdateAccountInput,
  CreateAccountInput,
  UpdateAccountRolesInput,
  UpdateAccountStatusInput,
  Success,
  PendingOperation,
} from '@halfacre/contracts';
import { request } from './client';
import { withQuery } from './paths';
export const accountsPath = (query?: URLSearchParams) => withQuery('/accounts', query);
export const accountsPagePath = (query?: URLSearchParams) => withQuery('/accounts/page', query);
export const accountsApi = {
  revokeSession: (id: string, sessionId: string) =>
    request<Success | PendingOperation>(
      `/accounts/${encodeURIComponent(id)}/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
    ),
  logoutAll: (id: string) =>
    request<Success | PendingOperation>(`/accounts/${encodeURIComponent(id)}/logout-all`, {
      method: 'POST',
    }),
  create: (body: CreateAccountInput) => request<Account>('/accounts', { method: 'POST', body }),
  update: (id: string, body: UpdateAccountInput) =>
    request<Account>(`/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  roles: (id: string, body: UpdateAccountRolesInput) =>
    request<Account>(`/accounts/${encodeURIComponent(id)}/roles`, { method: 'PUT', body }),
  status: (id: string, body: UpdateAccountStatusInput) =>
    request<Account>(`/accounts/${encodeURIComponent(id)}/status`, { method: 'PUT', body }),
  resetPassword: (id: string, body: { password: string }) =>
    request<Success>(`/accounts/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body,
    }),
};
