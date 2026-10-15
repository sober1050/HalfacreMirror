import type { Account, UpdateAccountInput, CreateAccountInput, Success } from '@halfacre/contracts';
import { request } from './client';
import { withQuery } from './paths';
export const accountsPath = (query?: URLSearchParams) => withQuery('/accounts', query);
export const accountsPagePath = (query?: URLSearchParams) => withQuery('/accounts/page', query);
export const accountsApi = {
  create: (body: CreateAccountInput) => request<Account>('/accounts', { method: 'POST', body }),
  update: (id: string, body: UpdateAccountInput) =>
    request<Account>(`/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  resetPassword: (id: string, body: { password: string }) =>
    request<Success>(`/accounts/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body,
    }),
};
