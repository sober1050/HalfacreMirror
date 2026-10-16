import type { SessionUser, Success } from '@halfacre/contracts';
import { request } from './client';
export const authenticationApi = {
  me: () => request<SessionUser>('/auth/me'),
  login: (body: { username: string; password: string }) =>
    request<SessionUser>('/auth/login', { method: 'POST', body }),
  logout: (signal?: AbortSignal) => request<Success>('/auth/logout', { method: 'POST', signal }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request<Success>('/auth/change-password', { method: 'POST', body }),
};
